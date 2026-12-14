import { isArchiveCompressionFormat } from "../lib/compression/container-format-registry.ts";
import { getFileNameExtension } from "../lib/path-utils.ts";
import {
  getCompressFormats,
  getDefaultCompressFormat,
  isOpenableCompressInput,
  type ValidatedCompressInput,
} from "./compress-service.ts";
import { type ExtractSelection, selectExtractSource } from "./extract-service.ts";

/** The output value that extracts a compressed input instead of compressing it; Apply's "Uncompressed" value. */
const RAW_OUTPUT = "none";

type ConvertFormat = typeof RAW_OUTPUT | ReturnType<typeof getCompressFormats>[number];

/** Whether a staged set holds a compressed or container file, which Convert extracts rather than compresses. */
const isCompressedSet = (files: File[]): boolean => files.some(isOpenableCompressInput);

/**
 * The single-hop targets for a staged set. A raw set gets Compress's formats. A compressed set gets the raw
 * output plus any ROM-specific format the engine writes from it directly; it is never wrapped in a ZIP or 7z
 * or rewritten into its own format, since neither changes the content.
 */
const getConvertFormats = (input: ValidatedCompressInput): ConvertFormat[] => {
  const formats = getCompressFormats(input);
  if (!isCompressedSet(input.files)) return formats;
  const ownFormat = getFileNameExtension(input.files.find(isOpenableCompressInput)?.name);
  return [RAW_OUTPUT, ...formats.filter((format) => !isArchiveCompressionFormat(format) && format !== ownFormat)];
};

/** The default target: the raw output for a compressed set, else Compress's automatic choice. */
const getDefaultConvertFormat = (
  input: ValidatedCompressInput,
  options: Parameters<typeof getDefaultCompressFormat>[1],
): ConvertFormat => (isCompressedSet(input.files) ? RAW_OUTPUT : getDefaultCompressFormat(input, options));

/**
 * The file an extract run opens from a compressed set. Container files are tried first, so a set that starts
 * with a companion (an NFS `htk.bin` key, a `.wbf1` part) or a loose file still opens its container.
 */
const selectConvertExtractSource = (files: File[]): ExtractSelection | null =>
  selectExtractSource([
    ...files.filter(isOpenableCompressInput),
    ...files.filter((file) => !isOpenableCompressInput(file)),
  ]);

export type { ConvertFormat };
export { getConvertFormats, getDefaultConvertFormat, RAW_OUTPUT, selectConvertExtractSource };
