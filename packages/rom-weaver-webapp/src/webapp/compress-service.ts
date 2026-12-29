import { hasEngineErrorCode } from "../lib/errors.ts";
import OutputCompressionManager from "../lib/compression/output-compression-manager.ts";
import {
  isArchiveCompressionFormat,
  isRomSpecificCompressionFormat,
  resolveAutomaticCompressionFormat,
  type RomSpecificCompressionFormat,
} from "../lib/compression/container-format-registry.ts";
import { toPublicOutput } from "../lib/apply/patch-apply-service.ts";
import { createBlobBackedPatchFile, getPatchFileCleanup } from "../lib/input/binary-service.ts";
import { parseCueFileReferences, parseGdiFileReferences } from "../lib/input/archive.ts";
import { rewriteSheetReferences } from "../lib/disc/sheet-references.ts";
import type { InputAsset } from "../lib/input/input-assets.ts";
import { buildSessionOutputFiles, createSingleFileRomSpecificOutput } from "../lib/output/output-build-service.ts";
import { createArchiveOutput } from "../lib/output/archive-output-service.ts";
import { getBaseFileName, getFileNameWithoutExtension } from "../lib/input/path-utils.ts";
import { sanitizeTypedOutputName } from "../lib/path-utils.ts";
import { isAmbiguousDiscImageExtension, isLikelyDiscImageSize } from "../lib/compression/disc-image-policy.ts";
import { createVisibleCollisionFileName, normalizeVirtualFileName } from "../storage/shared/file-name-normalization.ts";
import { hasMode2RawFirstSector, isPbpCueText, PBP_SECTOR_BYTES } from "../lib/compression/pbp-input.ts";
import { ROM_SPECIFIC_DECOMPRESSION_INPUT_EXTENSIONS } from "../lib/compression/rom-specific-format-support.ts";
import { createLogger } from "../lib/logging.ts";
import { isArchiveFileName } from "../public/react/file-classification.ts";
import type { Localizer } from "../presentation/localization/index.ts";
import type { WorkflowRuntime } from "../types/workflow-runtime-adapter.ts";
import type {
  ApplyWorkflowOptions,
  CompressionProbeResult,
  CompressionWorkflowOptions,
  PublicOutput,
} from "../types/workflow-runtime-types.ts";

type ConcreteCompressFormat = "zip" | "7z" | RomSpecificCompressionFormat;

type CompressSource = {
  fileName: string;
  size: number;
  metadata?: Record<string, unknown>;
};

/** One entry listed in an archive, by its path inside the archive. */
type ListedCompressEntry = { path: string; size?: number };
/** One file extracted from an opened archive. `output` owns the stored copy that `file` reads. */
type OpenedCompressEntry = { file: File; output: PublicOutput; path: string };
/** An archive's entries; `extracted` is set only when listing fell back to extracting everything. */
type CompressArchiveListing = { entries: ListedCompressEntry[]; extracted?: OpenedCompressEntry[] };

type CompressDiscGroup = {
  sheet: File;
  sheetKind: "cue" | "gdi";
  tracks: File[];
  problem?: string;
  pbpEligible: boolean;
  sheetText: string;
};

type ValidatedCompressInput = {
  discs: CompressDiscGroup[];
  files: File[];
  sheetProblem?: string;
  pbpEligible: boolean;
  pbpBin?: boolean;
  source: CompressSource;
  /** Engine probe of a single loose `.bin`/`.iso`, when a runtime was available. */
  probe?: CompressionProbeResult;
};

type LoadCompressRuntime = () => Promise<WorkflowRuntime>;

const logger = createLogger("compress-service");
const ARCHIVE_FORMATS = ["zip", "7z"] as const;
const ROM_SPECIFIC_FORMATS = ["chd", "pbp", "rvz", "z3ds"] as const;
const getExtension = (fileName: string) => fileName.match(/\.([^./\\]+)$/)?.[1]?.toLowerCase() || "";

/** A container that holds one kind of content, with the engine code and wording for refusing anything else. */
const CONTENT_ONLY_CONTAINERS = {
  pbp: { engineCode: "disc.not_ps1", holds: "PlayStation 1 disc images" },
  rvz: { engineCode: "disc.not_gamecube_wii", holds: "GameCube and Wii disc images" },
  z3ds: { engineCode: "container.not_3ds", holds: "Nintendo 3DS files" },
} as const;
type ContentOnlyContainer = keyof typeof CONTENT_ONLY_CONTAINERS;

const isContentOnlyContainer = (format: string): format is ContentOnlyContainer =>
  Object.hasOwn(CONTENT_ONLY_CONTAINERS, format);

/** A content-only container was requested for a file the engine does not recognise as the content it holds. */
class ContainerInputRejectedError extends Error {
  readonly fileName: string;
  readonly format: ContentOnlyContainer;
  constructor(format: ContentOnlyContainer, fileName: string, options?: ErrorOptions) {
    super(
      `${format.toUpperCase()} can only store ${CONTENT_ONLY_CONTAINERS[format].holds}, and ${fileName} is not one.`,
      options,
    );
    this.name = "ContainerInputRejectedError";
    this.fileName = fileName;
    this.format = format;
  }
}

// The localized wording for an input the chosen container cannot hold.
const CONTAINER_REJECTION_MESSAGES = {
  pbp: "ui.compress.pbpNeedsDisc",
  rvz: "ui.compress.rvzNeedsDisc",
  z3ds: "ui.compress.z3dsNeeds3ds",
} as const;

/** The message a form shows when a compress run fails. It names the file a content-only container refused. */
const compressErrorMessage = (localizer: Localizer, cause: unknown): string => {
  if (cause instanceof ContainerInputRejectedError)
    return localizer.message(CONTAINER_REJECTION_MESSAGES[cause.format], { name: cause.fileName });
  return cause instanceof Error ? cause.message : String(cause);
};

let browserRuntimeLoad: Promise<WorkflowRuntime> | undefined;
/** Share one browser runtime across forms. Failed loads can retry. */
const loadBrowserRuntime = (): Promise<WorkflowRuntime> => {
  browserRuntimeLoad ??= import("../platform/browser/workflow-runtime.ts").then(
    (module) => module.browserRuntime,
    (cause: unknown) => {
      browserRuntimeLoad = undefined;
      throw cause;
    },
  );
  return browserRuntimeLoad;
};

const assertFiles = (files: File[]) => {
  if (files.length === 0) throw new Error("Select at least one file to compress");
  const names = new Set<string>();
  for (const file of files) {
    if (!file.name) throw new Error("Every compression input must have a file name");
    if (names.has(file.name)) throw new Error(`Duplicate archive entry path: ${file.name}`);
    names.add(file.name);
  }
};

/**
 * Engine probe of a loose disc image: the Rust verdicts (`chdCreateMode`, `discFormat`, `recommendedFormat`)
 * come from reading the file's bytes. Without a runtime or on a probe failure there is no verdict.
 */
const probeLooseImage = async (
  file: File,
  loadRuntime?: LoadCompressRuntime,
): Promise<CompressionProbeResult | undefined> => {
  try {
    const probe = (await loadRuntime?.())?.compression.probe;
    return probe ? await probe({ source: file }) : undefined;
  } catch (error) {
    logger.debug("loose image probe failed", { error: String(error), fileName: file.name });
    return undefined;
  }
};

const validateLooseFiles = async (
  files: File[],
  loadRuntime?: LoadCompressRuntime,
): Promise<ValidatedCompressInput> => {
  const first = files[0];
  // An `.iso` is probed whatever its size: a trimmed GameCube/Wii image need not be sector aligned,
  // and the probe is the only evidence that RVZ applies to it.
  const probe =
    first && (/\.iso$/i.test(first.name) || (/\.bin$/i.test(first.name) && isLikelyDiscImageSize(first.size)))
      ? await probeLooseImage(first, loadRuntime)
      : undefined;
  const chdCreateMode = isLikelyDiscImageSize(first?.size) ? probe?.chdCreateMode : undefined;
  const source: CompressSource = {
    fileName: first?.name || "input.bin",
    size: first?.size || 0,
    ...(chdCreateMode ? { metadata: { chdCreateMode, mode: chdCreateMode } } : {}),
  };
  const pbpBin = first ? await isPlayStationPbpBin(probe, source, first) : false;
  return {
    discs: [],
    files,
    pbpEligible: false,
    ...(pbpBin ? { pbpBin: true } : {}),
    ...(probe ? { probe } : {}),
    source,
  };
};

/** The first reason a sheet and the files supplied with it do not form one complete disc group. */
const findSheetProblem = (
  sheet: File,
  sheetLabel: string,
  references: string[],
  suppliedTracks: File[],
): string | undefined => {
  if (references.length === 0) return `${sheetLabel} file has no referenced tracks: ${sheet.name}`;
  const trackName = (name: string) => getBaseFileName(name).toLowerCase();
  const referenced = new Set(references.map(trackName));
  if (referenced.size !== references.length) return `${sheetLabel} file has ambiguous track names: ${sheet.name}`;
  const suppliedNames = new Set(suppliedTracks.map((file) => trackName(file.name)));
  if (suppliedNames.size !== suppliedTracks.length) return `${sheetLabel} disc group has ambiguous track names`;
  const missing = references.filter((name) => !suppliedNames.has(trackName(name)));
  if (missing.length > 0) return `${sheetLabel} file references missing track: ${missing[0]}`;
  const extra = suppliedTracks.find((file) => !referenced.has(trackName(file.name)));
  if (extra) return `${sheetLabel} disc group contains an unreferenced file: ${extra.name}`;
  return undefined;
};

const PS1_PLATFORM = "Sony PlayStation";

/** Whether a bare `.bin` is a raw CD image the probe identified as PlayStation 1. */
const isPlayStationBin = (probe: CompressionProbeResult | undefined, source: CompressSource): boolean =>
  probe?.platform === PS1_PLATFORM &&
  getExtension(source.fileName) === "bin" &&
  source.size > 0 &&
  source.size % PBP_SECTOR_BYTES === 0;

const isPlayStationPbpBin = async (
  probe: CompressionProbeResult | undefined,
  source: CompressSource,
  file: File,
): Promise<boolean> => isPlayStationBin(probe, source) && (await hasMode2RawFirstSector(file));

const sheetSourceMetadata = (sheet: File, sheetKind: "cue" | "gdi", sheetText: string) =>
  sheetKind === "gdi"
    ? { gdiPath: sheet.name, format: "GD-ROM", mode: "gd" }
    : { cuePath: sheet.name, cueText: sheetText, format: "CD", mode: "cd" };

type ParsedDiscSheet = {
  sheet: File;
  sheetKind: "cue" | "gdi";
  sheetText: string;
  references: string[];
  resolvedReferences: Set<string>;
  referenceBaseNames: Set<string>;
};

const normalizeDiscPath = (name: string): string =>
  name
    .replace(/\\/g, "/")
    .replace(/^(\.\/|\/)+/, "")
    .toLowerCase();

const readDiscSheet = async (sheet: File): Promise<ParsedDiscSheet> => {
  const sheetKind = getExtension(sheet.name) === "gdi" ? "gdi" : "cue";
  const sheetText = await sheet.text();
  const references =
    sheetKind === "gdi"
      ? parseGdiFileReferences(sheetText)
      : parseCueFileReferences(sheetText).map((reference) => reference.fileName);
  return {
    referenceBaseNames: new Set(references.map((name) => getBaseFileName(name).toLowerCase())),
    references,
    resolvedReferences: new Set(references.map((name) => normalizeDiscPath(resolveSheetReference(sheet.name, name)))),
    sheet,
    sheetKind,
    sheetText,
  };
};

const discSheetLabel = (sheetKind: "cue" | "gdi") => (sheetKind === "gdi" ? "GDI" : "CUE");

const buildDiscGroup = async (sheet: File, tracks: File[]): Promise<CompressDiscGroup> => {
  const parsed = await readDiscSheet(sheet);
  const problem = findSheetProblem(sheet, discSheetLabel(parsed.sheetKind), parsed.references, tracks);
  return {
    pbpEligible: parsed.sheetKind === "cue" && !problem && isPbpCueText(parsed.sheetText),
    problem,
    sheet,
    sheetKind: parsed.sheetKind,
    sheetText: parsed.sheetText,
    tracks,
  };
};

const validateSingleDiscInput = async (files: File[], sheet: File, tracks: File[]): Promise<ValidatedCompressInput> => {
  const group = await buildDiscGroup(sheet, tracks);
  return {
    discs: [group],
    files,
    pbpEligible: group.pbpEligible,
    source: {
      fileName: sheet.name,
      metadata: sheetSourceMetadata(sheet, group.sheetKind, group.sheetText),
      size: sheet.size,
    },
    ...(group.problem ? { sheetProblem: group.problem } : {}),
  };
};

const getDiscFileOwners = (sheets: ParsedDiscSheet[], trackFiles: File[]) =>
  new Map(
    trackFiles.map((file) => {
      const path = normalizeDiscPath(file.name);
      const baseName = getBaseFileName(file.name).toLowerCase();
      const exactOwners = sheets.filter((sheet) => sheet.resolvedReferences.has(path));
      const owners = exactOwners.length
        ? exactOwners
        : sheets.filter((sheet) => sheet.referenceBaseNames.has(baseName));
      return [file, owners];
    }),
  );

const validateMultiDiscInput = async (
  files: File[],
  sheets: File[],
  trackFiles: File[],
): Promise<ValidatedCompressInput> => {
  const parsed = await Promise.all(sheets.map(readDiscSheet));
  const owners = getDiscFileOwners(parsed, trackFiles);
  const groups = await Promise.all(
    parsed.map(async (sheet): Promise<CompressDiscGroup> => {
      const tracks = trackFiles.filter((file) => owners.get(file)?.includes(sheet));
      const problem = findSheetProblem(sheet.sheet, discSheetLabel(sheet.sheetKind), sheet.references, tracks);
      return {
        pbpEligible: sheet.sheetKind === "cue" && !problem && isPbpCueText(sheet.sheetText),
        problem,
        sheet: sheet.sheet,
        sheetKind: sheet.sheetKind,
        sheetText: sheet.sheetText,
        tracks,
      };
    }),
  );
  const leftovers = trackFiles.filter((file) => !owners.get(file)?.length);
  const allCue = groups.every((group) => group.sheetKind === "cue");
  const problem =
    groups.find((group) => group.problem)?.problem ??
    (leftovers.length > 0 ? `CUE disc group contains an unreferenced file: ${leftovers[0]?.name ?? ""}` : undefined) ??
    (groups.length > 5 ? "PBP holds at most five discs" : undefined) ??
    (allCue ? undefined : "Compress accepts one disc sheet group at a time");
  const pbpEligible = !problem && allCue && groups.every((group) => group.pbpEligible);
  const first = groups[0];
  if (!first) throw new Error("Disc sheet input is unavailable");
  return {
    discs: groups,
    files,
    pbpEligible,
    source: {
      fileName: first.sheet.name,
      metadata: sheetSourceMetadata(first.sheet, first.sheetKind, first.sheetText),
      size: first.sheet.size,
    },
    // CHD holds one disc, so a complete multi-disc CUE set still refuses it.
    sheetProblem: problem ?? "CHD holds one disc at a time",
  };
};

/**
 * Validates a file set and probes a loose disc image once. Callers keep the result and pass it on, so the
 * file is not probed again by the format list or the run.
 */
const validateCompressInputs = async (
  files: File[],
  loadRuntime?: LoadCompressRuntime,
): Promise<ValidatedCompressInput> => {
  assertFiles(files);
  const sheetFiles = files.filter((file) => ["cue", "gdi"].includes(getExtension(file.name)));
  if (sheetFiles.length === 0) return validateLooseFiles(files, loadRuntime);
  const trackFiles = files.filter((file) => !sheetFiles.includes(file));
  return sheetFiles.length === 1 && sheetFiles[0]
    ? validateSingleDiscInput(files, sheetFiles[0], trackFiles)
    : validateMultiDiscInput(files, sheetFiles, trackFiles);
};

/**
 * Whether a single `.bin` shows CD-image evidence in its bytes: the engine probe reads the header and
 * recommends CHD or reports a CD medium for the CD sync header or an ISO9660 descriptor at sector 16. Other
 * media (a GameCube DVD dump named `.bin`) are not CD evidence. Without a runtime or on a probe failure there is
 * no evidence, so a cartridge `.bin` is never offered a CD CHD.
 */
const hasBinDiscEvidence = (probe: CompressionProbeResult | undefined): boolean =>
  !!probe && (String(probe.recommendedFormat || "").toLowerCase() === "chd" || probe.discFormat === "CD");

const buildCompressCompressionSource = (input: ValidatedCompressInput): CompressSource => {
  // Only the RVZ verdict is handed on: the run cannot name a Z3DS output for a `.bin` or `.iso` source, so a
  // Z3DS verdict there would offer a format that fails.
  const rvzVerdict = String(input.probe?.recommendedFormat || "").toLowerCase() === "rvz";
  return {
    ...input.source,
    metadata: {
      ...input.source.metadata,
      ...(input.probe?.platform ? { platform: input.probe.platform } : {}),
      ...(rvzVerdict ? { recommendedFormat: "rvz" } : {}),
    },
  };
};

/**
 * The formats a validated file set can be compressed to. RVZ follows the engine verdict carried in the
 * source metadata (see `OutputCompressionManager.supportsOutputCompression`): a bare `.iso` is offered RVZ
 * only when the probe recognised a GameCube or Wii disc, never when there is no verdict.
 */
const getCompressFormats = (input: ValidatedCompressInput): ConcreteCompressFormat[] => {
  if (input.discs.length > 0) {
    const formats: ConcreteCompressFormat[] = [...ARCHIVE_FORMATS];
    if (input.discs.length === 1 && !input.discs[0]?.problem) formats.push("chd");
    if (input.pbpEligible && input.discs.length >= 1 && input.discs.length <= 5) formats.push("pbp");
    return formats;
  }
  if (input.files.length !== 1) return [...ARCHIVE_FORMATS];

  const source = buildCompressCompressionSource(input);
  const extension = getExtension(source.fileName);
  if (extension === "gdi" || ROM_SPECIFIC_DECOMPRESSION_INPUT_EXTENSIONS.includes(extension))
    return [...ARCHIVE_FORMATS];
  const playStationBin = isPlayStationBin(input.probe, source);
  const discEvidence =
    !isAmbiguousDiscImageExtension(extension) ||
    (isLikelyDiscImageSize(source.size) && (hasBinDiscEvidence(input.probe) || playStationBin));
  return [
    ...ARCHIVE_FORMATS,
    ...ROM_SPECIFIC_FORMATS.filter(
      (format) =>
        OutputCompressionManager.supportsOutputCompression(source, format, { pbpBinEligible: input.pbpBin === true }) &&
        (format !== "pbp" || input.pbpBin === true) &&
        (format !== "chd" || (source.size > 0 && isLikelyDiscImageSize(source.size) && discEvidence)),
    ),
  ];
};

/**
 * Resolves the default output format for a validated file set using the shared auto-compression rules.
 */
const getDefaultCompressFormat = (
  input: ValidatedCompressInput,
  options: { allowSpecial: boolean; fallback: "zip" | "7z" },
): ConcreteCompressFormat => {
  const { allowSpecial, fallback } = options;
  if (!allowSpecial) return fallback;
  const supported = getCompressFormats(input);
  const source = buildCompressCompressionSource(input);
  const engineResolved = OutputCompressionManager.resolveOutputCompression(source, { compressionFormat: "auto" });
  const candidate = isRomSpecificCompressionFormat(engineResolved)
    ? engineResolved
    : resolveAutomaticCompressionFormat({
        fallback,
        sourceFileName: source.fileName,
        sourceSize: source.size,
        sourcePlatform: input.probe?.platform,
        hasDiscEvidence:
          hasBinDiscEvidence(input.probe) || isPlayStationBin(input.probe, source) || input.discs.length > 0,
      });
  return isRomSpecificCompressionFormat(candidate) && supported.includes(candidate) ? candidate : fallback;
};

type CompressAssetPlan = {
  source: File;
  fileName: string;
  kind: InputAsset["kind"];
  groupId?: string;
  metadata?: NonNullable<InputAsset["file"]["metadata"]>;
  patchable: boolean;
};

const createCompressAssetPlans = (input: ValidatedCompressInput): CompressAssetPlan[] => {
  if (input.discs.length === 0) {
    return input.files.map((source) => ({
      fileName: source.name,
      kind: "rom",
      metadata: input.source.metadata,
      patchable: true,
      source,
    }));
  }
  const plans: CompressAssetPlan[] = [];
  for (const [discIndex, disc] of input.discs.entries()) {
    const groupId = input.discs.length === 1 ? "compress-disc-group" : `compress-disc-${discIndex + 1}`;
    plans.push({
      fileName: disc.sheet.name,
      groupId,
      kind: disc.sheetKind,
      metadata: disc.sheetKind === "gdi" ? { gdiText: disc.sheetText } : { cueText: disc.sheetText },
      patchable: false,
      source: disc.sheet,
    });
    for (const track of disc.tracks) {
      plans.push({ fileName: track.name, groupId, kind: "track", patchable: true, source: track });
    }
  }
  return plans;
};

const createAssets = async (input: ValidatedCompressInput): Promise<InputAsset[]> =>
  Promise.all(
    createCompressAssetPlans(input).map(async (plan, index) => {
      const file = await createBlobBackedPatchFile(plan.source, plan.fileName, undefined, null, {
        materialize: false,
      });
      if (plan.metadata) file.metadata = { ...file.metadata, ...plan.metadata };
      return {
        file,
        fileName: plan.fileName,
        groupId: plan.groupId,
        id: `compress-${index}`,
        kind: plan.kind,
        patchable: plan.patchable,
        size: plan.source.size,
      } satisfies InputAsset;
    }),
  );

const isOpenableCompressInput = (file: File): boolean => isArchiveFileName(file.name);

const getEntryBaseName = (path: string): string => path.split("/").filter(Boolean).pop() || path;

const normalizeEntryPath = (path: string): string => path.replace(/\\/g, "/").replace(/^(\.\/|\/)+/, "");

/** Every folder that holds one of `paths`, at any depth. */
const getParentFolders = (paths: readonly string[]): Set<string> => {
  const folders = new Set<string>();
  for (const path of paths) {
    for (let end = path.lastIndexOf("/"); end > 0; end = path.lastIndexOf("/", end - 1)) {
      const folder = path.slice(0, end);
      if (folders.has(folder)) break;
      folders.add(folder);
    }
  }
  return folders;
};

const disposeOpenedOutputs = async (outputs: PublicOutput[]) => {
  await Promise.all(
    outputs.map((output) =>
      output.dispose().catch((cause: unknown) => logger.warn("Extracted file cleanup failed", { cause })),
    ),
  );
};

// Each `File` is the disk-backed snapshot of its stored copy, so it is never read into memory. Entries
// keep their base name so CUE references still match; entries that share a base name in different
// folders take their folder path instead, or every compress run rejects them as duplicates.
const resolveSheetReference = (cuePath: string, reference: string): string => {
  const folder = cuePath.split("/").slice(0, -1);
  const parts: string[] = [];
  for (const part of [...folder, ...reference.replace(/\\/g, "/").split("/")]) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
};

const toOpenedEntries = async (
  picked: Array<{ output: PublicOutput; path: string }>,
): Promise<OpenedCompressEntry[]> => {
  const baseNameCounts = new Map<string, number>();
  for (const { path } of picked) {
    const baseName = getEntryBaseName(path);
    baseNameCounts.set(baseName, (baseNameCounts.get(baseName) ?? 0) + 1);
  }
  const nameOf = (path: string) => {
    const baseName = getEntryBaseName(path);
    return (baseNameCounts.get(baseName) ?? 0) > 1 ? path.split("/").filter(Boolean).join(" - ") : baseName;
  };
  const nameByPath = new Map(picked.map(({ path }) => [normalizeEntryPath(path), nameOf(path)]));
  const foldedNames = new Map<string, string | undefined>();
  for (const [path, name] of nameByPath) {
    const folded = path.toLowerCase();
    foldedNames.set(folded, foldedNames.has(folded) ? undefined : name);
  }
  const resolveName = (path: string) => nameByPath.get(path) ?? foldedNames.get(path.toLowerCase());
  const entries: OpenedCompressEntry[] = [];
  for (const { output, path } of picked) {
    const stored = await output.vfs.getFile?.(output.path);
    if (!stored) throw new Error(`Extracted file is not available: ${path}`);
    const file = new File([stored], nameOf(path), {
      lastModified: stored.lastModified,
      type: stored.type || "application/octet-stream",
    });
    entries.push({
      file: /\.(cue|gdi)$/i.test(path)
        ? await rewriteSheetReferences(file, (reference) =>
            resolveName(resolveSheetReference(normalizeEntryPath(path), reference)),
          )
        : file,
      output,
      path,
    });
  }
  return entries;
};

// The runtime's entry selection reads `*`, `?`, and `[...]` as wildcards and has no escape, so a name
// like `game[1].iso` would also extract `game1.iso`. A one-character class matches each literally.
const toExactSelectPattern = (path: string): string => path.replace(/[[*?]/g, (character) => `[${character}]`);

const abortIfCancelled = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new DOMException("Opening cancelled", "AbortError");
};

/**
 * Lists an archive's entries without extracting any of them. A container that cannot be listed (XISO
 * has no probe) falls back to extracting everything; `extracted` then holds those entries, and the
 * caller MUST dispose them.
 */
const listCompressInput = async (
  file: File,
  runtime: WorkflowRuntime,
  options: Pick<CompressionWorkflowOptions, "onProgress" | "signal"> = {},
): Promise<CompressArchiveListing> => {
  let listError: unknown;
  try {
    const probe = runtime.compression.probe;
    if (!probe) throw new Error("Reading archives is not available in this browser.");
    logger.trace("list.start", { fileName: file.name, size: file.size });
    const result = await probe({ source: file, options });
    // Some formats (7z) list a folder as a plain entry, so a path that is another entry's parent is a folder.
    const paths = result.entries.map((entry) => normalizeEntryPath(entry.filename || ""));
    const folders = getParentFolders(paths);
    const entries = result.entries
      .filter((entry, index) => {
        const path = paths[index] ?? "";
        if (!path || entry.filename.endsWith("/") || entry.fileType === "directory") return false;
        return !folders.has(path);
      })
      .map((entry) => ({ path: entry.filename, ...(typeof entry.size === "number" ? { size: entry.size } : {}) }));
    logger.trace("list.done", { entryCount: entries.length, fileName: file.name });
    if (entries.length) return { entries };
  } catch (error) {
    abortIfCancelled(options.signal);
    listError = error;
  }
  const extract = runtime.compression.extract;
  if (!extract) throw listError ?? new Error("Extraction is not available in this browser.");
  logger.debug("list.fallback: extracting everything", { fileName: file.name, listError: String(listError ?? "") });
  const result = await extract({ entries: [], extractAll: true, options, source: file });
  try {
    abortIfCancelled(options.signal);
    const extracted = await toOpenedEntries(
      result.outputs.map((output) => ({ output, path: output.relativePath || output.fileName })),
    );
    return { entries: extracted.map((entry) => ({ path: entry.path, size: entry.output.size })), extracted };
  } catch (error) {
    await disposeOpenedOutputs(result.outputs);
    throw error;
  }
};

// One pass writes every picked entry, so a solid archive decodes once and an unpicked multi-GB image
// never touches browser storage. Files the pass writes beside the picked ones, such as a CD's bin for
// its cue, are disposed at once. Callers MUST dispose every returned output.
const extractCompressEntries = async (
  file: File,
  paths: string[],
  runtime: WorkflowRuntime,
  options: Pick<CompressionWorkflowOptions, "onProgress" | "signal"> = {},
): Promise<OpenedCompressEntry[]> => {
  const extract = runtime.compression.extract;
  if (!extract) throw new Error("Extraction is not available in this browser.");
  logger.trace("extract.start", { fileName: file.name, paths });
  const result = await extract({
    entries: paths.map(toExactSelectPattern),
    options: { extractSelected: true, onProgress: options.onProgress, signal: options.signal },
    source: file,
  });
  const remaining = [...result.outputs];
  try {
    abortIfCancelled(options.signal);
    const picked = paths.map((path) => {
      const wanted = normalizeEntryPath(path);
      const byPath = remaining.findIndex(
        (output) => normalizeEntryPath(output.relativePath || output.fileName) === wanted,
      );
      const index = byPath >= 0 ? byPath : remaining.findIndex((output) => output.fileName === getEntryBaseName(path));
      const [output] = index >= 0 ? remaining.splice(index, 1) : [];
      if (!output) throw new Error(`Extraction returned no file for ${path}`);
      return { output, path };
    });
    const entries = await toOpenedEntries(picked);
    if (remaining.length) {
      logger.trace("extract.companions-disposed", { fileNames: remaining.map((output) => output.fileName) });
      await disposeOpenedOutputs(remaining);
    }
    logger.trace("extract.done", { entryCount: entries.length, fileName: file.name });
    return entries;
  } catch (error) {
    await disposeOpenedOutputs(result.outputs);
    throw error;
  }
};

/** Whether `validated` was produced from exactly these `File` objects, in this order. */
const isValidationOf = (
  validated: ValidatedCompressInput | undefined,
  files: File[],
): validated is ValidatedCompressInput =>
  !!validated &&
  validated.files.length === files.length &&
  validated.files.every((file, index) => file === files[index]);

const requireConcreteCompression = (options: ApplyWorkflowOptions) => {
  const compression = options.output?.compression;
  if (typeof compression !== "string" || !compression || compression === "auto" || compression === "none") {
    throw new Error("Compress requires a concrete output format");
  }
  return compression;
};

type CompressOutputFile = Awaited<ReturnType<typeof buildSessionOutputFiles>>["files"][number];

const createCompressOutputFile = async (
  assets: InputAsset[],
  compression: RomSpecificCompressionFormat,
  options: ApplyWorkflowOptions,
  runtime: WorkflowRuntime,
): Promise<CompressOutputFile | undefined> => {
  if (assets.length === 1 && assets[0]) {
    return (
      (await createSingleFileRomSpecificOutput({
        compression,
        outputFile: assets[0].file,
        options,
        runtime,
      })) || undefined
    );
  }
  const result = await buildSessionOutputFiles(assets, new Map(), options, runtime);
  return result.files[0];
};

const containsNameToken = (message: string, token: string): boolean => {
  if (!token) return false;
  let offset = message.indexOf(token);
  while (offset !== -1) {
    const before = offset === 0 ? "" : (message[offset - 1] ?? "");
    const after = message[offset + token.length] ?? "";
    const beforeIsName = /[\w.-]/.test(before);
    const afterIsName = /[\w.-]/.test(after);
    if (!(beforeIsName || afterIsName)) return true;
    offset = message.indexOf(token, offset + 1);
  }
  return false;
};

const rejectedFileName = (error: unknown, assets: InputAsset[], files: File[]): string | undefined => {
  const message = error instanceof Error ? error.message : String(error);
  const sheets = assets.filter((asset) => asset.kind === "cue" || asset.kind === "gdi");
  const seenNames = new Set<string>();
  const names: string[] = [];
  for (const candidate of [...sheets, ...assets, ...files]) {
    const name = "fileName" in candidate ? candidate.fileName : candidate.name;
    if (!name || seenNames.has(name)) continue;
    seenNames.add(name);
    names.push(name);
  }
  const normalizedCounts = new Map<string, number>();
  const candidates = names.map((name) => {
    const normalized = normalizeVirtualFileName(name, "");
    const rank = (normalizedCounts.get(normalized) ?? 0) + 1;
    normalizedCounts.set(normalized, rank);
    return { fileName: name, baseName: getBaseFileName(name), normalized, rank };
  });
  const baseCounts = new Map<string, number>();
  for (const { baseName } of candidates) {
    if (baseName) baseCounts.set(baseName, (baseCounts.get(baseName) ?? 0) + 1);
  }
  const tokens = candidates
    .flatMap(({ fileName, baseName, normalized, rank }, index) => {
      const names = [fileName, createVisibleCollisionFileName(normalized, rank)];
      if (baseCounts.get(baseName) === 1) names.push(baseName);
      return names.map((token) => ({ index, token }));
    })
    .sort((left, right) => right.token.length - left.token.length);
  const match = tokens.find(({ token }) => containsNameToken(message, token));
  return match ? candidates[match.index]?.fileName : undefined;
};

/** Names the file a content-only container refused; any other failure is passed through unchanged. */
const toCompressFailure = (error: unknown, compression: string, assets: InputAsset[], files: File[]): unknown => {
  if (
    isContentOnlyContainer(compression) &&
    hasEngineErrorCode(error, CONTENT_ONLY_CONTAINERS[compression].engineCode)
  ) {
    const cued = assets.find((asset) => asset.kind === "cue" || asset.kind === "gdi");
    const fileName =
      rejectedFileName(error, assets, files) ?? cued?.fileName ?? assets[0]?.fileName ?? files[0]?.name ?? "the input";
    return new ContainerInputRejectedError(compression, fileName, { cause: error });
  }
  return error;
};

/**
 * `validated` is the staging result for these files. It is reused only when it covers the same `File`
 * objects; any other file set is validated and probed again.
 */
const compressFiles = async (
  files: File[],
  options: ApplyWorkflowOptions,
  runtime: WorkflowRuntime,
  validated?: ValidatedCompressInput,
): Promise<PublicOutput> => {
  assertFiles(files);
  if (options.signal?.aborted) throw new DOMException("Compression cancelled", "AbortError");
  const compression = requireConcreteCompression(options);
  if (isArchiveCompressionFormat(compression)) {
    const baseName =
      sanitizeTypedOutputName(options.output?.outputName) || getFileNameWithoutExtension(files[0]?.name || "archive");
    return createArchiveOutput({
      compression,
      entries: files.map((file) => ({ file, filename: file.name })),
      options,
      outputName: `${baseName}.${compression}`,
      // Two discs from one archive can share file names, which only their folders in a ZIP tell apart.
      overrides: { preservePaths: true },
      runtime,
    });
  }
  const input = isValidationOf(validated, files) ? validated : await validateCompressInputs(files, async () => runtime);
  if (compression === "chd" && input.sheetProblem) throw new Error(input.sheetProblem);
  const supported = getCompressFormats(input);
  if (!supported.includes(compression as ConcreteCompressFormat)) {
    throw new Error(`Compression format ${compression} does not support this file set`);
  }

  const assets = await createAssets(input);
  let outputFile: CompressOutputFile | undefined;
  try {
    outputFile = await createCompressOutputFile(assets, compression as RomSpecificCompressionFormat, options, runtime);
    if (!outputFile) throw new Error("Compression did not produce an output file");
    const output = await toPublicOutput(outputFile, runtime);
    return output;
  } catch (error) {
    await Promise.resolve(outputFile ? getPatchFileCleanup(outputFile)?.() : undefined).catch(() => undefined);
    throw toCompressFailure(error, compression, assets, files);
  }
};

export type { CompressSource, ListedCompressEntry, OpenedCompressEntry, ValidatedCompressInput };
export {
  ContainerInputRejectedError,
  compressErrorMessage,
  compressFiles,
  disposeOpenedOutputs,
  getCompressFormats,
  getDefaultCompressFormat,
  hasBinDiscEvidence,
  extractCompressEntries,
  isOpenableCompressInput,
  listCompressInput,
  loadBrowserRuntime,
  validateCompressInputs,
};
