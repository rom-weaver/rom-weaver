import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyCompressionOutputFileName,
  CREATE_ARCHIVE_COMPRESSION_FORMATS,
  CREATE_ROM_SPECIFIC_COMPRESSION_FORMATS,
  getCompressionFormatRegistration,
  getCompressionOutputExtension,
  getRomSpecificCompressionFormatRegistration,
  getRomSpecificExtractedFileName,
  isArchiveCompressionFormat,
  isCompressionFormat,
  isRomSpecificCompressionFormat,
  normalizeRomSpecificExtractedFileName,
  ROM_SPECIFIC_COMPRESSION_FORMAT_REGISTRATIONS,
  ROM_SPECIFIC_COMPRESSION_FORMAT_REGISTRY,
  resolveAutomaticCompressionFormat,
} from "../../src/lib/compression/container-format-registry.ts";
import { XBOX_PLATFORM } from "../../src/lib/compression/disc-image-policy.ts";
import { ROM_WEAVER_CONTAINER_FORMATS } from "../../src/wasm/generated/rom-weaver-format-metadata.ts";

const GENERATED_METADATA = "../../src/wasm/generated/rom-weaver-format-metadata.ts";
const MAGIC = { chd: "MComprHD", rvz: "RVZ\x01", z3ds: "Z3DS" };

describe("compression formats", () => {
  it("splits the formats the engine creates into archives and ROM formats", () => {
    expect(CREATE_ARCHIVE_COMPRESSION_FORMATS).toEqual(["zip", "7z"]);
    expect([...CREATE_ROM_SPECIFIC_COMPRESSION_FORMATS].sort()).toEqual(["chd", "cso", "pbp", "rvz", "z3ds", "zso"]);
  });

  it.each([
    ["zip", true, false],
    ["7z", true, false],
    ["chd", false, true],
    ["cso", false, true],
  ])("knows %s", (format, archive, romSpecific) => {
    expect(isCompressionFormat(format)).toBe(true);
    expect(isArchiveCompressionFormat(format)).toBe(archive);
    expect(isRomSpecificCompressionFormat(format)).toBe(romSpecific);
    expect(getCompressionFormatRegistration(format)?.format).toBe(format);
    expect(getRomSpecificCompressionFormatRegistration(format)?.format).toBe(romSpecific ? format : undefined);
  });

  it.each(["rar", "toString", "", null, undefined, 7, ["zip"], ["chd"]])("does not know %j", (format) => {
    expect(isCompressionFormat(format)).toBe(false);
    expect(isArchiveCompressionFormat(format)).toBe(false);
    expect(isRomSpecificCompressionFormat(format)).toBe(false);
    expect(getCompressionFormatRegistration(format as string)).toBeUndefined();
    expect(getRomSpecificCompressionFormatRegistration(format as string)).toBeUndefined();
  });

  it("offers no compression as a format that keeps the source's extension", () => {
    expect(getCompressionFormatRegistration("none")).toMatchObject({ format: "none", label: "None" });
    expect(getCompressionOutputExtension("none", { inputFileName: "Game.SFC" })).toBe("sfc");
    expect(getCompressionOutputExtension("none")).toBe("");
  });

  it("takes labels and extensions from the engine", () => {
    expect(getCompressionFormatRegistration("rvz")?.label).toBe("RVZ");
    expect(getCompressionOutputExtension("rvz", { inputFileName: "game.iso" })).toBe("rvz");
    expect(getCompressionOutputExtension("z3ds", { inputFileName: "game.cia" })).toBe("zcia");
    expect(getCompressionOutputExtension("z3ds", { inputFileName: "game.bin" })).toBe("z3ds");
  });
});

describe("ROM format runtimes", () => {
  it.each(Object.entries(ROM_SPECIFIC_COMPRESSION_FORMAT_REGISTRY))(
    "runs %s through its own runtime and staging paths",
    (format, registration) => {
      const capitalized = `${format.charAt(0).toUpperCase()}${format.slice(1)}`;
      expect(registration).toMatchObject({
        create: `create${capitalized}`,
        fallbackFileName: `input.${format}`,
        pathPrefix: { create: `${format}-image` },
        scope: format,
      });
      expect(ROM_SPECIFIC_COMPRESSION_FORMAT_REGISTRATIONS).toContain(registration);
    },
  );

  it("stages the tracks of CD formats apart from the image", () => {
    expect(ROM_SPECIFIC_COMPRESSION_FORMAT_REGISTRY.chd.pathPrefix.sidecar).toBe("chd-track");
    expect(ROM_SPECIFIC_COMPRESSION_FORMAT_REGISTRY.pbp.pathPrefix.sidecar).toBe("pbp-track");
  });

  it("recognizes each format by its magic bytes and extensions", () => {
    for (const [format, { extensionRegex, magicBytes }] of Object.entries(ROM_SPECIFIC_COMPRESSION_FORMAT_REGISTRY)) {
      expect(String.fromCharCode(...magicBytes)).toBe(MAGIC[format as keyof typeof MAGIC] ?? "");
      // CSO and ZSO files are not extracted one format at a time.
      expect(extensionRegex.test(`game.${format}`)).toBe(format !== "cso" && format !== "zso");
    }
    expect(ROM_SPECIFIC_COMPRESSION_FORMAT_REGISTRY.rvz.extensionRegex.test("game.wia")).toBe(true);
    expect(ROM_SPECIFIC_COMPRESSION_FORMAT_REGISTRY.rvz.decompressionInputExtensions).toContain("gcz");
  });
});

describe("getRomSpecificExtractedFileName", () => {
  it.each([
    ["chd", {}, "iso"],
    ["chd", { metadata: { mode: "cd" } }, "bin"],
    ["cso", {}, "iso"],
    ["zso", {}, "iso"],
    ["pbp", {}, "bin"],
    ["rvz", {}, "iso"],
    ["z3ds", {}, "3ds"],
  ] as const)("names the %s contents of %j with .%s", (format, source, extension) => {
    expect(getRomSpecificExtractedFileName(format, { ...source, fileName: `My Game.${format}` })).toBe(
      `My Game.${extension}`,
    );
    expect(getRomSpecificExtractedFileName(format, source)).toBe(`input.${extension}`);
  });

  it("leaves a name without an extension alone", () => {
    expect(getRomSpecificExtractedFileName("rvz", { fileName: "My Game" })).toBe("My Game");
  });

  it("finds the 3DS file type by extension, then by magic", () => {
    const nameOf = (source: Record<string, unknown>) => getRomSpecificExtractedFileName("z3ds", source);
    expect(nameOf({ fileName: "game.zcia" })).toBe("game.cia");
    expect(nameOf({ fileName: "game.bin", getExtension: () => "ZCCI" })).toBe("game.cci");
    expect(nameOf({ fileName: "game.zcia", metadata: { underlyingMagic: "3DSX" } })).toBe("game.cia");
    expect(nameOf({ fileName: "game.z3ds", metadata: { underlyingMagic: "3DSX" } })).toBe("game.3dsx");
    expect(nameOf({ fileName: "game.z3ds", metadata: { underlyingMagic: "????" } })).toBe("game.3ds");
  });
});

describe("applyCompressionOutputFileName", () => {
  it.each([
    ["zip", "zip", "game.sfc.zip"],
    ["7z", ".7z", "game.sfc.7z"],
    ["chd", "chd", "game.chd"],
    ["z3ds", "zcia", "game.zcia"],
    ["none", "smc", "game.smc"],
    ["zip", "", "game.sfc"],
    ["chd", null, "game.sfc"],
  ] as const)("for %s and the extension %j gives %s", (format, extension, expected) => {
    expect(applyCompressionOutputFileName("game.sfc", format, extension)).toBe(expected);
  });

  it("rejects a format the engine has no output rules for", () => {
    for (const format of ["bogus", "rar"])
      expect(() => applyCompressionOutputFileName("game.sfc", format as never, "x")).toThrow(
        `Generated container output metadata is missing for ${format}`,
      );
  });
});

describe("generated container metadata", () => {
  afterEach(() => {
    vi.doUnmock(GENERATED_METADATA);
    vi.resetModules();
  });

  it("must describe each format under its own name", async () => {
    vi.resetModules();
    vi.doMock(GENERATED_METADATA, async (importOriginal) => ({
      ...(await importOriginal<object>()),
      ROM_WEAVER_CONTAINER_FORMATS: ROM_WEAVER_CONTAINER_FORMATS.map((entry) =>
        entry.name === "zip" ? { ...entry, defaultOutput: { ...entry.defaultOutput, format: "7z" } } : entry,
      ),
    }));
    await expect(import("../../src/lib/compression/container-format-registry.ts")).rejects.toThrow(
      "Generated container output metadata for zip points to 7z",
    );
  });
});

describe("resolveAutomaticCompressionFormat", () => {
  const resolve = (input: Parameters<typeof resolveAutomaticCompressionFormat>[0]) =>
    resolveAutomaticCompressionFormat({ fallback: "zip", ...input });

  it("uses the fallback, or 7z, when nothing suggests a format", () => {
    expect(resolveAutomaticCompressionFormat({})).toBe("7z");
    expect(resolve({ parentCompressions: [], parentKind: "", sourceFileName: "game.sfc" })).toBe("zip");
    expect(resolve({ parentCompressions: null, parentKind: "tar" })).toBe("zip");
  });

  it("keeps the format the source came in, the innermost first", () => {
    expect(resolve({ parentKind: "RVZ" })).toBe("rvz");
    expect(resolve({ parentCompressions: [{ kind: "7z" }, { kind: "chd" }] })).toBe("chd");
    expect(resolve({ parentCompressions: [{ kind: "rvz" }, { kind: "tar" }, {}], parentKind: "chd" })).toBe("rvz");
    expect(resolve({ parentCompressions: [{ kind: "tar" }], parentKind: "chd" })).toBe("chd");
  });

  it("picks the format by extension", () => {
    expect(resolve({ sourceFileName: "game.CUE" })).toBe("chd");
    expect(resolve({ sourceFileName: "game.cia" })).toBe("z3ds");
    expect(resolve({ fallback: "7z", sourceFileName: "game.zip" })).toBe("zip");
  });

  it("never stores an Xbox disc as CHD but keeps its other formats", () => {
    const xbox = { fallback: "7z", sourcePlatform: XBOX_PLATFORM } as const;
    expect(resolve({ ...xbox, parentKind: "chd" })).toBe("7z");
    expect(resolve({ ...xbox, parentKind: "zip" })).toBe("zip");
    expect(resolve({ ...xbox, sourceFileName: "game.cue" })).toBe("7z");
    expect(resolve({ ...xbox, sourceFileName: "game.zip" })).toBe("zip");
  });

  it("treats a .bin as a disc only with evidence and a size that fits", () => {
    const bin = { sourceFileName: "game.bin" };
    expect(resolve({ ...bin, hasDiscEvidence: true, sourceSize: 2352 * 10 })).toBe("chd");
    expect(resolve({ ...bin, hasDiscEvidence: true, sourceSize: 100 })).toBe("zip");
    expect(resolve({ ...bin, hasDiscEvidence: false, sourceSize: 2352 * 10 })).toBe("zip");
    expect(resolve({ ...bin, sourceSize: 2352 * 10 })).toBe("zip");
  });
});

describe("names a worker gave an extracted file", () => {
  it.each([
    ["game.zcci", undefined, "dump.cci"],
    ["game.zcia", undefined, "dump.cia"],
    ["game.z3ds", "NCSD", "dump.cci"],
    ["game.z3ds", undefined, "dump.3ds"],
  ])("takes the z3ds subtype of %s (%s) over the worker's extension", (fileName, underlyingMagic, expected) => {
    const source = { fileName, metadata: { underlyingMagic } };
    expect(normalizeRomSpecificExtractedFileName("z3ds", "  dump.bin ", source)).toBe(expected);
  });

  it.each(["", "   ", null, undefined])("names a z3ds file after its source when the worker gave %j", (fileName) => {
    expect(normalizeRomSpecificExtractedFileName("z3ds", fileName, { fileName: "game.zcia" })).toBe("game.cia");
  });

  it("keeps another format's worker name, trimmed", () => {
    expect(normalizeRomSpecificExtractedFileName("rvz", "  dump.bin ", { fileName: "game.rvz" })).toBe("dump.bin");
  });

  it.each(["", "   ", null, undefined])("names another format's file after its source for %j", (fileName) => {
    const source = { fileName: "game.rvz" };
    const expected = getRomSpecificExtractedFileName("rvz", source);
    expect(expected).toMatch(/^game\./);
    expect(normalizeRomSpecificExtractedFileName("rvz", fileName, source)).toBe(expected);
  });
});
