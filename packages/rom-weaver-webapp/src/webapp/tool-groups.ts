import type { NavGroup } from "./components/shell-nav.tsx";
import type { TOOL_LABEL_IDS } from "./tool-label-ids.ts";

type ToolSlug = keyof typeof TOOL_LABEL_IDS;

/** Every tool page by slug, under its group heading. The menu and Home show the groups and tools in this order. */
const TOOL_GROUPS: readonly { group: Exclude<NavGroup, "project">; slugs: readonly ToolSlug[] }[] = [
  { group: "patches", slugs: ["apply-rom-patches", "create-rom-patch", "weave-rom-patches", "ppf-undo"] },
  { group: "cheats", slugs: ["apply-cheats", "create-rom-cheat-patch"] },
  {
    group: "roms",
    slugs: ["identify-rom", "trim-rom", "create-m3u-playlist", "rom-emulator", "rom-save-editor"],
  },
  { group: "files", slugs: ["file-checksum", "compress-files", "convert-files", "convert-save", "extract-files"] },
];

export { TOOL_GROUPS };
export type { ToolSlug };
