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

// Raw and wrapper extensions come from Rust (`RAW_SAVE_FILE_EXTENSIONS`, `SaveContainerKind::file_extensions`).
const SAVE_CONTAINERS = ROM_WEAVER_SAVE_FILE_EXTENSIONS.containers;
type SaveContainerId = (typeof SAVE_CONTAINERS)[number]["id"];
const saveContainerExtensions = (isGroup: (id: SaveContainerId) => boolean): string[] =>
  SAVE_CONTAINERS.filter((container) => isGroup(container.id)).flatMap((container) => [...container.extensions]);
const isGameSharkSpContainer = (id: SaveContainerId): boolean =>
  id === "shark_port_save" || id === "gameshark_sp_snapshot";
const SAVE_SUPPORTED_FILES = [
  { extensions: ROM_WEAVER_SAVE_FILE_EXTENSIONS.raw, labelId: "ui.saves.editor.supported.raw" },
  { extensions: saveContainerExtensions(isGameSharkSpContainer), labelId: "ui.saves.editor.supported.gamesharkSp" },
  {
    extensions: saveContainerExtensions((id) => !isGameSharkSpContainer(id)),
    labelId: "ui.saves.editor.supported.wrappers",
  },
] as const;

/** Every raw save and save wrapper the Save Editor opens. */
const SAVE_EDITOR_EXTENSIONS: readonly string[] = SAVE_SUPPORTED_FILES.flatMap((group) => [...group.extensions]);

export {
  IDENTIFY_SUPPORTED_FILES,
  PLAYLIST_DISC_EXTENSIONS,
  PPF_UNDO_SUPPORTED_FILES,
  SAVE_EDITOR_EXTENSIONS,
  SAVE_SUPPORTED_FILES,
  TEST_COMPANION_EXTENSIONS,
  TEST_SUPPORTED_FILES,
};
