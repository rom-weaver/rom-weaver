const PLATFORM_CORES: Readonly<Record<string, string>> = {
  "game-boy": "gb",
  "game-boy-color": "gb",
  gba: "gba",
  nds: "nds",
  snes: "snes",
  "Atari 7800": "atari7800",
  "Atari Lynx": "lynx",
  "Nintendo 64": "n64",
  "Nintendo DS": "nds",
  "Nintendo Entertainment System": "nes",
  "Nintendo Famicom Disk System": "nes",
  "Nintendo Game Boy": "gb",
  "Nintendo Game Boy Advance": "gba",
  "Nintendo GameCube": "dolphin",
  "Nintendo Super Nintendo Entertainment System": "snes",
  "Sega Master System": "segaMS",
  "Sega Mega Drive _ Genesis": "segaMD",
  "Sega Saturn": "segaSaturn",
  "Sony PlayStation": "psx",
  "Sony Playstation Portable": "psp",
};

const EXTENSION_CORES: Readonly<Record<string, string>> = {
  ".a78": "atari7800",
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
  ".sfc": "snes",
  ".smd": "segaMD",
  ".smc": "snes",
  ".sms": "segaMS",
  ".z64": "n64",
};

/**
 * Size the player to the display ratio so touch controls stay near the video.
 * Ratios can differ from framebuffer dimensions; the DS stacks its two screens.
 */
const CORE_ASPECT_RATIOS: Readonly<Record<string, string>> = {
  gb: "10 / 9",
  gba: "3 / 2",
  lynx: "80 / 51",
  nds: "2 / 3",
  psp: "30 / 17",
  segaGG: "10 / 9",
};

const DEFAULT_ASPECT_RATIO = "4 / 3";

const getEmulatorJsAspectRatio = (core?: string): string =>
  (core ? CORE_ASPECT_RATIOS[core] : undefined) ?? DEFAULT_ASPECT_RATIO;

/**
 * The vendored cores that read a CHD themselves, taken from each core's
 * libretro `valid_extensions` and reader code: pcsx_rearmed and
 * genesis_plus_gx read `chd`. yabause advertises `chd` but its `ISOCDInit` has
 * no CHD reader and rejects the file as a raw ISO, so a Saturn CHD is
 * extracted first. Every other core needs the disc extracted too - ppsspp
 * accepts only `elf, iso, cso, prx, pbp`, and smsplus no disc image at all.
 */
const WII_PLATFORM = "Nintendo Wii";

/** The dolphin core is GameCube only; a Wii disc has a platform but no core, so callers can name the reason. */
const isWiiPlatform = (platform?: string): boolean => platform?.trim() === WII_PLATFORM;

/**
 * Disc containers the dolphin core reads itself. They MUST reach it unextracted:
 * an expanded GameCube disc is 1.4 GB.
 */
const DOLPHIN_DISC_CONTAINER_PATTERN = /\.(?:rvz|wia|gcz|ciso)$/i;

const isDolphinDiscContainerName = (fileName: string): boolean => DOLPHIN_DISC_CONTAINER_PATTERN.test(fileName.trim());

const CHD_CAPABLE_CORES: ReadonlySet<string> = new Set(["psx", "segaMD"]);

const coreReadsChd = (core?: string): boolean => !!core && CHD_CAPABLE_CORES.has(core);

const getEmulatorJsCore = (platform?: string, fileName?: string): string | undefined => {
  const normalizedPlatform = platform?.trim();
  if (normalizedPlatform) return PLATFORM_CORES[normalizedPlatform];
  const match = fileName
    ?.trim()
    .toLowerCase()
    .match(/\.[^./]+$/);
  return match ? EXTENSION_CORES[match[0]] : undefined;
};

/** Save extensions only one system writes; `.sav` and `.srm` are shared by many, so they name no core. */
const SAVE_EXTENSION_CORES: Readonly<Record<string, string>> = {
  ".eep": "n64",
  ".fla": "n64",
  ".mcd": "psx",
  ".mcr": "psx",
  ".mpk": "n64",
  ".sra": "n64",
};

const getSaveFileCore = (fileName: string): string | undefined => {
  const match = fileName
    .trim()
    .toLowerCase()
    .match(/\.[^./]+$/);
  return match ? SAVE_EXTENSION_CORES[match[0]] : undefined;
};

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

/** The dolphin core runs on pthreads, which need a cross-origin isolated page. */
const isCoreBlockedByIsolation = (core: string): boolean =>
  core === "dolphin" && typeof crossOriginIsolated !== "undefined" && !crossOriginIsolated;

/** Whether a headless boot check can start `core` on this page. */
const canStartCore = (core: string): boolean => hasWebgl2() && !isCoreBlockedByIsolation(core);

const emulatorAssetUrl = (path: string) =>
  typeof document === "undefined" ? `/${path}` : new URL(path, document.baseURI).href;

// BIOS files a core always starts with. The yabause core loads
// `saturn_bios.bin` from its system folder, and EmulatorJS names the
// downloaded BIOS after the URL's last path segment, minus the query.
// EmulatorJS keeps its IndexedDB copy under the segment with the query
// and reuses it while the size matches, so the `sha256` parameter makes
// a changed file replace it. The service worker ignores that parameter.
const CORE_BIOS_PATHS: Readonly<Record<string, string>> = {
  segaSaturn: "emulatorjs/bios/saturn_bios.bin?sha256=3df8ca51aea8b43d00a2a606b5ffa858ea5256538b5568c7c7a8e5c95a930e91",
};

// Dolphin needs its system folder (fonts, game settings, shaders). The sha256
// pins the URL as it does for the Saturn BIOS, and matches vendor/emulatorjs.lock.json.
const DOLPHIN_SYSTEM_ZIP_PATH =
  "emulatorjs/data/dolphin/dolphin-sys.zip?sha256=df65705fd9e3ff9a60c4244dcf2951a8661c9b470ff776eaa9bca67010059c95";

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

export {
  canStartCore,
  coreReadsChd,
  emulatorAssetUrl,
  emulatorBiosUrl,
  emulatorSystemZipUrl,
  fdsStartOf,
  getEmulatorJsAspectRatio,
  getEmulatorJsCore,
  getSaveFileCore,
  hasFdsDiskSignature,
  hasWebgl2,
  isDolphinDiscContainerName,
  isCoreBlockedByIsolation,
  isFdsGame,
  isWiiPlatform,
};
