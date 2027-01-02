import type { ChecksumVariant } from "../../types/checksum.ts";
import type { ApplyN64ByteOrderMode } from "../../types/apply-workflow.ts";
import type { InputAsset } from "../input/input-assets.ts";

/** How the ROM's copier header should be handled for a patch apply. `strip` patches the
 * headerless bytes; whether the header returns on the output is the separate
 * output-header setting (auto keeps emulator-required headers, drops copier junk). */
type ApplyHeaderMode = "keep" | "strip";

/**
 * A checksum-proven header decision for one patch and target ROM.
 * When decided is false, mode is only a preflight fallback; apply still passes Auto to the engine.
 */
type ApplyHeaderResolution = {
  mode: ApplyHeaderMode;
  decided: boolean;
  /** Detected header size in bytes (from the remove-header variant's transform metadata). */
  strippedBytes?: number;
  /** The headerless bytes' crc32, for preflight comparison when mode is `strip`. */
  headerlessCrc32?: string;
  /** The remove-header variant's full checksum map, used as the trusted checksum cache
   * when the apply/validate runs against the stripped bytes. */
  headerlessChecksums?: Record<string, string>;
  /** Whether the engine's output-header `auto` will put this header back on the patched
   * output (emulator-required format headers) or drop it (junk copier headers). */
  retainOnOutput?: boolean;
  /** The ROM's conventional extension with the header present (e.g. ".smc"). */
  headeredExtension?: string;
  /** The ROM's conventional extension without the header (e.g. ".sfc"). */
  headerlessExtension?: string;
};

type HeaderRequirements = {
  sourceCrc32?: string;
  filenameCrc32?: string;
};

type ApplyN64Resolution = {
  mode: ApplyN64ByteOrderMode;
  decided: boolean;
  sourceOrder: Exclude<ApplyN64ByteOrderMode, "keep">;
  checksums?: Record<string, string>;
};

type N64SourceOrder = ApplyN64Resolution["sourceOrder"];

const isN64SourceOrder = (value: unknown): value is N64SourceOrder =>
  value === "big-endian" || value === "little-endian" || value === "byte-swapped";

/** One detail of a variant's transform. A transform that is not an object has none. */
const getTransformDetail = (
  variant: ChecksumVariant | undefined,
  transform: "n64ByteOrder" | "removeHeader",
  key: string,
): unknown => (variant?.transforms?.[transform] as Record<string, unknown> | null | undefined)?.[key];

const getN64TargetOrder = ({ applyCompatibility }: ChecksumVariant): string =>
  String(applyCompatibility?.n64ByteOrder || applyCompatibility?.n64_byte_order || "");

const getN64Match = (
  variants: ChecksumVariant[],
  requiredCrc32: string,
  sourceOrder: N64SourceOrder,
): ApplyN64Resolution => {
  const undecided: ApplyN64Resolution = { decided: false, mode: "keep", sourceOrder };
  const [match, ...others] = variants.filter(
    (variant) => toNormalizedCrc32(variant.checksums?.crc32) === requiredCrc32,
  );
  if (!match || others.length) return undecided;
  const mode = getN64TargetOrder(match);
  if (!isN64SourceOrder(mode)) return undecided;
  return { checksums: { ...match.checksums }, decided: true, mode, sourceOrder };
};

const toNormalizedCrc32 = (value: unknown): string | undefined => {
  if (Number.isFinite(value)) return ((value as number) >>> 0).toString(16).padStart(8, "0");
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase().replace(/^0x/, "");
  if (/^[0-9a-f]+$/i.test(normalized) && normalized.length <= 8)
    return Number.parseInt(normalized, 16).toString(16).padStart(8, "0");
  if (/^\d+$/.test(normalized)) return (Number.parseInt(normalized, 10) >>> 0).toString(16).padStart(8, "0");
  return undefined;
};

const findRemoveHeaderVariant = (variants: ChecksumVariant[] | undefined): ChecksumVariant | undefined =>
  variants?.find(
    (variant) => variant.applyCompatibility?.removeHeader === true || variant.applyCompatibility?.strip_header === true,
  );

const getVariantStrippedBytes = (variant: ChecksumVariant): number | undefined => {
  const bytes = getTransformDetail(variant, "removeHeader", "strippedBytes");
  return Number.isFinite(bytes) ? (bytes as number) : undefined;
};

const getVariantRetainOnOutput = (variant: ChecksumVariant): boolean | undefined => {
  const retain = getTransformDetail(variant, "removeHeader", "retainOnOutput");
  return typeof retain === "boolean" ? retain : undefined;
};

const getVariantExtension = (
  variant: ChecksumVariant,
  key: "headeredExtension" | "headerlessExtension",
): string | undefined => {
  const extension = getTransformDetail(variant, "removeHeader", key);
  return typeof extension === "string" && extension.startsWith(".") ? extension : undefined;
};

/**
 * Compare staged raw and headerless CRC32 values with the embedded requirement, then the filename fallback.
 * An undecided result MUST remain Auto during apply; the engine has additional evidence.
 */
const resolveApplyHeaderMode = (
  requirements: HeaderRequirements | undefined,
  target: Pick<InputAsset, "checksums" | "checksumVariants">,
): ApplyHeaderResolution | undefined => {
  const variant = findRemoveHeaderVariant(target.checksumVariants);
  if (!variant) return undefined;
  const strippedBytes = getVariantStrippedBytes(variant);
  const headerlessCrc32 = toNormalizedCrc32(variant.checksums?.crc32);
  const retainOnOutput = getVariantRetainOnOutput(variant);
  const headeredExtension = getVariantExtension(variant, "headeredExtension");
  const headerlessExtension = getVariantExtension(variant, "headerlessExtension");
  const base: Omit<ApplyHeaderResolution, "mode" | "decided"> = {
    ...(strippedBytes === undefined ? {} : { strippedBytes }),
    ...(headerlessCrc32 ? { headerlessCrc32 } : {}),
    ...(variant.checksums && Object.keys(variant.checksums).length
      ? { headerlessChecksums: { ...variant.checksums } }
      : {}),
    ...(retainOnOutput === undefined ? {} : { retainOnOutput }),
    ...(headeredExtension ? { headeredExtension } : {}),
    ...(headerlessExtension ? { headerlessExtension } : {}),
  };
  const requiredCrc32 = toNormalizedCrc32(requirements?.sourceCrc32) ?? toNormalizedCrc32(requirements?.filenameCrc32);
  const rawCrc32 = toNormalizedCrc32(target.checksums?.crc32);
  if (rawCrc32 && rawCrc32 === requiredCrc32) return { ...base, decided: true, mode: "keep" };
  if (headerlessCrc32 && headerlessCrc32 === requiredCrc32) return { ...base, decided: true, mode: "strip" };
  // There is no requirement, or it matches neither variant - the apply will likely fail
  // validation then, so stay on the untouched bytes and let the user override.
  return { ...base, decided: false, mode: "keep" };
};

const resolveApplyN64ByteOrder = (
  requirements: HeaderRequirements | undefined,
  target: Pick<InputAsset, "checksums" | "checksumVariants">,
): ApplyN64Resolution | undefined => {
  if (!target.checksumVariants) return undefined;
  const variants = target.checksumVariants.filter((variant) => getN64TargetOrder(variant).trim());
  const sourceOrder = getTransformDetail(variants[0], "n64ByteOrder", "sourceOrder");
  if (!isN64SourceOrder(sourceOrder)) return undefined;
  const requiredCrc32 = toNormalizedCrc32(requirements?.sourceCrc32) ?? toNormalizedCrc32(requirements?.filenameCrc32);
  const rawCrc32 = toNormalizedCrc32(target.checksums?.crc32);
  if (!(requiredCrc32 && rawCrc32) || rawCrc32 === requiredCrc32) {
    return {
      checksums: target.checksums ? { ...target.checksums } : undefined,
      decided: !!requiredCrc32 && rawCrc32 === requiredCrc32,
      mode: "keep",
      sourceOrder,
    };
  }
  return getN64Match(variants, requiredCrc32, sourceOrder);
};

export { resolveApplyHeaderMode, resolveApplyN64ByteOrder, toNormalizedCrc32 };
