import type { InputAsset } from "../input/input-assets.ts";
import {
  type calculateStandardInputChecksumsForFile,
  getPatchFilePrecomputedChecksums,
  getPatchFilePrecomputedChecksumVariants,
  getPatchFilePrecomputedIdentification,
  getPatchFilePrecomputedIdentifyRetry,
  getPatchFilePrecomputedRomType,
} from "./staged-source-checksums.ts";

type CalculatedChecksums = Awaited<ReturnType<typeof calculateStandardInputChecksumsForFile>>;

/** Store the checksums that staging already computed; false when the file has none and must be hashed. */
const storePrecomputedChecksums = (
  asset: InputAsset,
  checksumTimeMs: number,
  onIdentifyRetry: (retry: Promise<boolean>) => void,
): boolean => {
  const precomputed = getPatchFilePrecomputedChecksums(asset.file);
  if (!precomputed) return false;
  asset.checksums = precomputed;
  asset.checksumVariants = getPatchFilePrecomputedChecksumVariants(asset.file);
  asset.identification = getPatchFilePrecomputedIdentification(asset.file);
  asset.romType = getPatchFilePrecomputedRomType(asset.file);
  asset.checksumTimeMs = checksumTimeMs;
  const precomputedRetry = getPatchFilePrecomputedIdentifyRetry(asset.file);
  if (precomputedRetry) onIdentifyRetry(precomputedRetry);
  return true;
};

/** Store a finished checksum run. The caller stores `romProbe`, which only some workflows keep. */
const storeCalculatedChecksums = (asset: InputAsset, result: CalculatedChecksums, startedAt: number): void => {
  asset.checksums = result.checksums;
  asset.checksumVariants = result.variants;
  asset.identification = result.identification;
  asset.romType = result.romType;
  asset.checksumTimeMs = Date.now() - startedAt;
};

export { storeCalculatedChecksums, storePrecomputedChecksums };
