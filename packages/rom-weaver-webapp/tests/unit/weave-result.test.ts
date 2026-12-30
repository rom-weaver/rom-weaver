import { describe, expect, it } from "vitest";
import { parseWeaveCreateResult, parseWeaveParseResult } from "../../src/lib/runtime/weave-result.ts";

describe("parseWeaveParseResult", () => {
  it("uses strict record and scalar coercion for weave wire values", () => {
    const parsed = parseWeaveParseResult({
      weave: {
        weave: {
          output: { name: "  patched.sfc  " },
          patches: [{ id: "  patch-1  " }],
          rom: { name: "  original.sfc  " },
          version: 1n,
        },
        source_kind: "json",
        warnings: [],
      },
    });

    expect(parsed?.weave).toMatchObject({
      output: { name: "patched.sfc" },
      patches: [{ id: "patch-1" }],
      rom: { name: "original.sfc" },
      version: 1,
    });
  });

  it("retains fixed and producer-member target selectors", () => {
    const parsed = parseWeaveParseResult({
      weave: {
        weave: {
          patches: [
            { input: { member: "disc/track01.bin", rom: true }, target: { member: "disc/track01.bin", rom: true } },
            { target: { member: "generated/track01.bin", patch: "first" } },
          ],
          version: 2,
        },
        source_kind: "json",
        warnings: [],
      },
    });

    expect(parsed?.weave.patches).toEqual([
      { input: { member: "disc/track01.bin", rom: true }, target: { member: "disc/track01.bin", rom: true } },
      { target: { member: "generated/track01.bin", patch: "first" } },
    ]);
  });

  it("rejects arrays where a strict wire record is required", () => {
    expect(parseWeaveParseResult({ weave: { weave: [], source_kind: "json", warnings: [] } })).toBeUndefined();
    expect(
      parseWeaveParseResult({
        weave: {
          weave: { patches: [], rom: [], version: 1 },
          source_kind: "json",
          warnings: [],
        },
      })?.weave.rom,
    ).toBeUndefined();
  });
});

it("accepts an existing bundle event document", () => {
  expect(
    parseWeaveParseResult({ bundle: { bundle: { version: 1, patches: [] }, source_kind: "json", warnings: [] } }),
  ).toMatchObject({ weave: { version: 1, patches: [] } });
});

it("accepts an existing bundle_create event document", () => {
  expect(
    parseWeaveCreateResult({ bundle_create: { bundle: { patches: [], version: 1 }, bundle_path: "bundle.json" } }),
  ).toMatchObject({ weave: { version: 1 }, weavePath: "bundle.json" });
});

/** Parse a weave whose document and command result hold only what the test names. */
const parse = (document: Record<string, unknown>, result: Record<string, unknown> = {}) =>
  parseWeaveParseResult({ weave: { ...result, weave: { version: 1, ...document } } });
const parsePatch = (patch: Record<string, unknown>) => parse({ patches: [patch] })?.weave.patches[0];

describe("absent weave fields", () => {
  // `toStrictEqual` also refuses keys whose value is undefined: absent optionals MUST be dropped.
  it("parses a bare weave into defaults only", () => {
    expect(parse({})).toStrictEqual({
      patchSources: [],
      sourceKind: "json",
      warnings: [],
      weave: { patches: [], version: 1 },
    });
  });

  it("drops empty records", () => {
    expect(parse({ cheats: [], msu1: [], output: {}, patches: [{}], rom: {} })).toStrictEqual({
      patchSources: [],
      sourceKind: "json",
      warnings: [],
      weave: { patches: [{}], rom: {}, version: 1 },
    });
  });

  it("drops every optional that a create result does not have", () => {
    expect(parseWeaveCreateResult({ weave_create: { weave: { version: 1 }, weave_path: "weave.json" } })).toStrictEqual(
      { warnings: [], weave: { patches: [], version: 1 }, weavePath: "weave.json" },
    );
  });

  it("refuses a weave without a version", () => {
    expect(parse({ version: undefined })).toBeUndefined();
  });
});

describe("weave ROM, output, and checks", () => {
  it("keeps only the fields that are set", () => {
    expect(
      parse({ output: { checksRef: "out" }, rom: { checksRef: "in", member: "disc/game.bin" } })?.weave,
    ).toStrictEqual({
      output: { checksRef: "out" },
      patches: [],
      rom: { checksRef: "in", member: "disc/game.bin" },
      version: 1,
    });
    expect(parse({ output: { name: "Game.sfc" } })?.weave.output).toStrictEqual({ name: "Game.sfc" });
  });

  it("keeps a size or checksums alone and drops checksums that are not text", () => {
    expect(parse({ rom: { checks: { size: 8 } } })?.weave.rom).toStrictEqual({ checks: { size: 8 } });
    expect(parse({ rom: { checks: { checksums: { CRC32: "aa", MD5: 5 } } } })?.weave.rom).toStrictEqual({
      checks: { checksums: { crc32: "aa" } },
    });
    expect(parse({ rom: { checks: { checksums: { MD5: 5 } } } })?.weave.rom).toStrictEqual({});
  });

  it("puts the checks a shared reference resolved to on the ROM, the output, and each patch", () => {
    const parsed = parse(
      { output: { checksRef: "out" }, patches: [{ id: "a" }, { id: "b" }, { id: "c" }], rom: { checksRef: "in" } },
      {
        output_checks: { size: 2 },
        patch_sources: [{ input_checks: { size: 3 } }, { output_checks: { size: 4 } }],
        rom_checks: { size: 1 },
      },
    );
    expect(parsed?.weave).toStrictEqual({
      output: { checks: { size: 2 }, checksRef: "out" },
      patches: [{ id: "a", inputChecks: { size: 3 } }, { id: "b", outputChecks: { size: 4 } }, { id: "c" }],
      rom: { checks: { size: 1 }, checksRef: "in" },
      version: 1,
    });
  });

  it("adds no ROM or output for resolved checks alone", () => {
    expect(parse({}, { output_checks: { size: 2 }, rom_checks: { size: 1 } })?.weave).toStrictEqual({
      patches: [],
      version: 1,
    });
  });
});

describe("weave patch fields", () => {
  it.each(["keep", "strip", "auto"])("accepts header mode %s", (header) => {
    expect(parsePatch({ header })).toStrictEqual({ header });
  });

  it.each(["base", "previous"])("accepts basis %s", (basis) => {
    expect(parsePatch({ basis })).toStrictEqual({ basis });
    expect(parse({ patchBasis: basis })?.weave.patchBasis).toBe(basis);
  });

  it("accepts an automatic basis for the weave only", () => {
    expect(parse({ patchBasis: "auto" })?.weave.patchBasis).toBe("auto");
    expect(parsePatch({ basis: "auto" })).toStrictEqual({});
  });

  it("drops values it does not know", () => {
    expect(parsePatch({ basis: "other", header: "other", optional: "yes" })).toStrictEqual({});
    expect(parse({ patchBasis: "other" })?.weave).toStrictEqual({ patches: [], version: 1 });
  });

  it("reads an input or target with or without a member", () => {
    expect(parsePatch({ input: null, target: { rom: true } })).toStrictEqual({ target: { rom: true } });
    expect(parsePatch({ input: { patch: "first" } })).toStrictEqual({ input: { patch: "first" } });
    expect(parsePatch({ input: { member: "a.bin", patch: "first" } })).toStrictEqual({
      input: { member: "a.bin", patch: "first" },
    });
  });

  it.each([
    ["text", "rom"],
    ["an empty record", {}],
    ["both a ROM and a patch", { patch: "first", rom: true }],
    ["a patch and a refused ROM", { patch: "first", rom: false }],
    ["a refused ROM", { rom: false }],
  ])("refuses %s as a patch input", (_name, input) => {
    expect(() => parsePatch({ input })).toThrow("Weave patch input is invalid");
  });
});

describe("weave check states", () => {
  it("reads each shared state", () => {
    expect(parse({ checkStates: [{ checks: { size: 4 }, id: "base" }] })?.weave.checkStates).toStrictEqual([
      { checks: { size: 4 }, id: "base" },
    ]);
  });

  it.each([
    ["is text", "base"],
    ["has no ID", { checks: { size: 4 } }],
    ["has no checks", { id: "base" }],
  ])("refuses a state that %s", (_name, state) => {
    expect(() => parse({ checkStates: [state] })).toThrow("Weave check state is invalid");
  });
});

describe("weave sources", () => {
  it.each([
    ["compressed-json", "compressed-json"],
    ["archive", "archive"],
    ["json", "json"],
    ["other", "json"],
  ])("reads source kind %s as %s", (wire, expected) => {
    expect(parse({}, { source_kind: wire })?.sourceKind).toBe(expected);
  });

  it("skips patch sources that are not records or name no source", () => {
    const patch_sources = ["text", {}, { source: { path: "a.ips" } }];
    expect(parse({ patches: [{}, {}, {}] }, { patch_sources })?.patchSources).toStrictEqual([
      { source: { kind: "path", path: "a.ips" } },
    ]);
  });
});

describe("weave MSU-1 members", () => {
  const msu1 = ["game.msu", "game-1.pcm"];

  it("pairs each member with its source", () => {
    const parsed = parse({ msu1 }, { msu1_sources: [{ path: "game.msu" }, { extracted_path: "/work/game-1.pcm" }] });
    expect(parsed?.weave.msu1).toEqual(msu1);
    expect(parsed?.msu1Sources).toStrictEqual([
      { kind: "path", path: "game.msu" },
      { extractedPath: "/work/game-1.pcm", kind: "extracted" },
    ]);
  });

  it.each([5, ""])("refuses the member path %j", (path) => {
    expect(() => parse({ msu1: ["game.msu", path] })).toThrow("Invalid MSU-1 member path");
  });

  it.each([
    ["missing", undefined],
    ["fewer than the members", [{ path: "game.msu" }]],
    ["more than the members", [{ path: "a" }, { path: "b" }, { path: "c" }]],
  ])("refuses sources that are %s", (_name, msu1_sources) => {
    expect(() => parse({ msu1 }, { msu1_sources })).toThrow("Missing MSU-1 weave sources");
  });

  it.each([
    ["empty", {}],
    ["remote", { url: "https://example.com/game.msu" }],
  ])("refuses a source that is %s", (_name, source) => {
    expect(() => parse({ msu1 }, { msu1_sources: [{ path: "game.msu" }, source] })).toThrow(
      "Invalid MSU-1 weave source",
    );
  });
});
