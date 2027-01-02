/**
 * Starts the player in the game's frame. The page sets `EJS_*` globals first. Its scripts can put a wrapper in place of
 * the player's module through `EJS_paths`, and hook the finished player as it is set on `window.EJS_emulator`.
 */

import type { Player } from "./player.ts";
import type { PlayerConfig } from "./types.ts";

type PageSettings = {
  EJS_backgroundColor?: string;
  EJS_biosUrl?: string;
  EJS_color?: string;
  EJS_controlScheme?: string;
  EJS_core: string;
  EJS_DEBUG_XX?: boolean;
  EJS_defaultControls?: PlayerConfig["defaultControls"];
  EJS_defaultOptions?: Record<string, string>;
  EJS_emulator: Player;
  EJS_externalFiles?: Record<string, string>;
  EJS_gameName: string;
  EJS_gameUrl: string;
  EJS_hideSettings?: string[];
  EJS_language?: string;
  EJS_noAutoFocus?: boolean;
  EJS_onGameStart?: () => void;
  EJS_paths?: Record<string, string>;
  EJS_pathtodata: string;
  EJS_player: string;
  EJS_ready?: () => void;
  EJS_retroarchOpts?: Record<string, string | number>;
  EJS_startOnLoaded?: boolean;
  EJS_threads?: boolean;
  EJS_volume?: number;
};

const PLAYER_FILE = "emulator.min.js";

/** The languages under `localization/`. The player's own words are English. */
const LANGUAGES: ReadonlySet<string> = new Set(
  "ar bn de el es fa fr hi it ja jv km ko pt ro ru tr ua ur vi zh".split(" "),
);

const readTranslations = async (language: string, dataPath: string): Promise<Record<string, string> | undefined> => {
  const known = [language, language.split(/[-_]/)[0] ?? ""].find((code) => LANGUAGES.has(code));
  if (!known) return undefined;
  try {
    const response = await fetch(`${dataPath}localization/${known}.json`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as Record<string, string>;
  } catch (error) {
    console.warn("Could not read the player's translations", error);
    return undefined;
  }
};

const readConfig = async (page: PageSettings): Promise<PlayerConfig> => {
  const language = page.EJS_language || navigator.language;
  return {
    backgroundColor: page.EJS_backgroundColor ?? "rgb(51, 51, 51)",
    biosUrl: page.EJS_biosUrl,
    color: page.EJS_color,
    controlScheme: page.EJS_controlScheme,
    dataPath: page.EJS_pathtodata,
    defaultControls: page.EJS_defaultControls,
    defaultOptions: page.EJS_defaultOptions ?? {},
    externalFiles: page.EJS_externalFiles,
    gameName: page.EJS_gameName,
    gameUrl: page.EJS_gameUrl,
    hideSettings: page.EJS_hideSettings ?? [],
    language,
    logsCore: page.EJS_DEBUG_XX === true,
    noAutoFocus: page.EJS_noAutoFocus === true,
    retroarchOpts: page.EJS_retroarchOpts,
    startOnLoad: page.EJS_startOnLoaded === true,
    system: page.EJS_core,
    threads: page.EJS_threads === true,
    translations: await readTranslations(language, page.EJS_pathtodata),
    volume: page.EJS_volume,
  };
};

const startPlayer = async (page: PageSettings) => {
  const file = page.EJS_paths?.[PLAYER_FILE] ?? page.EJS_pathtodata + PLAYER_FILE;
  let module: { default: typeof Player };
  try {
    module = (await import(/* @vite-ignore */ new URL(file, document.baseURI).href)) as typeof module;
  } catch (error) {
    // The page's load script listens for these words.
    console.error("EmulatorJS failed to load", error);
    return;
  }
  const player = new module.default(page.EJS_player, await readConfig(page));
  page.EJS_emulator = player;
  if (page.EJS_ready) player.on("ready", page.EJS_ready);
  if (page.EJS_onGameStart) player.on("start", page.EJS_onGameStart);
  player.begin();
};

void startPlayer(window as unknown as PageSettings);
