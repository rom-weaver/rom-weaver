import { describe, expect, it } from "vitest";

import {
  isChdCompressionFormat,
  normalizeChdCodecArgs,
  normalizeCodecEntries,
  normalizeCompressionLevelProfile,
} from "../../src/lib/runtime/compression-codec-args.ts";

describe("normalizeCodecEntries", () => {
  it("splits strings on commas and plus signs, trims, and drops blanks and duplicates", () => {
    expect(normalizeCodecEntries(" zstd, lzma+zlib ,,zstd")).toEqual(["zstd", "lzma", "zlib"]);
    expect(normalizeCodecEntries("")).toEqual([]);
  });

  it("flattens nested lists and rounds numbers down", () => {
    expect(normalizeCodecEntries(["zstd:5", ["lzma", null], 3.7, Number.NaN])).toEqual(["zstd:5", "lzma", "3"]);
  });

  it.each([null, undefined, true, 5n])("returns no entries for %s", (value) => {
    expect(normalizeCodecEntries(value)).toEqual([]);
  });

  it("does not read a function's properties as codecs", () => {
    expect(normalizeCodecEntries(Object.assign(() => undefined, { zstd: 5 }))).toEqual([]);
  });

  it("writes a codec map as codec:level entries", () => {
    expect(normalizeCodecEntries({ " cdzs ": 5.9, cdfl: " 3 ", cdlz: true, cdzl: " True " })).toEqual([
      "cdzs:5",
      "cdfl:3",
      "cdlz",
      "cdzl",
    ]);
  });

  it("leaves out codecs a map turns off or gives no usable level", () => {
    expect(
      normalizeCodecEntries({
        " ": 5,
        blank: " ",
        no: false,
        none: null,
        object: { level: 5 },
        off: "False",
        unbounded: Number.POSITIVE_INFINITY,
        zero: "0",
      }),
    ).toEqual([]);
  });
});

describe("normalizeCompressionLevelProfile", () => {
  it("trims and lowercases a known profile", () => {
    expect(normalizeCompressionLevelProfile(" Very-High ")).toBe("very-high");
  });

  it.each([undefined, null, "", " ", 5, "fastest"])("returns null for %o", (value) => {
    expect(normalizeCompressionLevelProfile(value)).toBeNull();
  });
});

describe("normalizeChdCodecArgs", () => {
  it.each([[["cdlz", "cdzl"]], [["cdlz:5", "cdzl:5", "cdfl"]]])(
    "keeps %j, which has no conflicting levels",
    (codecs) => {
      expect(normalizeChdCodecArgs(codecs)).toEqual({ codecs, stripped: false });
    },
  );

  it("drops every level when the levels conflict, keeping the codec order", () => {
    expect(normalizeChdCodecArgs(["cdzl:5", "cdlz:9", "cdfl", "cdzl:3"])).toEqual({
      codecs: ["cdzl", "cdlz", "cdfl"],
      stripped: true,
    });
  });

  it("skips blank entries and passes entries it cannot parse on once, trimmed", () => {
    expect(normalizeChdCodecArgs(["", " ", "cdzl:5", " bad codec ", "bad codec", "cdlz:9"])).toEqual({
      codecs: ["cdzl", "bad codec", "cdlz"],
      stripped: true,
    });
  });
});

describe("isChdCompressionFormat", () => {
  it.each(["chd", " CHD ", "chd-cd", "CHD-DVD"])("accepts %j", (format) => {
    expect(isChdCompressionFormat(format)).toBe(true);
  });

  it.each(["", "zip", "chdx", "my-chd-"])("rejects %j", (format) => {
    expect(isChdCompressionFormat(format)).toBe(false);
  });
});
