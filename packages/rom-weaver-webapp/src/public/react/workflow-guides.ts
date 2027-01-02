import { DOC_SOURCES } from "../../webapp/docs-routing.mjs";
import type { Localizer } from "../../presentation/localization/index.ts";
import type { WorkflowGuide } from "./components/ds/unified-drop-zone.tsx";

/**
 * Each workflow's browser how-to page. The hero help row and the sample-link
 * menu both link it, so the two MUST stay on the same page. Paths are
 * published doc slugs (see `DOC_SOURCES` in `webapp/docs-routing.mjs`).
 */
const WORKFLOW_GUIDES = {
  cheats: { path: "docs/use-cheats", label: "ui.hero.cheatsGuide" },
  apply: { path: "docs/apply-rom-patches", label: "ui.hero.applyGuide" },
  weave: { path: "docs/create-bundles", label: "ui.hero.weaveGuide" },
  checksum: { path: "docs/checksum-roms-browser", label: "ui.hero.checksumGuide" },
  compress: { path: "docs/convert-roms-browser", label: "ui.hero.compressGuide" },
  convert: { path: "docs/convert-files-browser", label: "ui.hero.convertGuide" },
  create: { path: "docs/create-rom-patches", label: "ui.hero.createGuide" },
  extract: { path: "docs/extract-files-browser", label: "ui.hero.extractGuide" },
  identify: { path: "docs/identify-roms-browser", label: "ui.hero.identifyGuide" },
  ppfUndo: { path: "docs/undo-ppf-browser", label: "ui.hero.ppfUndoGuide" },
  playlist: { path: "docs/make-playlist-browser", label: "ui.hero.playlistGuide" },
  save: { path: "docs/edit-game-saves", label: "ui.hero.saveGuide" },
  saveConvert: { path: "docs/convert-game-saves-browser", label: "ui.hero.saveConvertGuide" },
  test: { path: "docs/play-roms", label: "ui.hero.testGuide" },
  trim: { path: "docs/trim-roms-browser", label: "ui.hero.trimGuide" },
} as const satisfies Record<string, WorkflowGuide>;

/** Format-specific how-tos linked beside the Extract guide, for the search queries they answer. */
const EXTRACT_FORMAT_GUIDES = [
  { path: "docs/extract-chd", label: "ui.hero.extractChdGuide" },
  { path: "docs/convert-rvz-to-iso", label: "ui.hero.extractRvzGuide" },
  { path: "docs/extract-z3ds", label: "ui.hero.extractZ3dsGuide" },
] as const satisfies readonly WorkflowGuide[];

/** Format-specific how-tos for Compress. */
const COMPRESS_FORMAT_GUIDES = [
  { path: "docs/convert-to-chd", label: "ui.hero.compressChdGuide" },
  { path: "docs/convert-to-rvz", label: "ui.hero.compressRvzGuide" },
  { path: "docs/convert-to-z3ds", label: "ui.hero.compressZ3dsGuide" },
] as const satisfies readonly WorkflowGuide[];

/** Format-specific how-tos for Convert, beside the ones its Compress and Extract guides cover. */
const CONVERT_FORMAT_GUIDES = [
  { path: "docs/convert-cia-to-cci", label: "ui.hero.convertCiaGuide" },
] as const satisfies readonly WorkflowGuide[];

/** Convert's About guides for format and save conversions. */
const CONVERT_ABOUT_GUIDES = [
  { path: "docs/convert-to-chd", label: "ui.hero.compressChdGuide" },
  { path: "docs/convert-to-rvz", label: "ui.hero.compressRvzGuide" },
  { path: "docs/convert-to-z3ds", label: "ui.hero.compressZ3dsGuide" },
  { path: "docs/convert-cia-to-cci", label: "ui.hero.convertCiaGuide" },
  { path: "docs/convert-wbfs-to-iso", label: "ui.hero.convertWbfsGuide" },
  { path: "docs/convert-ecm-to-bin", label: "ui.hero.convertEcmGuide" },
  { path: "docs/convert-cso-to-iso", label: "ui.hero.convertCsoGuide" },
  { path: "docs/extract-pbp", label: "ui.hero.extractPbpGuide" },
  { path: "docs/merge-bin-cue", label: "ui.hero.mergeBinCueGuide" },
  { path: "docs/convert-game-saves-browser", label: "ui.hero.convertGameSavesGuide" },
] as const satisfies readonly WorkflowGuide[];

/** Save Editor how-tos for the supported games and save conversion. */
const SAVE_EDITOR_GUIDES = [
  { path: "docs/pokemon-save-editor", label: "ui.hero.savePokemonGuide" },
  { path: "docs/zelda-save-editor", label: "ui.hero.saveZeldaGuide" },
  { path: "docs/gba-save-editor", label: "ui.hero.saveGbaGuide" },
  { path: "docs/mario-save-editor", label: "ui.hero.saveMarioGuide" },
  { path: "docs/ps1-save-editor", label: "ui.hero.savePs1Guide" },
  { path: "docs/gamecube-save-editor", label: "ui.hero.saveGamecubeGuide" },
  { path: "docs/ds-save-editor", label: "ui.hero.saveDsGuide" },
  { path: "docs/n64-save-editor", label: "ui.hero.saveN64Guide" },
  { path: "docs/ps2-save-editor", label: "ui.hero.savePs2Guide" },
  { path: "docs/snes-save-editor", label: "ui.hero.saveSnesGuide" },
  { path: "docs/game-save-support", label: "ui.hero.saveSupportGuide" },
  { path: "docs/convert-game-saves-browser", label: "ui.hero.convertGameSavesGuide" },
] as const satisfies readonly WorkflowGuide[];

/** Create's format and patch-format conversion guides. */
const CREATE_EXTRA_GUIDES = [
  { path: "docs/convert-patch-format", label: "ui.hero.convertPatchFormatGuide" },
  { path: "docs/patch-formats", label: "ui.hero.patchFormatsGuide" },
] as const satisfies readonly WorkflowGuide[];

/** Compress's About list: the format guides, led by the BIN/CUE steps inside the CHD guide. */
const COMPRESS_ABOUT_GUIDES = [
  { path: "docs/convert-to-chd#convert-a-bincue-disc-to-chd", label: "ui.hero.compressBinCueGuide" },
  ...COMPRESS_FORMAT_GUIDES,
] as const satisfies readonly WorkflowGuide[];

/** Checksum troubleshooting, lookup, and RetroAchievements guides. */
const CHECKSUM_EXTRA_GUIDES = [
  { path: "docs/fix-checksum-errors", label: "ui.hero.fixChecksumGuide" },
  { path: "docs/search-rom-checksums", label: "ui.hero.searchChecksumGuide" },
  { path: "docs/retroachievements-hash", label: "ui.hero.raHashGuide" },
] as const satisfies readonly WorkflowGuide[];

/** ROM header and checksum-search guides. */
const IDENTIFY_EXTRA_GUIDES = [
  { path: "docs/edit-rom-headers", label: "ui.hero.editHeadersGuide" },
  { path: "docs/search-rom-checksums", label: "ui.hero.searchChecksumGuide" },
] as const satisfies readonly WorkflowGuide[];

/** Format, console, and troubleshooting guides. */
const APPLY_FORMAT_GUIDES = [
  { path: "docs/apply-bps-patch", label: "ui.hero.applyBpsGuide" },
  { path: "docs/apply-ips-patch", label: "ui.hero.applyIpsGuide" },
  { path: "docs/apply-ups-patch", label: "ui.hero.applyUpsGuide" },
  { path: "docs/apply-xdelta-patch", label: "ui.hero.applyXdeltaGuide" },
  { path: "docs/apply-ppf-patch", label: "ui.hero.applyPpfGuide" },
  { path: "docs/patch-gamecube-wii-games", label: "ui.hero.patchGcWiiGuide" },
  { path: "docs/patch-ps2-games", label: "ui.hero.patchPs2Guide" },
  { path: "docs/patch-3ds-roms", label: "ui.hero.patch3dsGuide" },
  { path: "docs/patch-gba-roms", label: "ui.hero.patchGbaGuide" },
  { path: "docs/patch-snes-roms", label: "ui.hero.patchSnesGuide" },
  { path: "docs/patch-nes-roms", label: "ui.hero.patchNesGuide" },
  { path: "docs/patch-ds-roms", label: "ui.hero.patchDsGuide" },
  { path: "docs/patch-ps1-games", label: "ui.hero.patchPs1Guide" },
  { path: "docs/fix-checksum-errors", label: "ui.hero.fixChecksumGuide" },
] as const satisfies readonly WorkflowGuide[];

/** Browser emulator support, console guides, and save management guides. */
const EMULATOR_ABOUT_GUIDES = [
  WORKFLOW_GUIDES.test,
  { path: "docs/emulator-support", label: "ui.hero.emulatorSupportGuide" },
  { path: "docs/play-ps2-games", label: "ui.hero.playPs2Guide" },
  { path: "docs/play-gamecube-wii-games", label: "ui.hero.playGcWiiGuide" },
  { path: "docs/play-3ds-roms", label: "ui.hero.play3dsGuide" },
  { path: "docs/emulator-saves", label: "ui.hero.emulatorSavesGuide" },
  { path: "docs/play-from-folder-or-server", label: "ui.hero.playFolderServerGuide" },
  { path: "docs/test-patched-roms", label: "ui.hero.testPatchedGuide" },
] as const satisfies readonly WorkflowGuide[];

/**
 * The guides in the reader's language: each one that has a translation for `locale`
 * (a lowercase code such as `pt-br`) points at it, and the rest stay as they are.
 * A translation has its own heading anchors, so a section link opens the top of the page.
 */
const localizeGuides = (guides: readonly WorkflowGuide[], locale: string): readonly WorkflowGuide[] =>
  guides.map((guide) => {
    const translation = DOC_SOURCES.find(
      (source) => source.englishSlug === guide.path.split("#", 1)[0] && source.locale?.toLowerCase() === locale,
    );
    return translation ? { ...guide, path: translation.slug } : guide;
  });

/** A guide link's text and language. The text says so when the page is English but the reader's language is not. */
const guideLink = (path: string, text: string, localizer: Localizer): { hrefLang?: string; text: string } => {
  const translated = DOC_SOURCES.some((source) => source.locale && source.slug === path.split("#", 1)[0]);
  if (translated || localizer.locale.split("-", 1)[0] === "en") return { text };
  return { hrefLang: "en", text: localizer.message("ui.docs.inEnglish", { label: text }) };
};

export {
  guideLink,
  localizeGuides,
  APPLY_FORMAT_GUIDES,
  CHECKSUM_EXTRA_GUIDES,
  COMPRESS_ABOUT_GUIDES,
  COMPRESS_FORMAT_GUIDES,
  CONVERT_ABOUT_GUIDES,
  CONVERT_FORMAT_GUIDES,
  CREATE_EXTRA_GUIDES,
  EMULATOR_ABOUT_GUIDES,
  EXTRACT_FORMAT_GUIDES,
  IDENTIFY_EXTRA_GUIDES,
  SAVE_EDITOR_GUIDES,
  WORKFLOW_GUIDES,
};
