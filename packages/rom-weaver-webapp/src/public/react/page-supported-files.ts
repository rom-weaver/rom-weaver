import { ROM_WEAVER_SAVE_FILE_EXTENSIONS } from "../../wasm/generated/rom-weaver-format-metadata.ts";
import { ARCHIVE_FILE_EXTENSIONS, ROM_FILE_EXTENSIONS } from "./file-classification.ts";

/**
 * What the file pickers advertise, for the pages that drop routing can turn files away from. A unit test
 * checks that each page's routing rule accepts its own list. Free of React so that test can import it.
 */

const IDENTIFY_SUPPORTED_FILES = [
  { extensions: ROM_FILE_EXTENSIONS, label: "ROMs" },
  { extensions: ARCHIVE_FILE_EXTENSIONS, label: "Archives & containers" },
] as const;

const PLAYLIST_DISC_EXTENSIONS = ["cue", "gdi", "ccd", "mds", "chd", "iso", "cso", "pbp", "rvz"] as const;

const PPF_UNDO_SUPPORTED_FILES = [
  { extensions: ROM_FILE_EXTENSIONS, label: "Patched ROMs" },
  { extensions: ["ppf"], label: "PPF3 patches" },
  { extensions: ARCHIVE_FILE_EXTENSIONS, label: "Archives & containers" },
] as const;

const TEST_SUPPORTED_FILES = [
  { extensions: ROM_FILE_EXTENSIONS, label: "ROMs" },
  { extensions: ["zip", "7z"], label: "Archives" },
] as const;

/** Files the Test picker also takes beside a game, such as MSU-1 audio. */
const TEST_COMPANION_EXTENSIONS = ["msu", "pcm", "msu1", "json"] as const;

/** Every raw save and save wrapper the Save Editor opens. */
const SAVE_EDITOR_EXTENSIONS: readonly string[] = [
  ...ROM_WEAVER_SAVE_FILE_EXTENSIONS.raw,
  ...ROM_WEAVER_SAVE_FILE_EXTENSIONS.containers.flatMap((container) => [...container.extensions]),
];

export {
  IDENTIFY_SUPPORTED_FILES,
  PLAYLIST_DISC_EXTENSIONS,
  PPF_UNDO_SUPPORTED_FILES,
  SAVE_EDITOR_EXTENSIONS,
  TEST_COMPANION_EXTENSIONS,
  TEST_SUPPORTED_FILES,
};
