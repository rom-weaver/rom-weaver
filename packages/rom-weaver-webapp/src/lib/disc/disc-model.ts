import { parseCueFile } from "../../workers/protocol/cue-file-utils.ts";
import { getBaseFileName, getFileNameWithoutExtension } from "../input/path-utils.ts";

/** `size` is null while the file that holds the track is missing. */
type DiscTrack = { audio: boolean; number: number; size: number | null };

/** The file a disc was unpacked from. Absent for a loose CUE or GDI set. */
type DiscOrigin = { fileName: string; kind: "archive" | "chd" | "pbp" };

/** What a disc needs to know about a sheet or track file. A `File` is one. */
type DiscFile = { name: string; size: number };

/** One disc as its CUE or GDI sheet describes it, with the track files that were supplied for it. */
type Disc<F extends DiscFile = DiscFile> = {
  dreamcast: boolean;
  files: F[];
  hasIndex00: boolean;
  missing: string[];
  name: string;
  /** Track files the sheet names, missing ones included. */
  referenced: string[];
  sheet: F;
  sheetKind: "cue" | "gdi";
  tracks: DiscTrack[];
};

type DiscWarning = "dreamcastMerge" | "noIndex00";

/** What a disc becomes with the split switch off or on. */
type DiscPlan = {
  /** Whether the BIN files have to be rewritten. */
  changed: boolean;
  outputBins: number;
  outputs: { name: string; size: number | null }[];
  warnings: DiscWarning[];
};

/** A sheet entry before its size is known. */
type SheetTrack = { audio: boolean; file: string; number: number; sectorBytes: number; startFrames: number };

const SHEET_NAME_PATTERN = /\.(cue|gdi)$/i;
const CUE_HIGH_DENSITY_PATTERN = /^\s*REM\s+HIGH-DENSITY AREA\b/im;
const CUE_INDEX_PATTERN = /^\s*INDEX\s+0[01]\s+(\d+):(\d+):(\d+)/i;
const CUE_TRACK_PATTERN = /^\s*TRACK\s+\d+/i;
const GDI_LINE_PATTERN = /^\s*(\d+)\s+\d+\s+(\d+)\s+(\d+)\s+(?:"([^"]*)"|(\S+))\s+(\d+)/;
const FRAMES_PER_SECOND = 75;
const RAW_SECTOR_BYTES = 2352;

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
    const [, number, type, sectorBytes, quoted, bare, offset] = match;
    tracks.push({
      audio: type === "0",
      file: quoted ?? bare ?? "",
      number: Number(number),
      sectorBytes: Number(sectorBytes),
      // A GDI names each track's byte offset in its file.
      startFrames: Number(offset) / Number(sectorBytes),
    });
  }
  return { dreamcast: true, hasIndex00: false, tracks };
};

/** A track runs to the next track on its file, else to the end of the file. Files may interleave. */
const measureTracks = (tracks: SheetTrack[], files: Map<string, DiscFile>): DiscTrack[] => {
  const ends = new Map<string, number>();
  return tracks.map((track, index) => {
    const file = files.get(baseName(track.file));
    const start = ends.get(track.file) ?? 0;
    const next = tracks.slice(index + 1).find((later) => later.file === track.file);
    const framedSize = (length: number) =>
      next ? (next.startFrames - track.startFrames) * track.sectorBytes : length - start;
    const size = file ? framedSize(file.size) : null;
    ends.set(track.file, start + (size ?? 0));
    return { audio: track.audio, number: track.number, size };
  });
};

const describeDisc = <F extends DiscFile>(sheet: F, text: string, supplied: F[]): Disc<F> => {
  const sheetKind = /\.gdi$/i.test(sheet.name) ? "gdi" : "cue";
  const parsed = sheetKind === "gdi" ? readGdiTracks(text) : readCueTracks(text);
  const byName = new Map(supplied.map((file) => [baseName(file.name), file]));
  const referenced = [...new Set(parsed.tracks.map((track) => track.file))];
  return {
    dreamcast: parsed.dreamcast,
    files: referenced.flatMap((name) => byName.get(baseName(name)) ?? []),
    hasIndex00: parsed.hasIndex00,
    missing: referenced.filter((name) => !byName.has(baseName(name))),
    name: getFileNameWithoutExtension(sheet.name),
    referenced,
    sheet,
    sheetKind,
    tracks: measureTracks(parsed.tracks, byName),
  };
};

/** Group files into discs by the sheets among them. `others` belong to no sheet. */
const readDiscSets = async (files: File[]): Promise<{ discs: Disc<File>[]; others: File[] }> => {
  const sheets = files.filter((file) => isDiscSheetName(file.name));
  const supplied = files.filter((file) => !isDiscSheetName(file.name));
  const described = await Promise.all(sheets.map(async (sheet) => describeDisc(sheet, await sheet.text(), supplied)));
  // A sheet with no readable track is an ordinary file.
  const discs = described.filter((disc) => disc.tracks.length);
  const used = new Set<File>(discs.flatMap((disc) => [disc.sheet, ...disc.files]));
  return { discs, others: files.filter((file) => !used.has(file)) };
};

const discSize = (disc: Disc): number => disc.tracks.reduce((total, track) => total + (track.size ?? 0), 0);

/** A one-track disc has one BIN either way. */
const hasSplitChoice = (discs: Disc[]): boolean => discs.some((disc) => disc.tracks.length > 1);

const planDiscWarnings = (disc: Disc, split: boolean): DiscWarning[] => {
  if (!split) return disc.dreamcast && disc.referenced.length > 1 ? ["dreamcastMerge"] : [];
  const splitsAFile = disc.referenced.length < disc.tracks.length;
  return disc.sheetKind === "cue" && splitsAFile && !disc.hasIndex00 ? ["noIndex00"] : [];
};

/** `alwaysWritten` is for a run that writes the files anew even when the layout stays the same. */
const planDiscLayout = (disc: Disc, split: boolean, alwaysWritten = false): DiscPlan => {
  const outputBins = split ? disc.tracks.length : 1;
  const changed = disc.referenced.length !== outputBins;
  const warnings = planDiscWarnings(disc, split);
  if (!(changed || alwaysWritten)) {
    const outputs = [disc.sheet, ...disc.files].map((file) => ({ name: file.name, size: file.size }));
    return { changed, outputBins, outputs, warnings };
  }
  const sheetExtension = split && disc.sheetKind === "gdi" ? "gdi" : "cue";
  const bins = split
    ? disc.tracks.map((track) => ({ name: `${disc.name} (Track ${track.number}).bin`, size: track.size }))
    : [{ name: `${disc.name}.bin`, size: discSize(disc) }];
  return { changed, outputBins, outputs: [{ name: `${disc.name}.${sheetExtension}`, size: null }, ...bins], warnings };
};

export type { Disc, DiscOrigin, DiscPlan };
export { describeDisc, discSize, getDiscOrigin, hasSplitChoice, isDiscSheetName, planDiscLayout, readDiscSets };
