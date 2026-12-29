import { isStandaloneEmulatorSettingsFileName } from "../../storage/shared/emulator-backup-file-name.ts";
import { createLogger } from "../../lib/logging.ts";
import { MAX_SHEET_BYTES, parseCueFile } from "../../workers/protocol/cue-file-utils.ts";
import {
  classifyArchiveBucket,
  hasKnownExtension,
  isArchiveFileName,
  isPatchFileName,
  isRomFileName,
  isWeaveFileName,
} from "./file-classification.ts";
import { isGameCubeCardName, isPs2SaveName } from "./components/emulatorjs.ts";
import { canPlay, isDiscSet } from "./drop-choices.ts";
import { SAVE_EDITOR_EXTENSIONS } from "./page-supported-files.ts";
import { TRIM_DUMP_EXTENSIONS } from "./trim-supported-files.ts";

/**
 * Pure routing for drops that pick a workflow: the landing page sends files to
 * the workflow that fits them, and a workflow that cannot use what was dropped
 * offers the one that can. Name-only and free of React so it is unit-testable;
 * the per-tab drop handlers still own the real staging and classification.
 */

const logger = createLogger("drop-destination");

/** The workflows a drop can be sent to. Ids match `WebappView`. */
type DropDestination = "convert" | "creator" | "patcher" | "playlist" | "save-editor" | "test" | "weave";

type DropFileKind = "backup" | "patch" | "rom" | "save" | "unknown";

type DropCounts = {
  /** Exported Saves & storage backups, which belong to no workflow and count toward none of the others. */
  backups: number;
  /** Every ROM is a numbered disc of one game, such as `Game (Disc 1).chd` and `Game (Disc 2).chd`. */
  discSet: boolean;
  patches: number;
  weaves: number;
  /** Files with a known ROM or container name, cue/gdi tracks folded into their sheet. */
  roms: number;
  /** Battery saves (`.sav`, `.srm`…), which Test loads alongside their ROM. */
  saves: number;
  /** Files no extension matched; the workflows stage them as inputs. */
  unknown: number;
  /** ROM-counted archives whose entries were never listed, so they may still wrap a patch. */
  unlistedArchives: number;
};

/**
 * One dropped name. `archiveBucket` is the verdict of an archive's entry
 * listing when the caller could list it; without one an archive counts as a
 * ROM unless its own name says it wraps a patch (`hack.bps.zip`).
 */
type DropEntry = {
  archiveBucket?: "patch" | "rom";
  weave?: boolean;
  hasPatches?: boolean;
  name: string;
};

type DropPlan = {
  /** Candidate workflows, best fit first. One entry routes directly; several ask. */
  destinations: DropDestination[];
  /** Several ROMs arrived with patches, so whichever workflow is picked leaves some files unused. */
  mixed: boolean;
};

type DropRedirectReason = "applyBeforeTest" | "patchesNeedApply" | "romsMakePatch";

type DropRedirect = {
  reason: DropRedirectReason;
  to: DropDestination;
};

/** Dumps of cartridges and installed titles: one game, never a disc or an archive. */
const CARTRIDGE_NAME =
  /\.(?:nds|dsi|srl|gba|3dsx?|cci|cxi|n64|z64|v64|nes|sfc|smc|32x|gen|md|gbc?|pce|sgx|a26|a78|lnx|msx|sms|gg|tg16|vb|vboy|ngpc?|ngc|npc|wsc?|pc2|mx1|mx2|j64|jag|col|cv|sv|int)$/i;
/** Raw discs and executables with nothing packed inside. An ISO may be an Xbox disc, which Extract opens. */
const UNPACKED_NAME = /\.(?:cue|gdi|gcm|dol)$/i;
/** Dumps Trim takes, plus the containers and generic names that may hold one. */
const MAY_TRIM = [...TRIM_DUMP_EXTENSIONS, "z3ds", "chd", "cso", "ciso", "ecm", "bin", "img", "rom", "app"];
/** Disc containers that never hold a dump Trim takes. */
const NEVER_TRIMS_NAME = /\.(?:gcz|rvz|tgc|wbfs|wia|nfs|pbp|zcia|z3dsx)$/i;
const PPF_NAME = /\.ppf$/i;
/**
 * Names the Save Editor may open, though routing reads some as a ROM or patch (`vmu.bin`, `save.dat`).
 * A Nintendo 64 DexDrive file is `.n64`.
 */
const MAY_BE_SAVE = [...SAVE_EDITOR_EXTENSIONS, "n64"];

/** Raw saves, and the emulator and cheat device files that the player converts. */
const SAVE_NAME =
  /\.(?:brm|dss|dsv|duc|eep|fla|flash|gci|gcp|gcs|gme|gsv|mcd|mcr|mcs|mem|mpk|ngf|ps1|psv|psx|sav|sps|sra|srm|ssm|vgs|vmp|xps)$/i;
/**
 * The backups Saves & storage exports; `getCompressedFileName` turns the JSON name into the ZIP one. Browsers
 * download a repeat export as `name (1).zip`, so a counter MAY follow the marker.
 */
const EMULATOR_SAVE_EXPORT_NAME =
  /(?:\.rw-emulator-save(?: ?\(\d+\))?\.(?:json|zip)|(?:^|[\\/])rom-weaver-all-saves(?: ?\(\d+\))?\.zip)$/i;
const SHEET_NAME = /\.(?:cue|gdi)$/i;
/** Audio and raw tracks: beside a sheet, nothing else uses these names. */
const TRACK_NAME = /\.(?:bin|raw|wav|mp3|aiff?|flac|ogg)$/i;
/** Disc images, which are a sheet's tracks only when named after it. */
const IMAGE_TRACK_NAME = /\.(?:img|iso)$/i;
/** The end of `Game (Track 02)` or `Game_track2`, and the whole of `track02`. */
const TRACK_SUFFIX = /[ _.-]*\(?track[ _.-]*\d+\)?$/i;

const baseName = (name: string) => name.split(/[\\/]/).pop() || name;

/** `translation.bps.zip` → true: the archive's own name says what it carries. */
const isPatchArchiveName = (name: string) => isPatchFileName(baseName(name).replace(/\.[^.]+$/, ""));

const readStem = (name: string) =>
  baseName(name)
    .replace(/\.[^.]+$/, "")
    .toLowerCase();

/** Tells which of `entries` are tracks of a cue or gdi sheet among them, judged by name alone. */
const findSheetTracks = (entries: readonly DropEntry[]) => {
  const sheetStems = new Set(
    entries.filter((entry) => SHEET_NAME.test(entry.name)).map((entry) => readStem(entry.name)),
  );
  return ({ name }: DropEntry): boolean => {
    if (!sheetStems.size) return false;
    if (TRACK_NAME.test(name)) return true;
    if (!IMAGE_TRACK_NAME.test(name)) return false;
    const stem = readStem(name);
    const untracked = stem.replace(TRACK_SUFFIX, "");
    return sheetStems.has(stem) || (untracked !== stem && (!untracked || sheetStems.has(untracked)));
  };
};

const isSaveFileName = (name: string) => SAVE_NAME.test(name) || isGameCubeCardName(name) || isPs2SaveName(name);

const isEmulatorSaveExportName = (name: string) =>
  EMULATOR_SAVE_EXPORT_NAME.test(name) || isStandaloneEmulatorSettingsFileName(name);

const classifyDropEntry = (entry: DropEntry): DropFileKind => {
  if (isEmulatorSaveExportName(entry.name)) return "backup";
  if (entry.weave || isWeaveFileName(entry.name) || isPatchFileName(entry.name)) return "patch";
  if (isArchiveFileName(entry.name)) {
    if (entry.archiveBucket) return entry.archiveBucket;
    return isPatchArchiveName(entry.name) ? "patch" : "rom";
  }
  if (isGameCubeCardName(entry.name)) return "save";
  if (isRomFileName(entry.name)) return "rom";
  return isSaveFileName(entry.name) ? "save" : "unknown";
};

const NON_ROM_COUNT_FIELDS = {
  backup: "backups",
  patch: "patches",
  save: "saves",
  unknown: "unknown",
} as const satisfies Record<Exclude<DropFileKind, "rom">, keyof DropCounts>;

/**
 * Count a drop by kind. A disc dropped as a cue/gdi sheet with its track files
 * is one ROM, so track files stop counting once a sheet is present.
 */
const countDropEntries = (entries: readonly DropEntry[]): DropCounts => {
  const counts: DropCounts = {
    backups: 0,
    discSet: false,
    patches: 0,
    roms: 0,
    saves: 0,
    unknown: 0,
    unlistedArchives: 0,
    weaves: 0,
  };
  const romNames: string[] = [];
  const isSheetTrack = findSheetTracks(entries);
  for (const entry of entries) {
    if (isSheetTrack(entry)) continue;
    if (entry.weave || isWeaveFileName(entry.name)) counts.weaves += 1;
    const kind = classifyDropEntry(entry);
    if (kind !== "rom") {
      counts[NON_ROM_COUNT_FIELDS[kind]] += 1;
      continue;
    }
    if (isArchiveFileName(entry.name) && !entry.archiveBucket) counts.unlistedArchives += 1;
    counts.roms += 1;
    romNames.push(baseName(entry.name));
  }
  counts.discSet = isDiscSet(romNames);
  logger.trace("counted dropped entries", { ...counts, names: entries.map((entry) => entry.name) });
  return counts;
};

/**
 * Where a drop on the landing page should go. Unknown files count as ROMs here
 * because every candidate workflow stages them as inputs.
 *
 * - a weave, with or without companion files → Apply or Weave
 * - patches only, or one ROM with patches → Apply
 * - one ROM with a save → Test, which loads the save with it
 * - saves only → the Save Editor, Convert, or Test, which holds the save for the next ROM
 * - one ROM → Apply or Test, and whatever else `planRomChoices` finds for its name
 * - the numbered discs of one game → Playlist or Create
 * - two or more ROMs → Create
 * - two or more ROMs with patches → Create or Apply, flagged as mixed
 */
const planDropDestinations = ({ discSet, patches, weaves, roms, saves, unknown }: DropCounts): DropPlan => {
  const inputs = roms + unknown;
  let plan: DropPlan;
  if (weaves > 0) plan = { destinations: ["patcher", "weave"], mixed: false };
  else if (inputs === 0 && patches === 0)
    plan = { destinations: saves ? ["save-editor", "convert", "test"] : [], mixed: false };
  else if (inputs === 0) plan = { destinations: ["patcher"], mixed: false };
  else if (inputs === 1 && patches === 0 && saves > 0) plan = { destinations: ["test"], mixed: false };
  else if (inputs === 1) plan = { destinations: patches ? ["patcher"] : ["patcher", "test"], mixed: false };
  else if (patches === 0 && discSet && unknown === 0) plan = { destinations: ["playlist", "creator"], mixed: false };
  else if (patches === 0) plan = { destinations: ["creator"], mixed: false };
  else plan = { destinations: ["creator", "patcher"], mixed: true };
  logger.trace("planned drop destinations", { inputs, patches, saves, ...plan });
  return plan;
};

/**
 * Whether a drop on `view` belongs in another workflow. Only known ROM names
 * count here, so a save or a stray text file never triggers a redirect, and an
 * archive with no listing counts as neither a patch nor a second ROM.
 */
const planDropRedirect = (view: string, { patches, roms, unlistedArchives }: DropCounts): DropRedirect | null => {
  let redirect: DropRedirect | null = null;
  if (view === "test" && patches > 0) redirect = { reason: "applyBeforeTest", to: "patcher" };
  else if (view === "trim") {
    if (patches > 0) redirect = { reason: "patchesNeedApply", to: "patcher" };
  } else if (view === "patcher" && patches === 0 && roms - unlistedArchives >= 2)
    redirect = { reason: "romsMakePatch", to: "creator" };
  if (redirect) logger.debug("drop belongs in another workflow", { from: view, patches, roms, ...redirect });
  return redirect;
};

/** A patch on its own, not packed in an archive that a page can open. */
const isBarePatch = (name: string, kind: DropFileKind) => kind === "patch" && !isArchiveFileName(name);

const mayHoldTrimDump = (name: string) =>
  !NEVER_TRIMS_NAME.test(name) && (hasKnownExtension(name, MAY_TRIM) || isArchiveFileName(name));

/**
 * Pages that turn some files away, and how to tell by name. A rule MUST be certain, because a match
 * interrupts the visitor: a name that may still work is left to the page. Pages that take any file
 * (Checksum, Compress, Convert, Create) have no rule.
 */
const TURNS_AWAY: Record<string, (name: string, kind: DropFileKind) => boolean> = {
  extract: (name, kind) =>
    isBarePatch(name, kind) || kind === "save" || CARTRIDGE_NAME.test(name) || UNPACKED_NAME.test(name),
  identify: (_name, kind) => kind === "patch" || kind === "save",
  patcher: (_name, kind) => kind === "save",
  playlist: (name, kind) => kind === "patch" || kind === "save" || CARTRIDGE_NAME.test(name),
  "ppf-undo": (name, kind) => kind === "save" || (isBarePatch(name, kind) && !PPF_NAME.test(name)),
  "save-editor": (name, kind) => (kind === "patch" || kind === "rom") && !hasKnownExtension(name, MAY_BE_SAVE),
  test: (name, kind) => kind === "rom" && !canPlay(name),
  trim: (name, kind) => kind === "save" || (kind === "rom" && !mayHoldTrimDump(name)),
  weave: (_name, kind) => kind === "save",
};

/** Whether `view` can use none of the files, so the visitor is asked where they go instead. */
const isWrongPageDrop = (view: string, entries: readonly DropEntry[]): boolean => {
  const turnsAway = TURNS_AWAY[view];
  if (!(turnsAway && entries.length)) return false;
  // A sheet speaks for its tracks, whose names alone could be anything.
  const isSheetTrack = findSheetTracks(entries);
  const wrong = entries.every((entry) => isSheetTrack(entry) || turnsAway(entry.name, classifyDropEntry(entry)));
  if (wrong) logger.debug("page can use none of the files", { from: view, names: entries.map((entry) => entry.name) });
  return wrong;
};

/**
 * How the shell takes files off the open workflow: `ask` offers every job for them, `redirect` offers
 * the one that suits, and `backup` imports the save backups and leaves the rest there.
 */
const planFileClaim = (view: string, entries: readonly DropEntry[]): "ask" | "backup" | "redirect" | null => {
  const redirect = planDropRedirect(view, countDropEntries(entries));
  const kinds = entries.map(classifyDropEntry);
  const hasBackup = kinds.includes("backup");
  // The Save Editor also asks when only some of the files are foreign to it, or when a save comes with a
  // name that may be its ROM (`Sonic.bin` with `Sonic.srm`).
  const hasRomWithSave = kinds.includes("save") && kinds.some((kind) => kind === "rom" || kind === "patch");
  const needsDestination =
    isWrongPageDrop(view, entries) ||
    (view === "save-editor" &&
      (hasRomWithSave || entries.some((entry) => TURNS_AWAY[view]?.(entry.name, classifyDropEntry(entry)))));
  if (needsDestination || (hasBackup && redirect)) return "ask";
  if (hasBackup) return "backup";
  return redirect ? "redirect" : null;
};

const USABLE_KINDS: Record<string, readonly DropFileKind[]> = {
  convert: ["rom", "save", "unknown"],
  creator: ["patch", "rom", "unknown"],
  extract: ["rom", "unknown"],
  identify: ["rom", "unknown"],
  patcher: ["patch", "rom", "unknown"],
  playlist: ["rom"],
  "save-editor": ["save"],
  test: ["rom", "save", "unknown"],
  trim: ["rom", "unknown"],
};

/**
 * Whether `view` can use a dropped file. A workflow that cannot is still handed
 * the file when the visitor asks for it; this only decides what starts checked.
 */
const isUsableDropFile = (view: string, name: string, archiveBucket?: DropEntry["archiveBucket"]) =>
  (USABLE_KINDS[view] ?? USABLE_KINDS.patcher)?.includes(classifyDropEntry({ archiveBucket, name })) ?? true;

type ListArchiveNames = (archive: File) => Promise<string[]>;

/** The app shell routes drops, so this file MUST NOT statically import the archive reader. */
const listArchiveNamesOnDemand: ListArchiveNames = async (archive) => {
  const { listDroppedArchiveEntryNames } = await import("../../lib/input/input-preparation-archive.ts");
  return listDroppedArchiveEntryNames(archive);
};

/**
 * Archive contents MUST take precedence over a patch-like outer filename so
 * a packaged weave still offers both workflows. Failed listings keep the name verdict.
 */
const readDropEntries = (
  files: readonly File[],
  listNames: ListArchiveNames = listArchiveNamesOnDemand,
): Promise<DropEntry[]> =>
  Promise.all(
    files.map(async (file): Promise<DropEntry> => {
      const entry = { name: file.name };
      if (isEmulatorSaveExportName(file.name)) return entry;
      if (!isArchiveFileName(file.name) || isWeaveFileName(file.name)) return entry;
      const names = await listNames(file).catch((error: unknown) => {
        logger.debug("dropped archive listing failed", { error, name: file.name });
        return [] as string[];
      });
      if (!names.length) return entry;
      const weave = names.some((name) =>
        /^(?:\.\/|\/)?rom-weaver-(?:weave|bundle)\.json$/i.test(name.replaceAll("\\", "/")),
      );
      return {
        archiveBucket: weave ? "patch" : classifyArchiveBucket(file, names),
        hasPatches: names.some(isPatchFileName),
        name: file.name,
        weave,
      };
    }),
  );

/** The tool that converts a dropped disc: Extract unpacks CHD/RVZ, Compress takes an ISO or CUE/BIN disc. */
type ConversionDestination = "compress" | "extract";

const COMPRESSED_DISC_NAME = /\.(?:chd|rvz)$/i;
const ISO_NAME = /\.iso$/i;
const CUE_NAME = /\.cue$/i;
const DISC_FILE_NAME = /\.(?:bin|cue|gdi|iso)$/i;

/** Whether every track a cue sheet names was dropped with it and nothing else came along. */
const isCompleteCueDisc = async (files: readonly File[], readText: (file: File) => Promise<string>) => {
  const sheets = files.filter((file) => CUE_NAME.test(file.name));
  const [sheet] = sheets;
  if (!sheet || sheets.length !== 1 || sheet.size > MAX_SHEET_BYTES) return false;
  const referenced = new Set(
    parseCueFile(await readText(sheet)).files.map((entry) => baseName(entry.name).toLowerCase()),
  );
  const dropped = new Set(files.filter((file) => file !== sheet).map((file) => baseName(file.name).toLowerCase()));
  return referenced.size > 0 && referenced.size === dropped.size && [...referenced].every((name) => dropped.has(name));
};

/**
 * A single CHD or RVZ file goes to Extract. A single ISO, or a cue sheet with exactly its tracks, goes to
 * Compress. Anything else, including a cue missing a track, is not a conversion.
 */
const planConversionDestination = async (
  files: readonly File[],
  readText: (file: File) => Promise<string> = (file) => file.text(),
): Promise<ConversionDestination | null> => {
  let destination: ConversionDestination | null = null;
  if (files.length === 0) destination = null;
  else if (files.length === 1 && files[0] && COMPRESSED_DISC_NAME.test(files[0].name)) destination = "extract";
  else if (files.length === 1 && files[0] && ISO_NAME.test(files[0].name)) destination = "compress";
  else if (await isCompleteCueDisc(files, readText).catch(() => false)) destination = "compress";
  logger.trace("planned conversion destination", { destination, names: files.map((file) => file.name) });
  return destination;
};

/** Every tool a guide's picker can open: the disc conversions, plus checksum, convert, identify, and trim. */
type GuideDestination = ConversionDestination | "checksum" | "convert" | "identify" | "trim";

/** The files a guide takes when it is not a disc conversion: a name pattern, and whether it takes just one. */
type GuideFiles = { names: RegExp; single: boolean };

type RoutedDrop = {
  conversion: ConversionDestination | null;
  entries: DropEntry[];
  /** Whether any workflow can take the files; false leaves nothing to offer. */
  hasDestination: boolean;
  /** The workflow to open without asking, when the files leave no question. */
  openView: DropDestination | GuideDestination | null;
};

const fitsGuideFiles = (files: readonly File[], { names, single }: GuideFiles) =>
  files.length > 0 && (!single || files.length === 1) && files.every((file) => names.test(file.name));

/**
 * Decides a landing-page or guide drop. `guideDestination` is the tool that guide serves.
 * A conversion guide opens it for files that convert there. A guide with `guideFiles` opens it
 * when every file name fits. Any other disc conversion adds a Convert choice, so it is never
 * opened directly.
 */
const planRoutedDrop = async (
  files: readonly File[],
  guideDestination?: GuideDestination,
  guideFiles?: GuideFiles,
): Promise<RoutedDrop> => {
  // Names settle a guide with `guideFiles`, so the files are never read (an archive would be listed).
  if (guideDestination && guideFiles && fitsGuideFiles(files, guideFiles)) {
    return { conversion: null, entries: [], hasDestination: true, openView: guideDestination };
  }
  const entries = await readDropEntries(files);
  const conversion = await planConversionDestination(files);
  const { destinations } = planDropDestinations(countDropEntries(entries));
  const [only] = destinations;
  const hasDestination = destinations.length > 0;
  if (guideDestination && !guideFiles && conversion === guideDestination) {
    return { conversion, entries, hasDestination, openView: guideDestination };
  }
  // Disc files that are not yet a whole disc still open Compress there, which says what is missing.
  if (
    guideDestination === "compress" &&
    !guideFiles &&
    files.length > 0 &&
    files.every((file) => DISC_FILE_NAME.test(file.name))
  ) {
    return { conversion, entries, hasDestination: true, openView: guideDestination };
  }
  const isUsableOnly =
    only &&
    !conversion &&
    destinations.length === 1 &&
    entries.every((entry) => isUsableDropFile(only, entry.name, entry.archiveBucket));
  return { conversion, entries, hasDestination, openView: isUsableOnly ? only : null };
};

export {
  classifyDropEntry,
  countDropEntries,
  planConversionDestination,
  planRoutedDrop,
  type ConversionDestination,
  type GuideDestination,
  type GuideFiles,
  isEmulatorSaveExportName,
  isSaveFileName,
  isUsableDropFile,
  isWrongPageDrop,
  planDropDestinations,
  planDropRedirect,
  planFileClaim,
  readDropEntries,
  type DropCounts,
  type DropEntry,
};
