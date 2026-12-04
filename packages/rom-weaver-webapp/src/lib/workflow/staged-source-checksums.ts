import type { ChecksumRomProbe, ChecksumVariant, RomTypeTag } from "../../types/checksum.ts";
import { hasIdentifiedRom, type ParsedIdentifyResolution } from "../../types/identify.ts";
import type { LogLevel } from "../../types/logging.ts";
import type { WorkflowKind, WorkflowProgress, WorkflowProgressRole } from "../../types/progress.ts";
import type { WorkflowRuntime } from "../../types/workflow-runtime-adapter.ts";
import type { PatchFileInstance } from "../../workers/protocol/patch-engine.ts";
import type { InputAsset, InputParentCompression } from "../input/input-assets.ts";
import { getDiscFormatLabel } from "../input/rom-specific-file-utils.ts";
import { romTypeFromEmittedFile } from "../runtime/run-result-parsing.ts";
import { createChecksumSource, DEFAULT_CHECKSUMS, isRecord } from "./controller-utils.ts";

type StandardWorkflowChecksums = Record<(typeof DEFAULT_CHECKSUMS)[number], string>;
type StandardChecksumParentCompression = InputParentCompression;
type IngestRunInput = Parameters<NonNullable<NonNullable<WorkflowRuntime["ingest"]>["run"]>>[0];
type StandardChecksumState = {
  decompressionTimeMs?: number;
  fileName?: string;
  id: string;
  order?: number;
  parentCompressions?: StandardChecksumParentCompression[];
  size?: number;
  sourceSize?: number;
  wasDecompressed?: boolean;
};
type StandardChecksumProgressEvent = {
  details?: Record<string, unknown>;
  id: string;
  label: string;
  percent?: number | null;
  role: WorkflowProgressRole;
  stage: WorkflowProgress["stage"];
  workflow: WorkflowKind;
};
type StandardChecksumOptions = {
  emitProgress: (event: StandardChecksumProgressEvent) => void;
  file: PatchFileInstance;
  /** Look the ROM up in the local identify data. Defaults to true, as `ingest` does. */
  identify?: boolean;
  logLevel?: LogLevel;
  onLog?: IngestRunInput["onLog"];
  progressId?: string;
  role: WorkflowProgressRole;
  runtime: WorkflowRuntime;
  state: StandardChecksumState;
  workflow: WorkflowKind;
};

const getPatchFilePrecomputedChecksums = (
  file: PatchFileInstance | undefined,
): StandardWorkflowChecksums | undefined => {
  const checksums = (file as (PatchFileInstance & { checksums?: unknown }) | undefined)?.checksums;
  if (!isRecord(checksums)) return undefined;
  const out = {} as StandardWorkflowChecksums;
  for (const algorithm of DEFAULT_CHECKSUMS) {
    const value = checksums[algorithm];
    if (typeof value !== "string" || !value.trim()) return undefined;
    out[algorithm] = value.trim().toLowerCase();
  }
  return out;
};

const getInputAssetChecksums = (asset: InputAsset | undefined): StandardWorkflowChecksums | undefined => {
  if (!asset) return undefined;
  return (asset.checksums as StandardWorkflowChecksums | undefined) || getPatchFilePrecomputedChecksums(asset.file);
};

const getAssetParentCompressions = (
  asset: InputAsset,
  fallback: StandardChecksumParentCompression[],
): StandardChecksumParentCompression[] =>
  (asset.preparation?.parentCompressions || fallback).map((entry) => ({
    ...entry,
  }));

const getAssetDecompressionTimeMs = (asset: InputAsset, fallback?: number) =>
  typeof asset.preparation?.decompressionTimeMs === "number" && Number.isFinite(asset.preparation.decompressionTimeMs)
    ? asset.preparation.decompressionTimeMs
    : fallback;

const getAssetSourceSize = (asset: InputAsset, fallback?: number) =>
  typeof asset.preparation?.sourceSize === "number" && Number.isFinite(asset.preparation.sourceSize)
    ? asset.preparation.sourceSize
    : fallback;

const cloneChecksumRomProbe = (romProbe: ChecksumRomProbe | undefined): ChecksumRomProbe | undefined =>
  romProbe
    ? {
        trim: {
          ...romProbe.trim,
        },
      }
    : undefined;

const cloneRomType = (romType: RomTypeTag | undefined): RomTypeTag | undefined =>
  romType ? { ...romType } : undefined;

const cloneIdentification = (
  identification: ParsedIdentifyResolution | undefined,
): ParsedIdentifyResolution | undefined =>
  identification
    ? {
        ...identification,
        matches: identification.matches.map((match) => ({ ...match })),
      }
    : undefined;

const cloneChecksumVariants = (variants: ChecksumVariant[] | undefined): ChecksumVariant[] | undefined =>
  variants?.map((variant) => ({
    ...variant,
    applyCompatibility: variant.applyCompatibility ? { ...variant.applyCompatibility } : undefined,
    checksums: { ...variant.checksums },
    transforms: variant.transforms ? { ...variant.transforms } : undefined,
  }));

const getPatchFilePrecomputedChecksumVariants = (
  file: PatchFileInstance | undefined,
): ChecksumVariant[] | undefined => {
  const variants = (file as (PatchFileInstance & { checksumVariants?: unknown }) | undefined)?.checksumVariants;
  return Array.isArray(variants) ? cloneChecksumVariants(variants as ChecksumVariant[]) : undefined;
};

const getPreparedFileRomType = (
  file: PatchFileInstance | undefined,
  romType: RomTypeTag | undefined,
): RomTypeTag | undefined => {
  const discFormat = file?.metadata?.format;
  return romTypeFromEmittedFile({
    ...romType,
    ...(getDiscFormatLabel(discFormat) ? { discFormat } : {}),
  });
};

const getPatchFilePrecomputedRomType = (file: PatchFileInstance | undefined): RomTypeTag | undefined => {
  const romType = (file as (PatchFileInstance & { romType?: unknown }) | undefined)?.romType;
  return getPreparedFileRomType(file, romType && typeof romType === "object" ? (romType as RomTypeTag) : undefined);
};

const getPatchFilePrecomputedIdentification = (
  file: PatchFileInstance | undefined,
): ParsedIdentifyResolution | undefined => {
  const identification = (file as (PatchFileInstance & { identification?: unknown }) | undefined)?.identification;
  return identification && typeof identification === "object"
    ? cloneIdentification(identification as ParsedIdentifyResolution)
    : undefined;
};

/** Pending re-identification a precomputed (ingest-bounded) file carries, see `markIdentifyUnavailable`. */
const getPatchFilePrecomputedIdentifyRetry = (file: PatchFileInstance | undefined): Promise<boolean> | undefined => {
  const retry = (file as (PatchFileInstance & { identifyRetry?: unknown }) | undefined)?.identifyRetry;
  return retry instanceof Promise ? (retry as Promise<boolean>) : undefined;
};

// Elapsed time of a precomputed checksum produced OUTSIDE an extract (a bare ROM checksummed in place
// via `ingest`). Absent for an archive leaf, whose checksum ran during extract (reported as 0 → the
// "from extract" timing label).
const getPatchFilePrecomputedChecksumMs = (file: PatchFileInstance | undefined): number | undefined => {
  const ms = (file as (PatchFileInstance & { _precomputedChecksumMs?: unknown }) | undefined)?._precomputedChecksumMs;
  return typeof ms === "number" && Number.isFinite(ms) && ms >= 0 ? ms : undefined;
};

/** Checksum progress state for one prepared asset of a staged source, falling back to the stage's own metrics. */
const getAssetChecksumState = (
  asset: InputAsset,
  stage: {
    parentCompressions: StandardChecksumParentCompression[];
    state: Pick<StandardChecksumState, "decompressionTimeMs" | "fileName" | "id" | "sourceSize" | "wasDecompressed">;
  },
  order: number,
): StandardChecksumState => ({
  decompressionTimeMs: getAssetDecompressionTimeMs(asset, stage.state.decompressionTimeMs),
  fileName: asset.fileName || stage.state.fileName || stage.state.id,
  id: stage.state.id,
  order,
  parentCompressions: getAssetParentCompressions(asset, stage.parentCompressions),
  size: asset.size,
  sourceSize: getAssetSourceSize(asset, stage.state.sourceSize),
  wasDecompressed: asset.preparation?.wasDecompressed ?? stage.state.wasDecompressed,
});

const createChecksumProgressDetails = (state: StandardChecksumState) => ({
  decompressionTimeMs: state.decompressionTimeMs,
  fileName: state.fileName,
  order: state.order,
  parentCompressions: state.parentCompressions?.map((entry) => ({ ...entry })),
  size: state.size,
  sourceId: state.id,
  sourceSize: state.sourceSize,
  wasDecompressed: state.wasDecompressed,
});

/**
 * The lookup database is separate from the ROM: when it could not be loaded the
 * checksums are still valid, so an unidentified ROM reports "unavailable" and the
 * workflow carries on. A ROM that already matched keeps its match.
 */
const stagedIdentification = (
  identification: ParsedIdentifyResolution | undefined,
  identifyUnavailable: string | undefined,
): ParsedIdentifyResolution | undefined => {
  if (!identifyUnavailable || hasIdentifiedRom(identification)) return cloneIdentification(identification);
  return { matches: [], status: "unavailable", unavailableReason: identifyUnavailable };
};

/**
 * Hash one prepared input asset with `algorithms` via `ingest`, which classifies the
 * (already-extracted) leaf as a bare ROM and hashes it in place with the shared variant engine.
 * Algorithms the run did not produce map to an empty string.
 */
const calculateInputChecksumsForFile = async ({
  algorithms,
  emitProgress,
  file,
  identify,
  logLevel,
  onLog,
  progressId,
  role,
  runtime,
  signal,
  state,
  workflow,
}: StandardChecksumOptions & {
  algorithms: readonly string[];
  signal?: AbortSignal;
}): Promise<{
  checksums: Record<string, string>;
  identification?: ParsedIdentifyResolution;
  identifyRetry?: Promise<boolean>;
  romType?: RomTypeTag;
  variants?: ChecksumVariant[];
}> => {
  if (!runtime.ingest?.run) return { checksums: {} };
  const details = createChecksumProgressDetails(state);
  const id = `${progressId || state.id}:checksum`;
  emitProgress({
    details,
    id,
    label: "Calculating checksums...",
    percent: null,
    role,
    stage: "checksum",
    workflow,
  });
  const { identifyRetry, identifyUnavailable, result } = await runtime.ingest.run({
    checksumAlgorithms: [...algorithms],
    fileName: state.fileName,
    ...(identify === undefined ? {} : { identify }),
    logLevel,
    onLog,
    onProgress: (progress) =>
      emitProgress({
        details,
        id,
        label: String(progress.label || progress.message || "Calculating checksums..."),
        percent: typeof progress.percent === "number" && Number.isFinite(progress.percent) ? progress.percent : null,
        role,
        stage: "checksum",
        workflow,
      }),
    ...(signal ? { signal } : {}),
    source: createChecksumSource(file, state.fileName),
  });
  const asset = result.isRom ? result.assets[0] : undefined;
  const assetChecksums = (asset?.checksums ?? {}) as Record<string, string | undefined>;
  const checksums: Record<string, string> = {};
  for (const algorithm of algorithms) {
    const value = assetChecksums[algorithm];
    checksums[algorithm] = typeof value === "string" ? value.trim().toLowerCase() : "";
  }
  const identification = stagedIdentification(asset?.identification, identifyUnavailable);
  return {
    checksums,
    identification,
    ...(identification?.status === "unavailable" && identifyRetry ? { identifyRetry } : {}),
    romType: getPreparedFileRomType(file, {
      discFormat: asset?.discFormat,
      platform: asset?.platform,
      recommendedFormat: asset?.recommendedFormat,
    }),
    variants: cloneChecksumVariants(asset?.checksumVariants),
  };
};

// Checksum the prepared input asset via `ingest`, not the standalone `checksum` command: ingest
// feeds the shared variant engine the full thread budget, so multi-variant ROMs (e.g. GBA raw +
// fix-header) are not under-threaded the way the per-command checksum cap used to do. `romProbe` is
// absent because ingest never produces it (the standalone path only ever emitted a
// `{ trim: { detected: false } }` placeholder for these inputs).
const calculateStandardInputChecksumsForFile = async (
  options: StandardChecksumOptions,
): Promise<{
  checksums: StandardWorkflowChecksums;
  identification?: ParsedIdentifyResolution;
  identifyRetry?: Promise<boolean>;
  romProbe?: ChecksumRomProbe;
  romType?: RomTypeTag;
  variants?: ChecksumVariant[];
}> => {
  const result = await calculateInputChecksumsForFile({ ...options, algorithms: DEFAULT_CHECKSUMS });
  return { ...result, checksums: result.checksums as StandardWorkflowChecksums, romProbe: undefined };
};

export type { StandardWorkflowChecksums };
export {
  calculateInputChecksumsForFile,
  calculateStandardInputChecksumsForFile,
  cloneChecksumRomProbe,
  cloneChecksumVariants,
  cloneIdentification,
  cloneRomType,
  getAssetChecksumState,
  getAssetDecompressionTimeMs,
  getAssetParentCompressions,
  getAssetSourceSize,
  getInputAssetChecksums,
  getPatchFilePrecomputedChecksumMs,
  getPatchFilePrecomputedChecksums,
  getPatchFilePrecomputedChecksumVariants,
  getPatchFilePrecomputedIdentification,
  getPatchFilePrecomputedIdentifyRetry,
  getPatchFilePrecomputedRomType,
};
