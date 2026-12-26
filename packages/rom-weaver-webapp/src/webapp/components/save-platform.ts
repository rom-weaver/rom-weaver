import type { SaveGameDefinition } from "../../wasm/generated/rom-weaver-rust-types.d.ts";

/** Display names for the platform ids the save catalog uses. An unlisted id shows in upper case. */
const PLATFORM_LABELS: Record<string, string> = {
  "game-boy": "Game Boy",
  "game-boy-advance": "Game Boy Advance",
  "game-boy-color": "Game Boy Color",
  gamecube: "GameCube",
  dreamcast: "Dreamcast",
  genesis: "Genesis",
  "master-system": "Master System",
  "nintendo-3ds": "Nintendo 3DS",
  "nintendo-64": "Nintendo 64",
  "nintendo-ds": "Nintendo DS",
  nes: "NES",
  "pc-engine-cd": "PC Engine CD",
  playstation: "PlayStation",
  psp: "PlayStation Portable",
  "playstation-2": "PlayStation 2",
  saturn: "Saturn",
  "sega-32x": "Sega 32X",
  "sega-cd": "Sega CD",
  snes: "SNES",
  steam: "Steam",
  wii: "Wii",
};
/** The catalog spells some platforms two ways. Folding the short id into the long one lists a system once. */
const PLATFORM_ALIASES: Record<string, string> = { gba: "game-boy-advance", n64: "nintendo-64", nds: "nintendo-ds" };
export const canonicalPlatform = (platform: string) => PLATFORM_ALIASES[platform] ?? platform;
export const platformLabel = (platform: string) => PLATFORM_LABELS[platform] ?? platform.toUpperCase();

/** A raw GameCube card image is one of 512 KiB to 16 MiB, in powers of two. */
const GAMECUBE_CARD_SIZES = [4, 8, 16, 32, 64, 128].map((megabits) => megabits * 0x2_0000);
const N64_CONTROLLER_PAK_FORMAT = "n64_controller_pak_32k";
/** Backup-device sizes a game edits inside a combined libretro `.srm`: EEPROM 512/2048, SRAM, FlashRAM. */
/** The four devices of a Mupen64Plus save, which no other `.srm` or `.sav` is as large as. */
export const N64_COMBINED_SAVE_BYTES = 296_960;
const N64_COMBINED_DEVICE_SIZES = [512, 2048, 32768, 131072];
const N64_PAK_SET_SIZE = 131072;

/** Whether a profile can open a save file of this size.
 * An N64 combined `.srm` or 4-pak `.mpk` holds each game's device as a window, and a GameCube card each game's file. */
export const profileFitsSaveSize = (game: SaveGameDefinition, size: number) => {
  if (game.supported_save_sizes.includes(size)) return true;
  if (game.platform === "gamecube") return GAMECUBE_CARD_SIZES.includes(size);
  if (canonicalPlatform(game.platform) !== "nintendo-64") return false;
  const isPak = game.save_format === N64_CONTROLLER_PAK_FORMAT;
  if (size === N64_PAK_SET_SIZE) return isPak;
  return (
    size === N64_COMBINED_SAVE_BYTES && (isPak || N64_COMBINED_DEVICE_SIZES.includes(game.supported_save_sizes[0] ?? 0))
  );
};
