import { describe, expect, it } from "vitest";
import { ROM_WEAVER_ARCHIVE_FORMATS } from "../../src/wasm/generated/rom-weaver-format-metadata.ts";
import { getArchiveMagicType, getArchiveType, isArchiveFile } from "../../src/workers/protocol/archive-shared-utils.ts";

// The archive tables are canonical in Rust (`rom-weaver-containers`) and reach
// TS via typegen. These assertions guard the Rust → typegen → TS pipeline so a
// dropped extension or magic signature can't silently change archive routing.
describe("archive-shared-utils extension routing", () => {
  it("resolves archive types from extensions", () => {
    expect(getArchiveType("game.zip")).toBe("zip");
    expect(getArchiveType("game.7z")).toBe("7z");
    expect(getArchiveType("game.rar")).toBe("rar");
    expect(getArchiveType("disc.tar.gz")).toBe("tar.gz");
  });

  it("resolves single-extension aliases", () => {
    expect(getArchiveType("game.tgz")).toBe("tar.gz");
    expect(getArchiveType("game.r00")).toBe("rar");
    expect(getArchiveType("pkg.xip")).toBe("xar");
  });

  it("treats the libarchive passthrough universe as archives", () => {
    for (const extension of ["squashfs", "dmg", "vmdk", "ext4", "qcow2", "wim"]) {
      expect(isArchiveFile(`image.${extension}`)).toBe(true);
    }
  });

  it("does not treat bare ROM dumps as archives", () => {
    expect(isArchiveFile("rom.sfc")).toBe(false);
    expect(getArchiveType("rom.bin")).toBeNull();
  });

  it("keeps the full supported-extension universe", () => {
    expect(ROM_WEAVER_ARCHIVE_FORMATS.supportedExtensions.length).toBeGreaterThanOrEqual(135);
  });
});

const ZIP_BYTES = Uint8Array.of(0x50, 0x4b, 0x03, 0x04);
const GZIP_BYTES = Uint8Array.of(0x1f, 0x8b, 0x08);

describe("archive-shared-utils source names", () => {
  it("resolves the long spellings of compressed tarballs", () => {
    expect(getArchiveType("disc.tar.brotli")).toBe("tar.br");
    expect(getArchiveType("disc.tar.lzip")).toBe("tar.lz");
    expect(getArchiveType("disc.tar.zstd")).toBe("tar.zst");
  });

  it.each([
    "DISC.TAR.GZ",
    { fileName: "DISC.TAR.GZ", name: "rom.bin" },
    { _file: { name: "rom.bin" }, name: "DISC.TAR.GZ" },
    { _file: { name: "DISC.TAR.GZ" } },
  ])("finds the name of %j, whatever its case", (source) => {
    expect(getArchiveType(source as never)).toBe("tar.gz");
  });

  it.each([
    null,
    undefined,
    5,
    {},
    { _file: null },
    { _file: {}, fileName: 5, name: 5 },
    Object.assign(() => undefined, { fileName: "game.zip" }),
  ])("has no type for %s, which has no name", (source) => {
    expect(getArchiveType(source as never)).toBeNull();
  });

  it("prefers the source's own extension", () => {
    expect(getArchiveType({ fileName: "game.bin", getExtension: () => "ZIP" } as never)).toBe("zip");
  });
});

describe("archive-shared-utils contents", () => {
  it("trusts the bytes over the name", () => {
    expect(getArchiveType({ _u8array: ZIP_BYTES, fileName: "game.7z" } as never)).toBe("zip");
    expect(getArchiveType(ZIP_BYTES as never)).toBe("zip");
  });

  it("falls back to the name when the bytes are not known", () => {
    expect(getArchiveType({ _u8array: Uint8Array.of(1, 2), fileName: "game.7z" } as never)).toBe("7z");
  });

  it("keeps the tarball type, which the outer bytes do not show", () => {
    expect(getArchiveType({ _u8array: GZIP_BYTES, fileName: "disc.tar.gz" } as never)).toBe("tar.gz");
  });

  const blobLike = { arrayBuffer: async () => new ArrayBuffer(0), size: 4 };

  it("does not read a blob to find its type", () => {
    expect(getArchiveType({ ...blobLike, _u8array: ZIP_BYTES, name: "game.7z" } as never)).toBe("7z");
    expect(getArchiveType({ _file: blobLike, _u8array: ZIP_BYTES, fileName: "game.7z" } as never)).toBe("7z");
  });

  it.each([
    null,
    "text",
    { size: 4 },
    { arrayBuffer: blobLike.arrayBuffer },
    Object.assign(() => undefined, { arrayBuffer: blobLike.arrayBuffer, size: 4 }),
  ])("reads the bytes when the attached file %s is not a blob", (_file) => {
    expect(getArchiveType({ _file, _u8array: ZIP_BYTES, fileName: "game.7z" } as never)).toBe("zip");
  });
});

describe("archive-shared-utils magic routing", () => {
  it("matches leading-byte signatures", () => {
    expect(getArchiveMagicType(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe("zip");
    expect(getArchiveMagicType(new Uint8Array([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]))).toBe("7z");
    expect(getArchiveMagicType(new Uint8Array([0x28, 0xb5, 0x2f, 0xfd]))).toBe("zst");
  });

  it("matches the tar ustar signature at offset 257", () => {
    const buffer = new Uint8Array(262);
    buffer.set([0x75, 0x73, 0x74, 0x61, 0x72], 257);
    expect(getArchiveMagicType(buffer)).toBe("tar");
  });

  it("does not match a signature the bytes end inside", () => {
    expect(getArchiveMagicType(ZIP_BYTES.subarray(0, 3))).toBeNull();
    expect(getArchiveMagicType(new Uint8Array(0))).toBeNull();
  });

  it("returns null for unknown leading bytes", () => {
    expect(getArchiveMagicType(new Uint8Array([0x00, 0x01, 0x02, 0x03]))).toBeNull();
  });
});
