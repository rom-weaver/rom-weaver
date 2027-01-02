import { readExtensionlessRoutePath } from "./app-route-path.mjs";
import { createSocialImageMetadata, SITE_NAME } from "./workflow-seo.mjs";

const SITE_ORIGIN = "https://rom-weaver.com";

/**
 * A sample command's URL: the production origin followed by exactly one path
 * segment. Longer paths and origins that merely start with the host
 * (`rom-weaver.com.example`) are not samples. Guides and Markdown alternates
 * both retarget these inside code blocks only.
 */
const SAMPLE_URL_PATTERN = new RegExp(
  `${SITE_ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/([A-Za-z0-9._-]+)(?![A-Za-z0-9._~%/-])`,
  "g",
);

/**
 * Practice files that live in the repository and are served by the site at the
 * same path, so guides can link them relatively and work on GitHub and on any
 * deployment. The build serves exactly these (scripts/vite-config/root-static-assets.mjs).
 */
const SITE_SAMPLE_PATHS = Object.freeze([
  "docs/samples/compressed-disc/practice-disc.chd",
  "docs/samples/compressed-disc/01-first.bps",
  "docs/samples/compressed-disc/02-second.bps",
  "docs/samples/practice-patches/hello-to-rom.bps",
  "docs/samples/practice-patches/hello-to-rom.ips",
  "docs/samples/practice-patches/hello-to-rom.ups",
  "docs/samples/practice-patches/hello-to-rom.xdelta",
  "docs/samples/practice-discs/practice-disc.rvz",
  "docs/samples/practice-discs/practice-cartridge.zcci",
  "docs/samples/practice-discs/practice-package.cia",
]);

/** @param {string} repositoryPath path from the repository root, without a leading slash */
const siteSamplePath = (repositoryPath) => (SITE_SAMPLE_PATHS.includes(repositoryPath) ? `/${repositoryPath}` : null);

/**
 * @typedef {{
 *   file: string,
 *   audience?: "browser" | "cli",
 *   editable?: false,
 *   englishSlug?: string,
 *   group?: string,
 *   label: string,
 *   locale?: string,
 *   metaTitle?: string,
 *   noindex?: true,
 *   slug: string,
 * }} DocSource
 *
 * A guide with a `locale` is a translation of the English guide at `englishSlug`.
 * Translations are published, prerendered, and listed in the sitemap, search,
 * `llms.txt`, and the MCP docs list, but stay out of the English-only shelves
 * and reading order.
 */

/** @type {readonly DocSource[]} */
const DOC_SOURCES = Object.freeze([
  Object.freeze({ file: "README.md", label: "Overview", slug: "docs" }),
  Object.freeze({ file: "faq.md", label: "FAQ", slug: "docs/faq" }),
  Object.freeze({
    audience: "browser",
    file: "tutorials/first-patch.md",
    label: "Apply your first patch (browser)",
    slug: "docs/get-started",
  }),
  Object.freeze({
    audience: "browser",
    file: "tutorials/patch-compressed-disc.md",
    label: "Patch a compressed disc",
    slug: "docs/patch-compressed-disc",
  }),
  Object.freeze({
    audience: "cli",
    file: "tutorials/cli-first-weave.md",
    label: "Apply your first patch (CLI)",
    slug: "docs/cli-get-started",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/apply-rom-patches.md",
    label: "Apply patches (browser)",
    slug: "docs/apply-rom-patches",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/apply-bps-patch-browser.md",
    label: "Apply a BPS patch (browser)",
    metaTitle: "BPS patcher online: apply BPS patch to ROM",
    slug: "docs/apply-bps-patch",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/apply-ips-patch-browser.md",
    label: "Apply an IPS patch (browser)",
    metaTitle: "IPS patcher online: apply IPS & IPS32 to ROM",
    slug: "docs/apply-ips-patch",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/apply-ups-patch-browser.md",
    label: "Apply a UPS patch (browser)",
    metaTitle: "UPS patcher online: apply UPS patch to ROM",
    slug: "docs/apply-ups-patch",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/apply-xdelta-patch-browser.md",
    label: "Apply an xdelta patch (browser)",
    metaTitle: "xdelta patcher online: apply to ROM or ISO",
    slug: "docs/apply-xdelta-patch",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/apply-ppf-patch-browser.md",
    label: "Apply a PPF patch (browser)",
    metaTitle: "PPF patcher online: apply PPF to PS1 & PS2 ISO",
    slug: "docs/apply-ppf-patch",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/patch-gamecube-wii-games-browser.md",
    label: "Patch a GameCube or Wii game (browser)",
    metaTitle: "GameCube & Wii patcher: ISO, RVZ & WBFS",
    slug: "docs/patch-gamecube-wii-games",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/patch-ps2-games-browser.md",
    label: "Patch a PS2 game (browser)",
    metaTitle: "PS2 ISO patcher online: patch ISO & CHD",
    slug: "docs/patch-ps2-games",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/patch-3ds-roms-browser.md",
    label: "Patch a 3DS ROM (browser)",
    metaTitle: "3DS ROM patcher online: patch .3ds & Z3DS",
    slug: "docs/patch-3ds-roms",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/patch-gba-roms-browser.md",
    label: "Patch a GBA ROM (browser)",
    metaTitle: "GBA ROM patcher online: patch .gba ROMs",
    slug: "docs/patch-gba-roms",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/patch-snes-roms-browser.md",
    label: "Patch a SNES ROM (browser)",
    metaTitle: "SNES ROM patcher online: patch .sfc & .smc",
    slug: "docs/patch-snes-roms",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/patch-nes-roms-browser.md",
    label: "Patch an NES ROM (browser)",
    metaTitle: "NES ROM patcher online: patch .nes ROMs",
    slug: "docs/patch-nes-roms",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/patch-ds-roms-browser.md",
    label: "Patch a Nintendo DS ROM (browser)",
    metaTitle: "NDS ROM patcher online: patch .nds ROMs",
    slug: "docs/patch-ds-roms",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/patch-ps1-games-browser.md",
    label: "Patch a PlayStation 1 game (browser)",
    metaTitle: "PS1 ROM patcher online: BIN/CUE, CHD & PPF",
    slug: "docs/patch-ps1-games",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/use-browser-cheats.md",
    label: "Use cheats (browser)",
    slug: "docs/use-cheats",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/create-rom-patches.md",
    label: "Create patches (browser)",
    slug: "docs/create-rom-patches",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/convert-patch-format-browser.md",
    label: "Convert patch formats (browser)",
    slug: "docs/convert-patch-format",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/create-bundles.md",
    label: "Create weaves (browser)",
    slug: "docs/create-bundles",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/test-roms-in-browser.md",
    label: "Play and test ROMs (browser)",
    slug: "docs/play-roms",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/play-ps2-games-browser.md",
    label: "Play PS2 games (browser)",
    slug: "docs/play-ps2-games",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/play-gamecube-wii-games-browser.md",
    label: "Play GameCube and Wii games (browser)",
    slug: "docs/play-gamecube-wii-games",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/play-3ds-roms-browser.md",
    label: "Play Nintendo 3DS ROMs (browser)",
    slug: "docs/play-3ds-roms",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/emulator-saves-browser.md",
    label: "Save and back up in the Emulator (browser)",
    slug: "docs/emulator-saves",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/play-roms-from-folder-or-server.md",
    label: "Play from a folder or server (browser)",
    slug: "docs/play-from-folder-or-server",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/test-patched-roms-browser.md",
    label: "Test a patched ROM (browser)",
    slug: "docs/test-patched-roms",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/identify-roms-browser.md",
    label: "Identify ROMs (browser)",
    slug: "docs/identify-roms-browser",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/edit-rom-headers-browser.md",
    label: "Edit ROM headers (browser)",
    metaTitle: "Edit ROM headers & convert N64 byte order",
    slug: "docs/edit-rom-headers",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/checksum-roms-browser.md",
    label: "Checksum files (browser)",
    slug: "docs/checksum-roms-browser",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/retroachievements-hash-browser.md",
    label: "Calculate a RetroAchievements hash (browser)",
    slug: "docs/retroachievements-hash",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/search-rom-checksums-browser.md",
    label: "Search ROM checksums (browser)",
    metaTitle: "ROM hash/checksum checker: CRC32, MD5, SHA-1",
    slug: "docs/search-rom-checksums",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/extract-files-browser.md",
    label: "Extract files (browser)",
    slug: "docs/extract-files-browser",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/convert-roms-browser.md",
    label: "Compress ROMs (browser)",
    slug: "docs/convert-roms-browser",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/convert-files-browser.md",
    label: "Convert ROMs and disc images (browser)",
    slug: "docs/convert-files-browser",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/convert-rvz-to-iso-browser.md",
    label: "Decompress RVZ to ISO (browser)",
    slug: "docs/convert-rvz-to-iso",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/convert-wbfs-to-iso-browser.md",
    label: "Decompress WBFS, GCZ, WIA, or CISO to ISO (browser)",
    slug: "docs/convert-wbfs-to-iso",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/convert-ecm-to-bin-browser.md",
    label: "Decode ECM to BIN (browser)",
    slug: "docs/convert-ecm-to-bin",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/convert-cso-to-iso-browser.md",
    label: "Decompress CSO or ZSO to ISO (browser)",
    slug: "docs/convert-cso-to-iso",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/extract-pbp-browser.md",
    label: "Extract PlayStation PBP to BIN and CUE (browser)",
    slug: "docs/extract-pbp",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/merge-bin-cue-browser.md",
    label: "Merge or split BIN/CUE discs (browser)",
    slug: "docs/merge-bin-cue",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/extract-chd-browser.md",
    label: "Decompress CHD (browser)",
    slug: "docs/extract-chd",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/convert-to-chd-browser.md",
    label: "Compress ISO or BIN/CUE to CHD (browser)",
    slug: "docs/convert-to-chd",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/convert-to-rvz-browser.md",
    label: "ISO to RVZ (browser)",
    slug: "docs/convert-to-rvz",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/convert-to-z3ds-browser.md",
    label: "Nintendo 3DS to Z3DS (browser)",
    slug: "docs/convert-to-z3ds",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/extract-z3ds-browser.md",
    label: "Extract Z3DS files (browser)",
    metaTitle: "Z3DS, ZCCI, .3ds & .cci to CCI online",
    slug: "docs/extract-z3ds",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/convert-cia-to-cci-browser.md",
    label: "CIA to CCI (browser)",
    slug: "docs/convert-cia-to-cci",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/trim-roms-browser.md",
    label: "Trim ROMs (browser)",
    slug: "docs/trim-roms-browser",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/make-playlist-browser.md",
    label: "Make M3U playlists (browser)",
    slug: "docs/make-playlist-browser",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/undo-ppf-browser.md",
    label: "Undo PPF (browser)",
    slug: "docs/undo-ppf-browser",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/browser-settings.md",
    label: "Settings and offline use",
    slug: "docs/browser-settings",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/fix-checksum-errors.md",
    label: "Fix checksum errors",
    metaTitle: "Fix source ROM checksum mismatch: RomPatcher.js",
    slug: "docs/fix-checksum-errors",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/edit-game-saves.md",
    label: "Edit a game save (browser)",
    slug: "docs/edit-game-saves",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/create-game-saves-browser.md",
    label: "Create game saves (browser)",
    slug: "docs/create-game-saves-browser",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/convert-game-saves-browser.md",
    label: "Convert game saves (browser)",
    slug: "docs/convert-game-saves-browser",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/edit-pokemon-saves-browser.md",
    label: "Edit Pokémon saves (browser)",
    metaTitle: "Pokémon Save Editor Online (Gen 1-6)",
    slug: "docs/pokemon-save-editor",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/edit-zelda-saves-browser.md",
    label: "Edit Zelda saves (browser)",
    metaTitle: "Zelda Save Editor Online: OoT, MM, ALttP",
    slug: "docs/zelda-save-editor",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/edit-gba-saves-browser.md",
    label: "Edit GBA saves (browser)",
    slug: "docs/gba-save-editor",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/edit-mario-saves-browser.md",
    label: "Edit Mario saves (browser)",
    slug: "docs/mario-save-editor",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/edit-ps1-saves-browser.md",
    label: "Edit PS1 memory card saves (browser)",
    slug: "docs/ps1-save-editor",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/edit-gamecube-saves-browser.md",
    label: "Edit GameCube saves (browser)",
    slug: "docs/gamecube-save-editor",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/edit-ds-saves-browser.md",
    label: "Edit Nintendo DS saves (browser)",
    slug: "docs/ds-save-editor",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/edit-n64-saves-browser.md",
    label: "Edit Nintendo 64 saves (browser)",
    slug: "docs/n64-save-editor",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/edit-ps2-saves-browser.md",
    label: "Edit PS2 memory card saves (browser)",
    slug: "docs/ps2-save-editor",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/edit-snes-saves-browser.md",
    label: "Edit Super Nintendo saves (browser)",
    slug: "docs/snes-save-editor",
  }),
  Object.freeze({
    audience: "browser",
    file: "how-to/use-mcp.md",
    label: "Use MCP and browser agents",
    slug: "docs/use-mcp",
  }),
  Object.freeze({
    audience: "cli",
    file: "how-to/create-game-saves-cli.md",
    label: "Create game saves (CLI)",
    slug: "docs/create-game-saves-cli",
  }),
  Object.freeze({
    audience: "cli",
    file: "how-to/convert-game-saves-cli.md",
    label: "Convert game saves (CLI)",
    slug: "docs/convert-game-saves-cli",
  }),
  Object.freeze({
    audience: "cli",
    file: "how-to/install-cli.md",
    label: "Install the CLI",
    metaTitle: "Install ROM Weaver CLI: npm, Docker, script",
    slug: "docs/install",
  }),
  Object.freeze({
    audience: "cli",
    file: "how-to/test-roms-cli.md",
    label: "Test ROMs (CLI)",
    slug: "docs/test-roms-cli",
  }),
  Object.freeze({
    audience: "cli",
    file: "how-to/verify-downloads.md",
    label: "Verify a download",
    slug: "docs/verify-downloads",
  }),
  Object.freeze({ audience: "cli", file: "how-to/cli-apply.md", label: "Apply patches (CLI)", slug: "docs/cli-apply" }),
  Object.freeze({
    audience: "cli",
    file: "how-to/cli-create.md",
    label: "Create patches (CLI)",
    slug: "docs/cli-create",
  }),
  Object.freeze({ audience: "cli", file: "how-to/cli-bundles.md", label: "Weaves (CLI)", slug: "docs/cli-bundles" }),
  Object.freeze({
    audience: "cli",
    file: "how-to/cli-playlist.md",
    label: "Make an M3U playlist (CLI)",
    slug: "docs/cli-playlist",
  }),
  Object.freeze({ audience: "cli", file: "how-to/cli-trim.md", label: "Trim a ROM (CLI)", slug: "docs/cli-trim" }),
  Object.freeze({
    audience: "cli",
    file: "how-to/cli-save.md",
    label: "Edit a game save (CLI)",
    slug: "docs/cli-save",
  }),
  Object.freeze({
    audience: "cli",
    file: "how-to/identify-and-hash-files.md",
    label: "Identify and hash ROMs (CLI)",
    slug: "docs/identify-and-hash-files",
  }),
  Object.freeze({
    audience: "cli",
    file: "how-to/bake-cheat-codes.md",
    label: "Bake cheat codes (CLI)",
    slug: "docs/bake-cheat-codes",
  }),
  Object.freeze({
    audience: "cli",
    file: "how-to/work-with-archives.md",
    label: "Work with archives",
    slug: "docs/work-with-archives",
  }),
  Object.freeze({
    audience: "cli",
    file: "how-to/fix-permission-errors.md",
    label: "Fix permission errors",
    slug: "docs/fix-permission-errors",
  }),
  Object.freeze({
    file: "reference/cli.md",
    label: "CLI reference",
    metaTitle: "ROM Weaver CLI reference: commands and flags",
    slug: "docs/cli",
  }),
  Object.freeze({
    file: "reference/features.md",
    label: "What ROM Weaver supports",
    slug: "docs/features",
  }),
  Object.freeze({
    file: "reference/save-editor.md",
    label: "Save Editor support",
    slug: "docs/game-save-support",
  }),
  Object.freeze({
    file: "reference/formats.md",
    label: "Supported formats",
    metaTitle: "ROM, disc, and archive format support",
    slug: "docs/supported-formats",
  }),
  Object.freeze({
    file: "reference/emulator-support.md",
    label: "Emulator support",
    slug: "docs/emulator-support",
  }),
  Object.freeze({ file: "reference/cheat-database.md", label: "Cheat database", slug: "docs/cheat-database" }),
  Object.freeze({ file: "reference/guided-runs.md", label: "Guided practice runs", slug: "docs/guided-runs" }),
  Object.freeze({
    file: "explanation/how-patching-works.md",
    label: "How patching works",
    slug: "docs/how-patching-works",
  }),
  Object.freeze({
    file: "explanation/rom-cheats.md",
    label: "ROM cheats",
    metaTitle: "ROM cheats: Game Genie, GameShark & PAR",
    slug: "docs/rom-cheats",
  }),
  Object.freeze({ file: "explanation/local-first.md", label: "Why files stay local", slug: "docs/local-first" }),
  Object.freeze({ file: "explanation/patch-formats.md", label: "Patch formats", slug: "docs/patch-formats" }),
  Object.freeze({
    file: "explanation/compression-formats.md",
    label: "Compression formats",
    metaTitle: "ROM formats: CHD, RVZ, WBFS, PBP, Z3DS & ZIP",
    slug: "docs/compression-formats",
  }),
  Object.freeze({
    file: "explanation/bundles.md",
    label: "What a weave is",
    metaTitle: "What a weave is: patches in one file",
    slug: "docs/bundles",
  }),
  Object.freeze({
    file: "explanation/browser-and-cli.md",
    label: "Browser and CLI",
    metaTitle: "ROM Weaver web app vs command-line tool",
    slug: "docs/browser-and-cli",
  }),
  Object.freeze({
    file: "explanation/identify-sources.md",
    label: "Identify data sources",
    slug: "docs/identify-sources",
  }),
  Object.freeze({
    file: "explanation/comparisons.md",
    label: "Comparison with similar tools",
    metaTitle: "ROM patchers: ROM Weaver vs RomPatcher.js",
    slug: "docs/comparisons",
  }),
  Object.freeze({
    file: "explanation/release-provenance.md",
    label: "Release provenance",
    slug: "docs/release-provenance",
  }),
  Object.freeze({ file: "hosting/self-hosting.md", label: "Self-hosting", slug: "docs/self-hosting" }),
  Object.freeze({
    file: "hosting/webapp-integration.md",
    label: "Webapp integration",
    slug: "docs/webapp-integration",
  }),
  Object.freeze({ file: "hosting/env-vars.md", label: "Environment variables", slug: "docs/environment-variables" }),
  Object.freeze({ file: "hosting/webapp-runtime-status.md", label: "Webapp status", slug: "docs/webapp-status" }),
  Object.freeze({ file: "development/ARCHITECTURE.md", label: "Architecture", slug: "docs/architecture" }),
  Object.freeze({ file: "development/development.md", label: "Development", slug: "docs/development" }),
  Object.freeze({
    file: "development/emulator-pbp-verification.md",
    label: "PBP emulator verification",
    noindex: true,
    slug: "docs/emulator-pbp-verification",
  }),
  Object.freeze({
    file: "development/performance.md",
    label: "CHD, RVZ, and archive benchmarks",
    slug: "docs/performance",
  }),
  Object.freeze({
    file: "development/save-editor.md",
    label: "Save Editor development",
    noindex: true,
    slug: "docs/game-save-development",
  }),
  Object.freeze({
    file: "development/emulator-runtime.md",
    label: "Native emulator runtime",
    noindex: true,
    slug: "docs/emulator-runtime-development",
  }),
  Object.freeze({ file: "development/references.md", label: "References", slug: "docs/references" }),
  Object.freeze({ file: "legal/about.md", label: "About", slug: "docs/about" }),
  // Generated at build time and not tracked in git, so GitHub has nothing to edit.
  Object.freeze({
    editable: false,
    file: "wasm/notices.md",
    group: "Legal",
    label: "Notices",
    noindex: true,
    slug: "docs/notices",
  }),
  Object.freeze({ file: "legal/privacy.md", label: "Privacy", slug: "docs/privacy" }),
  Object.freeze({ file: "legal/support.md", label: "Support the project", slug: "docs/support" }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/extract-chd",
    file: "pt-br/how-to/extract-chd-browser.md",
    label: "Descompactar CHD (navegador)",
    locale: "pt-BR",
    slug: "docs/pt-br/extract-chd",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-to-chd",
    file: "pt-br/how-to/convert-to-chd-browser.md",
    label: "Compactar ISO ou BIN/CUE em CHD (navegador)",
    locale: "pt-BR",
    slug: "docs/pt-br/convert-to-chd",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-rvz-to-iso",
    file: "pt-br/how-to/convert-rvz-to-iso-browser.md",
    label: "Descompactar RVZ em ISO (navegador)",
    locale: "pt-BR",
    slug: "docs/pt-br/convert-rvz-to-iso",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/apply-rom-patches",
    file: "pt-br/how-to/apply-rom-patches.md",
    label: "Aplicar patches em uma ROM (navegador)",
    locale: "pt-BR",
    slug: "docs/pt-br/apply-rom-patches",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/extract-z3ds",
    file: "pt-br/how-to/extract-z3ds-browser.md",
    label: "Descompactar Z3DS em CCI (navegador)",
    locale: "pt-BR",
    slug: "docs/pt-br/extract-z3ds",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-to-rvz",
    file: "pt-br/how-to/convert-to-rvz-browser.md",
    label: "Compactar ISO em RVZ (navegador)",
    locale: "pt-BR",
    slug: "docs/pt-br/convert-to-rvz",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-to-z3ds",
    file: "pt-br/how-to/convert-to-z3ds-browser.md",
    label: "Converter 3DS em Z3DS e ZCCI (navegador)",
    locale: "pt-BR",
    slug: "docs/pt-br/convert-to-z3ds",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-cia-to-cci",
    file: "pt-br/how-to/convert-cia-to-cci-browser.md",
    label: "Converter CIA em CCI (navegador)",
    locale: "pt-BR",
    slug: "docs/pt-br/convert-cia-to-cci",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/apply-bps-patch",
    file: "pt-br/how-to/apply-bps-patch-browser.md",
    label: "Aplicar um patch BPS (navegador)",
    locale: "pt-BR",
    slug: "docs/pt-br/apply-bps-patch",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/apply-ips-patch",
    file: "pt-br/how-to/apply-ips-patch-browser.md",
    label: "Aplicar um patch IPS (navegador)",
    locale: "pt-BR",
    slug: "docs/pt-br/apply-ips-patch",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/apply-xdelta-patch",
    file: "pt-br/how-to/apply-xdelta-patch-browser.md",
    label: "Aplicar patch xdelta (navegador)",
    locale: "pt-BR",
    slug: "docs/pt-br/apply-xdelta-patch",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/fix-checksum-errors",
    file: "pt-br/how-to/fix-checksum-errors.md",
    label: "Corrigir erros de checksum (navegador)",
    locale: "pt-BR",
    slug: "docs/pt-br/fix-checksum-errors",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/pokemon-save-editor",
    file: "pt-br/how-to/edit-pokemon-saves-browser.md",
    label: "Editar saves de Pokémon (navegador)",
    locale: "pt-BR",
    slug: "docs/pt-br/pokemon-save-editor",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/play-roms",
    file: "pt-br/how-to/test-roms-in-browser.md",
    label: "Jogar e testar ROMs (navegador)",
    locale: "pt-BR",
    slug: "docs/pt-br/play-roms",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/extract-chd",
    file: "es/how-to/extract-chd-browser.md",
    label: "Descomprimir CHD (navegador)",
    locale: "es",
    slug: "docs/es/extract-chd",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-to-chd",
    file: "es/how-to/convert-to-chd-browser.md",
    label: "Comprimir ISO o BIN/CUE a CHD (navegador)",
    locale: "es",
    slug: "docs/es/convert-to-chd",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-rvz-to-iso",
    file: "es/how-to/convert-rvz-to-iso-browser.md",
    label: "Descomprimir RVZ a ISO (navegador)",
    locale: "es",
    slug: "docs/es/convert-rvz-to-iso",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/apply-rom-patches",
    file: "es/how-to/apply-rom-patches.md",
    label: "Parchear una ROM (navegador)",
    locale: "es",
    slug: "docs/es/apply-rom-patches",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/extract-z3ds",
    file: "es/how-to/extract-z3ds-browser.md",
    label: "Descomprimir Z3DS a CCI (navegador)",
    locale: "es",
    slug: "docs/es/extract-z3ds",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-to-rvz",
    file: "es/how-to/convert-to-rvz-browser.md",
    label: "Comprimir ISO a RVZ (navegador)",
    locale: "es",
    slug: "docs/es/convert-to-rvz",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-to-z3ds",
    file: "es/how-to/convert-to-z3ds-browser.md",
    label: "Convertir 3DS a Z3DS y ZCCI (navegador)",
    locale: "es",
    slug: "docs/es/convert-to-z3ds",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-cia-to-cci",
    file: "es/how-to/convert-cia-to-cci-browser.md",
    label: "Convertir CIA a CCI (navegador)",
    locale: "es",
    slug: "docs/es/convert-cia-to-cci",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/apply-bps-patch",
    file: "es/how-to/apply-bps-patch-browser.md",
    label: "Aplicar un parche BPS (navegador)",
    locale: "es",
    slug: "docs/es/apply-bps-patch",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/apply-ips-patch",
    file: "es/how-to/apply-ips-patch-browser.md",
    label: "Aplicar un parche IPS (navegador)",
    locale: "es",
    slug: "docs/es/apply-ips-patch",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/apply-xdelta-patch",
    file: "es/how-to/apply-xdelta-patch-browser.md",
    label: "Aplicar un parche xdelta (navegador)",
    locale: "es",
    slug: "docs/es/apply-xdelta-patch",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/fix-checksum-errors",
    file: "es/how-to/fix-checksum-errors.md",
    label: "Corregir errores de suma de verificación (navegador)",
    locale: "es",
    slug: "docs/es/fix-checksum-errors",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/pokemon-save-editor",
    file: "es/how-to/edit-pokemon-saves-browser.md",
    label: "Editar partidas de Pokémon (navegador)",
    locale: "es",
    slug: "docs/es/pokemon-save-editor",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/play-roms",
    file: "es/how-to/test-roms-in-browser.md",
    label: "Jugar y probar ROMs (navegador)",
    locale: "es",
    slug: "docs/es/play-roms",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/extract-chd",
    file: "id/how-to/extract-chd-browser.md",
    label: "Ekstrak CHD ke ISO, BIN/CUE, atau GDI",
    locale: "id",
    slug: "docs/id/extract-chd",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-to-chd",
    file: "id/how-to/convert-to-chd-browser.md",
    label: "Ubah ISO atau BIN/CUE ke CHD",
    locale: "id",
    slug: "docs/id/convert-to-chd",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-rvz-to-iso",
    file: "id/how-to/convert-rvz-to-iso-browser.md",
    label: "Ubah RVZ ke ISO",
    locale: "id",
    slug: "docs/id/convert-rvz-to-iso",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/apply-rom-patches",
    file: "id/how-to/apply-rom-patches.md",
    label: "Terapkan patch ROM",
    locale: "id",
    slug: "docs/id/apply-rom-patches",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/extract-z3ds",
    file: "id/how-to/extract-z3ds-browser.md",
    label: "Ubah Z3DS ke CCI",
    locale: "id",
    slug: "docs/id/extract-z3ds",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-to-rvz",
    file: "id/how-to/convert-to-rvz-browser.md",
    label: "Ubah ISO ke RVZ",
    locale: "id",
    slug: "docs/id/convert-to-rvz",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-to-z3ds",
    file: "id/how-to/convert-to-z3ds-browser.md",
    label: "Ubah 3DS ke Z3DS dan ZCCI",
    locale: "id",
    slug: "docs/id/convert-to-z3ds",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-cia-to-cci",
    file: "id/how-to/convert-cia-to-cci-browser.md",
    label: "Ubah CIA ke CCI",
    locale: "id",
    slug: "docs/id/convert-cia-to-cci",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/apply-bps-patch",
    file: "id/how-to/apply-bps-patch-browser.md",
    label: "Terapkan patch BPS",
    locale: "id",
    slug: "docs/id/apply-bps-patch",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/apply-ips-patch",
    file: "id/how-to/apply-ips-patch-browser.md",
    label: "Terapkan patch IPS",
    locale: "id",
    slug: "docs/id/apply-ips-patch",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/apply-xdelta-patch",
    file: "id/how-to/apply-xdelta-patch-browser.md",
    label: "Terapkan patch xdelta",
    locale: "id",
    slug: "docs/id/apply-xdelta-patch",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/fix-checksum-errors",
    file: "id/how-to/fix-checksum-errors.md",
    label: "Perbaiki galat checksum ROM",
    locale: "id",
    slug: "docs/id/fix-checksum-errors",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/pokemon-save-editor",
    file: "id/how-to/edit-pokemon-saves-browser.md",
    label: "Edit save Pokémon",
    locale: "id",
    slug: "docs/id/pokemon-save-editor",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/play-roms",
    file: "id/how-to/test-roms-in-browser.md",
    label: "Mainkan dan uji ROM di browser",
    locale: "id",
    slug: "docs/id/play-roms",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/extract-chd",
    file: "de/how-to/extract-chd-browser.md",
    label: "CHD in ISO, BIN/CUE oder GDI umwandeln (Browser)",
    locale: "de",
    slug: "docs/de/extract-chd",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-to-chd",
    file: "de/how-to/convert-to-chd-browser.md",
    label: "ISO oder BIN/CUE in CHD umwandeln (Browser)",
    locale: "de",
    slug: "docs/de/convert-to-chd",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-rvz-to-iso",
    file: "de/how-to/convert-rvz-to-iso-browser.md",
    label: "RVZ in ISO umwandeln (Browser)",
    locale: "de",
    slug: "docs/de/convert-rvz-to-iso",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/apply-rom-patches",
    file: "de/how-to/apply-rom-patches.md",
    label: "ROMs patchen (Browser)",
    locale: "de",
    slug: "docs/de/apply-rom-patches",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/extract-z3ds",
    file: "de/how-to/extract-z3ds-browser.md",
    label: "Z3DS oder ZCCI in CCI umwandeln (Browser)",
    locale: "de",
    slug: "docs/de/extract-z3ds",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-to-rvz",
    file: "de/how-to/convert-to-rvz-browser.md",
    label: "ISO in RVZ umwandeln (Browser)",
    locale: "de",
    slug: "docs/de/convert-to-rvz",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-to-z3ds",
    file: "de/how-to/convert-to-z3ds-browser.md",
    label: "3DS zu Z3DS und ZCCI komprimieren (Browser)",
    locale: "de",
    slug: "docs/de/convert-to-z3ds",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-cia-to-cci",
    file: "de/how-to/convert-cia-to-cci-browser.md",
    label: "CIA in CCI umwandeln (Browser)",
    locale: "de",
    slug: "docs/de/convert-cia-to-cci",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/apply-bps-patch",
    file: "de/how-to/apply-bps-patch-browser.md",
    label: "BPS-Patch auf eine ROM anwenden (Browser)",
    locale: "de",
    slug: "docs/de/apply-bps-patch",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/apply-ips-patch",
    file: "de/how-to/apply-ips-patch-browser.md",
    label: "IPS-Patch auf eine ROM anwenden (Browser)",
    locale: "de",
    slug: "docs/de/apply-ips-patch",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/apply-xdelta-patch",
    file: "de/how-to/apply-xdelta-patch-browser.md",
    label: "xdelta-Patch auf ROM oder Disc anwenden (Browser)",
    locale: "de",
    slug: "docs/de/apply-xdelta-patch",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/fix-checksum-errors",
    file: "de/how-to/fix-checksum-errors.md",
    label: "Prüfsummenfehler einer ROM beheben (Browser)",
    locale: "de",
    slug: "docs/de/fix-checksum-errors",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/pokemon-save-editor",
    file: "de/how-to/edit-pokemon-saves-browser.md",
    label: "Pokémon-Spielstände bearbeiten (Browser)",
    locale: "de",
    slug: "docs/de/pokemon-save-editor",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/play-roms",
    file: "de/how-to/test-roms-in-browser.md",
    label: "ROMs im Browser spielen und testen",
    locale: "de",
    slug: "docs/de/play-roms",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/extract-chd",
    file: "fr/how-to/extract-chd-browser.md",
    label: "Extraire un CHD vers ISO, BIN/CUE ou GDI (navigateur)",
    locale: "fr",
    slug: "docs/fr/extract-chd",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-to-chd",
    file: "fr/how-to/convert-to-chd-browser.md",
    label: "Compresser ISO ou BIN/CUE en CHD (navigateur)",
    locale: "fr",
    slug: "docs/fr/convert-to-chd",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-rvz-to-iso",
    file: "fr/how-to/convert-rvz-to-iso-browser.md",
    label: "Convertir RVZ en ISO (navigateur)",
    locale: "fr",
    slug: "docs/fr/convert-rvz-to-iso",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/apply-rom-patches",
    file: "fr/how-to/apply-rom-patches.md",
    label: "Appliquer un patch à une ROM (navigateur)",
    locale: "fr",
    slug: "docs/fr/apply-rom-patches",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/extract-z3ds",
    file: "fr/how-to/extract-z3ds-browser.md",
    label: "Décompresser Z3DS ou ZCCI en CCI (navigateur)",
    locale: "fr",
    slug: "docs/fr/extract-z3ds",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-to-rvz",
    file: "fr/how-to/convert-to-rvz-browser.md",
    label: "Convertir ISO en RVZ (navigateur)",
    locale: "fr",
    slug: "docs/fr/convert-to-rvz",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-to-z3ds",
    file: "fr/how-to/convert-to-z3ds-browser.md",
    label: "Compresser 3DS en Z3DS et ZCCI (navigateur)",
    locale: "fr",
    slug: "docs/fr/convert-to-z3ds",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/convert-cia-to-cci",
    file: "fr/how-to/convert-cia-to-cci-browser.md",
    label: "Convertir CIA en CCI (navigateur)",
    locale: "fr",
    slug: "docs/fr/convert-cia-to-cci",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/apply-bps-patch",
    file: "fr/how-to/apply-bps-patch-browser.md",
    label: "Appliquer un patch BPS à une ROM (navigateur)",
    locale: "fr",
    slug: "docs/fr/apply-bps-patch",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/apply-ips-patch",
    file: "fr/how-to/apply-ips-patch-browser.md",
    label: "Appliquer un patch IPS à une ROM (navigateur)",
    locale: "fr",
    slug: "docs/fr/apply-ips-patch",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/apply-xdelta-patch",
    file: "fr/how-to/apply-xdelta-patch-browser.md",
    label: "Appliquer un patch xdelta à une ROM ou un disque (navigateur)",
    locale: "fr",
    slug: "docs/fr/apply-xdelta-patch",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/fix-checksum-errors",
    file: "fr/how-to/fix-checksum-errors.md",
    label: "Corriger une erreur de somme de contrôle (navigateur)",
    locale: "fr",
    slug: "docs/fr/fix-checksum-errors",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/pokemon-save-editor",
    file: "fr/how-to/edit-pokemon-saves-browser.md",
    label: "Modifier une sauvegarde Pokémon (navigateur)",
    locale: "fr",
    slug: "docs/fr/pokemon-save-editor",
  }),
  Object.freeze({
    audience: "browser",
    englishSlug: "docs/play-roms",
    file: "fr/how-to/test-roms-in-browser.md",
    label: "Jouer et tester des ROM dans le navigateur",
    locale: "fr",
    slug: "docs/fr/play-roms",
  }),
]);

/** Guides in the default language: the ones the shelves, search, and reading order list. */
const ENGLISH_DOC_SOURCES = Object.freeze(DOC_SOURCES.filter((source) => !source.locale));

/** Each translation language's name in its own words, as the language picker shows it. */
const DOC_LANGUAGE_NAMES = Object.freeze({
  en: "English",
  de: "Deutsch",
  "pt-BR": "Português (Brasil)",
  es: "Español",
  id: "Bahasa Indonesia",
  fr: "Français",
});

/**
 * The language a translated guide is written in; undefined for English guides.
 *
 * @param {string} slug
 */
const docLocale = (slug) => DOC_SOURCES.find((source) => source.slug === slug)?.locale;

const ENGLISH_SLUG_BY_SLUG = new Map(DOC_SOURCES.map((source) => [source.slug, source.englishSlug]));

/**
 * The slug of the English guide that `slug` translates; any other slug comes back unchanged.
 *
 * @param {string} slug
 */
const englishSlugFor = (slug) => ENGLISH_SLUG_BY_SLUG.get(slug) ?? slug;

/**
 * Every page that is the same guide as `slug` (itself, its English original, and its
 * translations), as `hreflang` pairs. Empty for a guide with no translation.
 *
 * @param {string} slug
 * @returns {readonly { hreflang: string, slug: string }[]}
 */
const docLanguageAlternates = (slug) => {
  const englishSlug = englishSlugFor(slug);
  const translations = DOC_SOURCES.filter((source) => source.englishSlug === englishSlug);
  if (translations.length === 0) return [];
  return Object.freeze([
    { hreflang: "en", slug: englishSlug },
    ...translations.map((source) => ({ hreflang: source.locale ?? "en", slug: source.slug })),
  ]);
};

/**
 * Shelves come from where a page lives on disk, not from a field beside it, so
 * the two can never disagree: moving a file between folders moves it between
 * shelves. Only the display title is mapped here, for the folders whose name is
 * not already the words we want to show.
 */
/** @type {Readonly<Record<string, string>>} */
const DOC_GROUP_TITLES = Object.freeze({
  "": "Start here",
  "how-to": "How-to guides",
});

/**
 * Title of the shelf a source file sits on, from its directory under `docs/`.
 * An unmapped folder falls back to its own capitalized name, so adding
 * `docs/tutorials/` yields a "Tutorials" shelf with no edit here.
 *
 * @param {string} file
 */
const docGroupTitle = (file) => {
  const separator = file.lastIndexOf("/");
  const folder = separator < 0 ? "" : file.slice(0, separator);
  return DOC_GROUP_TITLES[folder] ?? `${folder.charAt(0).toUpperCase()}${folder.slice(1)}`;
};

/**
 * Bucket routes onto their shelves, in the order the shelves first appear.
 *
 * @template {{ group: string }} Route
 * @param {readonly Route[]} routes
 * @returns {readonly { title: string, routes: readonly Route[] }[]}
 */
const groupDocRoutes = (routes) => {
  /** @type {Map<string, Route[]>} */
  const shelves = new Map();
  for (const route of routes) {
    const shelf = shelves.get(route.group);
    if (shelf) shelf.push(route);
    else shelves.set(route.group, [route]);
  }
  return Object.freeze(
    [...shelves].map(([title, grouped]) => Object.freeze({ title, routes: Object.freeze(grouped) })),
  );
};

/** @type {Readonly<Record<string, string>>} */
const HOW_TO_NAVIGATION_GROUPS = Object.freeze({
  "docs/apply-bps-patch": "Patching & weaves",
  "docs/apply-ips-patch": "Patching & weaves",
  "docs/apply-ups-patch": "Patching & weaves",
  "docs/apply-xdelta-patch": "Patching & weaves",
  "docs/apply-ppf-patch": "Patching & weaves",
  "docs/apply-rom-patches": "Patching & weaves",
  "docs/bake-cheat-codes": "Cheats",
  "docs/browser-settings": "Setup & offline",
  "docs/use-mcp": "Setup & offline",
  "docs/checksum-roms-browser": "ROM checks",
  "docs/retroachievements-hash": "ROM checks",
  "docs/cli-apply": "Patching & weaves",
  "docs/cli-playlist": "Disc images & playlists",
  "docs/cli-bundles": "Patching & weaves",
  "docs/cli-create": "Patching & weaves",
  "docs/cli-save": "Edit saves",
  "docs/cli-trim": "ROM checks",
  "docs/convert-patch-format": "Patching & weaves",
  "docs/convert-cia-to-cci": "Conversion & files",
  "docs/convert-cso-to-iso": "Disc images & playlists",
  "docs/convert-ecm-to-bin": "Conversion & files",
  "docs/convert-files-browser": "Conversion & files",
  "docs/convert-game-saves-browser": "Create & convert saves",
  "docs/convert-game-saves-cli": "Create & convert saves",
  "docs/convert-roms-browser": "Conversion & files",
  "docs/convert-rvz-to-iso": "Disc images & playlists",
  "docs/convert-to-chd": "Disc images & playlists",
  "docs/convert-to-rvz": "Disc images & playlists",
  "docs/convert-to-z3ds": "Conversion & files",
  "docs/convert-wbfs-to-iso": "Disc images & playlists",
  "docs/extract-pbp": "Disc images & playlists",
  "docs/merge-bin-cue": "Conversion & files",
  "docs/create-bundles": "Patching & weaves",
  "docs/create-game-saves-browser": "Create & convert saves",
  "docs/create-game-saves-cli": "Create & convert saves",
  "docs/create-rom-patches": "Patching & weaves",
  "docs/edit-game-saves": "Edit saves",
  "docs/pokemon-save-editor": "Edit saves",
  "docs/zelda-save-editor": "Edit saves",
  "docs/gba-save-editor": "Edit saves",
  "docs/mario-save-editor": "Edit saves",
  "docs/ps1-save-editor": "Edit saves",
  "docs/gamecube-save-editor": "Edit saves",
  "docs/ds-save-editor": "Edit saves",
  "docs/n64-save-editor": "Edit saves",
  "docs/ps2-save-editor": "Edit saves",
  "docs/snes-save-editor": "Edit saves",
  "docs/extract-chd": "Disc images & playlists",
  "docs/extract-files-browser": "Conversion & files",
  "docs/extract-z3ds": "Conversion & files",
  "docs/make-playlist-browser": "Disc images & playlists",
  "docs/patch-3ds-roms": "Patch by console",
  "docs/patch-gamecube-wii-games": "Patch by console",
  "docs/patch-ps2-games": "Patch by console",
  "docs/patch-gba-roms": "Patch by console",
  "docs/patch-snes-roms": "Patch by console",
  "docs/patch-nes-roms": "Patch by console",
  "docs/patch-ds-roms": "Patch by console",
  "docs/patch-ps1-games": "Patch by console",
  "docs/fix-checksum-errors": "Troubleshooting",
  "docs/fix-permission-errors": "Troubleshooting",
  "docs/identify-and-hash-files": "ROM checks",
  "docs/identify-roms-browser": "ROM checks",
  "docs/edit-rom-headers": "ROM checks",
  "docs/install": "Setup & offline",
  "docs/search-rom-checksums": "ROM checks",
  "docs/play-roms": "Play & test",
  "docs/play-ps2-games": "Play & test",
  "docs/play-gamecube-wii-games": "Play & test",
  "docs/play-3ds-roms": "Play & test",
  "docs/emulator-saves": "Play & test",
  "docs/play-from-folder-or-server": "Play & test",
  "docs/test-patched-roms": "Play & test",
  "docs/test-roms-cli": "Play & test",
  "docs/trim-roms-browser": "ROM checks",
  "docs/undo-ppf-browser": "Patching & weaves",
  "docs/use-cheats": "Cheats",
  "docs/verify-downloads": "Setup & offline",
  "docs/work-with-archives": "Conversion & files",
});

const DOC_NAVIGATION_GROUP_ORDER = Object.freeze([
  "Start here",
  "Tutorials",
  "Patching & weaves",
  "Patch by console",
  "ROM checks",
  "Play & test",
  "Conversion & files",
  "Disc images & playlists",
  "Edit saves",
  "Create & convert saves",
  "Cheats",
  "Setup & offline",
  "Troubleshooting",
]);

/**
 * Group routes for sidebar navigation without changing their source folders.
 *
 * @template {{ group: string, slug: string }} Route
 * @param {readonly Route[]} routes
 * @returns {readonly { title: string, routes: readonly Route[] }[]}
 */
const groupDocNavigationRoutes = (routes) => {
  const navigationRoutes = routes.map((route) => ({
    ...route,
    group: HOW_TO_NAVIGATION_GROUPS[route.slug] ?? route.group,
  }));
  const order = new Map(DOC_NAVIGATION_GROUP_ORDER.map((title, index) => [title, index]));
  return Object.freeze(
    [...groupDocRoutes(navigationRoutes)].sort(
      (left, right) =>
        (order.get(left.title) ?? DOC_NAVIGATION_GROUP_ORDER.length) -
        (order.get(right.title) ?? DOC_NAVIGATION_GROUP_ORDER.length),
    ),
  );
};

/** @param {boolean} noindex @param {string} channel */
const docsRobotsContent = (noindex, channel) =>
  channel === "prod" ? (noindex ? "noindex, follow" : "index, follow") : "noindex, nofollow";

/**
 * @param {{ description: string, metaTitle?: string, slug: string, title: string }} route
 * @param {string} [channelLabel]
 */
const createDocsSeoMetadata = (route, channelLabel = "") => {
  const siteName = channelLabel ? `${SITE_NAME} ${channelLabel}` : SITE_NAME;
  // The search-result title may carry keywords the on-page heading leaves out.
  const title = `${route.metaTitle ?? route.title} | ${siteName}`;
  const canonicalUrl = `${SITE_ORIGIN}/${route.slug}`;
  /** @type {Array<[string, string, string]>} */
  const metadata = [
    ["name", "description", route.description],
    ["property", "og:title", title],
    ["property", "og:description", route.description],
    ["property", "og:url", canonicalUrl],
    ["name", "twitter:title", title],
    ["name", "twitter:description", route.description],
    ...createSocialImageMetadata(route.slug, title),
  ];
  return {
    canonicalUrl,
    metadata,
    title,
  };
};

/**
 * The published guide slug a pathname addresses, or `null` when it addresses none.
 *
 * @param {string | undefined} pathname
 * @param {string} [basePath]
 * @returns {string | null}
 */
const readDocsSlugFromPathname = (pathname, basePath = "/") => {
  const slug = readExtensionlessRoutePath(pathname, basePath);
  return DOC_SOURCES.some((source) => source.slug === slug) ? slug : null;
};

/**
 * The pages that are not guides. Schema.org calls these WebPage rather than
 * TechArticle, and the prerender and its verifier have to agree on which is
 * which - so they ask here rather than each keeping a list.
 *
 * @param {string} slug
 */
const isLegalDocRoute = (slug) =>
  slug === "docs/about" || slug === "docs/notices" || slug === "docs/privacy" || slug === "docs/support";

/**
 * A path that starts at the origin root (`/docs/faq`). `//host` is protocol-relative, so it is not one.
 *
 * @param {string} url
 */
const isRootPath = (url) => url.startsWith("/") && !url.startsWith("//");

/**
 * Rewrite every `src` and `srcset` URL on the `<img>` and `<source>` tags of rendered doc HTML.
 * `srcset` is split into its candidates (URL and descriptor tokens), so each URL is mapped alone.
 *
 * @param {string} html
 * @param {(url: string) => string} mapUrl
 */
const mapDocImageUrls = (html, mapUrl) =>
  html.replace(/<(?:img|source)\b[^>]*>/gi, (tag) =>
    tag.replace(/\b(src|srcset)=(["'])(.*?)\2/gi, (_attribute, name, quote, value) => {
      const mapped = name.toLowerCase() === "src" ? mapUrl(value) : value.replace(/[^\s,]+/g, mapUrl);
      return `${name}=${quote}${mapped}${quote}`;
    }),
  );

export {
  createDocsSeoMetadata,
  DOC_SOURCES,
  docGroupTitle,
  docLanguageAlternates,
  docLocale,
  DOC_LANGUAGE_NAMES,
  docsRobotsContent,
  ENGLISH_DOC_SOURCES,
  englishSlugFor,
  groupDocNavigationRoutes,
  groupDocRoutes,
  isLegalDocRoute,
  isRootPath,
  mapDocImageUrls,
  readDocsSlugFromPathname,
  SAMPLE_URL_PATTERN,
  SITE_ORIGIN,
  SITE_SAMPLE_PATHS,
  siteSamplePath,
};
