import { describe, expect, it } from "vitest";
import { readChecksumText } from "../../src/lib/identify/checksum-text.ts";

const MD5 = "5d41402abc4b2a76b9719d911017c592";
const SHA1 = "aaf4c61ddcc5e8a2dabede0f3b482cd9aea9434d";

describe("readChecksumText", () => {
  it.each([
    ["46df91ad", "46df91ad"],
    ["  46DF91AD ", "46df91ad"],
    ["0x46DF91AD", "46df91ad"],
    ["CRC32: 0x46DF91AD", "46df91ad"],
    ["crc-32 = 46df91ad", "46df91ad"],
    ["CRC 46df 91ad", "46df91ad"],
    [`MD5: ${MD5.toUpperCase()}`, MD5],
    [`MD5 hash: ${MD5}`, MD5],
    [MD5.replace(/(.{8})/gu, "$1 "), MD5],
    [`SHA-1 ${SHA1}`, SHA1],
    [`sha1:${SHA1}`, SHA1],
    [`MD5SUM: ${MD5}`, MD5],
    [`SHA1SUM: ${SHA1}`, SHA1],
    [`MD5Checksum: ${MD5}`, MD5],
  ])("reads the digest in %j", (text, digest) => {
    expect(readChecksumText(text)).toBe(digest);
  });

  it.each(["", "dead", "cafe", "Deca 2000", "Metroid Fusion", "SHA1 dead", "MD5", "SLUS-00594", "crc32abcdefgh"])(
    "leaves %j as a name",
    (text) => {
      expect(readChecksumText(text)).toBeUndefined();
    },
  );

  it("returns a digest of another length, so the search can say it is not one it takes", () => {
    expect(readChecksumText("46df91ad0")).toBe("46df91ad0");
    expect(readChecksumText(`SHA-256: ${"a1".repeat(32)}`)).toBe("a1".repeat(32));
  });
});
