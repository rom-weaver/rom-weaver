import type { LogLevel } from "../../types/logging.ts";
import type {
  RuntimeThreadBudgetInput,
  RuntimeWorkerIo,
  WorkflowRuntimeLog,
} from "../../types/workflow-runtime-adapter.ts";
import type { CompressionProbeResult, CompressionVerifyResult } from "../../types/workflow-runtime-types.ts";
import { fileNameArguments } from "../file-name-rule.ts";
import { createRomWeaverCommand } from "../../wasm/index.ts";
import { parseRvzBlockSize } from "../../platform/shared/compression-options.ts";
import type { CompressionLevelProfile } from "../../wasm/index.ts";
import { getRomWeaverFailureMessage, withRomWeaverFailure } from "../../workers/rom-weaver/runner-errors.ts";
import { getRomWeaverRunEventDetails } from "../../workers/rom-weaver/rom-weaver-run-events.ts";
import { omitUndefined } from "../omit-undefined.ts";
import { getPathBaseName } from "../path-utils.ts";
import {
  isChdCompressionFormat,
  normalizeChdCodecArgs,
  normalizeCodecEntries,
  normalizeCompressionLevelProfile,
} from "./compression-codec-args.ts";
import { toThreadBudget } from "./compression-thread-budget.ts";
import { emitRuntimeTrace, toRomWeaverOptions } from "./run-options.ts";
import { runWithRomWeaverOutputScope } from "./run-output-paths.ts";
import {
  asRecord,
  ensureRomWeaverSuccess,
  getContainerEntriesFromProbe,
  getEmittedFiles,
  getRunResultTiming,
  getRunResultWarnings,
  getTerminalEvent,
} from "./run-result-parsing.ts";
import { toStringValue } from "./strict-wire-values.ts";
import { runRomWeaverJson, relaySimpleProgress } from "./wasm-command-shared.ts";

// Build the `--filter rom|patch` payload field from the two legacy booleans.
// Returns an empty object when neither is set so it spreads to nothing.
const filterSpread = (romFilter?: boolean, patchFilter?: boolean): { filter?: ("rom" | "patch")[] } => {
  const filter: ("rom" | "patch")[] = [];
  if (romFilter) filter.push("rom");
  if (patchFilter) filter.push("patch");
  return filter.length > 0 ? { filter } : {};
};

const invokeRomWeaverCompressionCreateWorker = async (
  input: {
    codecs?: unknown;
    entryNames?: string[];
    format?: string | null;
    invalidateMountCacheBeforeRun?: boolean;
    inputPaths: string[];
    knownInputPaths?: string[];
    levelProfile?: string | null;
    logLevel?: LogLevel | string;
    outputFileName: string;
    rvzBlockSize?: string | number | null;
    signal?: AbortSignal;
    totalBytes?: number | null;
    virtualFiles?: RuntimeValue[];
    threads?: RuntimeThreadBudgetInput;
  },
  onProgress?: (progress: { label?: string; message?: string; percent?: number | null }) => void,
  onLog?: (log: WorkflowRuntimeLog) => void,
): Promise<Parameters<RuntimeWorkerIo["createWorkerOutput"]>[0]> => {
  const inputPaths = Array.isArray(input.inputPaths)
    ? input.inputPaths.map((pathValue) => String(pathValue || "").trim()).filter((pathValue) => !!pathValue)
    : [];
  if (!inputPaths.length) throw new Error("Compression create requires at least one input path");
  const entryNames = Array.isArray(input.entryNames)
    ? input.entryNames.map((entryName) => String(entryName || "").trim()).filter((entryName) => !!entryName)
    : [];
  if (entryNames.length && entryNames.length !== inputPaths.length) {
    throw new Error("Compression create entry names must align with input paths");
  }
  const rvzBlockSize = parseRvzBlockSize(input.rvzBlockSize);
  return runWithRomWeaverOutputScope(inputPaths[0] || "", input.outputFileName, inputPaths, async (outputPath) => {
    const format = String(input.format || "").trim();
    const normalizedFormat = format.toLowerCase();
    const configuredCodecs = normalizeCodecEntries(input.codecs);
    const normalizedChdCodecs = isChdCompressionFormat(normalizedFormat)
      ? normalizeChdCodecArgs(configuredCodecs)
      : { codecs: configuredCodecs, stripped: false };
    if (normalizedChdCodecs.stripped) {
      emitRuntimeTrace({ logLevel: input.logLevel, onLog }, "runJson compress normalized chd codec levels", {
        configuredCodecs,
        normalizedCodecs: normalizedChdCodecs.codecs,
      });
    }
    const codecs = normalizedChdCodecs.codecs;
    const levelProfile = normalizeCompressionLevelProfile(input.levelProfile);
    // Rust zip create_thread_capability applies the codec memory cap when planning threads.
    // Forward the requested budget so the engine owns that limit.
    const threadArg = toThreadBudget(input.threads);
    const command = createRomWeaverCommand("compress", {
      codec: codecs,
      ...(entryNames.length ? { entry_names: entryNames } : {}),
      format: format || undefined,
      input: inputPaths,
      level: (levelProfile || "max") as CompressionLevelProfile,
      output: outputPath,
      ...(rvzBlockSize === null ? {} : { rvz_block_size: rvzBlockSize }),
      ...(threadArg ? { threads: threadArg } : {}),
    });
    emitRuntimeTrace({ logLevel: input.logLevel, onLog }, "runJson compress dispatch", {
      command,
      format,
      inputCount: inputPaths.length,
      outputPath,
      threadArg,
    });

    const result = await runRomWeaverJson(
      command,
      toRomWeaverOptions({
        invalidateMountCacheBeforeRun: input.invalidateMountCacheBeforeRun,
        knownInputPaths: input.knownInputPaths,
        logLevel: input.logLevel,
        onEvent: relaySimpleProgress(onProgress),
        onLog,
        signal: input.signal,
        virtualFiles: input.virtualFiles,
      }),
    );
    ensureRomWeaverSuccess(result, "Compression create failed");

    const emitted = getEmittedFiles(result)[0];
    return {
      fileName: input.outputFileName,
      filePath: emitted?.path || outputPath,
      size: emitted?.sizeBytes,
      timing: getRunResultTiming(result),
    };
  });
};

type RomWeaverExtractWorkerInput = {
  /** Clean the output names. Leave unset where the caller finds files by their stored names. */
  cleanNames?: boolean;
  inputPath: string;
  interactiveSelectionEnabled?: boolean;
  knownInputPaths?: string[];
  logLevel?: LogLevel | string;
  noIgnore?: boolean;
  noNestedExtract?: boolean;
  outDirPath: string;
  select?: string[];
  signal?: AbortSignal;
  splitBin?: boolean;
  threads?: RuntimeThreadBudgetInput;
};
type RomWeaverExtractWorkerOutput = Parameters<RuntimeWorkerIo["createWorkerOutput"]>[0] & { filePath: string };

const createExtractCommand = (
  options: RomWeaverExtractWorkerInput,
  {
    select,
    threads,
    ...paths
  }: { input: string; output: string; select: string[]; threads: ReturnType<typeof toThreadBudget> },
) =>
  createRomWeaverCommand("extract", {
    ...paths,
    ...(select.length ? { select } : {}),
    ...(options.cleanNames ? { clean_names: true, ...fileNameArguments() } : {}),
    ...(options.noIgnore ? { no_ignore: true } : {}),
    ...(options.noNestedExtract ? { no_nested_extract: true } : {}),
    ...(typeof options.splitBin === "boolean" ? { split_bin: options.splitBin } : {}),
    ...(threads ? { threads } : {}),
  });

const runRomWeaverExtractWorker = async (
  input: RomWeaverExtractWorkerInput,
  onProgress?: (progress: { label?: string; message?: string; percent?: number | null }) => void,
  onLog?: (log: WorkflowRuntimeLog) => void,
): Promise<RomWeaverExtractWorkerOutput[]> => {
  const inputPath = String(input.inputPath || "").trim();
  if (!inputPath) throw new Error("Extract input path is required");
  const outDirPath = String(input.outDirPath || "").trim();
  if (!outDirPath) throw new Error("Extract output directory is required");
  const select = Array.isArray(input.select)
    ? input.select.map((entryName) => String(entryName || "").trim()).filter((entryName) => !!entryName)
    : [];
  const threadArg = toThreadBudget(input.threads);
  const command = createExtractCommand(input, { input: inputPath, output: outDirPath, select, threads: threadArg });
  emitRuntimeTrace({ logLevel: input.logLevel, onLog }, "runJson extract dispatch", {
    command,
    inputPath,
    outDirPath,
    select,
    threadArg,
  });
  const result = await runRomWeaverJson(
    command,
    toRomWeaverOptions({
      interactiveSelectionEnabled: input.interactiveSelectionEnabled,
      knownInputPaths: input.knownInputPaths,
      logLevel: input.logLevel,
      onEvent: relaySimpleProgress(onProgress),
      onLog,
      signal: input.signal,
    }),
  );
  ensureRomWeaverSuccess(result, "Extraction failed");
  const timing = getRunResultTiming(result);
  const warnings = getRunResultWarnings(result);
  return getEmittedFiles(result).map((emitted) => ({
    fileName: emitted.fileName || getPathBaseName(emitted.path, "output.bin"),
    filePath: emitted.path,
    size: emitted.sizeBytes,
    timing,
    warnings,
  }));
};

const invokeRomWeaverExtractWorker = async (
  input: RomWeaverExtractWorkerInput,
  onProgress?: (progress: { label?: string; message?: string; percent?: number | null }) => void,
  onLog?: (log: WorkflowRuntimeLog) => void,
): Promise<Parameters<RuntimeWorkerIo["createWorkerOutput"]>[0]> => {
  const select = Array.isArray(input.select)
    ? input.select.map((entryName) => String(entryName || "").trim()).filter((entryName) => !!entryName)
    : [];
  const emitted = (await runRomWeaverExtractWorker(input, onProgress, onLog))[0];
  if (!emitted?.filePath) throw new Error("Extraction returned no output file");
  return { ...emitted, fileName: emitted.fileName || select[0] || "output.bin" };
};

const invokeRomWeaverExtractAllWorker = async (
  input: RomWeaverExtractWorkerInput,
  onProgress?: (progress: { label?: string; message?: string; percent?: number | null }) => void,
  onLog?: (log: WorkflowRuntimeLog) => void,
): Promise<RomWeaverExtractWorkerOutput[]> => {
  const emitted = await runRomWeaverExtractWorker(input, onProgress, onLog);
  if (!emitted.length) throw new Error("Extraction returned no output files");
  return emitted;
};

// Enumerate a container's selectable entries without extracting, via the `probe` command's
// metadata-only (`no_extract`) path. Replaces the former `list` command - `probe` is a strict
// superset (it reports the same `details.container.entries`) and auto-detects the handler, so no
// per-format dispatch is needed.
const runRomWeaverProbeWorker = async (
  input: {
    logLevel?: LogLevel | string;
    romFilter?: boolean;
    patchFilter?: boolean;
    sourcePath: string;
    knownInputPaths?: string[];
    splitBin?: boolean;
    trimMembers?: boolean;
    discId?: boolean;
    signal?: AbortSignal;
  },
  onProgress?: (progress: { label?: string; message?: string; percent?: number | null }) => void,
  onLog?: (log: WorkflowRuntimeLog) => void,
): Promise<CompressionProbeResult> => {
  const sourcePath = String(input.sourcePath || "").trim();
  if (!sourcePath) throw new Error("Container probe source path is required");
  const command = createRomWeaverCommand("probe", {
    ...filterSpread(input.romFilter, input.patchFilter),
    no_extract: true,
    input: sourcePath,
    ...(typeof input.splitBin === "boolean" ? { split_bin: input.splitBin } : {}),
    ...(input.trimMembers ? { trim_members: true } : {}),
    ...(input.discId ? { disc_id: true } : {}),
  });
  emitRuntimeTrace({ logLevel: input.logLevel, onLog }, "runJson probe dispatch", {
    command,
    patchFilter: !!input.patchFilter,
    romFilter: !!input.romFilter,
    sourcePath,
  });
  const result = await runRomWeaverJson(
    command,
    toRomWeaverOptions({
      logLevel: input.logLevel,
      knownInputPaths: input.knownInputPaths,
      onEvent: relaySimpleProgress(onProgress),
      onLog,
      signal: input.signal,
    }),
  );
  ensureRomWeaverSuccess(result, "Container probe failed");
  const terminal = getTerminalEvent(result);
  const details = asRecord(terminal ? getRomWeaverRunEventDetails(terminal) : null);
  return {
    entries: getContainerEntriesFromProbe(result),
    ...readProbeMetadata(details),
  };
};

/** Run `verify` on a staged CHD. A damaged one throws with the engine's reason, naming `fileName`. */
const runRomWeaverChdVerifyWorker = async (
  input: {
    fileName: string;
    knownInputPaths?: string[];
    logLevel?: LogLevel | string;
    signal?: AbortSignal;
    sourcePath: string;
    threads?: RuntimeThreadBudgetInput;
  },
  onProgress?: (progress: { label?: string; message?: string; percent?: number | null }) => void,
  onLog?: (log: WorkflowRuntimeLog) => void,
): Promise<CompressionVerifyResult> => {
  const threads = toThreadBudget(input.threads);
  const command = createRomWeaverCommand("verify", {
    input: input.sourcePath,
    ...(threads === null ? {} : { threads }),
  });
  emitRuntimeTrace({ logLevel: input.logLevel, onLog }, "runJson verify dispatch", { command });
  const result = await runRomWeaverJson(
    command,
    toRomWeaverOptions({
      knownInputPaths: input.knownInputPaths,
      logLevel: input.logLevel,
      onEvent: relaySimpleProgress(onProgress),
      onLog,
      signal: input.signal,
    }),
  );
  if (!(result.ok && result.exitCode === 0)) {
    // The engine names the staged path. The user knows the file by its own name.
    const message = getRomWeaverFailureMessage(result, "CHD check failed").replaceAll(input.sourcePath, input.fileName);
    throw withRomWeaverFailure(new Error(message), result);
  }
  const terminal = getTerminalEvent(result);
  const details = asRecord(terminal ? getRomWeaverRunEventDetails(terminal) : null);
  return {
    sha1Verified: asRecord(details?.chd)?.sha1_verified === true,
    warnings: getRunResultWarnings(result),
  };
};

const readProbeMetadata = (details: Record<string, unknown> | null): Omit<CompressionProbeResult, "entries"> => {
  const container = asRecord(details?.container);
  const recommendedFormat = String(
    container?.recommended_compress_format ?? details?.recommended_compress_format ?? "",
  ).trim();
  return omitUndefined<Omit<CompressionProbeResult, "entries">>({
    trimMembers: getTrimMemberProbeDetails(details?.trim_members),
    chdCreateMode: toStringValue(details?.chd_create_mode),
    platform: toStringValue(details?.platform),
    discFormat: toStringValue(details?.disc_format),
    recommendedFormat: recommendedFormat || undefined,
    gameId: toStringValue(details?.game_id),
    discId: toStringValue(details?.disc_id),
    chd: getChdProbeDetails(details?.chd),
    pbp: getPbpProbeDetails(details?.pbp),
  });
};

const getTrimMemberProbeDetails = (value: unknown): CompressionProbeResult["trimMembers"] | undefined => {
  const record = asRecord(value);
  const discs = record?.gamecube_wii_discs;
  if (!Array.isArray(record?.extract) || typeof discs !== "number") return undefined;
  return { extract: record.extract.map(String), gamecubeWiiDiscs: discs };
};

const getPbpProbeDetails = (value: unknown): CompressionProbeResult["pbp"] | undefined => {
  const record = asRecord(value);
  const discCount = record?.disc_count;
  const storedBlockCount = record?.stored_block_count;
  if (typeof discCount !== "number" || !Number.isSafeInteger(discCount) || discCount < 1 || discCount > 5)
    return undefined;
  if (typeof storedBlockCount !== "number" || !Number.isSafeInteger(storedBlockCount) || storedBlockCount < 0)
    return undefined;
  const hasIndexEndOffsets = record?.has_index_end_offsets;
  if (typeof hasIndexEndOffsets !== "boolean") return undefined;
  return { discCount, storedBlockCount, hasIndexEndOffsets };
};

// The CHD header's own digests: `raw_sha1` covers the decoded payload, `sha1` the payload plus
// metadata. Hosts use them to identify a CHD without decompressing it.
const getChdProbeDetails = (value: unknown): CompressionProbeResult["chd"] | undefined => {
  const record = asRecord(value);
  if (!record) return undefined;
  const rawSha1 = typeof record.raw_sha1 === "string" ? record.raw_sha1.trim() : "";
  const sha1 = typeof record.sha1 === "string" ? record.sha1.trim() : "";
  if (!(rawSha1 || sha1)) return undefined;
  return { ...(rawSha1 ? { rawSha1 } : {}), ...(sha1 ? { sha1 } : {}) };
};

export {
  invokeRomWeaverCompressionCreateWorker,
  invokeRomWeaverExtractAllWorker,
  invokeRomWeaverExtractWorker,
  runRomWeaverChdVerifyWorker,
  runRomWeaverProbeWorker,
};
