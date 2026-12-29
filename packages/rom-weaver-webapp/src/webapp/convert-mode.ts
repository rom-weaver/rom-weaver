import { getFileNameExtension } from "../lib/path-utils.ts";
import { classifyFileName } from "../public/react/file-classification.ts";
import { ROM_WEAVER_SAVE_FILE_EXTENSIONS } from "../wasm/generated/rom-weaver-format-metadata.ts";

/** The two converters on the Convert page. */
type ConvertMode = "files" | "saves";

const SAVE_EXTENSIONS: ReadonlySet<string> = new Set([
  ...ROM_WEAVER_SAVE_FILE_EXTENSIONS.raw,
  ...ROM_WEAVER_SAVE_FILE_EXTENSIONS.containers.flatMap((container) => container.extensions),
]);

const readFileMode = (file: File): ConvertMode | null => {
  const kind = classifyFileName(file.name);
  if (kind !== "unknown") return "files";
  return SAVE_EXTENSIONS.has(getFileNameExtension(file.name)) ? "saves" : null;
};

/** The converter every file in the set belongs to, or `null` when their names don't agree on one. */
const readConvertMode = (files: readonly File[]): ConvertMode | null => {
  const [first, ...rest] = files.map(readFileMode);
  return first && rest.every((mode) => mode === first) ? first : null;
};

/** The converter for files the visitor sent to `view` by choice, whatever the Convert page showed last. */
const chosenConvertMode = (view: string, files: readonly File[]): ConvertMode | undefined =>
  view === "convert" ? (readConvertMode(files) ?? undefined) : undefined;

export { type ConvertMode, chosenConvertMode, readConvertMode, SAVE_EXTENSIONS };
