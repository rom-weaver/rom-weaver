import { isArchiveCompressionFormat } from "../lib/compression/container-format-registry.ts";
import { getFileNameExtension } from "../lib/path-utils.ts";
import {
  getCompressFormats,
  getDefaultCompressFormat,
  isOpenableCompressInput,
  type ValidatedCompressInput,
} from "./compress-service.ts";
import { type ExtractSelection, isCiaFile, selectExtractSource } from "./extract-service.ts";

/** The output value that extracts a compressed input instead of compressing it; Apply's "Uncompressed" value. */
const RAW_OUTPUT = "none";

type ConvertFormat = typeof RAW_OUTPUT | ReturnType<typeof getCompressFormats>[number];

/** Whether a staged set holds a compressed or container file. Convert extracts such a file rather than compressing it. */
const isCompressedSet = (files: File[]): boolean => files.some(isOpenableCompressInput);

/** Whether the set is one CIA package. Other tools read it as a plain ROM. Its raw output is a CCI. */
const isCiaPackage = (files: File[]): boolean => files.length === 1 && files.every(isCiaFile);

/** Compressed inputs can extract or convert directly to a different supported ROM format. */
const getConvertFormats = (input: ValidatedCompressInput): ConvertFormat[] => {
  const formats = getCompressFormats(input);
  if (isCiaPackage(input.files)) return [RAW_OUTPUT, ...formats];
  if (!isCompressedSet(input.files)) return formats;
  const ownFormat = getFileNameExtension(input.files.find(isOpenableCompressInput)?.name);
  return [RAW_OUTPUT, ...formats.filter((format) => !isArchiveCompressionFormat(format) && format !== ownFormat)];
};

/** The default target: raw output for a compressed set or CIA package, else Compress's choice. */
const getDefaultConvertFormat = (
  input: ValidatedCompressInput,
  options: Parameters<typeof getDefaultCompressFormat>[1],
): ConvertFormat =>
  isCompressedSet(input.files) || isCiaPackage(input.files) ? RAW_OUTPUT : getDefaultCompressFormat(input, options);

/**
 * Resolve a leading disc companion before looking past loose files for a container.
 */
const selectConvertExtractSource = (files: File[]): ExtractSelection | null => {
  const first = selectExtractSource(files);
  const containers = files.filter(isOpenableCompressInput);
  const leading = files[0];
  const head = leading && first?.companions.includes(leading) ? first.file : containers[0];
  if (!head) return first;
  return selectExtractSource([
    head,
    ...containers.filter((file) => file !== head),
    ...files.filter((file) => !isOpenableCompressInput(file)),
  ]);
};

export type { ConvertFormat };
export {
  getConvertFormats,
  getDefaultConvertFormat,
  isCiaPackage,
  isCompressedSet,
  RAW_OUTPUT,
  selectConvertExtractSource,
};
