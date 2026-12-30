import { expect, test } from "vitest";
import { profileFitsSaveSize } from "../../src/webapp/components/save-platform.ts";
import { assertRunJsonSucceeded, readGuestFile, withTempFixture } from "./test-helpers.mjs";

const SIGNATURE = 0x08012025;
const writeU16 = (bytes, offset, value) => {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
};

const writeU32 = (bytes, offset, value) => {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
  bytes[offset + 2] = (value >>> 16) & 0xff;
  bytes[offset + 3] = (value >>> 24) & 0xff;
};

const sectionOffset = (slot, id) => slot * 0xe000 + ((id + 1) % 14) * 0x1000;

const checksum = (bytes, offset, size) => {
  let sum = 0;
  for (let index = 0; index < size; index += 4) {
    const word =
      (bytes[offset + index] |
        (bytes[offset + index + 1] << 8) |
        (bytes[offset + index + 2] << 16) |
        (bytes[offset + index + 3] << 24)) >>>
      0;
    sum = (sum + word) >>> 0;
  }
  return ((sum & 0xffff) + (sum >>> 16)) & 0xffff;
};

const emeraldFixture = () => {
  const bytes = new Uint8Array(0x20000);
  for (const [slot, counter] of [
    [0, 8],
    [1, 7],
  ]) {
    for (let id = 0; id < 14; id += 1) {
      const offset = sectionOffset(slot, id);
      writeU16(bytes, offset + 0xff4, id);
      writeU32(bytes, offset + 0xff8, SIGNATURE);
      writeU32(bytes, offset + 0xffc, counter);
    }
    const small = sectionOffset(slot, 0);
    bytes.set([0xcc, 0xbf, 0xbe, 0xff, 0xff, 0xff, 0xff], small);
    bytes.set([0x39, 0x30, 0x31, 0xd4], small + 10);
    bytes.set([32, 0, 14, 22, 3], small + 14);
    writeU32(bytes, small + 0xac, 0x12345678);
    writeU32(bytes, sectionOffset(slot, 1) + 0x490, (5_000 ^ 0x12345678) >>> 0);
    bytes[sectionOffset(slot, 4) + 0xef0] = 0x42;
    for (let id = 0; id < 14; id += 1) {
      const size = id === 0 ? 0xf2c : id === 4 ? 0xf08 : id === 13 ? 0x7d0 : 0xf80;
      const offset = sectionOffset(slot, id);
      writeU16(bytes, offset + 0xff6, checksum(bytes, offset, size));
    }
  }
  return bytes;
};

const alttpFixture = () => {
  const fileSize = 0x500;
  const bytes = new Uint8Array(0x2000);
  for (let slot = 0; slot < 3; slot += 1) {
    const offset = slot * fileSize;
    writeU16(bytes, offset + 0x3e5, 0x55aa);
    writeU16(bytes, offset + 0x360, 123);
    writeU16(bytes, offset + 0x362, 123);
    bytes[offset + 0x36c] = 24;
    bytes[offset + 0x36d] = 24;
    let checksum = 0x5a5a;
    for (let index = 0; index < 0x4fe; index += 2) {
      const word = bytes[offset + index] | (bytes[offset + index + 1] << 8);
      checksum = (checksum - word) & 0xffff;
    }
    writeU16(bytes, offset + 0x4fe, checksum);
    bytes.copyWithin(0xf00 + offset, offset, offset + fileSize);
  }
  return bytes;
};

const pokemonGen1Fixture = () => {
  const bytes = new Uint8Array(0x8000);
  bytes.set([0x80, 0x81, 0x82, 0x50], 0x2598);
  bytes.set([0x86, 0x80, 0x93, 0x50], 0x25f6);
  bytes.set([0x01, 0x23, 0x45], 0x25f3);
  bytes.set([0x06, 0x78], 0x2850);
  bytes[0x2601] = 3;
  bytes[0x25ca] = 0xff;
  bytes[0x27e7] = 0xff;
  bytes[0x7000] = 0xa5;
  let sum = 0;
  for (let offset = 0x2598; offset < 0x3523; offset += 1) sum = (sum + bytes[offset]) & 0xff;
  bytes[0x3523] = ~sum & 0xff;
  return bytes;
};

test("the real WASM command path identifies and edits an Emerald save", async () => {
  const original = emeraldFixture();
  await withTempFixture(
    async ({ opfsHandle, sourcePath, worker }) => {
      const identify = await worker.runJson({
        args: { args: { input: sourcePath }, type: "identify" },
        type: "save",
      });
      const identifyEvent = assertRunJsonSucceeded(identify, { command: "save-identify" });
      expect(identifyEvent.details.save_editor.document.identity.id).toBe("pokemon-emerald");
      expect(identifyEvent.details.save_editor.document.integrity.state).toBe("valid");

      const preview = await worker.runJson({
        args: {
          args: {
            assignments: ["trainer.money=999999", "trainer.name=ASH"],
            dry_run: true,
            game: "pokemon-emerald",
            input: sourcePath,
          },
          type: "set",
        },
        type: "save",
      });
      const previewEvent = assertRunJsonSucceeded(preview, { command: "save-set" });
      expect(previewEvent.details.save_editor.result.preview.output_valid).toBe(true);

      const outputPath = "/work/emerald-edited.sav";
      const edit = await worker.runJson({
        args: {
          args: {
            assignments: ["trainer.money=999999", "trainer.name=ASH"],
            game: "pokemon-emerald",
            input: sourcePath,
            output: outputPath,
          },
          type: "set",
        },
        type: "save",
      });
      const editEvent = assertRunJsonSucceeded(edit, { command: "save-set" });
      expect(editEvent.details.save_editor.output).toBe(outputPath);
      expect(await Array.fromAsync(opfsHandle.keys())).toContain("emerald-edited.sav");
      const edited = await readGuestFile(opfsHandle, outputPath);
      expect(edited.byteLength).toBe(original.byteLength);
      expect(edited.slice(0xe000, 0x1c000)).toEqual(original.slice(0xe000, 0x1c000));

      const get = await worker.runJson({
        args: {
          args: { field: "trainer.money", game: "pokemon-emerald", input: outputPath },
          type: "get",
        },
        type: "save",
      });
      const getEvent = assertRunJsonSucceeded(get, { command: "save-get" });
      expect(getEvent.label).toBe("999999");
    },
    { sourceContents: original, sourceFileName: "emerald.sav" },
  );
});

test("the real WASM command path edits a Zelda SRAM file", async () => {
  const original = alttpFixture();
  await withTempFixture(
    async ({ opfsHandle, sourcePath, worker }) => {
      const identify = await worker.runJson({
        args: { args: { input: sourcePath }, type: "identify" },
        type: "save",
      });
      const identifyEvent = assertRunJsonSucceeded(identify, { command: "save-identify" });
      expect(identifyEvent.details.save_editor.document.identity.id).toBe("zelda-a-link-to-the-past");

      const outputPath = "/work/zelda-edited.srm";
      const edit = await worker.runJson({
        args: {
          args: {
            assignments: ["slot_2.resources.rupees=999"],
            input: sourcePath,
            output: outputPath,
          },
          type: "set",
        },
        type: "save",
      });
      assertRunJsonSucceeded(edit, { command: "save-set" });
      const edited = await readGuestFile(opfsHandle, outputPath);
      expect(edited.byteLength).toBe(original.byteLength);
      expect(edited.slice(0, 0x500)).toEqual(original.slice(0, 0x500));

      const get = await worker.runJson({
        args: {
          args: { field: "slot_2.resources.rupees", input: outputPath },
          type: "get",
        },
        type: "save",
      });
      const getEvent = assertRunJsonSucceeded(get, { command: "save-get" });
      expect(getEvent.label).toBe("999");
    },
    { sourceContents: original, sourceFileName: "zelda.srm" },
  );
});

test("the real WASM command path identifies and edits an English Red save", async () => {
  const original = pokemonGen1Fixture();
  await withTempFixture(
    async ({ opfsHandle, sourcePath, worker }) => {
      const identify = await worker.runJson({
        args: { args: { game: "pokemon-red", input: sourcePath }, type: "identify" },
        type: "save",
      });
      const identifyEvent = assertRunJsonSucceeded(identify, { command: "save-identify" });
      expect(identifyEvent.details.save_editor.document.identity.id).toBe("pokemon-red");

      const outputPath = "/work/red-edited.sav";
      const edit = await worker.runJson({
        args: {
          args: {
            assignments: ["trainer.money=999999", "progress.badge_8=true"],
            game: "pokemon-red",
            input: sourcePath,
            output: outputPath,
          },
          type: "set",
        },
        type: "save",
      });
      assertRunJsonSucceeded(edit, { command: "save-set" });
      const edited = await readGuestFile(opfsHandle, outputPath);
      expect(edited[0x7000]).toBe(0xa5);
      let sum = 0;
      for (let offset = 0x2598; offset < 0x3523; offset += 1) sum = (sum + edited[offset]) & 0xff;
      expect(edited[0x3523]).toBe(~sum & 0xff);
      const get = await worker.runJson({
        args: {
          args: { field: "trainer.money", game: "pokemon-red", input: outputPath },
          type: "get",
        },
        type: "save",
      });
      const getEvent = assertRunJsonSucceeded(get, { command: "save-get" });
      expect(getEvent.label).toBe("999999");
    },
    { sourceContents: original, sourceFileName: "red.sav" },
  );
});

test("the real WASM command path creates and edits a fresh Zelda save", async () => {
  await withTempFixture(async ({ opfsHandle, worker }) => {
    const outputPath = "/work/operations/save-editor-test/zelda-created.srm";
    const created = await worker.runJson({
      args: {
        args: { game: "zelda-a-link-to-the-past", output: outputPath },
        type: "create",
      },
      type: "save",
    });
    const createdEvent = assertRunJsonSucceeded(created, { command: "save-create" });
    expect(createdEvent.details.save_editor.result.document.identity.id).toBe("zelda-a-link-to-the-past");
    expect((await readGuestFile(opfsHandle, outputPath)).byteLength).toBe(0x2000);

    const editedPath = "/work/zelda-created-edited.srm";
    const edited = await worker.runJson({
      args: {
        args: {
          assignments: ["slot_1.resources.rupees=999"],
          game: "zelda-a-link-to-the-past",
          output: editedPath,
        },
        type: "create",
      },
      type: "save",
    });
    assertRunJsonSucceeded(edited, { command: "save-create" });
    const dryPath = "/work/zelda-dry-run.srm";
    const preview = await worker.runJson({
      args: {
        args: {
          assignments: ["slot_1.resources.rupees=999"],
          dry_run: true,
          game: "zelda-a-link-to-the-past",
          output: dryPath,
        },
        type: "create",
      },
      type: "save",
    });
    const previewEvent = assertRunJsonSucceeded(preview, { command: "save-create" });
    expect(previewEvent.stage).toBe("preview");
    expect(Array.from(await opfsHandle.keys())).not.toContain("zelda-dry-run.srm");
  });
});

test("the real WASM command path creates and edits Super Mario World SRAM", async () => {
  await withTempFixture(async ({ opfsHandle, worker }) => {
    const sourcePath = "/work/mario-created.srm";
    const created = await worker.runJson({
      args: { args: { game: "super-mario-world", output: sourcePath }, type: "create" },
      type: "save",
    });
    const event = assertRunJsonSucceeded(created, { command: "save-create" });
    expect(event.details.save_editor.result.document.identity.id).toBe("super-mario-world");
    const source = new Uint8Array(await readGuestFile(opfsHandle, sourcePath));
    expect(source.byteLength).toBe(2048);
    const outputPath = "/work/mario-edited.srm";
    const edited = await worker.runJson({
      args: {
        args: {
          assignments: ["slot_1.progress.exits_completed=96", "slot_1.events.event_000=true"],
          input: sourcePath,
          output: outputPath,
        },
        type: "set",
      },
      type: "save",
    });
    assertRunJsonSucceeded(edited, { command: "save-set" });
    const output = new Uint8Array(await readGuestFile(opfsHandle, outputPath));
    expect(output[140]).toBe(96);
    expect(output[96]).toBe(0x80);
    expect(output.slice(0, 143)).toEqual(output.slice(429, 572));
    expect(new Uint8Array(await readGuestFile(opfsHandle, sourcePath))).toEqual(source);
  });
});

// Synthetic combined N64 .srm: 296,960 zero bytes.
// Canonical big-endian Ocarina of Time SRAM sits at the SRAM window.
const COMBINED_SRM_SIZE = 296960;
const SRAM_WINDOW_OFFSET = 0x20800;
const buildOotCombinedSrm = () => {
  const bytes = new Uint8Array(COMBINED_SRM_SIZE);
  // File 1 is record 0 and its backup record 3.
  for (const record of [0, 3]) {
    const base = SRAM_WINDOW_OFFSET + 0x20 + record * 0x1450;
    bytes.set(new TextEncoder().encode("ZELDAZ"), base + 0x1c);
    let sum = 0;
    for (let index = 0; index < 0x1352; index += 2)
      sum = (sum + ((bytes[base + index] << 8) | bytes[base + index + 1])) & 0xffff;
    bytes[base + 0x1352] = sum >>> 8;
    bytes[base + 0x1353] = sum & 0xff;
  }
  return bytes;
};
const OOT_FILE_1 = "zelda-ocarina-of-time-canonical-sram-file-1";

test("the real WASM command path lists and opens a combined N64 .srm through its SRAM window", async () => {
  const original = buildOotCombinedSrm();
  await withTempFixture(
    async ({ sourcePath, worker }) => {
      const listed = await worker.runJson({ args: { args: {}, type: "list-games" }, type: "save" });
      const { games } = assertRunJsonSucceeded(listed, { command: "save-list-games" }).details.save_editor;
      const offered = games.filter((game) => profileFitsSaveSize(game, original.byteLength));
      expect(offered.map((game) => game.identity.id)).toContain(OOT_FILE_1);
      expect(offered.every((game) => game.platform === "nintendo-64" || game.platform === "n64")).toBe(true);

      const inspect = await worker.runJson({
        args: { args: { game: OOT_FILE_1, input: sourcePath }, type: "inspect" },
        type: "save",
      });
      const event = assertRunJsonSucceeded(inspect, { command: "save-inspect" });
      const { document } = event.details.save_editor;
      expect(document.identity.id).toBe(OOT_FILE_1);
      expect(document.fields.length).toBeGreaterThan(0);
    },
    { sourceContents: original, sourceFileName: "japan.srm" },
  );
});

test("the real WASM command path converts a save to DeSmuME and back", async () => {
  const original = Uint8Array.from({ length: 0x10000 }, (_, index) => (index * 31 + (index >>> 8)) & 0xff);
  await withTempFixture(
    async ({ opfsHandle, sourcePath, worker }) => {
      const convert = async (args) => {
        const result = await worker.runJson({ args: { args, type: "convert" }, type: "save" });
        const { outputs } = assertRunJsonSucceeded(result, { command: "save-convert" }).details.save_convert;
        expect(outputs).toHaveLength(1);
        return outputs[0];
      };
      const wrapped = await convert({ format: "dsv", input: [sourcePath], output: `${sourcePath}.dsv` });
      expect(wrapped).toMatchObject({ size: original.byteLength + 122, suffix: ".dsv" });
      const raw = await convert({ format: "raw", input: [wrapped.path], output: `${sourcePath}.back` });
      expect(new Uint8Array(await readGuestFile(opfsHandle, raw.path))).toEqual(original);
    },
    { sourceContents: original, sourceFileName: "game.sav" },
  );
});

/** A VMU image listing each `[name, file]`, with blocks allocated downward from 199. */
const vmuCard = (files) => {
  const image = new Uint8Array(0x20000);
  const root = 255 * 0x200;
  image.fill(0x55, root, root + 16);
  for (const [offset, value] of [
    [0x46, 254],
    [0x48, 1],
    [0x4a, 253],
    [0x4c, 13],
  ]) {
    writeU16(image, root + offset, value);
  }
  let block = 199;
  for (const [index, [name, file]] of files.entries()) {
    const entry = 253 * 0x200 + index * 0x20;
    const count = file.length / 0x200;
    image[entry] = 0x33;
    writeU16(image, entry + 2, block);
    image.set(new TextEncoder().encode(name), entry + 4);
    writeU16(image, entry + 0x18, count);
    for (let part = 0; part < count; part += 1, block -= 1) {
      image.set(file.subarray(part * 0x200, (part + 1) * 0x200), block * 0x200);
      writeU16(image, 254 * 0x200 + block * 2, part + 1 === count ? 0xfffa : block - 1);
    }
  }
  return image;
};

/** A VMS file with no icons, whose data fills everything after the header. */
const vmsFile = (size) => {
  const file = new Uint8Array(size);
  writeU32(file, 0x48, size - 0x80);
  return file;
};

const marvelFile = () => {
  const file = vmsFile(0xa00);
  file.set(new TextEncoder().encode("MVS.C2_"));
  file[0x28c] = 5;
  let words = 0;
  let bytes = 0;
  for (let offset = 0x280; offset < 0x9a8; offset += 2) {
    words += file[offset] | (file[offset + 1] << 8);
    bytes += file[offset] + file[offset + 1];
  }
  writeU32(file, 0x9a4, ((words & 0xffff) | ((bytes & 0xffff) << 16)) >>> 0);
  return file;
};

const sonicFile = () => {
  const file = vmsFile(0x1400);
  file.set(new TextEncoder().encode("SONIC ADVENTURE / Main Save File"), 0x10);
  for (const base of [0x480, 0x920, 0xdc0]) {
    file[base + 4] = 1;
    file[base + 0x252] = 4;
    let crc = 0xffff;
    for (const byte of file.subarray(base + 4, base + 0x4a0)) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0x8408 * (crc & 1));
    }
    writeU32(file, base, ~crc & 0xffff);
  }
  return file;
};

test("the real WASM command path offers both games of a VMU card and edits the picked one", async () => {
  const marvel = marvelFile();
  // Sonic takes blocks 199..190 and Marvel 189..185.
  const original = vmuCard([
    ["SONICADV_INT", sonicFile()],
    ["MVLVSCP2_SYS", marvel],
  ]);
  const marvelBlocks = [185 * 0x200, 190 * 0x200];
  await withTempFixture(
    async ({ opfsHandle, sourcePath, worker }) => {
      const identify = await worker.runJson({
        args: { args: { input: sourcePath }, type: "identify" },
        type: "save",
      });
      const identifyEvent = assertRunJsonSucceeded(identify, { command: "save-identify" });
      const games = identifyEvent.details.save_editor.recognition.candidates.map((candidate) => candidate.identity.id);
      expect(games).toEqual(["marvel-vs-capcom-2-new-age-of-heroes", "sonic-adventure"]);

      const outputPath = "/work/card-edited.bin";
      const edit = await worker.runJson({
        args: {
          args: {
            assignments: ["slot_1.sonic.lives=9"],
            game: "sonic-adventure",
            input: sourcePath,
            output: outputPath,
          },
          type: "set",
        },
        type: "save",
      });
      assertRunJsonSucceeded(edit, { command: "save-set" });
      const edited = await readGuestFile(opfsHandle, outputPath);
      expect(edited.slice(...marvelBlocks)).toEqual(original.slice(...marvelBlocks));
      expect(edited).not.toEqual(original);

      const get = await worker.runJson({
        args: { args: { field: "slot_1.sonic.lives", game: "sonic-adventure", input: outputPath }, type: "get" },
        type: "save",
      });
      expect(assertRunJsonSucceeded(get, { command: "save-get" }).label).toBe("9");
    },
    { sourceContents: original, sourceFileName: "card.bin" },
  );
});
