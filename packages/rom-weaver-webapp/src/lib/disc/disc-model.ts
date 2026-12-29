import { parseCueFile } from "../../workers/protocol/cue-file-utils.ts";
import { getBaseFileName, getFileNameWithoutExtension } from "../input/path-utils.ts";
import { getFileNameExtension } from "../path-utils.ts";

/** `size` is null while the file that holds the track is missing. */
type DiscTrack = { audio: boolean; mode: string; number: number; size: number | null };

/** The file a disc was unpacked from. Absent for a loose CUE or GDI set. */
type DiscOrigin = { fileName: string; kind: "archive" | "chd" | "pbp" };

/** What a disc needs to know about a sheet or track file. A `File` is one. */
type DiscFile = { name: string; size: number };

/** One disc as its CUE or GDI sheet describes it, with the track files that were supplied for it. */
type Disc<F extends DiscFile = DiscFile> = {
  dreamcast: boolean;
  files: F[];
  /** Zeros a merged BIN holds between the tracks, on top of the track bytes. */
  gapBytes: number;
  /** Where the disc sits among extracted files, as `a/`. Unset at the top level. */
  folder?: string;
  hasIndex00: boolean;
  missing: string[];
  name: string;
  /** Track files the sheet names, missing ones included. */
  referenced: string[];
  /** Whether another sheet of the set names one of this disc's files, or has its name. */
  sharesFiles: boolean;
  sheet: F;
  sheetKind: "cue" | "gdi";
  /** Lowercased names of the set's other files, which a rewrite of this disc MUST NOT take. */
  takenNames: Set<string>;
  /** The sheet name a split GDI rewrite puts in its track names, on a disc saved under another name. */
  trackStem?: string;
  tracks: DiscTrack[];
};

type DiscWarning = "dreamcastMerge" | "noIndex00";

/** What a disc becomes with the split switch off or on. */
type DiscPlan = {
  /** Whether the BIN files have to be rewritten. */
  changed: boolean;
  /** Files kept as they are appear as the disc's own objects, so a file two discs name is one entry. */
  outputs: { name: string; size: number | null }[];
  warnings: DiscWarning[];
};

/** A sheet entry before its size is known. */
type SheetTrack = {
  audio: boolean;
  file: string;
  /** The disc address a GDI gives the track. A CUE gives none. */
  lba?: number;
  mode: string;
  number: number;
  sectorBytes: number;
  startFrames: number;
};

const SHEET_NAME_PATTERN = /\.(cue|gdi)$/i;
const CUE_HIGH_DENSITY_PATTERN = /^\s*REM\s+HIGH-DENSITY AREA\b/im;
const CUE_INDEX_PATTERN = /^\s*INDEX\s+0[01]\s+(\d+):(\d+):(\d+)/i;
const CUE_TRACK_PATTERN = /^\s*TRACK\s+\d+/i;
const GDI_LINE_PATTERN = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(?:"([^"]*)"|(\S+))\s+(\d+)/;
const FRAMES_PER_SECOND = 75;
const RAW_SECTOR_BYTES = 2352;
const GD_HIGH_DENSITY_START_LBA = 45_000;

const isDiscSheetName = (name: string): boolean => SHEET_NAME_PATTERN.test(name);

const getDiscOrigin = (fileName: string): DiscOrigin | undefined => {
  if (isDiscSheetName(fileName)) return undefined;
  const extension = /\.(chd|pbp)$/i.exec(fileName)?.[1]?.toLowerCase();
  return { fileName, kind: (extension as "chd" | "pbp" | undefined) ?? "archive" };
};

const baseName = (name: string): string => getBaseFileName(name).toLowerCase();

/** The frame each cue track starts at in its file: its INDEX 00, else its INDEX 01. */
const readCueStartFrames = (text: string): number[] => {
  const starts: (number | null)[] = [];
  for (const line of text.split("\n")) {
    if (CUE_TRACK_PATTERN.test(line)) starts.push(null);
    const index = CUE_INDEX_PATTERN.exec(line);
    if (!index || starts.at(-1) !== null) continue;
    const [, minutes, seconds, frames] = index.map(Number) as [number, number, number, number];
    starts[starts.length - 1] = (minutes * 60 + seconds) * FRAMES_PER_SECOND + frames;
  }
  return starts.map((start) => start ?? 0);
};

const readCueTracks = (text: string) => {
  const parsed = parseCueFile(text);
  const startFrames = readCueStartFrames(text);
  const tracks: SheetTrack[] = parsed.tracks.map((track, index) => ({
    audio: track.mode === "AUDIO",
    file: track.file?.name ?? "",
    mode: track.mode,
    number: track.number,
    sectorBytes: Number(/\/(\d+)$/.exec(track.mode)?.[1] ?? RAW_SECTOR_BYTES),
    startFrames: startFrames[index] ?? 0,
  }));
  return { dreamcast: CUE_HIGH_DENSITY_PATTERN.test(text), hasIndex00: parsed.hasIndex00, tracks };
};

const readGdiTracks = (text: string) => {
  const tracks: SheetTrack[] = [];
  for (const line of text.split("\n").slice(1)) {
    const match = GDI_LINE_PATTERN.exec(line);
    if (!match) continue;
    const [, number, lba, type, sectorBytes, quoted, bare, offset] = match;
    tracks.push({
      audio: type === "0",
      file: quoted ?? bare ?? "",
      lba: Number(lba),
      mode: type === "0" ? "AUDIO" : "GDI_DATA",
      number: Number(number),
      sectorBytes: Number(sectorBytes),
      // A GDI names each track's byte offset in its file.
      startFrames: Number(offset) / Number(sectorBytes),
    });
  }
  // The writer takes the tracks in number order, whatever order the lines are in.
  tracks.sort((left, right) => left.number - right.number);
  return { dreamcast: true, hasIndex00: false, tracks };
};

/**
 * The bytes the CUE and GDI writers give each track (`disc_extract.rs`). A GDI track runs from its offset to the
 * end of its file. A CUE track runs to the next track when that one is on the same file. The disc's last track
 * takes the rest of a file it shares with the track before it. Any other track is its whole file.
 */
const measureTracks = (tracks: SheetTrack[], files: Map<string, DiscFile>, sheetKind: Disc["sheetKind"]) => {
  // Where the previous track ended, even in another file, as the writer counts it.
  let previousEnd = 0;
  return tracks.map((track, index): DiscTrack => {
    const file = files.get(baseName(track.file));
    const next = tracks[index + 1];
    const isLastOfSharedFile = index === tracks.length - 1 && tracks[index - 1]?.file === track.file;
    let size: number | null = null;
    let start = 0;
    if (file && sheetKind === "gdi") size = file.size - track.startFrames * track.sectorBytes;
    else if (file && next?.file === track.file) {
      start = previousEnd;
      size = (next.startFrames - track.startFrames) * track.sectorBytes;
    } else if (file) {
      start = isLastOfSharedFile ? previousEnd : 0;
      size = file.size - start;
    }
    previousEnd = start + (size ?? 0);
    return { audio: track.audio, mode: track.mode, number: track.number, size };
  });
};

/**
 * The gap bytes `merged_bin_layout` (`disc_extract.rs`) writes: each gap between GDI tracks, in sectors of the track
 * before it, except the gap before the high-density area.
 */
const measureGapBytes = (sheetTracks: SheetTrack[], tracks: DiscTrack[]): number => {
  const firstLba = sheetTracks[0]?.lba ?? 0;
  const highDensity = sheetTracks.find((track) => (track.lba ?? 0) - firstLba >= GD_HIGH_DENSITY_START_LBA);
  return sheetTracks.reduce((total, track, index) => {
    const next = sheetTracks[index + 1];
    const size = tracks[index]?.size ?? null;
    if (track.lba === undefined || next?.lba === undefined || next === highDensity || size === null) return total;
    return total + (next.lba - track.lba) * track.sectorBytes - size;
  }, 0);
};

const describeDisc = <F extends DiscFile>(sheet: F, text: string, supplied: F[]): Disc<F> => {
  const sheetKind = /\.gdi$/i.test(sheet.name) ? "gdi" : "cue";
  const parsed = sheetKind === "gdi" ? readGdiTracks(text) : readCueTracks(text);
  const byName = new Map(supplied.map((file) => [baseName(file.name), file]));
  const referenced = [...new Set(parsed.tracks.map((track) => track.file))];
  const tracks = measureTracks(parsed.tracks, byName, sheetKind);
  return {
    dreamcast: parsed.dreamcast,
    files: referenced.flatMap((name) => byName.get(baseName(name)) ?? []),
    gapBytes: measureGapBytes(parsed.tracks, tracks),
    hasIndex00: parsed.hasIndex00,
    missing: referenced.filter((name) => !byName.has(baseName(name))),
    name: getFileNameWithoutExtension(sheet.name),
    referenced,
    sharesFiles: false,
    sheet,
    sheetKind,
    takenNames: new Set(),
    tracks,
  };
};

/** Tell each disc what the rest of its set holds: the other discs, and files that belong to none. */
const relateDiscs = <F extends DiscFile>(discs: Disc<F>[], others: DiscFile[] = []): Disc<F>[] => {
  const ownNames = (disc: Disc<F>) => [disc.sheet.name, ...disc.referenced].map(baseName);
  const setNames = [...discs.flatMap(ownNames), ...others.map((file) => baseName(file.name))];
  return discs.map((disc) => {
    const own = new Set(ownNames(disc));
    const sharesFiles = discs.some(
      (other) =>
        other !== disc &&
        (other.name.toLowerCase() === disc.name.toLowerCase() || other.files.some((file) => disc.files.includes(file))),
    );
    return { ...disc, sharesFiles, takenNames: new Set(setNames.filter((name) => !own.has(name))) };
  });
};

/** Group files into discs by the sheets among them. `others` belong to no sheet. */
const readDiscSets = async (files: File[]): Promise<{ discs: Disc<File>[]; others: File[] }> => {
  const sheets = files.filter((file) => isDiscSheetName(file.name));
  const supplied = files.filter((file) => !isDiscSheetName(file.name));
  const described = await Promise.all(sheets.map(async (sheet) => describeDisc(sheet, await sheet.text(), supplied)));
  // A sheet with no readable track is an ordinary file.
  const discs = described.filter((disc) => disc.tracks.length);
  const used = new Set<File>(discs.flatMap((disc) => [disc.sheet, ...disc.files]));
  const others = files.filter((file) => !used.has(file));
  return { discs: relateDiscs(discs, others), others };
};

const discSize = (disc: Disc): number => disc.tracks.reduce((total, track) => total + (track.size ?? 0), 0);

/** A one-track disc has one BIN either way. */
const hasSplitChoice = (discs: Disc[]): boolean => discs.some((disc) => disc.tracks.length > 1);

const planDiscWarnings = (disc: Disc, split: boolean): DiscWarning[] => {
  if (!split) return disc.dreamcast && disc.referenced.length > 1 ? ["dreamcastMerge"] : [];
  const splitsAFile = disc.referenced.length < disc.tracks.length;
  return disc.sheetKind === "cue" && splitsAFile && !disc.hasIndex00 ? ["noIndex00"] : [];
};

/** The sheet and BINs a rewrite of the disc writes. */
const nameRewrite = (disc: Disc, split: boolean): DiscPlan["outputs"] => {
  const sheetExtension = split && disc.sheetKind === "gdi" ? "gdi" : "cue";
  const stem = disc.trackStem ?? disc.name;
  const bins = split
    ? disc.tracks.map((track) => ({ name: `${stem} (Track ${track.number}).bin`, size: track.size }))
    : [{ name: `${disc.name}.bin`, size: discSize(disc) + disc.gapBytes }];
  return [{ name: `${disc.name}.${sheetExtension}`, size: null }, ...bins];
};

/**
 * What the run does with one disc. A rewrite that would write a shared file twice, or take another file's name,
 * leaves the disc as it is. `alwaysWritten` is for a run that writes one disc anew, apart from the rest of the set.
 */
const planDiscLayout = (disc: Disc, split: boolean, alwaysWritten = false): DiscPlan => {
  const differs = disc.referenced.length !== (split ? disc.tracks.length : 1);
  const rewrite = nameRewrite(disc, split);
  const isKept =
    !alwaysWritten &&
    differs &&
    (disc.sharesFiles || rewrite.some((output) => disc.takenNames.has(output.name.toLowerCase())));
  const changed = differs && !isKept;
  const outputs = changed || alwaysWritten ? rewrite : [disc.sheet, ...disc.files];
  return {
    changed,
    outputs: outputs.map(({ name, size }) => ({ name: `${disc.folder ?? ""}${name}`, size })),
    warnings: isKept ? [] : planDiscWarnings(disc, split),
  };
};

/**
 * `disc` saved under `name`: `name.cue`, then `name.bin` or `name (Track N).bin`. A GDI takes `name.gdi` and keeps
 * its track names, which some Dreamcast loaders require. A set in neither layout keeps its BIN names too, which a
 * rewrite replaces. Undefined when a track is missing or another file has a new name.
 */
const renameDisc = <F extends DiscFile>(disc: Disc<F>, name: string): Disc | undefined => {
  if (disc.missing.length) return undefined;
  const isMerged = disc.referenced.length === 1;
  const isPerTrack = disc.referenced.length === disc.tracks.length;
  const isGdi = disc.sheetKind === "gdi";
  const files = disc.files.map((file, index) => {
    if (isGdi || !(isMerged || isPerTrack)) return { name: file.name, size: file.size };
    const suffix = isMerged ? "" : ` (Track ${disc.tracks[index]?.number})`;
    return { name: `${name}${suffix}.${getFileNameExtension(file.name, { stripQuery: false })}`, size: file.size };
  });
  const sheet = { name: `${name}.${disc.sheetKind}`, size: disc.sheet.size };
  if ([sheet, ...files].some((file) => disc.takenNames.has(baseName(file.name)))) return undefined;
  const trackStem = isGdi ? disc.name : undefined;
  return { ...disc, files, name, referenced: files.map((file) => file.name), sheet, trackStem };
};

export type { Disc, DiscOrigin, DiscPlan };
export {
  describeDisc,
  discSize,
  getDiscOrigin,
  hasSplitChoice,
  isDiscSheetName,
  planDiscLayout,
  readDiscSets,
  relateDiscs,
  renameDisc,
};
