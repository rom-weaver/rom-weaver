import type { MessageId } from "../presentation/localization/catalog.ts";
import { getFileNameParts, getLocalFileExtension } from "../lib/path-utils.ts";
import type { SaveConvertCommand, SaveLayout, SaveSystem } from "../wasm/generated/rom-weaver-rust-types.d.ts";
import { ROM_WEAVER_SAVE_FILE_EXTENSIONS } from "../wasm/generated/rom-weaver-format-metadata.ts";
import { canonicalPlatform, N64_COMBINED_SAVE_BYTES } from "./components/save-platform.ts";

/** What a layout's step offers. A `required` file or a system blocks the run until it is picked. */
type SaveLayoutOption = {
  id: SaveLayout;
  /** The output extension, or null when a raw save keeps the source's own. */
  extension: string | null;
  labelId: MessageId;
  /** The save catalog's platforms whose saves take this layout. A layout without any is not offered for an edited save. */
  platforms?: readonly string[];
  rom?: "required";
  size?: true;
  splitPaks?: true;
  swapWords?: true;
  /** The layout differs between systems, so one MUST be picked. */
  system?: true;
  template?: "optional" | "required";
};

const SAVE_LAYOUTS: readonly SaveLayoutOption[] = [
  { extension: null, id: "raw", labelId: "ui.saves.convert.layout.raw", size: true, swapWords: true },
  { extension: null, id: "retroarch", labelId: "ui.saves.convert.layout.retroarch", system: true },
  {
    extension: "dsv",
    id: "dsv",
    labelId: "ui.saves.convert.layout.dsv",
    platforms: ["nintendo-ds"],
    size: true,
    template: "optional",
  },
  {
    extension: "sps",
    id: "sps",
    labelId: "ui.saves.convert.layout.sps",
    platforms: ["game-boy-advance"],
    rom: "required",
    size: true,
  },
  {
    extension: "gsv",
    id: "gsv",
    labelId: "ui.saves.convert.layout.gsv",
    platforms: ["game-boy-advance"],
    size: true,
    template: "required",
  },
  {
    extension: "gme",
    id: "gme",
    labelId: "ui.saves.convert.layout.gme",
    platforms: ["playstation"],
    template: "optional",
  },
  {
    extension: "mem",
    id: "vgs",
    labelId: "ui.saves.convert.layout.vgs",
    platforms: ["playstation"],
    template: "optional",
  },
  {
    extension: "vmp",
    id: "vmp",
    labelId: "ui.saves.convert.layout.vmp",
    platforms: ["playstation"],
    template: "optional",
  },
  { extension: "mcs", id: "mcs", labelId: "ui.saves.convert.layout.mcs", platforms: ["playstation"] },
  { extension: "psv", id: "psv", labelId: "ui.saves.convert.layout.psv", platforms: ["playstation"] },
  {
    extension: "ps2",
    id: "ps2",
    labelId: "ui.saves.convert.layout.ps2",
    platforms: ["playstation-2"],
    template: "optional",
  },
  { extension: "psu", id: "psu", labelId: "ui.saves.convert.layout.psu", platforms: ["playstation-2"] },
  { extension: "gci", id: "gci", labelId: "ui.saves.convert.layout.gci", platforms: ["gamecube"] },
  { extension: null, id: "saturn-32k", labelId: "ui.saves.convert.layout.saturn32k", platforms: ["saturn"] },
  { extension: null, id: "saturn-64k", labelId: "ui.saves.convert.layout.saturn64k", platforms: ["saturn"] },
  {
    extension: "srm",
    id: "n64-srm",
    labelId: "ui.saves.convert.layout.n64Srm",
    platforms: ["nintendo-64"],
    swapWords: true,
    template: "optional",
  },
  { extension: "zip", id: "n64-files", labelId: "ui.saves.convert.layout.n64Files", splitPaks: true, swapWords: true },
];

/** The wrapper kinds that are a layout's own files, so an edited save in one needs no conversion to it. */
const CONTAINER_LAYOUTS: Record<string, SaveLayout> = {
  desmume_dsv: "dsv",
  dexdrive_gme: "gme",
  gameshark_sp_snapshot: "gsv",
  ps1_mcs: "mcs",
  ps2_memory_card: "ps2",
  ps2_psu: "psu",
  ps3_psv: "psv",
  psp_vmp: "vmp",
  shark_port_save: "sps",
  vgs_mem: "vgs",
};
/** Cheat device exports that the editor only reads. An edit is written as a `.psu`. */
const PSU_CONTAINERS = ["ps2_cbs", "ps2_max", "ps2_shark_port"];
/** These hold one game's file on a card, so they have no raw save of their own. */
const CARD_FILE_CONTAINERS = ["dreamcast_dci", "dreamcast_vmu", "ps2_memory_card", "ps2_psu", ...PSU_CONTAINERS];

/** The layouts an edited save of `platform` can also be written in, besides its own. */
const editedSaveLayouts = (platform: string, containerKind?: string): readonly SaveLayoutOption[] => {
  const own = PSU_CONTAINERS.includes(containerKind ?? "") ? "psu" : CONTAINER_LAYOUTS[containerKind ?? ""];
  const hasRawSave = containerKind !== undefined && !CARD_FILE_CONTAINERS.includes(containerKind);
  const system = canonicalPlatform(platform);
  return SAVE_LAYOUTS.filter(({ id, platforms }) =>
    id === "raw" ? hasRawSave && system !== "playstation-2" : id !== own && platforms?.includes(system),
  );
};

type SaveSystemOption = { extension: string; id: SaveSystem; labelId: MessageId };

/** The systems RetroArch saves differ between, in menu order, with the extension each core reads. */
const SAVE_SYSTEMS: readonly SaveSystemOption[] = [
  { extension: "srm", id: "nes", labelId: "ui.saves.convert.system.nes" },
  { extension: "srm", id: "snes", labelId: "ui.saves.convert.system.snes" },
  { extension: "srm", id: "gb", labelId: "ui.saves.convert.system.gb" },
  { extension: "srm", id: "gba", labelId: "ui.saves.convert.system.gba" },
  { extension: "sav", id: "nds", labelId: "ui.saves.convert.system.nds" },
  { extension: "srm", id: "n64", labelId: "ui.saves.convert.system.n64" },
  { extension: "gci", id: "gamecube", labelId: "ui.saves.convert.system.gamecube" },
  { extension: "srm", id: "psx", labelId: "ui.saves.convert.system.psx" },
  { extension: "ps2", id: "ps2", labelId: "ui.saves.convert.system.ps2" },
  { extension: "srm", id: "sms", labelId: "ui.saves.convert.system.sms" },
  { extension: "srm", id: "genesis", labelId: "ui.saves.convert.system.genesis" },
  { extension: "srm", id: "saturn", labelId: "ui.saves.convert.system.saturn" },
  { extension: "srm", id: "pce", labelId: "ui.saves.convert.system.pce" },
  { extension: "srm", id: "vb", labelId: "ui.saves.convert.system.vb" },
  { extension: "flash", id: "ngp", labelId: "ui.saves.convert.system.ngp" },
  { extension: "srm", id: "ws", labelId: "ui.saves.convert.system.ws" },
];

/** Systems whose ROM header says how its save chip is wired. */
const isRomSystem = (system: SaveSystem | null): boolean => system === "genesis";
const isTemplateSystem = (system: SaveSystem | null): boolean => system === "n64" || system === "ps2";

const KIB = 1024;
/** Save chip sizes across the supported systems, in bytes. */
const SAVE_SIZES: readonly number[] = [
  512,
  ...[2, 8, 32, 64, 128, 256, 512, 1024, 2048, 8192].map((size) => size * KIB),
];

const PS2_EXTENSIONS = ["cbs", "max", "psu"];
const N64_EXTENSIONS = ["eep", "fla", "mpk", "sra"];
const MEMORY_CARD_EXTENSIONS = ["gme", "mcs", "mem", "ps1", "psv", "psx", "vgs", "vmp"];

const getSaveLayout = (id: string): SaveLayoutOption =>
  SAVE_LAYOUTS.find((layout) => layout.id === id) ?? (SAVE_LAYOUTS[0] as SaveLayoutOption);

const isN64Part = (file: File) => N64_EXTENSIONS.includes(getLocalFileExtension(file.name));

/** The likeliest target: split a combined N64 save, join its parts, put a PlayStation 2 export on a card, split a
 * PlayStation 2 card, or unwrap anything else. */
const suggestSaveLayout = (files: readonly File[]): SaveLayout => {
  if (files.length > 1 || files.some(isN64Part)) return "n64-srm";
  const extension = getLocalFileExtension(files[0]?.name ?? "");
  if (PS2_EXTENSIONS.includes(extension)) return "ps2";
  if (extension === "ps2") return "psu";
  if (["gcp", "gcs", "raw"].includes(extension)) return "gci";
  return files[0]?.size === N64_COMBINED_SAVE_BYTES ? "n64-files" : "raw";
};

/** A raw save keeps its own extension. One taken out of a wrapper gets its system's usual one. */
const rawExtension = (fileName: string): string => {
  const extension = getLocalFileExtension(fileName);
  if (ROM_WEAVER_SAVE_FILE_EXTENSIONS.raw.some((raw) => raw === extension)) return extension;
  if (extension === "n64") return "mpk";
  if (extension === "gcs") return "gci";
  return MEMORY_CARD_EXTENSIONS.includes(extension) ? "mcr" : "sav";
};

/** The converter names a raw save by what it found in the file, which the source's own name may not say. */
const convertedExtension = (file: File, format: SaveLayout, extension: string): string =>
  format === "raw" ? getLocalFileExtension(file.name) || extension : extension;

/** The extension the output name shows before a run. A card with several saves becomes a ZIP instead. */
const layoutExtension = (layout: SaveLayoutOption, fileName: string, system: SaveSystem | null): string =>
  (layout.system ? SAVE_SYSTEMS.find((option) => option.id === system)?.extension : layout.extension) ??
  rawExtension(fileName);

const saveBaseName = (files: readonly File[]): string => getFileNameParts(files[0]?.name ?? "").stem || "save";

type SaveConvertChoices = {
  rom: File | null;
  size: number | null;
  splitPaks: boolean;
  swapWords: boolean;
  system: SaveSystem | null;
  template: File | null;
  truncate: boolean;
};

const NO_SAVE_CHOICES: SaveConvertChoices = {
  rom: null,
  size: null,
  splitPaks: false,
  swapWords: false,
  system: null,
  template: null,
  truncate: false,
};

const takesRom = (layout: SaveLayoutOption, system: SaveSystem | null): boolean =>
  layout.rom !== undefined || isRomSystem(system);
const takesTemplate = (layout: SaveLayoutOption, system: SaveSystem | null): boolean =>
  layout.template !== undefined || isTemplateSystem(system);
const takesSwapWords = (layout: SaveLayoutOption, system: SaveSystem | null): boolean =>
  layout.swapWords === true || system === "n64";

/** Only the options the layout takes, because the converter rejects any other. */
const toConvertArgs = (layout: SaveLayoutOption, choices: SaveConvertChoices) => {
  const args: Pick<SaveConvertCommand, "format" | "size" | "split_paks" | "swap_words" | "system" | "truncate"> & {
    rom?: File;
    template?: File;
  } = { format: layout.id };
  if (layout.size && choices.size !== null) {
    args.size = choices.size;
    args.truncate = choices.truncate;
  }
  if (layout.splitPaks) args.split_paks = choices.splitPaks;
  const { rom, template } = choices;
  const system = layout.system ? choices.system : null;
  if (system) args.system = system;
  if (takesSwapWords(layout, system)) args.swap_words = choices.swapWords;
  if (rom && takesRom(layout, system)) args.rom = rom;
  if (template && takesTemplate(layout, system)) args.template = template;
  return args;
};

const isMissingChoice = (layout: SaveLayoutOption, choices: SaveConvertChoices): boolean =>
  (layout.rom === "required" && !choices.rom) ||
  (layout.template === "required" && !choices.template) ||
  (layout.system === true && !choices.system);

export type { SaveConvertChoices, SaveLayoutOption };
export {
  convertedExtension,
  editedSaveLayouts,
  getSaveLayout,
  isMissingChoice,
  isRomSystem,
  layoutExtension,
  NO_SAVE_CHOICES,
  SAVE_LAYOUTS,
  SAVE_SIZES,
  SAVE_SYSTEMS,
  saveBaseName,
  suggestSaveLayout,
  takesSwapWords,
  takesTemplate,
  toConvertArgs,
};
