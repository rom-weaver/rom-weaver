import type { ChecksumMap, ChecksumVariant, ExtractTiming, RomTypeTag } from "../../types/checksum.ts";
import type { CompressionProbeResult } from "../../types/workflow-runtime-types.ts";
import type { ExtractedFileEntry } from "../../wasm/generated/rom-weaver-rust-types.d.ts";
import type { RomWeaverRunJsonResult as BaseRomWeaverRunJsonResult, RomWeaverRunJsonEvent } from "../../wasm/index.ts";
import {
  getRomWeaverRunEventDetails,
  getRomWeaverRunEventEffectiveThreads,
  getRomWeaverRunEventElapsedMs,
  getRomWeaverRunEventLabel,
  getRomWeaverRunEventPercent,
  isRomWeaverLiveRunEvent,
  isRomWeaverTerminalRunEvent,
} from "../../workers/rom-weaver/rom-weaver-run-events.ts";
import { getRomWeaverFailureMessage, withRomWeaverFailure } from "../../workers/rom-weaver/runner-errors.ts";
import { getPathBaseName } from "../path-utils.ts";
import { markWasmFirstProgress } from "../perf/op-perf-marks.ts";
import type { WireRecord } from "./strict-wire-values.ts";

type RomWeaverRunJsonResult = BaseRomWeaverRunJsonResult<RomWeaverRunJsonEvent, RuntimeValue>;

type SimpleRuntimeProgress = {
  details?: RuntimeValue;
  elapsed_ms?: number | null;
  label?: string;
  message?: string;
  percent?: number | null;
  stage?: string;
};

/** The value when it is a finite number. `Number.isFinite` is false for every other type. */
const toFiniteNumber = (value: unknown): number | undefined => (Number.isFinite(value) ? (value as number) : undefined);

const clampPercent = (value: unknown): number | null => {
  const percent = toFiniteNumber(value);
  return percent === undefined ? null : Math.max(0, Math.min(100, percent));
};

const isLiveProgressEvent = (event: RomWeaverRunJsonEvent): boolean => {
  return isRomWeaverLiveRunEvent(event);
};

const getEvents = (result: RomWeaverRunJsonResult): RomWeaverRunJsonEvent[] =>
  Array.isArray(result.events) ? result.events : [];

const getLastEvent = (result: RomWeaverRunJsonResult): RomWeaverRunJsonEvent | null => getEvents(result).at(-1) || null;

const getTerminalEvent = (result: RomWeaverRunJsonResult): RomWeaverRunJsonEvent | null =>
  getEvents(result).findLast((event) => event && isRomWeaverTerminalRunEvent(event)) ?? getLastEvent(result);

const createRuntimeTiming = (value: unknown) => {
  const elapsedMs = toFiniteNumber(value);
  if (elapsedMs === undefined || elapsedMs < 0) return undefined;
  const normalizedMs = Math.round(elapsedMs);
  return {
    elapsedMs: normalizedMs,
    elapsedSeconds: normalizedMs / 1000,
  };
};

const getRunResultTiming = (result: RomWeaverRunJsonResult) => {
  const terminal = getTerminalEvent(result);
  return terminal ? createRuntimeTiming(getRomWeaverRunEventElapsedMs(terminal)) : undefined;
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : null;

/**
 * Handler warnings of a finished run (for example "IPS patch did not change output"). The
 * engine copies every warning it puts in the terminal label into `details.warnings`, so the
 * label is never parsed.
 */
const getRunResultWarnings = (result: RomWeaverRunJsonResult): string[] => {
  const terminal = getTerminalEvent(result);
  if (!terminal) return [];
  const details = asRecord(getRomWeaverRunEventDetails(terminal));
  const warnings = Array.isArray(details?.warnings)
    ? details.warnings.filter((entry): entry is string => typeof entry === "string")
    : [];
  const unique = new Set<string>();
  for (const warning of warnings) {
    const text = warning.trim();
    if (text) unique.add(text);
  }
  return [...unique];
};

const getEmittedFileDetails = (
  result: RomWeaverRunJsonResult,
): { fileName?: string; path?: string; sizeBytes?: number } | null => {
  const first = getEmittedFiles(result)[0];
  if (!first) return null;
  return {
    fileName: first.fileName,
    path: first.path,
    sizeBytes: first.sizeBytes,
  };
};

type RomWeaverEmittedFile = {
  checksums?: Record<string, string>;
  checksumVariants?: ChecksumVariant[];
  /** Disc image format (e.g. "CD" | "GD-ROM" | "DVD"); see Rust `emitted_files[].disc_format`. */
  discFormat?: string;
  /** Elapsed time (ms) of the extract step that produced this file; see Rust `extract_time_ms`. */
  extractTimeMs?: number;
  /** Decode/checksum/overlap split for this file; see Rust `emitted_files[].timing`. */
  extractTiming?: ExtractTiming;
  fileName: string;
  kind?: string;
  path: string;
  /** ROM platform label (e.g. "Sony PlayStation"); see Rust `emitted_files[].platform`. */
  platform?: string;
  sizeBytes?: number;
  /** Disc structure (see Rust `attach_disc_group_details`): the cue/gdi sheet text, the shared
   * disc group id, and a track's 1-based number - so the host groups + renders a disc without
   * parsing the sheet itself. */
  cueText?: string;
  gdiText?: string;
  discGroupId?: string;
  trackNumber?: number;
};

const normalizeExtractTiming = (value: unknown): ExtractTiming | undefined => {
  const record = asRecord(value);
  if (!record) return undefined;
  const timing: ExtractTiming = {
    checksumMs: toFiniteNumber(record.checksum_ms),
    decodeMs: toFiniteNumber(record.decode_ms),
    opfsWriteMs: toFiniteNumber(record.opfs_write_ms),
    overlapMs: toFiniteNumber(record.overlap_ms),
    threaded: typeof record.threaded === "boolean" ? record.threaded : undefined,
    totalMs: toFiniteNumber(record.total_ms),
    workers: toFiniteNumber(record.workers),
  };
  return Object.values(timing).some((entry) => entry !== undefined) ? timing : undefined;
};

const normalizeEmittedFileChecksums = (value: unknown): Record<string, string> | undefined => {
  const record = asRecord(value);
  if (!record) return undefined;
  const checksums: Record<string, string> = {};
  for (const [algorithm, checksum] of Object.entries(record)) {
    const key = algorithm.trim().toLowerCase();
    const normalized = typeof checksum === "string" ? checksum.trim().toLowerCase() : "";
    if (key && normalized) checksums[key] = normalized;
  }
  return Object.keys(checksums).length ? checksums : undefined;
};

const toHexChecksum = (checksum: unknown): string | undefined => {
  const text = typeof checksum === "number" || typeof checksum === "bigint" ? checksum.toString(16) : checksum;
  if (typeof text !== "string") return undefined;
  const normalized = text.trim().toLowerCase();
  return /^[0-9a-f]+$/.test(normalized) ? normalized : undefined;
};

const readChecksumMap = (value: unknown): ChecksumMap | undefined => {
  const record = asRecord(value);
  if (!record) return undefined;
  const checksums: ChecksumMap = {};
  for (const [algorithm, checksum] of Object.entries(record)) {
    const normalizedAlgorithm = algorithm.trim().toLowerCase();
    const normalizedChecksum = toHexChecksum(checksum);
    if (normalizedAlgorithm && normalizedChecksum) checksums[normalizedAlgorithm] = normalizedChecksum;
  }
  return Object.keys(checksums).length ? checksums : undefined;
};

const cloneRuntimeRecord = (value: unknown): Record<string, unknown> | undefined => {
  const record = asRecord(value);
  return record ? { ...record } : undefined;
};

const parseChecksumVariants = (details: unknown): ChecksumVariant[] | undefined => {
  const rows = asRecord(details)?.checksum_variants;
  if (!Array.isArray(rows)) return undefined;
  const variants: ChecksumVariant[] = [];
  for (const row of rows) {
    const record = asRecord(row);
    if (!record) continue;
    const checksums = readChecksumMap(record.checksums);
    const id = getOptionalTrimmedStringField(record, "id");
    if (!(id && checksums)) continue;
    variants.push({
      applyCompatibility: cloneRuntimeRecord(record.applyCompatibility),
      checksums,
      id,
      label: getOptionalTrimmedStringField(record, "label") ?? id,
      transforms: cloneRuntimeRecord(record.transforms),
    });
  }
  return variants.length ? variants : undefined;
};

const romTypeFromEmittedFile = (
  entry: { platform?: string; discFormat?: string; recommendedFormat?: string; chdCreateMode?: string } | undefined,
): RomTypeTag | undefined => {
  const platform = entry?.platform?.trim();
  const discFormat = entry?.discFormat?.trim();
  const recommendedFormat = entry?.recommendedFormat?.trim();
  const chdCreateMode = entry?.chdCreateMode?.trim();
  if (!(platform || discFormat || recommendedFormat || chdCreateMode)) return undefined;
  return {
    ...(platform ? { platform } : {}),
    ...(discFormat ? { discFormat } : {}),
    ...(recommendedFormat ? { recommendedFormat } : {}),
    ...(chdCreateMode ? { chdCreateMode } : {}),
  };
};

const getOptionalStringField = (record: Record<string, unknown>, key: string): string | undefined => {
  const value = record[key];
  return typeof value === "string" && value ? value : undefined;
};

const getOptionalTrimmedStringField = (record: Record<string, unknown>, key: string): string | undefined => {
  const value = record[key];
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
};

const parseEmittedFile = (value: unknown): RomWeaverEmittedFile | null => {
  const entry = asRecord(value);
  if (!entry) return null;
  const path = typeof entry.path === "string" ? entry.path : "";
  if (!path) return null;
  const fileName = getOptionalStringField(entry, "file_name") || getPathBaseName(path, "output.bin");
  return {
    checksums: normalizeEmittedFileChecksums(entry.checksums),
    checksumVariants: parseChecksumVariants(entry),
    cueText: getOptionalStringField(entry, "cue_text"),
    discFormat: getOptionalTrimmedStringField(entry, "disc_format"),
    discGroupId: getOptionalStringField(entry, "disc_group_id"),
    extractTimeMs: toFiniteNumber(entry.extract_time_ms),
    extractTiming: normalizeExtractTiming(entry.timing),
    fileName,
    gdiText: getOptionalStringField(entry, "gdi_text"),
    kind: getOptionalStringField(entry, "kind"),
    path,
    platform: getOptionalTrimmedStringField(entry, "platform"),
    sizeBytes: toFiniteNumber(entry.size_bytes),
    trackNumber: toFiniteNumber(entry.track_number),
  };
};

const getEmittedFiles = (result: RomWeaverRunJsonResult): RomWeaverEmittedFile[] => {
  const terminal = getTerminalEvent(result);
  const details = asRecord(terminal ? getRomWeaverRunEventDetails(terminal) : null);
  if (!Array.isArray(details?.emitted_files)) return [];
  return details.emitted_files.flatMap((value) => parseEmittedFile(value) ?? []);
};

const parseContainerEntry = (entry: unknown): CompressionProbeResult["entries"][number] | null => {
  if (typeof entry === "string") {
    const normalized = entry.trim();
    return normalized
      ? {
          fileName: normalized,
          filename: normalized,
          name: getPathBaseName(normalized, normalized),
        }
      : null;
  }
  const record = asRecord(entry);
  if (!record) return null;
  const typed = record as WireRecord<ExtractedFileEntry>;
  const fileName = String(typed.file_name || record.fileName || record.filename || record.name || "").trim();
  if (!fileName) return null;
  return {
    fileName,
    filename: fileName,
    name: getPathBaseName(fileName, fileName),
    size: toFiniteNumber(typed.size_bytes ?? record.size),
  };
};

const getContainerEntriesFromProbe = (result: RomWeaverRunJsonResult): CompressionProbeResult["entries"] => {
  const terminal = getTerminalEvent(result);
  const details = asRecord(terminal ? getRomWeaverRunEventDetails(terminal) : null);
  const container = asRecord(details?.container);
  const entryRecords = Array.isArray(container?.entry_records) ? container.entry_records : [];
  const entries = entryRecords.length ? entryRecords : Array.isArray(container?.entries) ? container.entries : [];
  return entries.flatMap((entry) => {
    const parsed = parseContainerEntry(entry);
    return parsed ? [parsed] : [];
  });
};

// The Rust ProgressEvent carries effective_threads as a sibling of `details`.
// Fold it into the details object so the presentation layer can surface the
// thread count in the bottom-left of the progress indicator (as the prototype
// did) without threading a dedicated field through every runtime call site.
const withEffectiveThreads = (details: RuntimeValue, event: RomWeaverRunJsonEvent): RuntimeValue => {
  const effectiveThreads = toFiniteNumber(getRomWeaverRunEventEffectiveThreads(event));
  if (effectiveThreads === undefined || effectiveThreads <= 0) return details ?? undefined;
  return { ...asRecord(details), effective_threads: effectiveThreads } as RuntimeValue;
};

const toSimpleProgress = (event: RomWeaverRunJsonEvent): SimpleRuntimeProgress | null => {
  if (!isLiveProgressEvent(event)) return null;
  // First live progress event from wasm closes the perceived-latency lead-in (romweaver:before-start).
  markWasmFirstProgress();
  const label = getRomWeaverRunEventLabel(event);
  const details = withEffectiveThreads(getRomWeaverRunEventDetails(event) as RuntimeValue, event);
  return {
    details,
    elapsed_ms: getRomWeaverRunEventElapsedMs(event),
    label: label ? label : undefined,
    message: undefined,
    percent: clampPercent(getRomWeaverRunEventPercent(event)),
    stage: typeof event.stage === "string" && event.stage ? event.stage : undefined,
  };
};

const ensureRomWeaverSuccess = (result: RomWeaverRunJsonResult, fallbackMessage: string) => {
  if (result.ok && result.exitCode === 0) return;
  throw withRomWeaverFailure(new Error(getRomWeaverFailureMessage(result, fallbackMessage)), result);
};

export type { RomWeaverRunJsonResult };
export {
  asRecord,
  ensureRomWeaverSuccess,
  getContainerEntriesFromProbe,
  getEmittedFileDetails,
  getEmittedFiles,
  getLastEvent,
  getRunResultTiming,
  getRunResultWarnings,
  getTerminalEvent,
  parseChecksumVariants,
  normalizeEmittedFileChecksums,
  romTypeFromEmittedFile,
  toSimpleProgress,
};
