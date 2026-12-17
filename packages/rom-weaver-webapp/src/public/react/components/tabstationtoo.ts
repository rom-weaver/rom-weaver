import { emulatorAssetUrl, getEmulatorJsCore } from "./emulatorjs.ts";

// PlayStation 2 discs play in TabStationToo (PCSX2 in wasm, rom-weaver/TabStationToo branch rom-weaver-embed).
// The page is served under /tabstationtoo/ and framed with ?embed=1. Only the Test page routes here. It boots the
// bundled OpenPS2BIOS build from rom-weaver/OpenPS2BIOS, which adds memory card modules, so players bring no BIOS.
const TAB_STATION_TOO_CORE = "tabstationtoo";
const PS2_PLATFORM = "Sony PlayStation 2";
const TAB_STATION_TOO_BIOS = "OpenPS2BIOS-0.8-memcard.bin";

const isTabStationTooCore = (core?: string | null): boolean => core === TAB_STATION_TOO_CORE;

const isTabStationTooPlatform = (platform?: string): boolean => platform === PS2_PLATFORM;

/** The Test page's player for a game: TabStationToo for PS2 discs, else the EmulatorJS core. */
const getTestPlayerCore = (platform?: string, fileName?: string): string | undefined =>
  isTabStationTooPlatform(platform) ? TAB_STATION_TOO_CORE : getEmulatorJsCore(platform, fileName);

/**
 * The framed player's address for the disc at `gameUrl`, with the memory card at `cardUrl` in slot 1. A blob: URL
 * has no file name. `discname` supplies one, so TabStationToo can tell a .chd, .cso or .zso from an ISO.
 */
const tabStationTooUrl = (gameUrl: string, fileName: string, cardUrl?: string): string => {
  const query = new URLSearchParams({
    bios: emulatorAssetUrl(`tabstationtoo/bios/${TAB_STATION_TOO_BIOS}`),
    disc: gameUrl,
    discname: fileName,
    embed: "1",
  });
  if (cardUrl) {
    query.set("card", cardUrl);
    query.set("cardname", "rom-weaver.ps2");
  }
  return `${emulatorAssetUrl("tabstationtoo/index.html")}?${query}`;
};

export { getTestPlayerCore, isTabStationTooCore, isTabStationTooPlatform, tabStationTooUrl };
