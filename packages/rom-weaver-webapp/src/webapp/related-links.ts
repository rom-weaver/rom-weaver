import type { GuidedSample } from "../public/react/guided-sample-start.ts";
import type { MessageId } from "../presentation/localization/catalog.ts";
import type { CreatorMode, RequestedOutput } from "./app-routes.ts";
import type { WORKFLOW_ENTRY_ROUTES } from "./workflow-seo.mjs";
import type { WebappView } from "./webapp-state-types.ts";

/** One tool pointer: a tab to switch to. The renderers mark alpha views from ALPHA_WORKFLOW_VIEWS. */
type RelatedToolLink = {
  entry?: keyof typeof WORKFLOW_ENTRY_ROUTES;
  /** Create mode the link requests with `?mode=`. */
  mode?: CreatorMode;
  /** Output the link asks Compress to select with `?output=`. */
  output?: RequestedOutput;
  hintId?: MessageId;
  labelId: MessageId;
  /** A second link beside the tool that opens it with the practice files staged. */
  sample?: { guide: GuidedSample; labelId: MessageId };
  view: WebappView;
};

/** One guide pointer: a docs slug (see `DOC_SOURCES` in docs-routing.mjs). */
type RelatedGuideLink = {
  slug: string;
};

type RelatedEntry = {
  guide?: RelatedGuideLink;
  /** Up to two tool links, rendered in order. */
  tools: RelatedToolLink[];
};

/**
 * What to point at next, keyed by `WebappView` for a workflow's result panel
 * and by docs slug for a guide's tool links. The two key spaces never collide -
 * every `WebappView` id is a bare word and every docs slug starts with
 * `docs/` or is exactly `docs`.
 */
const RELATED_LINKS: Record<string, RelatedEntry> = {
  "docs/apply-bps-patch": {
    tools: [{ labelId: "ui.docs.toolApply", view: "patcher" }],
  },
  "docs/apply-ips-patch": {
    tools: [{ labelId: "ui.docs.toolApply", view: "patcher" }],
  },
  "docs/apply-ups-patch": {
    tools: [{ labelId: "ui.docs.toolApply", view: "patcher" }],
  },
  "docs/apply-xdelta-patch": {
    tools: [{ labelId: "ui.docs.toolApply", view: "patcher" }],
  },
  "docs/apply-ppf-patch": {
    tools: [{ labelId: "ui.docs.toolApply", view: "patcher" }],
  },
  "docs/patch-gamecube-wii-games": {
    tools: [{ labelId: "ui.docs.toolApply", view: "patcher" }],
  },
  "docs/patch-ps2-games": {
    tools: [{ labelId: "ui.docs.toolApply", view: "patcher" }],
  },
  "docs/patch-3ds-roms": {
    tools: [{ labelId: "ui.docs.toolApply", view: "patcher" }],
  },
  "docs/patch-gba-roms": {
    tools: [{ labelId: "ui.docs.toolApply", view: "patcher" }],
  },
  "docs/patch-snes-roms": {
    tools: [{ labelId: "ui.docs.toolApply", view: "patcher" }],
  },
  "docs/patch-nes-roms": {
    tools: [{ labelId: "ui.docs.toolApply", view: "patcher" }],
  },
  "docs/patch-ds-roms": {
    tools: [{ labelId: "ui.docs.toolApply", view: "patcher" }],
  },
  "docs/patch-ps1-games": {
    tools: [{ labelId: "ui.docs.toolApply", view: "patcher" }],
  },
  "docs/apply-rom-patches": {
    tools: [
      {
        labelId: "ui.docs.toolApply",
        sample: { guide: "apply-sample", labelId: "ui.docs.trySample" },
        view: "patcher",
      },
    ],
  },
  "docs/cli-trim": {
    tools: [{ labelId: "ui.docs.toolTrim", view: "trim" }],
  },
  "docs/create-bundles": {
    tools: [{ labelId: "ui.docs.toolWeave", view: "weave" }],
  },
  "docs/convert-patch-format": {
    tools: [{ labelId: "ui.docs.toolCreate", view: "creator" }],
  },
  "docs/create-rom-patches": {
    tools: [{ labelId: "ui.docs.toolCreate", mode: "rom", view: "creator" }],
  },
  "docs/fix-checksum-errors": {
    tools: [{ labelId: "ui.docs.toolIdentify", view: "identify" }],
  },
  "docs/play-roms": {
    tools: [{ labelId: "ui.docs.toolTest", view: "test" }],
  },
  "docs/play-ps2-games": {
    tools: [{ labelId: "ui.docs.toolTest", view: "test" }],
  },
  "docs/play-gamecube-wii-games": {
    tools: [{ labelId: "ui.docs.toolTest", view: "test" }],
  },
  "docs/play-3ds-roms": {
    tools: [{ labelId: "ui.docs.toolTest", view: "test" }],
  },
  "docs/emulator-support": {
    tools: [{ labelId: "ui.docs.toolTest", view: "test" }],
  },
  "docs/emulator-saves": {
    tools: [{ labelId: "ui.docs.toolTest", view: "test" }],
  },
  "docs/play-from-folder-or-server": {
    tools: [{ labelId: "ui.docs.toolTest", view: "test" }],
  },
  "docs/test-patched-roms": {
    tools: [{ labelId: "ui.docs.toolApply", view: "patcher" }],
  },
  "docs/checksum-roms-browser": {
    tools: [{ labelId: "ui.docs.toolChecksum", view: "checksum" }],
  },
  "docs/retroachievements-hash": {
    tools: [{ labelId: "ui.docs.toolChecksum", view: "checksum" }],
  },
  "docs/convert-cso-to-iso": {
    tools: [{ labelId: "ui.docs.toolExtract", view: "extract" }],
  },
  "docs/convert-ecm-to-bin": {
    tools: [{ labelId: "ui.docs.toolExtract", view: "extract" }],
  },
  "docs/convert-files-browser": {
    tools: [{ labelId: "ui.docs.toolConvert", view: "convert" }],
  },
  "docs/merge-bin-cue": {
    tools: [{ labelId: "ui.docs.toolConvert", view: "convert" }],
  },
  "docs/convert-game-saves-browser": {
    tools: [{ entry: "convert-save", labelId: "ui.docs.toolConvertSave", view: "convert" }],
  },
  "docs/convert-roms-browser": {
    tools: [{ labelId: "ui.docs.toolCompress", view: "compress" }],
  },
  "docs/convert-cia-to-cci": {
    tools: [{ labelId: "ui.docs.toolConvert", view: "convert" }],
  },
  "docs/convert-rvz-to-iso": {
    tools: [{ labelId: "ui.docs.toolExtract", view: "extract" }],
  },
  "docs/convert-wbfs-to-iso": {
    tools: [{ labelId: "ui.docs.toolExtract", view: "extract" }],
  },
  "docs/convert-to-chd": {
    tools: [{ labelId: "ui.docs.toolCompress", output: "chd", view: "compress" }],
  },
  "docs/convert-to-rvz": {
    tools: [{ labelId: "ui.docs.toolCompress", view: "compress" }],
  },
  "docs/convert-to-z3ds": {
    tools: [{ labelId: "ui.docs.toolCompress", view: "compress" }],
  },
  "docs/create-game-saves-browser": {
    tools: [{ labelId: "ui.docs.toolSave", view: "save-editor" }],
  },
  "docs/edit-game-saves": {
    tools: [{ labelId: "ui.docs.toolSave", view: "save-editor" }],
  },
  "docs/pokemon-save-editor": {
    tools: [{ labelId: "ui.docs.toolSave", view: "save-editor" }],
  },
  "docs/zelda-save-editor": {
    tools: [{ labelId: "ui.docs.toolSave", view: "save-editor" }],
  },
  "docs/gba-save-editor": {
    tools: [{ labelId: "ui.docs.toolSave", view: "save-editor" }],
  },
  "docs/mario-save-editor": {
    tools: [{ labelId: "ui.docs.toolSave", view: "save-editor" }],
  },
  "docs/ps1-save-editor": {
    tools: [{ labelId: "ui.docs.toolSave", view: "save-editor" }],
  },
  "docs/gamecube-save-editor": {
    tools: [{ labelId: "ui.docs.toolSave", view: "save-editor" }],
  },
  "docs/ds-save-editor": {
    tools: [{ labelId: "ui.docs.toolSave", view: "save-editor" }],
  },
  "docs/n64-save-editor": {
    tools: [{ labelId: "ui.docs.toolSave", view: "save-editor" }],
  },
  "docs/ps2-save-editor": {
    tools: [{ labelId: "ui.docs.toolSave", view: "save-editor" }],
  },
  "docs/snes-save-editor": {
    tools: [{ labelId: "ui.docs.toolSave", view: "save-editor" }],
  },
  "docs/extract-chd": {
    tools: [{ labelId: "ui.docs.toolExtract", view: "extract" }],
  },
  "docs/extract-pbp": {
    tools: [{ labelId: "ui.docs.toolExtract", view: "extract" }],
  },
  "docs/extract-files-browser": {
    tools: [{ labelId: "ui.docs.toolExtract", view: "extract" }],
  },
  "docs/extract-z3ds": {
    tools: [{ labelId: "ui.docs.toolExtract", view: "extract" }],
  },
  "docs/get-started": {
    tools: [{ labelId: "ui.docs.toolApply", view: "patcher" }],
  },
  "docs/edit-rom-headers": {
    tools: [{ labelId: "ui.docs.toolIdentify", view: "identify" }],
  },
  "docs/identify-roms-browser": {
    tools: [{ labelId: "ui.docs.toolIdentify", view: "identify" }],
  },
  "docs/patch-compressed-disc": {
    tools: [{ labelId: "ui.docs.toolApply", view: "patcher" }],
  },
  "docs/make-playlist-browser": {
    tools: [{ labelId: "ui.docs.toolPlaylist", view: "playlist" }],
  },
  "docs/search-rom-checksums": {
    tools: [{ labelId: "ui.docs.toolIdentify", view: "identify" }],
  },
  "docs/trim-roms-browser": {
    tools: [{ labelId: "ui.docs.toolTrim", view: "trim" }],
  },
  "docs/undo-ppf-browser": {
    tools: [{ labelId: "ui.docs.toolUndo", view: "ppf-undo" }],
  },
  "docs/use-cheats": {
    tools: [
      { entry: "apply-cheats", labelId: "ui.docs.toolApplyCheats", view: "patcher" },
      { entry: "create-rom-cheat-patch", labelId: "ui.docs.toolCreateCheats", view: "creator" },
    ],
  },
  "not-found": {
    // The page's own buttons already link Apply and the docs home.
    guide: { slug: "docs/faq" },
    tools: [{ labelId: "ui.related.testTool", view: "test" }],
  },
};

export { RELATED_LINKS };
