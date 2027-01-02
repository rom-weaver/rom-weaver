import type { EmulatorAspectRatio } from "../../../storage/browser/emulator-settings-schema.ts";

/** TabStationToo: PCSX2 in WebAssembly, packed as an EmulatorJS core by rom-weaver/TabStationToo. */
const PS2_CORE = "tabstationtoo";

/** Azahar, by the system name EmulatorJS gives it. */
const N3DS_CORE = "3ds";

/** Beta systems, by core: anyone can play them, and the player says they are unfinished. */
const BETA_CORE_SYSTEMS: Readonly<Record<string, string>> = {
  [N3DS_CORE]: "Nintendo 3DS",
  [PS2_CORE]: "PlayStation 2",
};

/** Both the save catalog's platform ids and the ROM database's names. */
const PLATFORM_CORES: Readonly<Record<string, string>> = {
  "3ds": N3DS_CORE,
  "atari-2600": "atari2600",
  atari2600: "atari2600",
  "game-boy": "gb",
  "game-boy-advance": "gba",
  "game-boy-color": "gb",
  gamecube: "dolphin",
  gba: "gba",
  genesis: "segaMD",
  "master-system": "segaMS",
  n64: "n64",
  nds: "nds",
  "neo-geo-pocket": "ngp",
  "neo-geo-pocket-color": "ngp",
  nes: "nes",
  ngp: "ngp",
  "nintendo-64": "n64",
  "nintendo-ds": "nds",
  "pc-engine": "pce",
  pce: "pce",
  playstation: "psx",
  "playstation-2": PS2_CORE,
  psx: "psx",
  saturn: "segaSaturn",
  "sega-32x": "sega32x",
  sega32x: "sega32x",
  snes: "snes",
  vb: "vb",
  "virtual-boy": "vb",
  wonderswan: "ws",
  "wonderswan-color": "ws",
  ws: "ws",
  "Atari - 2600": "atari2600",
  "Atari 2600": "atari2600",
  "Atari 7800": "atari7800",
  "Atari Lynx": "lynx",
  "Bandai - WonderSwan": "ws",
  "Bandai - WonderSwan Color": "ws",
  "NEC - PC Engine - TurboGrafx 16": "pce",
  "NEC - PC Engine SuperGrafx": "pce",
  "Neo Geo Pocket": "ngp",
  "Neo Geo Pocket Color": "ngp",
  "Nintendo - Virtual Boy": "vb",
  "Nintendo 3DS": N3DS_CORE,
  "Nintendo 64": "n64",
  "Nintendo DS": "nds",
  "Nintendo Entertainment System": "nes",
  "Nintendo Famicom Disk System": "nes",
  "Nintendo Game Boy": "gb",
  "Nintendo Game Boy Advance": "gba",
  "Nintendo Game Boy Color": "gb",
  "Nintendo GameCube": "dolphin",
  "Nintendo Super Nintendo Entertainment System": "snes",
  "Nintendo Virtual Boy": "vb",
  "Nintendo Wii": "dolphin",
  "PC Engine - TurboGrafx 16": "pce",
  "SNK - Neo Geo Pocket": "ngp",
  "SNK - Neo Geo Pocket Color": "ngp",
  "Sega - 32X": "sega32x",
  "Sega 32X": "sega32x",
  "Sega Game Gear": "segaGG",
  "Sega Master System": "segaMS",
  "Sega Mega Drive _ Genesis": "segaMD",
  "Sega Saturn": "segaSaturn",
  "Sony PlayStation": "psx",
  "Sony PlayStation 2": PS2_CORE,
  "Sony Playstation Portable": "psp",
  "TurboGrafx-16_PC Engine": "pce",
  "Virtual Boy": "vb",
  WonderSwan: "ws",
  "WonderSwan Color": "ws",
};

const EXTENSION_CORES: Readonly<Record<string, string>> = {
  ".32x": "sega32x",
  ".3ds": N3DS_CORE,
  ".3dsx": N3DS_CORE,
  ".a26": "atari2600",
  ".a78": "atari7800",
  ".cci": N3DS_CORE,
  ".cxi": N3DS_CORE,
  ".dol": "dolphin",
  ".fds": "nes",
  ".gb": "gb",
  ".gba": "gba",
  ".gbc": "gb",
  ".gen": "segaMD",
  ".gg": "segaGG",
  ".lnx": "lynx",
  ".md": "segaMD",
  ".n64": "n64",
  ".nds": "nds",
  ".nes": "nes",
  ".ngc": "ngp",
  ".ngp": "ngp",
  ".ngpc": "ngp",
  ".npc": "ngp",
  ".pc2": "ws",
  ".pce": "pce",
  ".sfc": "snes",
  ".sgx": "pce",
  ".smd": "segaMD",
  ".smc": "snes",
  ".sms": "segaMS",
  ".tg16": "pce",
  ".vb": "vb",
  ".vboy": "vb",
  ".ws": "ws",
  ".wsc": "ws",
  ".z3dsx": N3DS_CORE,
  ".z64": "n64",
  ".zcci": N3DS_CORE,
  ".zcxi": N3DS_CORE,
};

/**
 * A CIA is an install package, not a bootable image.
 * Azahar's libretro core lists no `cia` extension, and its loader cannot identify one.
 * So a CIA or `.zcia` gets no core, even when its platform names the 3DS.
 */
const UNBOOTABLE_EXTENSIONS: ReadonlySet<string> = new Set([".cia", ".zcia"]);

/**
 * Size the player to the display ratio so touch controls stay near the video.
 * Ratios can differ from framebuffer dimensions; the DS and 3DS stack their two screens.
 */
const CORE_ASPECT_RATIOS: Readonly<Record<string, string>> = {
  "3ds": "5 / 6",
  gb: "10 / 9",
  gba: "3 / 2",
  lynx: "80 / 51",
  nds: "2 / 3",
  ngp: "20 / 19",
  psp: "30 / 17",
  segaGG: "10 / 9",
  vb: "12 / 7",
  ws: "14 / 9",
};

const DEFAULT_ASPECT_RATIO = "4 / 3";

const getEmulatorJsAspectRatio = (core?: string): string =>
  (core ? CORE_ASPECT_RATIOS[core] : undefined) ?? DEFAULT_ASPECT_RATIO;

const ASPECT_RATIO_CSS: Readonly<Record<"4:3" | "16:9", string>> = {
  "16:9": "16 / 9",
  "4:3": "4 / 3",
};

const ASPECT_RATIO_INDEX: Readonly<Record<Exclude<EmulatorAspectRatio, "auto">, number>> = {
  "1:1": 21,
  "16:9": 1,
  "4:3": 0,
  stretch: 24,
};

/**
 * The windowed frame's CSS aspect ratio and whether it stretches. Square-pixel 1:1
 * uses the core's display ratio, matching RetroArch's 1:1 pixel aspect ratio handling.
 */
const resolveEmulatorAspectCss = (
  core: string | undefined,
  aspectRatio: EmulatorAspectRatio,
): { aspectRatio: string; stretch: boolean } => {
  if (aspectRatio === "stretch") return { aspectRatio: "auto", stretch: true };
  if (aspectRatio === "auto" || aspectRatio === "1:1") {
    return { aspectRatio: getEmulatorJsAspectRatio(core), stretch: false };
  }
  return { aspectRatio: ASPECT_RATIO_CSS[aspectRatio], stretch: false };
};

/** RetroArch's `aspect_ratio_index` for a resolved setting, unset for the core's own ratio. */
const getEmulatorAspectRatioIndex = (aspectRatio: EmulatorAspectRatio): number | undefined =>
  aspectRatio === "auto" ? undefined : ASPECT_RATIO_INDEX[aspectRatio];

/** EmulatorJS loads its own two-letter localizations; map only the shipped rom-weaver locales. */
const mapLocaleToEmulatorJsLanguage = (locale: string): string => {
  const normalized = locale.trim().toLowerCase();
  if (normalized === "pt-br" || normalized === "pt") return "pt";
  if (normalized === "en" || normalized === "de" || normalized === "es" || normalized === "fr") return normalized;
  return "en";
};

/**
 * The vendored cores that read a CHD themselves, taken from each core's
 * libretro `valid_extensions` and reader code: pcsx_rearmed and
 * genesis_plus_gx read `chd`, and so does PCSX2. yabause advertises `chd` but its `ISOCDInit` has
 * no CHD reader and rejects the file as a raw ISO, so a Saturn CHD is
 * extracted first. Every other core needs the disc extracted too - ppsspp
 * accepts only `elf, iso, cso, prx, pbp`, and smsplus no disc image at all.
 */
const CHD_CAPABLE_CORES: ReadonlySet<string> = new Set(["psx", "segaMD", PS2_CORE]);

/** Cores whose saves are a shared card or folders. They have no list of recent saves and no save check. */
const CORES_WITHOUT_SAVE_LIST: ReadonlySet<string> = new Set(["3ds", "dolphin", "psp", PS2_CORE]);
const coreKeepsSaveList = (core: string) => !CORES_WITHOUT_SAVE_LIST.has(core);

/** Cores whose save state is tens of megabytes or more. Taking one would halt the running game for a moment. */
const CORES_WITH_LARGE_STATES: ReadonlySet<string> = new Set([N3DS_CORE, "dolphin", "psp", PS2_CORE]);
const coreHasLargeState = (core: string) => CORES_WITH_LARGE_STATES.has(core);

/**
 * Cores that play a disc plain and compressed, so both use one save. A PlayStation 2 game
 * is left out, because every one of them saves to the same memory card.
 */
const SHARED_DISC_SAVE_CORES: ReadonlySet<string> = new Set(["dolphin", "psx", "segaSaturn"]);

const coreSharesDiscSaves = (core?: string): boolean => !!core && SHARED_DISC_SAVE_CORES.has(core);

const coreReadsChd = (core?: string): boolean => !!core && CHD_CAPABLE_CORES.has(core);

const WII_PLATFORM = "Nintendo Wii";

const isWiiPlatform = (platform?: string): boolean => platform?.trim() === WII_PLATFORM;

/** The system to name as beta for a game. Wii shares the dolphin core with GameCube, so its platform tells it apart. */
const getBetaSystem = (core: string | null | undefined, platform?: string): string | undefined => {
  if (isWiiPlatform(platform)) return "Wii";
  return core ? BETA_CORE_SYSTEMS[core] : undefined;
};

/**
 * The core a game takes save files for. A Wii game runs on the dolphin core. But it keeps each save as a folder in
 * the console's own storage. So it takes no save file, GameCube card saves included.
 */
const getSaveTargetCore = <Core extends string | undefined>(core: Core, platform?: string): Core | "wii" =>
  isWiiPlatform(platform) ? "wii" : core;

/**
 * Discs the dolphin core reads as they are: raw ISO and GCM images and the RVZ,
 * WIA, GCZ and CISO containers. They MUST reach it without extraction or a full
 * checksum pass: an expanded GameCube disc is 1.4 GB, and hashing it blocks boot.
 */
const DOLPHIN_DIRECT_DISC_PATTERN = /\.(?:iso|gcm|rvz|wia|gcz|ciso)$/i;

const isDolphinDirectDiscName = (fileName: string): boolean => DOLPHIN_DIRECT_DISC_PATTERN.test(fileName.trim());

/**
 * Azahar opens a Z3DS file itself. Its loader reads the Z3DS header.
 * It finds the cartridge image, NCCH or 3DSX inside by its magic.
 * It decompresses only the frames the game reads.
 * Its libretro `valid_extensions` lists `zcci`, `zcxi` and `z3dsx`, so the player takes those files as they are.
 */
const Z3DS_DIRECT_EXTENSIONS: ReadonlySet<string> = new Set([".z3dsx", ".zcci", ".zcxi"]);

const coreReadsZ3ds = (core: string | undefined, fileName: string): boolean =>
  core === N3DS_CORE &&
  Z3DS_DIRECT_EXTENSIONS.has(
    fileName
      .trim()
      .toLowerCase()
      .match(/\.[^./]+$/)?.[0] ?? "",
  );

const getEmulatorJsCore = (platform?: string, fileName?: string): string | undefined => {
  const extension = fileName
    ?.trim()
    .toLowerCase()
    .match(/\.[^./]+$/)?.[0];
  if (extension && UNBOOTABLE_EXTENSIONS.has(extension)) return undefined;
  const normalizedPlatform = platform?.trim();
  if (normalizedPlatform) {
    const core = PLATFORM_CORES[normalizedPlatform];
    // 32X ROMs carry a Mega Drive `SEGA` header at 0x100; genesis_plus_gx cannot boot `.32x`.
    if (core === "segaMD" && extension === ".32x") return "sega32x";
    return core;
  }
  return extension ? EXTENSION_CORES[extension] : undefined;
};

/**
 * Save extensions only one system writes. `.sav` and `.srm` are shared by many, and so are `.sps`, `.xps`, and
 * `.psv`, so they name no core.
 */
const SAVE_EXTENSION_CORES: Readonly<Record<string, string>> = {
  ".cbs": PS2_CORE,
  ".dss": "nds",
  ".dsv": "nds",
  ".duc": "nds",
  ".eep": "n64",
  ".fla": "n64",
  ".flash": "ngp",
  ".gci": "dolphin",
  ".gcp": "dolphin",
  ".gcs": "dolphin",
  ".gme": "psx",
  ".gsv": "gba",
  ".max": PS2_CORE,
  ".mcd": "psx",
  ".mcr": "psx",
  ".mcs": "psx",
  ".mem": "psx",
  ".mpk": "n64",
  ".ngf": "ngp",
  ".ps1": "psx",
  ".ps2": PS2_CORE,
  ".psu": PS2_CORE,
  ".psx": "psx",
  ".sra": "n64",
  ".vgs": "psx",
  ".vmp": "psx",
};

/** Dolphin's own card image, such as `MemoryCardA.USA.raw`. Any other `.raw` is a disc track. */
const isGameCubeCardName = (fileName: string): boolean =>
  /(?:^|[\\/])MemoryCard[AB][^\\/]*\.raw$/i.test(fileName.trim());

const getSaveFileCore = (fileName: string): string | undefined => {
  if (isGameCubeCardName(fileName)) return "dolphin";
  const match = fileName
    .trim()
    .toLowerCase()
    .match(/\.[^./]+$/);
  return match ? SAVE_EXTENSION_CORES[match[0]] : undefined;
};

/** PCSX2's memory card file. */
const isPs2CardName = (fileName: string): boolean => /\.ps2$/i.test(fileName.trim());

/** A PS2 memory card or an export of one save. */
const isPs2SaveName = (fileName: string): boolean => getSaveFileCore(fileName) === PS2_CORE;

/**
 * Famicom Disk System images run on the nes core (fceumm), which needs the FDS
 * BIOS (`disksys.rom`). Without it the core crashes the browser tab, so these
 * games are started with the bundled FreeDiskSysROM.
 */
const FDS_PLATFORM = "Nintendo Famicom Disk System";

const isFdsGame = (game: { fileName?: string; platform?: string }): boolean => {
  if (game.platform?.trim() === FDS_PLATFORM) return true;
  return !!game.fileName && /\.fds$/i.test(game.fileName.trim());
};

/**
 * How a player starts a game: with the bundled FDS BIOS when its bytes hold an
 * FDS disk, `refused` when only its name or platform says FDS, else `standard`.
 */
type FdsStart = "fds-bios" | "refused" | "standard";

const fdsStartOf = (game: { fileName?: string; platform?: string }, hasFdsDisk: boolean): FdsStart => {
  if (hasFdsDisk) return "fds-bios";
  return isFdsGame(game) ? "refused" : "standard";
};

const FDS_DISK_SIGNATURE = Array.from("*NINTENDO-HVC*", (char) => char.charCodeAt(0));
const FDS_HEADER_BYTES = 16;

/**
 * Headerless FDS images carry no platform and may have any file name, but every
 * disk side starts with a block-1 marker byte then `*NINTENDO-HVC*`. An optional
 * 16-byte `FDS\x1A` header precedes it.
 */
const hasFdsDiskSignature = async (blob: Blob): Promise<boolean> => {
  const bytes = new Uint8Array(
    await new Response(blob.slice(0, FDS_HEADER_BYTES + 1 + FDS_DISK_SIGNATURE.length)).arrayBuffer(),
  );
  const matchesAt = (offset: number) =>
    bytes[offset] === 1 && FDS_DISK_SIGNATURE.every((byte, index) => bytes[offset + 1 + index] === byte);
  return matchesAt(0) || matchesAt(FDS_HEADER_BYTES);
};

/** Only WebGL 2 core builds are vendored, so no core starts without it. */
const hasWebgl2 = () => {
  if (typeof document === "undefined") return true;
  try {
    return Boolean(document.createElement("canvas").getContext("webgl2"));
  } catch {
    return false;
  }
};

const emulatorAssetUrl = (path: string) =>
  typeof document === "undefined" ? `/${path}` : new URL(path, document.baseURI).href;

// BIOS files a core always starts with. The yabause core loads
// `saturn_bios.bin` from its system folder. EmulatorJS names the
// downloaded BIOS after the URL's last path segment.
const CORE_BIOS_PATHS: Readonly<Record<string, string>> = {
  [PS2_CORE]: "emulatorjs/data/cores/tabstationtoo-bios.bin",
  segaSaturn: "emulatorjs/bios/saturn_bios.bin",
};

// Dolphin needs its system folder (fonts, game settings, shaders). EmulatorJS
// downloads the zip with a plain GET and writes it to its virtual filesystem.
// So no cache-busting query applies.
const DOLPHIN_SYSTEM_ZIP_PATH = "emulatorjs/data/dolphin/dolphin-sys.zip";

const FDS_BIOS_PATH = "emulatorjs/bios/disksys.rom";

/**
 * The BIOS a player starts `core` with: the bundled FreeDiskSysROM for a
 * Famicom Disk System game, else the core's own BIOS, if it has one. The Test
 * player and the boot check MUST start a game the same way.
 */
const emulatorBiosUrl = (core: string, isFds: boolean): string | undefined => {
  const path = isFds ? FDS_BIOS_PATH : CORE_BIOS_PATHS[core];
  return path ? emulatorAssetUrl(path) : undefined;
};

/** The zip a core unpacks into its system folder, if it has one. */
const emulatorSystemZipUrl = (core: string): string | undefined =>
  core === "dolphin" ? emulatorAssetUrl(DOLPHIN_SYSTEM_ZIP_PATH) : undefined;

const CORE_PREFETCH_PATHS: Readonly<Record<string, readonly string[]>> = {
  [N3DS_CORE]: ["emulatorjs/data/cores/azahar-thread-wasm.data"],
  [PS2_CORE]: [
    "emulatorjs/data/cores/tabstationtoo-thread-wasm.data",
    "emulatorjs/data/cores/tabstationtoo-system.data",
  ],
  atari2600: ["emulatorjs/data/cores/stella2014-thread-wasm.data"],
  atari7800: ["emulatorjs/data/cores/prosystem-thread-wasm.data"],
  dolphin: ["emulatorjs/data/cores/dolphin-thread-wasm.data"],
  gb: ["emulatorjs/data/cores/gambatte-thread-wasm.data"],
  gba: ["emulatorjs/data/cores/mgba-thread-wasm.data"],
  lynx: ["emulatorjs/data/cores/handy-thread-wasm.data"],
  n64: ["emulatorjs/data/cores/mupen64plus_next-thread-wasm.data"],
  nds: ["emulatorjs/data/cores/melonds-thread-wasm.data"],
  nes: ["emulatorjs/data/cores/fceumm-thread-wasm.data"],
  ngp: ["emulatorjs/data/cores/mednafen_ngp-thread-wasm.data"],
  pce: ["emulatorjs/data/cores/mednafen_pce-thread-wasm.data"],
  psp: ["emulatorjs/data/cores/ppsspp-thread-wasm.data", "emulatorjs/data/cores/ppsspp-assets.zip"],
  psx: ["emulatorjs/data/cores/pcsx_rearmed-thread-wasm.data"],
  sega32x: ["emulatorjs/data/cores/picodrive-thread-wasm.data"],
  segaGG: ["emulatorjs/data/cores/genesis_plus_gx-thread-wasm.data"],
  segaMD: ["emulatorjs/data/cores/genesis_plus_gx-thread-wasm.data"],
  segaMS: ["emulatorjs/data/cores/smsplus-thread-wasm.data"],
  segaSaturn: ["emulatorjs/data/cores/yabause-wasm.data"],
  snes: ["emulatorjs/data/cores/snes9x-thread-wasm.data"],
  vb: ["emulatorjs/data/cores/beetle_vb-thread-wasm.data"],
  ws: ["emulatorjs/data/cores/mednafen_wswan-thread-wasm.data"],
};

const prefetchedEmulatorAssets = new Set<string>();

/**
 * EmulatorJS asks for a core with the build time from its report in the query. The HTTP cache keeps each query apart,
 * so the prefetch MUST ask for the same URL.
 */
const coreRequestUrl = async (url: string): Promise<string> => {
  const match = url.match(/^(.*\/cores\/)([^/]+?)(?:-thread)?-wasm\.data$/);
  if (!match) return url;
  try {
    const response = await fetch(`${match[1]}reports/${match[2]}.json`, { credentials: "same-origin" });
    const { buildStart } = (await response.json()) as { buildStart?: string };
    return buildStart ? `${url}?v=${encodeURIComponent(buildStart)}` : url;
  } catch {
    // Without the report the plain URL still fills the offline copy, which ignores the query.
    return url;
  }
};

const prefetchAsset = async (url: string) => fetch(await coreRequestUrl(url), { credentials: "same-origin" });

/** Warm the browser cache for EmulatorJS scripts and core assets while the ROM is prepared. */
const prefetchEmulatorAssets = (core?: string, options?: { fdsBios?: boolean }): void => {
  if (typeof fetch !== "function" || typeof document === "undefined") return;
  const urls = [emulatorAssetUrl("emulatorjs/data/loader.js"), emulatorAssetUrl("emulatorjs/data/emulator.min.js")];
  if (core) {
    for (const path of CORE_PREFETCH_PATHS[core] ?? []) urls.push(emulatorAssetUrl(path));
    const bios = emulatorBiosUrl(core, Boolean(options?.fdsBios));
    if (bios) urls.push(bios);
    const systemZip = emulatorSystemZipUrl(core);
    if (systemZip) urls.push(systemZip);
  }
  for (const url of urls) {
    if (prefetchedEmulatorAssets.has(url)) continue;
    prefetchedEmulatorAssets.add(url);
    void prefetchAsset(url).catch(() => {
      prefetchedEmulatorAssets.delete(url);
    });
  }
};

export {
  N3DS_CORE,
  PS2_CORE,
  coreHasLargeState,
  coreKeepsSaveList,
  coreReadsChd,
  coreReadsZ3ds,
  coreSharesDiscSaves,
  emulatorAssetUrl,
  emulatorBiosUrl,
  emulatorSystemZipUrl,
  fdsStartOf,
  getBetaSystem,
  getEmulatorAspectRatioIndex,
  getEmulatorJsAspectRatio,
  getEmulatorJsCore,
  getSaveFileCore,
  getSaveTargetCore,
  hasFdsDiskSignature,
  hasWebgl2,
  isDolphinDirectDiscName,
  isFdsGame,
  isGameCubeCardName,
  isPs2CardName,
  isPs2SaveName,
  isWiiPlatform,
  mapLocaleToEmulatorJsLanguage,
  prefetchEmulatorAssets,
  resolveEmulatorAspectCss,
};
