import { describe, expect, it } from "vitest";
import {
  assertRunJsonSucceeded,
  joinGuestPath,
  readGuestFile,
  withTempFixture,
  writeGuestFile,
} from "./test-helpers.mjs";

// Creating PS1 PBP files (single-disc and multi-disc with audio) through the real wasm app, then
// extracting them back byte for byte. The disc data is synthetic: a raw MODE2/2352 track with an
// ISO 9660 primary volume descriptor and a deterministic body, plus deterministic CD-DA audio.
const SECTOR_BYTES = 2352;
const RAW_SECTOR_SYNC = [0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0];

const sameBytes = (actual, expected) =>
  actual.length === expected.length && actual.every((byte, index) => byte === expected[index]);

function bcd(value) {
  return ((Math.floor(value / 10) << 4) | (value % 10)) & 0xff;
}

function buildPs1Mode2Track(sectors, serial, seed) {
  const cnfText = serial ? `BOOT = cdrom:\\${serial};1\r\n` : "";
  const pvd = new Uint8Array(2048);
  const pvdView = new DataView(pvd.buffer);
  pvd[0] = 0x01;
  pvd.set(new TextEncoder().encode("CD001"), 1);
  pvd[6] = 0x01;
  pvd.set(new TextEncoder().encode("PLAYSTATION"), 8);
  pvdView.setUint32(80, sectors, true);
  pvdView.setUint32(84, sectors, false);
  pvdView.setUint16(128, 2048, true);
  pvd[156] = 34;
  pvdView.setUint32(158, 18, true);
  pvdView.setUint32(166, 2048, true);
  pvd[156 + 25] = 0x02;
  pvd[156 + 32] = 1;

  const rootDir = new Uint8Array(2048);
  if (cnfText) {
    const name = new TextEncoder().encode("SYSTEM.CNF;1");
    const recordLength = (33 + name.length + 1) & ~1;
    rootDir[0] = recordLength;
    new DataView(rootDir.buffer).setUint32(2, 19, true);
    new DataView(rootDir.buffer).setUint32(10, cnfText.length, true);
    rootDir[32] = name.length;
    rootDir.set(name, 33);
  }

  const out = new Uint8Array(sectors * SECTOR_BYTES);
  for (let lba = 0; lba < sectors; lba += 1) {
    const base = lba * SECTOR_BYTES;
    const sector = out.subarray(base, base + SECTOR_BYTES);
    sector.set(RAW_SECTOR_SYNC);
    const absolute = lba + 150;
    sector[12] = bcd(Math.floor(absolute / 4500));
    sector[13] = bcd(Math.floor(absolute / 75) % 60);
    sector[14] = bcd(absolute % 75);
    sector[15] = 0x02;
    if (lba === 16) sector.set(pvd, 24);
    else if (lba === 18) sector.set(rootDir, 24);
    else if (lba === 19 && cnfText) {
      const bytes = new TextEncoder().encode(cnfText);
      sector.set(bytes, 24);
    } else {
      for (let offset = 24; offset < 24 + 2048; offset += 1) {
        sector[offset] = (seed + ((Math.imul(lba, 29) ^ offset) & 0xff)) & 0xff;
      }
    }
  }
  return out;
}

function buildAudioSectors(sectors, seed) {
  const out = new Uint8Array(sectors * SECTOR_BYTES);
  for (let index = 0; index < out.length; index += 1) {
    out[index] = (seed + ((Math.imul(index, 13) ^ (index >> 4)) & 0xff)) & 0xff;
  }
  return out;
}

function concatBytes(...parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

const cueFor = (tracks) =>
  tracks
    .map(
      ({ file, mode, index00 }, index) =>
        `FILE "${file}" BINARY\n  TRACK 0${index + 1} ${mode}\n` +
        `${index00 ? "    INDEX 00 00:00:00\n    INDEX 01 00:02:00\n" : "    INDEX 01 00:00:00\n"}`,
    )
    .join("");

const textBytes = (text) => new TextEncoder().encode(text);

describe("PBP creation in the browser wasm runtime", () => {
  it("creates and round-trips a single-disc PS1 PBP with audio", async () => {
    const data = buildPs1Mode2Track(40, "SLUS_012.34", 0x11);
    const audio = buildAudioSectors(160, 0x77);
    const cue = cueFor([
      { file: "game-data.bin", mode: "MODE2/2352" },
      { file: "game-audio.bin", mode: "AUDIO", index00: true },
    ]);
    await withTempFixture(async ({ dir, opfsHandle, worker }) => {
      const src = joinGuestPath(dir, "src");
      await writeGuestFile(opfsHandle, joinGuestPath(src, "game.cue"), textBytes(cue));
      await writeGuestFile(opfsHandle, joinGuestPath(src, "game-data.bin"), data);
      await writeGuestFile(opfsHandle, joinGuestPath(src, "game-audio.bin"), audio);
      const pbpPath = joinGuestPath(dir, "single.pbp");
      assertRunJsonSucceeded(
        await worker.runJson([
          "compress",
          "--input",
          joinGuestPath(src, "game.cue"),
          "--format",
          "pbp",
          "--output",
          pbpPath,
          "--threads",
          "1",
        ]),
        { command: "compress" },
      );

      const mergedDir = joinGuestPath(dir, "merged");
      assertRunJsonSucceeded(
        await worker.runJson(["extract", "--input", pbpPath, "--out-dir", mergedDir, "--threads", "1"]),
        { command: "extract" },
      );
      expect(
        sameBytes(await readGuestFile(opfsHandle, joinGuestPath(mergedDir, "single.bin")), concatBytes(data, audio)),
      ).toBe(true);

      const splitDir = joinGuestPath(dir, "split");
      assertRunJsonSucceeded(
        await worker.runJson(["extract", "--input", pbpPath, "--split-bin", "--out-dir", splitDir, "--threads", "1"]),
        { command: "extract" },
      );
      expect(sameBytes(await readGuestFile(opfsHandle, joinGuestPath(splitDir, "single (Track 1).bin")), data)).toBe(
        true,
      );
      expect(sameBytes(await readGuestFile(opfsHandle, joinGuestPath(splitDir, "single (Track 2).bin")), audio)).toBe(
        true,
      );
    });
  });

  it("creates and round-trips a 2-disc PS1 PBP with audio on the second disc", async () => {
    const disc1 = buildPs1Mode2Track(40, "SLUS_012.35", 0x22);
    const disc2 = buildPs1Mode2Track(48, "SCUS_941.64", 0x44);
    const disc2Audio = buildAudioSectors(120, 0x66);
    const cue1 = cueFor([{ file: "disc1.bin", mode: "MODE2/2352" }]);
    const cue2 = cueFor([
      { file: "disc2-data.bin", mode: "MODE2/2352" },
      { file: "disc2-audio.bin", mode: "AUDIO", index00: true },
    ]);
    await withTempFixture(async ({ dir, opfsHandle, worker }) => {
      const src = joinGuestPath(dir, "src");
      await writeGuestFile(opfsHandle, joinGuestPath(src, "disc1.cue"), textBytes(cue1));
      await writeGuestFile(opfsHandle, joinGuestPath(src, "disc1.bin"), disc1);
      await writeGuestFile(opfsHandle, joinGuestPath(src, "disc2.cue"), textBytes(cue2));
      await writeGuestFile(opfsHandle, joinGuestPath(src, "disc2-data.bin"), disc2);
      await writeGuestFile(opfsHandle, joinGuestPath(src, "disc2-audio.bin"), disc2Audio);
      const pbpPath = joinGuestPath(dir, "multi.pbp");
      assertRunJsonSucceeded(
        await worker.runJson([
          "compress",
          "--input",
          joinGuestPath(src, "disc1.cue"),
          "--input",
          joinGuestPath(src, "disc2.cue"),
          "--format",
          "pbp",
          "--output",
          pbpPath,
          "--threads",
          "1",
        ]),
        { command: "compress" },
      );

      const mergedDir = joinGuestPath(dir, "merged");
      assertRunJsonSucceeded(
        await worker.runJson(["extract", "--input", pbpPath, "--out-dir", mergedDir, "--threads", "1"]),
        { command: "extract" },
      );
      expect(sameBytes(await readGuestFile(opfsHandle, joinGuestPath(mergedDir, "multi.disc01.bin")), disc1)).toBe(
        true,
      );
      expect(
        sameBytes(
          await readGuestFile(opfsHandle, joinGuestPath(mergedDir, "multi.disc02.bin")),
          concatBytes(disc2, disc2Audio),
        ),
      ).toBe(true);

      const splitDir = joinGuestPath(dir, "split");
      assertRunJsonSucceeded(
        await worker.runJson(["extract", "--input", pbpPath, "--split-bin", "--out-dir", splitDir, "--threads", "1"]),
        { command: "extract" },
      );
      expect(
        sameBytes(await readGuestFile(opfsHandle, joinGuestPath(splitDir, "multi.disc01 (Track 1).bin")), disc1),
      ).toBe(true);
      expect(
        sameBytes(await readGuestFile(opfsHandle, joinGuestPath(splitDir, "multi.disc02 (Track 1).bin")), disc2),
      ).toBe(true);
      expect(
        sameBytes(await readGuestFile(opfsHandle, joinGuestPath(splitDir, "multi.disc02 (Track 2).bin")), disc2Audio),
      ).toBe(true);
    });
  });
});
