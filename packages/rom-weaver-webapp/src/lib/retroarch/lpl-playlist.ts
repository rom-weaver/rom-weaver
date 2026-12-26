/**
 * RetroArch JSON playlists (`.lpl`) built from Identify results. The CLI's `playlist`
 * (`crates/rom-weaver-cli/src/lpl.rs`) writes the same playlist to a `.lpl` output; both follow
 * `crates/rom-weaver-cli/tests/fixtures/retroarch-lpl-cases.json`, so a rule changed here MUST
 * change there too.
 */
import type { RetroArchPlaylist, RetroArchPlaylistItem } from "../../wasm/generated/rom-weaver-rust-types.d.ts";

const LPL_SUFFIX = ".lpl";
const PLAYLIST_VERSION = "1.5";
/** The core RetroArch's own scanner writes for a game with no core chosen. */
const DETECT_CORE = "DETECT";
/** The CRC field RetroArch writes for a game it has no checksum for. */
const NO_CRC32 = "00000000|crc";
// Control characters cannot name a file, and a slash would make the name a path.
const INVALID_DB_NAME_CHARACTER = /[/\\\p{Cc}]/u;

/** One ROM Identify hashed in a file: its CRC32 and the title of each database match. */
type IdentifiedRom = { crc32: string | null; titles: readonly string[] };

/** A file to list: its name, where it is on the device, and the ROMs Identify found in it. */
type LplFile = { input: string; path: string; roms: readonly IdentifiedRom[] };

type LplPlaylistPlan =
  /** `unidentified` lists the files labeled with their file names. */
  | { status: "ready"; playlist: RetroArchPlaylist; text: string; unidentified: string[] }
  /** Identify could not name these files, and they were not allowed in. */
  | { status: "unidentified"; files: string[] }
  /** Two files give this device path. */
  | { status: "duplicate"; path: string };

const hasLplSuffix = (name: string) => name.toLowerCase().endsWith(LPL_SUFFIX);

/** `name` as RetroArch's `db_name`, trimmed and ending in `.lpl`; null when it cannot name a file. */
const lplDbName = (name: string): string | null => {
  const trimmed = name.trim();
  if (trimmed === "" || trimmed === "." || trimmed === ".." || INVALID_DB_NAME_CHARACTER.test(trimmed)) return null;
  return hasLplSuffix(trimmed) ? trimmed : `${trimmed}${LPL_SUFFIX}`;
};

/** `fileName` inside the device folder `prefix`, joined with the separator `prefix` uses. */
const lplDevicePath = (prefix: string, fileName: string) => {
  const folder = prefix.trim();
  if (folder.endsWith("/") || folder.endsWith("\\")) return `${folder}${fileName}`;
  const separator = folder.includes("\\") && !folder.includes("/") ? "\\" : "/";
  return `${folder}${separator}${fileName}`;
};

/** The title of a file holding one ROM whose matches all share one title, with that ROM's CRC32. */
const identifiedGame = (roms: readonly IdentifiedRom[]) => {
  const [rom] = roms;
  if (roms.length !== 1 || !rom) return null;
  const [title, ...others] = rom.titles;
  if (title === undefined || others.some((other) => other !== title)) return null;
  return { crc32: rom.crc32, label: title };
};

/** The label RetroArch's manual scan gives a file: its name without the last extension. */
const fileNameLabel = (fileName: string) => {
  const dot = fileName.lastIndexOf(".");
  return dot > 0 ? fileName.slice(0, dot) : fileName;
};

const crc32Field = (crc32: string | null) => (crc32 === null ? NO_CRC32 : `${crc32.toUpperCase()}|crc`);

const firstDuplicatePath = (files: readonly LplFile[]) => {
  const seen = new Set<string>();
  for (const { path } of files) {
    if (seen.has(path)) return path;
    seen.add(path);
  }
  return null;
};

/** The label and CRC32 to list `file` under. That is Identify's title, or its file name when Identify cannot name it. */
const listedGame = (file: LplFile) => {
  const game = identifiedGame(file.roms);
  if (game) return { ...game, identified: true };
  const [onlyRom] = file.roms.length === 1 ? file.roms : [];
  return { crc32: onlyRom?.crc32 ?? null, identified: false, label: fileNameLabel(file.input) };
};

/** RetroArch writes two-space indented JSON; this gives the CLI's bytes for the same playlist. */
const renderLplPlaylist = (playlist: RetroArchPlaylist) => `${JSON.stringify(playlist, null, 2)}\n`;

type BuildLplPlaylistInput = {
  files: readonly LplFile[];
  /** A name `lplDbName` accepted. */
  dbName: string;
  /** List files Identify cannot name under their file names instead of refusing them. */
  allowUnidentified: boolean;
};

/** The playlist of `files`, in order, or why it cannot be written. */
const buildLplPlaylist = ({ allowUnidentified, dbName, files }: BuildLplPlaylistInput): LplPlaylistPlan => {
  const duplicate = firstDuplicatePath(files);
  if (duplicate !== null) return { path: duplicate, status: "duplicate" };
  const listed = files.map((file) => ({ file, game: listedGame(file) }));
  const unidentified = listed.filter(({ game }) => !game.identified).map(({ file }) => file.input);
  if (unidentified.length > 0 && !allowUnidentified) return { files: unidentified, status: "unidentified" };
  // Keys follow RetroArch's writer order, the same as the CLI's serde order. Both write the same bytes.
  const items = listed.map(({ file, game }): RetroArchPlaylistItem => ({
    path: file.path,
    label: game.label,
    core_path: DETECT_CORE,
    core_name: DETECT_CORE,
    crc32: crc32Field(game.crc32),
    db_name: dbName,
  }));
  const playlist: RetroArchPlaylist = {
    version: PLAYLIST_VERSION,
    default_core_path: "",
    default_core_name: "",
    label_display_mode: 0,
    right_thumbnail_mode: 0,
    left_thumbnail_mode: 0,
    thumbnail_match_mode: 0,
    sort_mode: 0,
    items,
  };
  return { playlist, status: "ready", text: renderLplPlaylist(playlist), unidentified };
};

export { buildLplPlaylist, lplDbName, lplDevicePath };
export type { LplFile, LplPlaylistPlan };
