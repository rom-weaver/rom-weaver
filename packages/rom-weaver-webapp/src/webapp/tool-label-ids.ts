import type { MessageId } from "../presentation/localization/catalog.ts";

/** The name of each tool page in the menu, in Find and on its Home tile, keyed by its slug. */
const TOOL_LABEL_IDS = {
  "apply-rom-patches": "ui.nav.tool.apply",
  "create-rom-patch": "ui.nav.tool.create",
  "weave-rom-patches": "ui.find.weavesApplyPatch",
  "ppf-undo": "ui.nav.tool.ppfUndo",
  "identify-rom": "ui.nav.tool.identify",
  "file-checksum": "ui.nav.tool.checksum",
  "compress-files": "ui.nav.tool.compress",
  "convert-files": "ui.nav.tool.convert",
  "extract-files": "ui.nav.tool.extract",
  "trim-rom": "ui.nav.tool.trim",
  "create-m3u-playlist": "ui.nav.tool.playlist",
  "rom-emulator": "ui.nav.tool.emulator",
  "rom-save-editor": "ui.nav.tool.saveEditor",
  "apply-cheats": "ui.nav.tool.applyCheats",
  "create-rom-cheat-patch": "ui.nav.tool.createCheatPatch",
  "convert-save": "ui.nav.tool.convertSave",
} as const satisfies Record<string, MessageId>;

export { TOOL_LABEL_IDS };
