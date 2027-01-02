import { afterEach, describe, expect, it, vi } from "vitest";
import {
  COMPRESSION_DEFAULTS,
  COMPRESSION_PROFILE_LABELS,
  COMPRESSION_PROFILE_LEVELS,
  COMPRESSION_PROFILE_NAMES,
  getGeneratedCompressionCodecFieldCodecs,
  getGeneratedCompressionCodecFieldDefault,
  getGeneratedCompressionCodecFieldPresets,
  getGeneratedCompressionCodecLevelMax,
  getGeneratedCompressionCodecLevelMin,
  getGeneratedCompressionProfileLabel,
  getGeneratedCompressionProfileLevel,
  isGeneratedCompressionCodecFieldKey,
  normalizeGeneratedCompressionProfile,
} from "../../src/lib/compression/compression-metadata.ts";
import { ROM_WEAVER_COMPRESSION_METADATA } from "../../src/wasm/generated/rom-weaver-format-metadata.ts";

const GENERATED_METADATA = "../../src/wasm/generated/rom-weaver-format-metadata.ts";

describe("compression profiles", () => {
  it("lists the engine's profiles in order", () => {
    const { defaults, profiles } = ROM_WEAVER_COMPRESSION_METADATA;
    expect(COMPRESSION_DEFAULTS).toBe(defaults);
    expect(COMPRESSION_PROFILE_NAMES).toEqual(profiles.map(({ name }) => name));
    expect(COMPRESSION_PROFILE_LABELS).toEqual(profiles.map(({ label }) => label));
    for (const { label, name, standardLevel, zstdLevel } of profiles) {
      expect(getGeneratedCompressionProfileLabel(name)).toBe(label);
      expect(COMPRESSION_PROFILE_LEVELS.standard[name]).toBe(standardLevel);
      expect(COMPRESSION_PROFILE_LEVELS.zstd[name]).toBe(zstdLevel);
    }
  });

  it.each([
    [" HIGH ", undefined, "high"],
    [undefined, undefined, "max"],
    [undefined, " LOW ", "low"],
    ["bogus", " LOW ", "low"],
    ["bogus", "nope", "max"],
    ["bogus", null, "max"],
    [null, null, "max"],
  ])("reads the profile %j with the fallback %j as %s", (value, fallback, expected) => {
    expect(normalizeGeneratedCompressionProfile(value, fallback)).toBe(expected);
  });
});

describe("codec levels", () => {
  it.each([
    ["zstd", -7, 22],
    [" ZSTD:3 ", -7, 22],
    [" cdzl", 1, 9],
    ["lzma ", 0, 9],
    ["store", null, null],
    ["bogus", null, null],
    ["", null, null],
    [undefined, null, null],
    [null, null, null],
  ])("gives %j the range %j to %j", (codec, min, max) => {
    expect(getGeneratedCompressionCodecLevelMin(codec)).toBe(min);
    expect(getGeneratedCompressionCodecLevelMax(codec)).toBe(max);
  });

  it.each(["zstd", "cdzs", "zstd:3"])("uses the zstd scale for %s", (codec) => {
    expect(getGeneratedCompressionProfileLevel("max", codec)).toBe(22);
    expect(getGeneratedCompressionProfileLevel("min", codec)).toBe(-7);
  });

  it.each(["standard", "none", "lzma", "store", "bogus", "", null, undefined])(
    "uses the standard scale for %j",
    (codec) => {
      expect(getGeneratedCompressionProfileLevel("max", codec)).toBe(9);
      expect(getGeneratedCompressionProfileLevel("min", codec)).toBe(0);
    },
  );
});

describe("codec aliases", () => {
  afterEach(() => {
    vi.doUnmock(GENERATED_METADATA);
    vi.resetModules();
  });

  it("finds a codec by any name the engine gives it, whatever its case", async () => {
    vi.resetModules();
    vi.doMock(GENERATED_METADATA, () => ({
      ROM_WEAVER_COMPRESSION_METADATA: {
        ...ROM_WEAVER_COMPRESSION_METADATA,
        codecs: { Brotli: { aliases: ["BR"], level: { max: 11, min: 2 }, profileKind: "zstd" } },
      },
    }));
    const metadata = await import("../../src/lib/compression/compression-metadata.ts");
    for (const name of ["brotli", "br", "BR:4"]) {
      expect(metadata.getGeneratedCompressionCodecLevelMin(name)).toBe(2);
      expect(metadata.getGeneratedCompressionCodecLevelMax(name)).toBe(11);
      expect(metadata.getGeneratedCompressionProfileLevel("max", name)).toBe(22);
    }
  });
});

describe("codec fields", () => {
  it("offers a field's codecs, presets, and default", () => {
    expect(isGeneratedCompressionCodecFieldKey("chdCreateCdCodecs")).toBe(true);
    expect(getGeneratedCompressionCodecFieldCodecs("zipCodec")).toEqual(["deflate", "store", "zstd"]);
    expect(getGeneratedCompressionCodecFieldPresets("chdCreateCdCodecs")).toEqual([
      { codecs: "cdzs,cdzl,cdfl", kind: "zstd" },
      { codecs: "cdlz,cdzl,cdfl", kind: "lzma" },
    ]);
    expect(getGeneratedCompressionCodecFieldDefault("chdCreateCdCodecs")).toBe("cdlz,cdzl,cdfl");
    expect(getGeneratedCompressionCodecFieldDefault("rvzCodec")).toBe("zstd");
  });

  it("has nothing for an unknown field", () => {
    expect(isGeneratedCompressionCodecFieldKey("bogus")).toBe(false);
    expect(getGeneratedCompressionCodecFieldCodecs("bogus")).toEqual([]);
    expect(getGeneratedCompressionCodecFieldPresets("bogus")).toEqual([]);
    expect(getGeneratedCompressionCodecFieldDefault("bogus")).toBe("");
  });
});
