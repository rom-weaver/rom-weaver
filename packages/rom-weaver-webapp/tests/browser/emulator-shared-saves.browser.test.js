import { afterEach, describe, expect, it } from "vitest";
import { browserRuntime } from "../../src/platform/browser/workflow-runtime.ts";
import { loadEmulatorRom } from "../../src/public/react/components/emulator-load-rom.ts";
import { readEmulatorGameKey } from "../../src/public/react/components/emulator-game-key.ts";
import {
  copyEmulatorSaveSram,
  deleteEmulatorSave,
  findSavesOfOtherVersions,
  listEmulatorSaves,
  readEmulatorSave,
  rememberEmulatorGameKey,
  writeEmulatorSave,
} from "../../src/storage/browser/emulator-saves.ts";
import { buildPbp } from "../wasm/pbp-fixture.mjs";

// Made-up discs, compressed here with the real engine, prove that every format of a disc finds one save.
const RAW_SECTOR_BYTES = 2352;
const SECTORS = 192;

const SYSTEM_CONFIG = "BOOT = cdrom:\\SLUS_999.99;1\r\n";

const directoryRecord = (name, sector, length) => {
  const record = new Uint8Array(33 + name.length + ((name.length + 1) % 2));
  const view = new DataView(record.buffer);
  record[0] = record.length;
  view.setUint32(2, sector, true);
  view.setUint32(10, length, true);
  record[32] = name.length;
  record.set(new TextEncoder().encode(name), 33);
  return record;
};

const buildPlayStationBin = () => {
  const bytes = new Uint8Array(SECTORS * RAW_SECTOR_BYTES);
  for (let lba = 0; lba < SECTORS; lba += 1) {
    const sector = bytes.subarray(lba * RAW_SECTOR_BYTES, (lba + 1) * RAW_SECTOR_BYTES);
    sector.fill(0xff, 1, 11);
    sector[15] = 2;
    const data = sector.subarray(24, 24 + 2048);
    if (lba === 18) {
      data.set(directoryRecord("SYSTEM.CNF;1", 20, SYSTEM_CONFIG.length));
      continue;
    }
    if (lba === 20) {
      data.set(new TextEncoder().encode(SYSTEM_CONFIG));
      continue;
    }
    if (lba !== 16) {
      for (let index = 0; index < data.length; index += 1) data[index] = (index * 7 + lba) & 0xff;
      continue;
    }
    data.set([1, ...new TextEncoder().encode("CD001"), 1]);
    data.set(new TextEncoder().encode("PLAYSTATION"), 8);
    new DataView(data.buffer, data.byteOffset).setUint32(80, SECTORS, true);
    data.set(directoryRecord("\0", 18, 2048), 156);
  }
  return bytes;
};

const buildGameCubeIso = () => {
  const bytes = new Uint8Array(4 * 1024 * 1024);
  const view = new DataView(bytes.buffer);
  const [dol, fst, file, fileBytes] = [0x2440, 0x10000, 0x20000, 0x300000];
  bytes.set(new TextEncoder().encode("GRWE01"));
  view.setUint32(0x1c, 0xc2339f3d);
  bytes.set(new TextEncoder().encode("Shared save test"), 0x20);
  for (let index = 0; index < fileBytes; index += 1) bytes[file + index] = (index * 31 + (index >> 9)) & 0xff;
  // A DOL with one text section.
  view.setUint32(dol, 0x100);
  view.setUint32(dol + 0x48, 0x80003100);
  view.setUint32(dol + 0x90, 0x200);
  view.setUint32(dol + 0xe0, 0x80003100);
  const name = new TextEncoder().encode("data.bin\0");
  view.setUint32(fst, 0x01000000);
  view.setUint32(fst + 8, 2);
  view.setUint32(fst + 16, file);
  view.setUint32(fst + 20, fileBytes);
  bytes.set(name, fst + 24);
  view.setUint32(0x420, dol);
  view.setUint32(0x424, fst);
  view.setUint32(0x428, 24 + name.length);
  view.setUint32(0x42c, 24 + name.length);
  return bytes;
};

const compress = async (request, name) => {
  const { output } = await browserRuntime.compression.create({ ...request, outputName: name });
  try {
    const blob = await browserRuntime.publicOutput.getBlob(output);
    return new File([await blob.arrayBuffer()], name);
  } finally {
    await output.dispose();
  }
};

const load = async (file) => {
  const loaded = await loadEmulatorRom(file, file.name);
  await loaded.release?.();
  return loaded;
};

const save = (gameId, byte) => ({
  gameId,
  gameName: gameId,
  label: "Shared save test",
  sram: new Uint8Array([byte]),
  updatedAt: 1,
});

const compressChd = (bin) => {
  const cue = 'FILE "disc.bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n';
  return compress(
    {
      format: "chd",
      romSpecific: { chd: { imageFiles: [{ fileName: bin.name, source: bin }], mode: "cd", sourceMode: "cd" } },
      source: new File([cue], "disc.cue"),
    },
    "disc.chd",
  );
};

const formatsOf = {
  "GameCube disc": async () => {
    const iso = new File([buildGameCubeIso()], "disc.iso");
    const rvz = await compress({ format: "rvz", source: iso }, "disc.rvz");
    const zip = await compress({ entries: [{ file: iso, fileName: iso.name }], format: "zip" }, "disc.zip");
    const zippedRvz = await compress({ entries: [{ file: rvz, fileName: rvz.name }], format: "zip" }, "rvz.zip");
    return [iso, rvz, zip, zippedRvz];
  },
  "PlayStation disc": async () => {
    const bytes = buildPlayStationBin();
    const bin = new File([bytes], "disc.bin");
    const chd = await compressChd(bin);
    const zip = await compress({ entries: [{ file: bin, fileName: bin.name }], format: "zip" }, "disc.zip");
    const zippedChd = await compress({ entries: [{ file: chd, fileName: chd.name }], format: "zip" }, "chd.zip");
    return [bin, chd, zip, zippedChd, new File([buildPbp([{ discId: "SLUS99999", iso: bytes }])], "disc.pbp")];
  },
};

afterEach(async () => {
  for (const { gameId } of await listEmulatorSaves()) await deleteEmulatorSave(gameId);
  localStorage.clear();
});

describe.each(Object.keys(formatsOf))("saves of a %s", (disc) => {
  it("uses one save for every format, and moves or keeps the saves from before", async () => {
    const files = await formatsOf[disc]();
    const loaded = [];
    for (const file of files) loaded.push(await load(file));
    const shared = loaded[0].checksum;
    expect(loaded.map(({ checksum }) => checksum)).toEqual(files.map(() => shared));

    const [plain, compressed] = files;
    const [plainOwnId] = await loaded[0].saveIds();
    const [compressedOwnId] = await loaded[1].saveIds();
    expect(new Set([plainOwnId, compressedOwnId, shared]).size).toBe(3);

    // The only earlier save moves to the shared ID, where the other format finds it too.
    await writeEmulatorSave(save(compressedOwnId, 1));
    expect((await load(compressed)).checksum).toBe(shared);
    expect((await load(plain)).checksum).toBe(shared);
    expect((await readEmulatorSave(shared))?.sram).toEqual(new Uint8Array([1]));
    expect(await readEmulatorSave(compressedOwnId)).toBeUndefined();

    // A second earlier save stays with its own file.
    await writeEmulatorSave(save(plainOwnId, 2));
    expect((await load(plain)).checksum).toBe(plainOwnId);
    expect((await load(compressed)).checksum).toBe(shared);
    expect((await readEmulatorSave(plainOwnId))?.sram).toEqual(new Uint8Array([2]));
    expect((await readEmulatorSave(shared))?.sram).toEqual(new Uint8Array([1]));
  }, 60_000);
});

it("offers the save of an original disc to a hack of it in another format", async () => {
  const bytes = buildPlayStationBin();
  const original = await load(new File([bytes], "disc.bin"));
  bytes[100 * RAW_SECTOR_BYTES + 500] ^= 0xff;
  const hack = await load(await compressChd(new File([bytes], "disc.bin")));
  expect(hack.checksum).not.toBe(original.checksum);
  const keys = [];
  for (const { blob, checksum, gameCode } of [original, hack]) {
    keys.push(await readEmulatorGameKey({ blob, core: "psx", gameCode }));
    await rememberEmulatorGameKey(checksum, keys.at(-1));
  }
  expect(keys).toEqual(["psx:SLUS-99999", "psx:SLUS-99999"]);

  const stored = { ...save(original.checksum, 1), sram: new Uint8Array([1, 2]) };
  await writeEmulatorSave(stored);
  await rememberEmulatorGameKey(original.checksum, keys[0]);
  const search = { gameId: hack.checksum, gameKey: keys[1] };
  const [offered] = await findSavesOfOtherVersions(search);
  expect(offered.gameId).toBe(original.checksum);
  await copyEmulatorSaveSram({ from: offered.gameId, label: hack.fileName, to: hack.checksum });
  expect((await readEmulatorSave(hack.checksum))?.sram).toEqual(stored.sram);
  expect((await readEmulatorSave(original.checksum))?.sram).toEqual(stored.sram);
  expect(await findSavesOfOtherVersions(search)).toEqual([]);
}, 60_000);
