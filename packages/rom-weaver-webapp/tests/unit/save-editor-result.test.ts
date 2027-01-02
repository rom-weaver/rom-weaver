import { describe, expect, it } from "vitest";
import { parseSaveEditorResult, saveValueFromText, saveValueToText } from "../../src/lib/runtime/save-editor-result.ts";

const unsupported = { candidates: [], outcome: { unsupported: { reasons: [] } }, reasons: [] };

describe("parseSaveEditorResult", () => {
  it("reads the save size, the container, and the potential format", () => {
    const parsed = parseSaveEditorResult({
      save_editor: {
        container: { kind: "desmume_dsv", name: "DeSmuME save (.dsv)" },
        file_size: 65_658,
        potential_format: "Flash 64 KiB (Game Boy Advance)",
        potential_formats: [{ id: "gba_flash_64k" }],
        recognition: unsupported,
        save_size: 65_536,
      },
    });
    expect(parsed.saveSize).toBe(65_536);
    expect(parsed.containerName).toBe("DeSmuME save (.dsv)");
    expect(parsed.potentialFormat).toBe("Flash 64 KiB (Game Boy Advance)");
  });

  it("leaves the container out for a raw save", () => {
    const parsed = parseSaveEditorResult({
      save_editor: { container: null, recognition: unsupported, save_size: 512 },
    });
    expect(parsed.containerName).toBeUndefined();
    expect(parsed.potentialFormat).toBeUndefined();
  });

  it("decodes the raw save the Test tab stages", () => {
    const parsed = parseSaveEditorResult({
      save_editor: { raw_save: "00ff1A", recognition: unsupported, save_size: 3 },
    });
    expect(parsed.rawSave).toEqual(Uint8Array.of(0x00, 0xff, 0x1a));
  });

  it("decodes each byte of a longer save by itself", () => {
    const bytes = Uint8Array.from({ length: 64 }, (_, index) => (index * 37 + 5) % 256);
    expect(parseEditor({ raw_save: Buffer.from(bytes).toString("hex") }).rawSave).toEqual(bytes);
  });

  it.each(["0f0", "zz"])("rejects a raw save that is not whole hex bytes: %s", (rawSave) => {
    expect(() =>
      parseSaveEditorResult({ save_editor: { raw_save: rawSave, recognition: unsupported, save_size: 1 } }),
    ).toThrow("Save editor raw_save was not valid hex.");
  });
});

const parseEditor = (save_editor: unknown) => parseSaveEditorResult({ save_editor });

const field = (overrides: Record<string, unknown> = {}) => ({
  id: "hp",
  kind: "unsigned_integer",
  label: "HP",
  value: { u32: 7 },
  ...overrides,
});

const readField = (overrides: Record<string, unknown> = {}) => parseEditor({ field: field(overrides) }).field;

const readValue = (value: unknown) => readField({ value })?.value;

describe("save editor fields", () => {
  it("fills in what the engine left out of a field", () => {
    expect(readField()).toStrictEqual({
      constraints: { choices: [], max: null, max_length: null, min: null },
      description: "",
      editable: false,
      encoding: null,
      id: "hp",
      kind: "unsigned_integer",
      label: "HP",
      section_id: 0,
      step: null,
      value: { u32: 7 },
      warnings: [],
    });
  });

  it("reads every detail of a field and drops list entries that are not text", () => {
    expect(
      readField({
        constraints: { choices: ["a", 1, "b"], max: 9, max_length: 12, min: -3 },
        description: "Hit points",
        editable: true,
        encoding: "gen1",
        section_id: 4,
        step: 2,
        warnings: [null, "check this"],
      }),
    ).toStrictEqual({
      constraints: { choices: ["a", "b"], max: 9, max_length: 12, min: -3 },
      description: "Hit points",
      editable: true,
      encoding: "gen1",
      id: "hp",
      kind: "unsigned_integer",
      label: "HP",
      section_id: 4,
      step: 2,
      value: { u32: 7 },
      warnings: ["check this"],
    });
  });

  it("replaces details of the wrong type with their defaults", () => {
    expect(
      readField({
        constraints: { choices: "a", max: "9", max_length: "12", min: "-3" },
        description: 1,
        editable: "true",
        encoding: 1,
        section_id: "4",
        step: "2",
        warnings: "check this",
      }),
    ).toStrictEqual(readField());
  });

  it.each([{ id: 1 }, { label: 1 }, { kind: 1 }, { value: undefined }, { value: { u32: "7" } }])(
    "leaves out a field it cannot read: %j",
    (overrides) => {
      expect(parseEditor({ field: field(overrides) })).toStrictEqual({});
    },
  );

  it.each([
    { u32: 0 },
    { i32: -1 },
    { text: "" },
    { bool: false },
    { enum: "red" },
    { list: [] },
    { list: [{ u32: 1 }, { text: "a" }] },
    { table: [{ count: { u32: 2 }, name: { text: "Potion" } }, {}] },
    { object: { nested: { list: [{ bool: true }] } } },
  ])("keeps the value %j", (value) => {
    expect(readValue(value)).toStrictEqual(value);
  });

  it.each([
    "text",
    {},
    { i32: "1" },
    { text: 1 },
    { bool: "true" },
    { enum: 1 },
    { list: { u32: 1 } },
    { list: [{ u32: 1 }, 5] },
    { table: "rows" },
    { table: [{ count: { u32: 2 } }, 5] },
    { table: [{ count: { u32: 2 }, name: 5 }] },
    { object: [] },
    { object: { count: { u32: 2 }, name: 5 } },
  ])("drops a field whose value is malformed: %j", (value) => {
    expect(readField({ value })).toBeUndefined();
  });
});

describe("save editor results", () => {
  it.each([undefined, null, {}, { save_editor: "text" }, { save_editor: [] }])(
    "rejects details without a save editor result: %j",
    (details) => {
      expect(() => parseSaveEditorResult(details)).toThrow("Save editor result was missing details.save_editor");
    },
  );

  it("returns nothing for an empty result", () => {
    expect(parseEditor({})).toStrictEqual({});
  });

  it("passes the game list, recognition, and schema through", () => {
    const games = [{ id: "red" }];
    expect(
      parseEditor({
        games,
        generation_games: ["red", 1, "blue"],
        recognition: unsupported,
        schema: { version: 1 },
      }),
    ).toStrictEqual({
      games,
      generationGames: ["red", "blue"],
      recognition: unsupported,
      schema: { version: 1 },
    });
  });

  it("keeps the document's readable fields", () => {
    const { document } = parseEditor({ document: { fields: [field(), { id: "broken" }], game_id: "red" } });
    expect(document).toStrictEqual({ fields: [readField()], game_id: "red" });
  });

  it.each([null, { game_id: "red" }, { fields: "none" }])("leaves out a document without fields: %j", (document) => {
    expect(parseEditor({ document })).toStrictEqual({});
  });

  it("prefers the edited document and preview over the originals", () => {
    const edited = { document: { fields: [], game_id: "edited" }, preview: { changes: [1] } };
    const original = { document: { fields: [], game_id: "original" }, preview: { changes: [] } };
    expect(parseEditor({ ...original, result: edited })).toStrictEqual(edited);
    expect(parseEditor({ ...original, result: {} })).toStrictEqual(original);
  });

  it("names the wrapper and the layout an edit is written in", () => {
    expect(
      parseEditor({ container: { kind: "ps2_memory_card", name: "PS2 card", output_extension: "psu" } }),
    ).toStrictEqual({ containerKind: "ps2_memory_card", containerName: "PS2 card", outputExtension: "psu" });
    expect(parseEditor({ container: { kind: 1, name: 2, output_extension: 3 } })).toStrictEqual({});
  });
});

describe("save values as text", () => {
  it.each([
    [{ u32: 7 }, "7"],
    [{ i32: -7 }, "-7"],
    [{ bool: false }, "false"],
    [{ enum: "red" }, "red"],
    [{ text: "ASH" }, "ASH"],
    [{ list: [{ u32: 1 }] }, '[{"u32":1}]'],
    [{ table: [{ name: { text: "a" } }] }, '[{"name":{"text":"a"}}]'],
    [{ object: { name: { text: "a" } } }, '{"name":{"text":"a"}}'],
  ])("writes %j as %s", (value, text) => {
    expect(saveValueToText(value)).toBe(text);
  });

  it.each([
    ["boolean", "true", { bool: true }],
    ["boolean", "false", { bool: false }],
    ["bitfield_boolean", "true", { bool: true }],
    ["unsigned_integer", "7", { u32: 7 }],
    ["signed_integer", "-7", { i32: -7 }],
    ["enum", "red", { enum: "red" }],
    ["text", "7", { text: "7" }],
  ] as const)("reads a %s from %s", (kind, text, value) => {
    expect(saveValueFromText(kind, text)).toStrictEqual(value);
  });
});
