import { describe, expect, it } from "vitest";

import {
  getCompressionProfileFromIndex,
  getCompressionProfileIndex,
  getCompressionProfileLabel,
  resolveCompressionLevels,
} from "../../src/lib/compression/compression-settings.ts";

const PROFILES = ["min", "low", "max"];

describe("resolveCompressionLevels", () => {
  it.each([undefined, null, {}])("uses the default codecs at the max profile for %o", (source) => {
    expect(resolveCompressionLevels(source)).toEqual({
      compressionProfile: "max",
      rvzCodec: "zstd",
      rvzCompressionLevel: 22,
      sevenZipCodec: "lzma2",
      sevenZipLevel: 9,
      z3dsCompressionLevel: 22,
      zipCodec: "deflate",
      zipLevel: 9,
    });
  });

  it("takes levels that are not set from the profile", () => {
    expect(resolveCompressionLevels({ compressionProfile: "low" })).toMatchObject({
      compressionProfile: "low",
      rvzCompressionLevel: 7,
      sevenZipLevel: 3,
      z3dsCompressionLevel: 7,
      zipLevel: 3,
    });
  });

  it("uses separate level settings with codecs that have no level", () => {
    expect(
      resolveCompressionLevels({
        rvzCodec: "zstd",
        rvzCompressionLevel: 4,
        sevenZipCodec: "lzma2",
        sevenZipLevel: "5",
        z3dsCompressionLevel: 6,
        zipCodec: "deflate",
        zipLevel: 7,
      }),
    ).toMatchObject({ rvzCompressionLevel: 4, sevenZipLevel: 5, z3dsCompressionLevel: 6, zipLevel: 7 });
  });

  it("lets a level in the codec override the separate level setting", () => {
    expect(
      resolveCompressionLevels({
        rvzCodec: "zstd:5",
        rvzCompressionLevel: 11,
        sevenZipCodec: "lzma2:3",
        sevenZipLevel: 7,
        zipCodec: "zstd:20",
        zipLevel: 1,
      }),
    ).toMatchObject({
      rvzCodec: "zstd",
      rvzCompressionLevel: 5,
      sevenZipCodec: "lzma2",
      sevenZipLevel: 3,
      zipCodec: "zstd",
      zipLevel: 20,
    });
  });

  it("accepts each codec's own lowest level and rejects the one below it", () => {
    expect(
      resolveCompressionLevels({
        rvzCompressionLevel: -7,
        sevenZipLevel: 0,
        z3dsCompressionLevel: -7,
        zipCodec: "zstd",
        zipLevel: -7,
      }),
    ).toMatchObject({ rvzCompressionLevel: -7, sevenZipLevel: 0, z3dsCompressionLevel: -7, zipLevel: -7 });
    for (const source of [
      { rvzCompressionLevel: -8 },
      { sevenZipLevel: -1 },
      { z3dsCompressionLevel: -8 },
      { zipLevel: -1 },
      { zipCodec: "zstd", zipLevel: -8 },
    ])
      expect(() => resolveCompressionLevels(source)).toThrow("Unsupported compression level: -");
  });

  it("rejects levels above a codec's range", () => {
    expect(() => resolveCompressionLevels({ rvzCompressionLevel: 23 })).toThrow("Unsupported compression level: 23");
    expect(() => resolveCompressionLevels({ sevenZipLevel: 10 })).toThrow("Unsupported compression level: 10");
    expect(() => resolveCompressionLevels({ z3dsCompressionLevel: 23 })).toThrow("Unsupported compression level: 23");
    expect(() => resolveCompressionLevels({ zipLevel: 10 })).toThrow("Unsupported compression level: 10");
  });

  it("rejects a level that is not written as a plain integer", () => {
    expect(() => resolveCompressionLevels({ sevenZipLevel: "05" })).toThrow("Unsupported compression level: 05");
    expect(() => resolveCompressionLevels({ sevenZipLevel: "fast" })).toThrow("Unsupported compression level: fast");
  });

  it("keeps the engine's own Z3DS level when asked for the default", () => {
    expect(resolveCompressionLevels({ compressionProfile: "low", z3dsCompressionLevel: "default" })).toMatchObject({
      z3dsCompressionLevel: "default",
    });
  });

  it("ignores the ZIP level for the store codec, which has no levels", () => {
    expect(resolveCompressionLevels({ compressionProfile: "low", zipCodec: "store", zipLevel: 4 })).toMatchObject({
      zipCodec: "store",
      zipLevel: 9,
    });
  });

  it.each([
    { message: "Unsupported RVZ compression: lzma2", source: { rvzCodec: "lzma2:5" } },
    { message: "Unsupported RVZ compression: not a codec", source: { rvzCodec: "not a codec" } },
    { message: "Unsupported 7z codec: zstd", source: { sevenZipCodec: "zstd:5" } },
    { message: "Unsupported ZIP codec: not a codec", source: { zipCodec: "not a codec" } },
  ])("throws $message", ({ message, source }) => {
    expect(() => resolveCompressionLevels(source)).toThrow(message);
  });
});

describe("compression profile slider", () => {
  it("maps a profile to its position and an unknown or missing one to the max profile's", () => {
    expect(getCompressionProfileIndex(PROFILES, "low")).toBe(1);
    expect(getCompressionProfileIndex(PROFILES, "unknown")).toBe(2);
    expect(getCompressionProfileIndex(PROFILES, null)).toBe(2);
  });

  it("falls back to the first position when the profile is not offered", () => {
    expect(getCompressionProfileIndex(["min", "low"], "max")).toBe(0);
  });

  it("maps a position back to its profile", () => {
    expect(getCompressionProfileFromIndex(PROFILES, "1", "max")).toBe("low");
    expect(getCompressionProfileFromIndex(PROFILES, 0, "max")).toBe("min");
  });

  it("uses the fallback profile, then max, for a position out of range", () => {
    expect(getCompressionProfileFromIndex(PROFILES, 9, "low")).toBe("low");
    expect(getCompressionProfileFromIndex(PROFILES, undefined, null)).toBe("max");
  });

  it("labels profiles", () => {
    expect(getCompressionProfileLabel("very-low")).toBe("Very Low");
    expect(getCompressionProfileLabel(undefined)).toBe("Max");
  });
});
