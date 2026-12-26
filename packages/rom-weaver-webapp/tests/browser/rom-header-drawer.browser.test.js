import { expect, test } from "vitest";
import { getEngineError } from "../../src/lib/errors.ts";
import { editRomHeader, readRomHeader } from "../../src/platform/browser/browser-rom-header-api.ts";
import { zipStored } from "../wasm/stored-zip-fixture.mjs";

/** A 32 KiB SNES LoROM with a wrong checksum. */
const snesRom = () => {
  const rom = new Uint8Array(0x8000).fill(0xa5);
  rom.set(new TextEncoder().encode("SMOKE TEST CART      "), 0x7fc0);
  rom.set([0x20, 0x02, 0x09, 0x03, 0x01, 0x33, 0x00, 0xff, 0xff, 0x00, 0x00], 0x7fd5);
  return rom;
};

const gzipped = async (bytes) =>
  new Uint8Array(
    await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer(),
  );

const repair = (source, info) =>
  editRomHeader({
    edit: { tool: "repair" },
    extractedPath: info.extracted_path,
    fileName: source.name,
    outputName: "fixed.sfc",
    source,
  });

const expectRepaired = async (edited) => {
  const bytes = new Uint8Array(await edited.file.arrayBuffer());
  expect(bytes.byteLength).toBe(0x8000);
  expect(Array.from(bytes.slice(0x7fdc, 0x7fe0))).not.toEqual([0xff, 0xff, 0x00, 0x00]);
};

test("reads and fixes the archive member it read, by its path", async () => {
  const source = new File([zipStored([{ bytes: snesRom(), name: "dir/game [!].sfc" }])], "bundle.zip");

  const info = await readRomHeader({ fileName: source.name, source });
  expect(info.system).toBe("snes");
  expect(info.extracted_name).toBe("game [!].sfc");
  expect(info.extracted_path).toBe("dir/game [!].sfc");

  await expectRepaired(await repair(source, info));
});

test("refuses an archive with several ROMs without prompting", async () => {
  const source = new File(
    [
      zipStored([
        { bytes: snesRom(), name: "a.sfc" },
        { bytes: snesRom(), name: "b.sfc" },
      ]),
    ],
    "two.zip",
  );

  const error = await readRomHeader({ fileName: source.name, source }).catch((thrown) => thrown);
  expect(getEngineError(error)?.code).toBe("extract.ambiguous_entries");
});

test("reads and fixes two compressed ROMs of the same name", async () => {
  const bytes = await gzipped(snesRom());
  const sources = [new File([bytes], "game.sfc.gz"), new File([bytes.slice()], "game.sfc.gz")];

  const infos = await Promise.all(sources.map((source) => readRomHeader({ fileName: source.name, source })));
  for (const [index, source] of sources.entries()) {
    expect(infos[index].system).toBe("snes");
    expect(infos[index].extracted_path).toBeUndefined();
    await expectRepaired(await repair(source, infos[index]));
  }
});

test("reports no header for a file without one", async () => {
  const source = new File([new Uint8Array(4096).fill(0x11)], "notes.bin");
  expect(await readRomHeader({ fileName: source.name, source })).toBeNull();
});

test("reads the only ROM beside a save file", async () => {
  const source = new File(
    [
      zipStored([
        { bytes: snesRom(), name: "game.sfc" },
        { bytes: new Uint8Array(2048), name: "game.srm" },
      ]),
    ],
    "with-save.zip",
  );

  const info = await readRomHeader({ fileName: source.name, source });
  expect(info.extracted_path).toBe("game.sfc");

  await expectRepaired(await repair(source, info));
});

test("reports no header for a zipped disc", async () => {
  const cue = 'FILE "game.bin" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n';
  const source = new File(
    [
      zipStored([
        { bytes: new TextEncoder().encode(cue), name: "game.cue" },
        { bytes: new Uint8Array(2352 * 16), name: "game.bin" },
      ]),
    ],
    "disc.zip",
  );

  expect(await readRomHeader({ fileName: source.name, source })).toBeNull();
});
