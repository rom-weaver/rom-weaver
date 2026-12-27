import { getEngineError } from "../lib/errors.ts";
import { isDiscSheetName } from "../lib/disc/disc-model.ts";
import type { Localizer } from "../presentation/localization/index.ts";
import type { ProgressEvent, PublicOutput } from "../types/workflow-runtime-types.ts";

/** A progress line as a form shows it: its own label and the last known percent. */
type ExtractProgress = { label: string; percent: number | null };
/** The file one extract run opens, the files it reads beside it, and the dropped files it ignores. */
type ExtractSelection = { file: File; companions: File[]; skipped: string[] };

const isChd = (file: File): boolean => /\.chd$/i.test(file.name);
/** A CIA package is a ROM, not an archive. Convert turns it into a CCI, so Extract sends it there. */
const isCiaFile = (file: File): boolean => /\.cia$/i.test(file.name);
const isNfsPart = (file: File): boolean => /^hif_\d{6}\.nfs$/i.test(file.name);
const isNfsKey = (file: File): boolean => /^htk\.bin$/i.test(file.name);
// FAT32 split Wii Backup File System (WBFS) sets continue `game.wbfs` in `game.wbf1`, `game.wbf2`, ...; the reader finds them beside the first part.
const wbfsStem = (file: File): string | undefined => /^(.+)\.wbf(?:s|\d+)$/i.exec(file.name)?.[1]?.toLowerCase();
const isWbfsContinuation = (file: File, stem: string): boolean =>
  /\.wbf\d+$/i.test(file.name) && wbfsStem(file) === stem;

const findNfsHead = (files: File[], first: File): File | undefined =>
  isNfsPart(first) || isNfsKey(first) ? files.find((file) => /^hif_000000\.nfs$/i.test(file.name)) : undefined;

// A first part from a set without its .wbfs falls back to any .wbfs in the selection.
const findWbfsHead = (files: File[], first: File): File | undefined => {
  const firstStem = wbfsStem(first);
  if (!firstStem) return undefined;
  return (
    files.find((file) => file.name.toLowerCase() === `${firstStem}.wbfs`) ??
    files.find((file) => /\.wbfs$/i.test(file.name))
  );
};

const isDiscSheet = (file: File): boolean => isDiscSheetName(file.name);

const findCompanions = (files: File[], file: File): File[] => {
  // A sheet reads the track files beside it.
  if (isDiscSheet(file)) return files.filter((entry) => entry !== file && !isDiscSheet(entry));
  if (isNfsPart(file)) return files.filter((entry) => entry !== file && (isNfsPart(entry) || isNfsKey(entry)));
  const stem = /\.wbfs$/i.test(file.name) ? wbfsStem(file) : undefined;
  return stem ? files.filter((entry) => isWbfsContinuation(entry, stem)) : [];
};

/** Resolve a leading disc part to its container. Otherwise, open the first file. */
const selectExtractSource = (files: File[]): ExtractSelection | null => {
  const first = files[0];
  if (!first) return null;
  const file = files.find(isDiscSheet) || findNfsHead(files, first) || findWbfsHead(files, first) || first;
  const companions = findCompanions(files, file);
  const skipped = files.filter((extra) => extra !== file && !companions.includes(extra)).map((extra) => extra.name);
  return { companions, file, skipped };
};

// Extract opens one archive per run, so extra files are named instead of silently dropped.
const skippedNotice = (localizer: Localizer, used: File, skipped: string[]): string =>
  localizer.messageCount("ui.extract.skipped", skipped.length, { skipped: skipped.join(", "), used: used.name });

const wbfsSizeMessage = (localizer: Localizer, file: File, actual: number, expected: number): string =>
  localizer.message(actual < expected ? "ui.extract.wbfsShort" : "ui.extract.wbfsLong", { name: file.name });

// The runtime names the file by its internal storage path. Map the engine's coded failures to a message
// that names the user's file. A Wii Backup File System (WBFS) size mismatch carries the sizes of the last (split-aware) attempt.
const extractErrorMessage = (localizer: Localizer, cause: unknown, file?: File): string => {
  const message = cause instanceof Error ? cause.message : String(cause);
  if (!file) return message;
  const engine = getEngineError(cause);
  if (engine?.code === "extract.no_container") return localizer.message("ui.extract.noContainer", { name: file.name });
  if (engine?.code === "cia.encrypted") return localizer.message("ui.extract.ciaEncrypted", { name: file.name });
  if (engine?.code === "cia.unsupported_title")
    return localizer.message("ui.extract.ciaUnsupportedTitle", { name: file.name });
  const { actual, expected } = engine?.fields ?? {};
  if (engine?.code === "wbfs.size_mismatch" && typeof actual === "number" && typeof expected === "number")
    return wbfsSizeMessage(localizer, file, actual, expected);
  return message;
};

// Runtime labels are log text. The form shows its own label and takes only the percent. An event with no
// percent reuses the last one for that label. The bar then stays determinate.
const nextProgress = (previous: ExtractProgress | null, label: string, percent?: number | null): ExtractProgress => {
  if (typeof percent === "number") return { label, percent };
  return { label, percent: previous?.label === label ? previous.percent : null };
};

const percentText = (percent: number | null): string => (percent === null ? "" : `${Math.round(percent)}%`);

const isNestedExtract = (event: ProgressEvent): boolean =>
  typeof event.details === "object" &&
  event.details !== null &&
  "runtimeStage" in event.details &&
  event.details.runtimeStage === "nested-extract";

const outputPath = (output: PublicOutput): string => output.relativePath || output.fileName;
// A CHD of a CD extracts to a CUE sheet and BIN tracks. Those work only when downloaded together.
const isCdSheetWithTracks = (source: File, outputs: PublicOutput[]): boolean =>
  isChd(source) &&
  outputs.some((output) => /\.cue$/i.test(output.fileName)) &&
  outputs.some((output) => /\.bin$/i.test(output.fileName));
const zipName = (file: File): string => `${file.name.replace(/\.[^.]+$/, "") || "extracted"}.zip`;

export type { ExtractProgress, ExtractSelection };
export {
  extractErrorMessage,
  isCdSheetWithTracks,
  isCiaFile,
  isDiscSheet,
  isNestedExtract,
  nextProgress,
  outputPath,
  percentText,
  selectExtractSource,
  skippedNotice,
  zipName,
};
