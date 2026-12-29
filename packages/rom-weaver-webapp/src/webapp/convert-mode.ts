import { getLocalFileExtension } from "../lib/path-utils.ts";
import { classifyFileName } from "../public/react/file-classification.ts";
import { SAVE_EDITOR_EXTENSIONS } from "../public/react/page-supported-files.ts";

/** The two converters on the Convert page. */
type ConvertMode = "files" | "saves";

const SAVE_EXTENSIONS: ReadonlySet<string> = new Set(SAVE_EDITOR_EXTENSIONS);

const readFileMode = (file: File): ConvertMode | null => {
  const kind = classifyFileName(file.name);
  if (kind !== "unknown") return "files";
  return SAVE_EXTENSIONS.has(getLocalFileExtension(file.name)) ? "saves" : null;
};

/** The one converter for all the files, or `null` when their names disagree. */
const readConvertMode = (files: readonly File[]): ConvertMode | null => {
  const [first, ...rest] = files.map(readFileMode);
  return first && rest.every((mode) => mode === first) ? first : null;
};

/** The converter for files the visitor sent to `view` by choice, whatever the Convert page showed last. */
const chosenConvertMode = (view: string, files: readonly File[]): ConvertMode | undefined =>
  view === "convert" ? (readConvertMode(files) ?? undefined) : undefined;

export { type ConvertMode, chosenConvertMode, readConvertMode, SAVE_EXTENSIONS };
