import type { MessageId } from "../presentation/localization/catalog.ts";
import { getFileNameExtension, getFileNameParts } from "../lib/path-utils.ts";
import type { SaveConvertCommand, SaveLayout } from "../wasm/generated/rom-weaver-rust-types.d.ts";
import { ROM_WEAVER_SAVE_FILE_EXTENSIONS } from "../wasm/generated/rom-weaver-format-metadata.ts";

/** What a layout's step offers. A `required` file blocks the run until it is picked. */
type SaveLayoutOption = {
  id: SaveLayout;
  /** The output extension, or null when a raw save keeps the source's own. */
  extension: string | null;
  labelId: MessageId;
  rom?: "required";
  size?: true;
  splitPaks?: true;
  swapWords?: true;
  template?: "optional" | "required";
};

const SAVE_LAYOUTS: readonly SaveLayoutOption[] = [
  { extension: null, id: "raw", labelId: "ui.saves.convert.layout.raw", size: true, swapWords: true },
  { extension: "dsv", id: "dsv", labelId: "ui.saves.convert.layout.dsv", size: true, template: "optional" },
  { extension: "sps", id: "sps", labelId: "ui.saves.convert.layout.sps", rom: "required", size: true },
  { extension: "gsv", id: "gsv", labelId: "ui.saves.convert.layout.gsv", size: true, template: "required" },
  { extension: "gme", id: "gme", labelId: "ui.saves.convert.layout.gme", template: "optional" },
  { extension: "mem", id: "vgs", labelId: "ui.saves.convert.layout.vgs", template: "optional" },
  { extension: "vmp", id: "vmp", labelId: "ui.saves.convert.layout.vmp", template: "optional" },
  {
    extension: "srm",
    id: "n64-srm",
    labelId: "ui.saves.convert.layout.n64Srm",
    swapWords: true,
    template: "optional",
  },
  { extension: "zip", id: "n64-files", labelId: "ui.saves.convert.layout.n64Files", splitPaks: true, swapWords: true },
];

const KIB = 1024;
/** Save chip sizes across the supported systems, in bytes. */
const SAVE_SIZES: readonly number[] = [
  512,
  ...[2, 8, 32, 64, 128, 256, 512, 1024, 2048, 8192].map((size) => size * KIB),
];

const N64_EXTENSIONS = ["eep", "fla", "mpk", "sra"];
const N64_COMBINED_SIZE = 296_960;
const MEMORY_CARD_EXTENSIONS = ["gme", "mem", "psv", "vgs", "vmp"];

const getSaveLayout = (id: string): SaveLayoutOption =>
  SAVE_LAYOUTS.find((layout) => layout.id === id) ?? (SAVE_LAYOUTS[0] as SaveLayoutOption);

const isN64Part = (file: File) => N64_EXTENSIONS.includes(getFileNameExtension(file.name));

/** The likeliest target: split a combined N64 save, join its parts, or unwrap anything else. */
const suggestSaveLayout = (files: readonly File[]): SaveLayout => {
  if (files.length > 1 || files.some(isN64Part)) return "n64-srm";
  return files[0]?.size === N64_COMBINED_SIZE ? "n64-files" : "raw";
};

/** A raw save keeps its own extension. One taken out of a wrapper gets its system's usual one. */
const rawExtension = (fileName: string): string => {
  const extension = getFileNameExtension(fileName);
  if (ROM_WEAVER_SAVE_FILE_EXTENSIONS.raw.some((raw) => raw === extension)) return extension;
  return MEMORY_CARD_EXTENSIONS.includes(extension) ? "mcr" : "sav";
};

const saveBaseName = (files: readonly File[]): string => getFileNameParts(files[0]?.name ?? "").stem || "save";

type SaveConvertChoices = {
  rom: File | null;
  size: number | null;
  splitPaks: boolean;
  swapWords: boolean;
  template: File | null;
  truncate: boolean;
};

/** Only the options the layout takes, because the converter rejects any other. */
const toConvertArgs = (layout: SaveLayoutOption, choices: SaveConvertChoices) => {
  const args: Pick<SaveConvertCommand, "format" | "size" | "split_paks" | "swap_words" | "truncate"> & {
    rom?: File;
    template?: File;
  } = { format: layout.id };
  if (layout.size && choices.size !== null) {
    args.size = choices.size;
    args.truncate = choices.truncate;
  }
  if (layout.swapWords) args.swap_words = choices.swapWords;
  if (layout.splitPaks) args.split_paks = choices.splitPaks;
  if (layout.rom && choices.rom) args.rom = choices.rom;
  if (layout.template && choices.template) args.template = choices.template;
  return args;
};

const isMissingFile = (layout: SaveLayoutOption, choices: SaveConvertChoices): boolean =>
  (layout.rom === "required" && !choices.rom) || (layout.template === "required" && !choices.template);

export type { SaveConvertChoices, SaveLayoutOption };
export {
  getSaveLayout,
  isMissingFile,
  rawExtension,
  SAVE_LAYOUTS,
  SAVE_SIZES,
  saveBaseName,
  suggestSaveLayout,
  toConvertArgs,
};
