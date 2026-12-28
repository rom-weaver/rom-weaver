import { createLogger } from "../../lib/logging.ts";
import { getFileNameParts } from "../../lib/path-utils.ts";
import {
  type EmulatorCardFile,
  isPs2MemoryCard,
  readCurrentPs2MemoryCard,
  readImportBytes,
} from "../../storage/browser/emulator-saves.ts";
import type { SaveSystem } from "../../wasm/generated/rom-weaver-rust-types.d.ts";
import { getSaveFileCore, PS2_CORE } from "./components/emulatorjs.ts";
import { N64_COMBINED_SAVE_BYTES } from "../../webapp/components/save-platform.ts";

const logger = createLogger("emulator-player-save");

const GAMECUBE_CORE = "dolphin";
const MEMORY_CARD_SAVE_ERROR = "This save goes onto a memory card. Drop it in the Emulator together with its game.";
/** ppsspp and Azahar keep each save as a folder of files, so they have no system here. */
const CORE_SAVE_SYSTEMS: Readonly<Record<string, SaveSystem>> = {
  [GAMECUBE_CORE]: "gamecube",
  [PS2_CORE]: "ps2",
  gb: "gb",
  gba: "gba",
  n64: "n64",
  nds: "nds",
  nes: "nes",
  ngp: "ngp",
  pce: "pce",
  psx: "psx",
  sega32x: "genesis",
  segaGG: "sms",
  segaMD: "genesis",
  segaMS: "sms",
  segaSaturn: "saturn",
  snes: "snes",
  vb: "vb",
  ws: "ws",
};

/** These cores give RetroArch no save memory, so nothing would read a save file. */
const NO_SAVE_CORES = ["atari2600", "atari7800", "lynx"];

/** The Genesis header's save chip entry ends before this. */
const GENESIS_HEADER_BYTES = 0x200;
const N64_PART_NAME = /\.(?:eep|fla|mpk|sra)$/i;

const GCI_CODE = [0, 4] as const;
const GCI_MAKER = [4, 6] as const;
const GCI_NAME = [8, 0x28] as const;
/** The last letter of a GameCube game code names its country. Dolphin has one card folder for each region. */
const GCI_REGION_FOLDERS: Readonly<Record<string, string>> = {
  B: "USA",
  E: "USA",
  J: "JAP",
  K: "JAP",
  N: "USA",
  Q: "JAP",
  T: "JAP",
  W: "JAP",
};

/** What the core reads: its one save file, or a GameCube card's files. */
type PlayerSave = { cardFiles?: EmulatorCardFile[]; bytes?: Uint8Array; warnings: string[] };
type PlayerGame = {
  core: string;
  /** Reads the card that a PS2 export is added to. The default is the one the next game plays with. */
  readPs2Card?: () => Promise<Uint8Array | undefined>;
  rom?: Blob;
};

/** Whether one save file can hold a save of `core`. */
const hasSaveFile = (core: string): boolean => core in CORE_SAVE_SYSTEMS;
/** RetroArch's compressed save: `#RZIPv`, a version byte, `#`, a u32 chunk size, and the save's size as a u64. */
const RZIP_MAGIC = "#RZIPv";
const RZIP_SIZE_OFFSET = 12;
const RZIP_HEADER_BYTES = 20;

const isRetroArchCompressed = (bytes: Uint8Array): boolean =>
  bytes.byteLength >= RZIP_HEADER_BYTES && String.fromCharCode(...bytes.subarray(0, RZIP_MAGIC.length)) === RZIP_MAGIC;

/** Whether `bytes` are a Mupen64Plus save, as it is or compressed by RetroArch. */
const isN64CombinedSave = (bytes: Uint8Array): boolean => {
  if (!isRetroArchCompressed(bytes)) return bytes.byteLength === N64_COMBINED_SAVE_BYTES;
  const header = new DataView(bytes.buffer, bytes.byteOffset, RZIP_HEADER_BYTES);
  return header.getBigUint64(RZIP_SIZE_OFFSET, true) === BigInt(N64_COMBINED_SAVE_BYTES);
};

const isN64SavePart = (fileName: string): boolean => N64_PART_NAME.test(fileName.trim());

const readText = (gci: Uint8Array, [start, end]: readonly [number, number]): string =>
  String.fromCharCode(...gci.subarray(start, end)).replace(/\0.*$/s, "");

/** Names each `.gci` as Dolphin does and puts it in its region's card folder. */
const toCardFiles = async (files: readonly File[]): Promise<EmulatorCardFile[]> => {
  const paths = new Set<string>();
  const cardFiles: EmulatorCardFile[] = [];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const code = readText(bytes, GCI_CODE);
    const name = [readText(bytes, GCI_MAKER), code, readText(bytes, GCI_NAME)]
      .join("-")
      .replace(/[^ -~]|["*/:<>?\\|]/g, "_");
    const folder = `${GCI_REGION_FOLDERS[code.charAt(3)] ?? "EUR"}/Card A`;
    let path = `${folder}/${name}.gci`;
    for (let copy = 2; paths.has(path); copy += 1) path = `${folder}/${name}-${copy}.gci`;
    paths.add(path);
    cardFiles.push({ bytes, path });
  }
  return cardFiles;
};

/** A PS2 export goes onto the card that every game shares. A whole card replaces it. */
const readPs2Template = async (
  files: readonly File[],
  readPs2Card = readCurrentPs2MemoryCard,
): Promise<{ template?: File }> => {
  const [file] = files;
  if (!file || isPs2MemoryCard(await readImportBytes(file))) return {};
  const card = await readPs2Card();
  return card ? { template: new File([new Uint8Array(card)], "memory-card.ps2") } : {};
};

/** Converts a save of any layout to what `core` reads. Several files MUST be the parts of one Nintendo 64 save. */
const convertPlayerSave = async (
  files: readonly File[],
  { core, readPs2Card, rom }: PlayerGame,
): Promise<PlayerSave> => {
  const system = CORE_SAVE_SYSTEMS[core];
  if (!system) {
    throw new Error(
      NO_SAVE_CORES.includes(core)
        ? "The emulator core of this system reads no save files."
        : "This system keeps each save as a folder of files, so the player cannot load one save file.",
    );
  }
  const { convertSaves } = await import("../../platform/browser/browser-save-convert-api.ts");
  const converted = await convertSaves({
    baseName: getFileNameParts(files[0]?.name ?? "").stem || "save",
    files: [...files],
    format: "retroarch",
    system,
    ...(system === "genesis" && rom ? { rom: new File([rom.slice(0, GENESIS_HEADER_BYTES)], "header.md") } : {}),
    ...(system === "ps2" ? await readPs2Template(files, readPs2Card) : {}),
  });
  const { warnings } = converted;
  logger.debug("converted a save for the player", { core, files: converted.files.length, warnings });
  if (core === GAMECUBE_CORE) return { cardFiles: await toCardFiles(converted.files), warnings };
  return { bytes: await readImportBytes(converted.files[0]), warnings };
};

/** One file for a save that waits for its game: the parts of a Nintendo 64 save joined, or the file itself. */
const joinSaveParts = async (files: readonly File[]): Promise<{ save?: File; warnings: string[] }> => {
  const [first, ...others] = files;
  if (!(first && others.length)) return { save: first, warnings: [] };
  const { bytes, warnings } = await convertPlayerSave(files, { core: "n64" });
  const name = `${getFileNameParts(first.name).stem || "save"}.srm`;
  return { save: new File([new Uint8Array(bytes ?? [])], name), warnings };
};

/** The raw save in a file whose name does not say its system, as every one-file core reads it. */
const readRawSave = async (file: File): Promise<PlayerSave> => {
  const stored = await readImportBytes(file);
  if (stored.byteLength === N64_COMBINED_SAVE_BYTES) return { bytes: stored, warnings: [] };
  if (isN64CombinedSave(stored)) return convertPlayerSave([file], { core: "n64" });
  const { convertSaves } = await import("../../platform/browser/browser-save-convert-api.ts");
  const { files, warnings } = await convertSaves({ baseName: "save", files: [file], format: "raw" });
  const [raw] = files;
  const core = raw && getSaveFileCore(raw.name);
  if (core === GAMECUBE_CORE) throw new Error(MEMORY_CARD_SAVE_ERROR);
  // A DexDrive `.n64` holds a Controller Pak, which has its own place in the save that the core reads.
  if (core === "n64") return convertPlayerSave([file], { core });
  return { bytes: await readImportBytes(raw), warnings };
};

export type { PlayerSave };
export {
  convertPlayerSave,
  hasSaveFile,
  isN64CombinedSave,
  isN64SavePart,
  joinSaveParts,
  MEMORY_CARD_SAVE_ERROR,
  readRawSave,
};
