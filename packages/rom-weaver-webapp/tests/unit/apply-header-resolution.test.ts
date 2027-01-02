import { describe, expect, it } from "vitest";
import {
  resolveApplyHeaderMode,
  resolveApplyN64ByteOrder,
  toNormalizedCrc32,
} from "../../src/lib/workflow/apply-header-resolution.ts";
import type { ChecksumVariant } from "../../src/types/checksum.ts";

/**
 * The header decision mirrors the checksum half of the CLI's `--patch-header auto`
 * rule: strip only when the patch's required input crc32 provably matches the ROM's
 * headerless (remove-header) variant; keep on raw matches or any doubt; no resolution
 * at all when the ROM has no strippable header (nothing to show in the drawer).
 *
 * `decided: false` is "the page cannot predict this", not "the engine will keep it" -
 * the engine's own record-layout fallback may still strip.
 */

const RAW_CRC = "11111111";
const HEADERLESS_CRC = "22222222";

const removeHeaderVariant = (overrides?: Partial<ChecksumVariant>): ChecksumVariant => ({
  applyCompatibility: { removeHeader: true, strip_header: true },
  checksums: { crc32: HEADERLESS_CRC },
  id: "remove-header",
  label: "Header removed",
  transforms: { removeHeader: { profile: "No-Intro_NES.xml", strippedBytes: 16 } },
  ...overrides,
});

const target = (variants?: ChecksumVariant[]) => ({
  checksums: { crc32: RAW_CRC },
  checksumVariants: variants,
});

describe("resolveApplyHeaderMode", () => {
  it("returns undefined when the ROM has no strippable-header variant", () => {
    expect(resolveApplyHeaderMode({ sourceCrc32: HEADERLESS_CRC }, target())).toBeUndefined();
    expect(
      resolveApplyHeaderMode({ sourceCrc32: HEADERLESS_CRC }, target([{ checksums: {}, id: "raw", label: "Raw" }])),
    ).toBeUndefined();
  });

  it("decides remove when the required crc32 matches the headerless variant", () => {
    const resolution = resolveApplyHeaderMode({ sourceCrc32: HEADERLESS_CRC }, target([removeHeaderVariant()]));
    expect(resolution).toEqual({
      decided: true,
      headerlessChecksums: { crc32: HEADERLESS_CRC },
      headerlessCrc32: HEADERLESS_CRC,
      mode: "strip",
      strippedBytes: 16,
    });
  });

  it("decides keep when the required crc32 matches the raw bytes", () => {
    const resolution = resolveApplyHeaderMode({ sourceCrc32: RAW_CRC }, target([removeHeaderVariant()]));
    expect(resolution?.decided).toBe(true);
    expect(resolution?.mode).toBe("keep");
  });

  it("is undecided (default keep) without any required checksum", () => {
    const resolution = resolveApplyHeaderMode(undefined, target([removeHeaderVariant()]));
    expect(resolution).toEqual({
      decided: false,
      headerlessChecksums: { crc32: HEADERLESS_CRC },
      headerlessCrc32: HEADERLESS_CRC,
      mode: "keep",
      strippedBytes: 16,
    });
  });

  it("is undecided (default keep) when the requirement matches neither variant", () => {
    const resolution = resolveApplyHeaderMode({ sourceCrc32: "deadbeef" }, target([removeHeaderVariant()]));
    expect(resolution?.decided).toBe(false);
    expect(resolution?.mode).toBe("keep");
  });

  it("falls back to the filename crc32 token when no checksum is embedded", () => {
    const resolution = resolveApplyHeaderMode({ filenameCrc32: HEADERLESS_CRC }, target([removeHeaderVariant()]));
    expect(resolution?.decided).toBe(true);
    expect(resolution?.mode).toBe("strip");
  });

  it("carries the engine's retain-on-output classification for copier-junk headers", () => {
    const variant = removeHeaderVariant({
      transforms: { removeHeader: { profile: "SNES_COPIER_HEADER", retainOnOutput: false, strippedBytes: 512 } },
    });
    const resolution = resolveApplyHeaderMode({ sourceCrc32: HEADERLESS_CRC }, target([variant]));
    expect(resolution?.mode).toBe("strip");
    expect(resolution?.retainOnOutput).toBe(false);
    expect(resolution?.strippedBytes).toBe(512);
  });

  it("carries the engine's headered/headerless extension pair", () => {
    const variant = removeHeaderVariant({
      transforms: {
        removeHeader: {
          headeredExtension: ".smc",
          headerlessExtension: ".sfc",
          profile: "SNES_COPIER_HEADER",
          retainOnOutput: false,
          strippedBytes: 512,
        },
      },
    });
    const resolution = resolveApplyHeaderMode({ sourceCrc32: HEADERLESS_CRC }, target([variant]));
    expect(resolution?.headeredExtension).toBe(".smc");
    expect(resolution?.headerlessExtension).toBe(".sfc");
  });

  it("normalizes crc32 spellings before comparing", () => {
    const resolution = resolveApplyHeaderMode(
      { sourceCrc32: `0X${HEADERLESS_CRC.toUpperCase()}` },
      target([removeHeaderVariant()]),
    );
    expect(resolution?.mode).toBe("strip");
  });
});

describe("resolveApplyN64ByteOrder", () => {
  const n64Target = {
    checksums: { crc32: "aaaaaaaa" },
    checksumVariants: [
      {
        applyCompatibility: { n64ByteOrder: "big-endian" },
        checksums: { crc32: "bbbbbbbb" },
        id: "n64-byte-order:big-endian",
        label: "N64 byte order: big-endian",
        transforms: { n64ByteOrder: { sourceOrder: "byte-swapped", targetOrder: "big-endian" } },
      },
      {
        applyCompatibility: { n64ByteOrder: "little-endian" },
        checksums: { crc32: "cccccccc" },
        id: "n64-byte-order:little-endian",
        label: "N64 byte order: little-endian",
        transforms: { n64ByteOrder: { sourceOrder: "byte-swapped", targetOrder: "little-endian" } },
      },
      {
        applyCompatibility: { n64ByteOrder: "byte-swapped" },
        checksums: { crc32: "aaaaaaaa" },
        id: "n64-byte-order:byte-swapped",
        label: "N64 byte order: byte-swapped",
        transforms: { n64ByteOrder: { sourceOrder: "byte-swapped", targetOrder: "byte-swapped" } },
      },
    ] satisfies ChecksumVariant[],
  };

  it("selects the checksum-matching byte order", () => {
    expect(resolveApplyN64ByteOrder({ sourceCrc32: "bbbbbbbb" }, n64Target)).toEqual({
      checksums: { crc32: "bbbbbbbb" },
      decided: true,
      mode: "big-endian",
      sourceOrder: "byte-swapped",
    });
  });

  it("keeps the current order when raw matches or evidence is absent", () => {
    expect(resolveApplyN64ByteOrder({ sourceCrc32: "aaaaaaaa" }, n64Target)?.mode).toBe("keep");
    expect(resolveApplyN64ByteOrder(undefined, n64Target)).toMatchObject({ decided: false, mode: "keep" });
  });

  it("returns undefined for non-N64 checksum variants", () => {
    expect(resolveApplyN64ByteOrder({ sourceCrc32: "bbbbbbbb" }, target([removeHeaderVariant()]))).toBeUndefined();
  });
});

describe("toNormalizedCrc32", () => {
  it.each([
    [0x1234, "00001234"],
    [-1, "ffffffff"],
    [" AB ", "000000ab"],
    ["0xAB", "000000ab"],
    ["12345678", "12345678"],
    // More than eight digits can only be a decimal number.
    ["123456789", "075bcd15"],
    ["000000001", "00000001"],
    ["4294967295", "ffffffff"],
  ])("reads %j as %s", (value, crc32) => {
    expect(toNormalizedCrc32(value)).toBe(crc32);
  });

  it.each([Number.NaN, undefined, null, "", "10x5", "zz12", "12zz", "abcdef123", "x123456789", "123456789x"])(
    "has no crc32 for %j",
    (value) => {
      expect(toNormalizedCrc32(value)).toBeUndefined();
    },
  );
});

describe("resolveApplyHeaderMode with partial data", () => {
  it.each([{ removeHeader: true }, { strip_header: true }])("accepts a variant marked %j", (applyCompatibility) => {
    const raw: ChecksumVariant = { checksums: {}, id: "raw", label: "Raw" };
    const resolution = resolveApplyHeaderMode(
      { sourceCrc32: HEADERLESS_CRC },
      target([raw, removeHeaderVariant({ applyCompatibility })]),
    );
    expect(resolution?.mode).toBe("strip");
  });

  it("ignores a variant that keeps the header", () => {
    const variant = removeHeaderVariant({ applyCompatibility: { removeHeader: false, strip_header: false } });
    expect(resolveApplyHeaderMode({ sourceCrc32: HEADERLESS_CRC }, target([variant]))).toBeUndefined();
  });

  it.each([
    undefined,
    { removeHeader: null },
    { removeHeader: "yes" },
    { removeHeader: {} },
    {
      removeHeader: { headeredExtension: "smc", headerlessExtension: 1, retainOnOutput: "yes", strippedBytes: "16" },
    },
    { removeHeader: { strippedBytes: Number.NaN } },
  ])("leaves out header details it cannot read from %j", (transforms) => {
    const variant = removeHeaderVariant({ transforms });
    expect(resolveApplyHeaderMode({ sourceCrc32: HEADERLESS_CRC }, target([variant]))).toStrictEqual({
      decided: true,
      headerlessChecksums: { crc32: HEADERLESS_CRC },
      headerlessCrc32: HEADERLESS_CRC,
      mode: "strip",
    });
  });

  it.each([undefined, {}])("stays undecided when the variant's checksums are %j", (checksums) => {
    const variant = removeHeaderVariant({ checksums: checksums as never, transforms: undefined });
    for (const requirements of [undefined, { sourceCrc32: HEADERLESS_CRC }]) {
      expect(resolveApplyHeaderMode(requirements, { checksumVariants: [variant] })).toStrictEqual({
        decided: false,
        mode: "keep",
      });
    }
  });
});

describe("resolveApplyN64ByteOrder with partial data", () => {
  const ORDERS = ["big-endian", "little-endian", "byte-swapped"] as const;
  const variant = (order: unknown, crc32: string, overrides: Partial<ChecksumVariant> = {}): ChecksumVariant => ({
    applyCompatibility: { n64ByteOrder: order },
    checksums: { crc32 },
    id: String(order),
    label: String(order),
    transforms: { n64ByteOrder: { sourceOrder: "byte-swapped" } },
    ...overrides,
  });
  const resolve = (
    checksumVariants: ChecksumVariant[] | undefined,
    sourceCrc32?: string,
    checksums: Record<string, string> | undefined = { crc32: "aaaaaaaa" },
  ) => resolveApplyN64ByteOrder({ sourceCrc32 }, { checksums, checksumVariants });
  const undecided = { decided: false, mode: "keep", sourceOrder: "byte-swapped" };

  it.each(ORDERS)("switches to %s when only its checksum matches", (order) => {
    expect(resolve([variant(order, "bbbbbbbb")], "bbbbbbbb")).toStrictEqual({
      checksums: { crc32: "bbbbbbbb" },
      decided: true,
      mode: order,
      sourceOrder: "byte-swapped",
    });
  });

  it("reads the order from the older field name", () => {
    const older = variant("", "bbbbbbbb", { applyCompatibility: { n64_byte_order: "little-endian" } });
    expect(resolve([older], "bbbbbbbb")?.mode).toBe("little-endian");
  });

  it.each(ORDERS)("reports the ROM's current order %s", (sourceOrder) => {
    const rom = variant("big-endian", "bbbbbbbb", { transforms: { n64ByteOrder: { sourceOrder } } });
    expect(resolve([rom])?.sourceOrder).toBe(sourceOrder);
  });

  it.each([undefined, { n64ByteOrder: null }, { n64ByteOrder: "x" }, { n64ByteOrder: { sourceOrder: "middle" } }])(
    "has no resolution when the current order is missing: %j",
    (transforms) => {
      expect(resolve([variant("big-endian", "bbbbbbbb", { transforms })], "bbbbbbbb")).toBeUndefined();
    },
  );

  it("has no resolution without variants", () => {
    expect(resolve(undefined, "bbbbbbbb")).toBeUndefined();
  });

  it("skips variants that name no byte order", () => {
    const unrelated = { checksums: {}, id: "raw", label: "Raw" };
    const blank = variant("  ", "cccccccc", { transforms: undefined });
    expect(resolve([unrelated, blank, variant("big-endian", "bbbbbbbb")], "bbbbbbbb")?.mode).toBe("big-endian");
  });

  it("decides to keep the order when the ROM's own checksum matches", () => {
    expect(resolve([variant("big-endian", "bbbbbbbb")], "aaaaaaaa")).toStrictEqual({
      ...undecided,
      checksums: { crc32: "aaaaaaaa" },
      decided: true,
    });
  });

  it("is undecided when no variant, several variants, or an unknown order matches", () => {
    const withoutChecksums = variant("big-endian", "", { checksums: undefined as never });
    expect(resolve([withoutChecksums, variant("big-endian", "bbbbbbbb")], "dddddddd")).toStrictEqual(undecided);
    expect(
      resolve([variant("big-endian", "bbbbbbbb"), variant("little-endian", "bbbbbbbb")], "bbbbbbbb"),
    ).toStrictEqual(undecided);
    expect(resolve([variant("middle", "bbbbbbbb")], "bbbbbbbb")).toStrictEqual(undecided);
  });

  it("is undecided without a required checksum or the ROM's own", () => {
    const withoutChecksums = variant("big-endian", "", { checksums: undefined as never });
    const kept = { ...undecided, checksums: { crc32: "aaaaaaaa" } };
    expect(resolve([withoutChecksums])).toStrictEqual(kept);
    const rom = { checksums: undefined, checksumVariants: [variant("big-endian", "bbbbbbbb")] };
    for (const requirements of [undefined, { sourceCrc32: "bbbbbbbb" }]) {
      expect(resolveApplyN64ByteOrder(requirements, rom)).toStrictEqual({ ...undecided, checksums: undefined });
    }
  });
});
