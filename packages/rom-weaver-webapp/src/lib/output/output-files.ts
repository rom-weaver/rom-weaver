import type { ArchiveOutputSettings, CompressionIntermediateOptions } from "../../types/workflow-compression.ts";
import type { WorkflowRomFileLike as SourceFileLike } from "../../types/workflow-source.ts";
import OutputCompressionManager from "../compression/output-compression-manager.ts";
import {
  createRomSpecificExtensionRegex,
  hasRomSpecificExtension,
  RVZ_DECOMPRESSION_INPUT_EXTENSIONS,
} from "../compression/rom-specific-format-support.ts";
import {
  isZ3dsCompressedExtension,
  z3dsUnderlyingExtensionForCompressedExtension,
  z3dsUnderlyingExtensionForMagic,
} from "../compression/z3ds-subtypes.ts";
import { appendFileNameExtension } from "../input/path-utils.ts";
import { chdModeFromMetadata } from "../input/rom-specific-file-utils.ts";
import { CHD_EXTENSION_REGEX } from "../path-utils.ts";
import {
  getLiteralFileNameExtension,
  hasKnownOutputExtension,
  removeKnownOutputExtension,
  withOutputExtension,
} from "./output-name-validation.ts";

const RVZ_EXTENSION_REGEX = createRomSpecificExtensionRegex(RVZ_DECOMPRESSION_INPUT_EXTENSIONS);
const ARCHIVE_EXTENSION_REGEX = /\.(7z|zip)$/i;

const getSourceExtension = (source: SourceFileLike | null | undefined, fallback?: string): string => {
  if (source && typeof source.getExtension === "function") {
    const extension = source.getExtension();
    if (extension) return extension;
  }
  return fallback === undefined ? "" : fallback;
};

const getOptionalString = (value: string | number | boolean | null | undefined) =>
  typeof value === "string" ? value : undefined;
const getOptionalCompressionLevel = (value: string | number | boolean | null | undefined) =>
  typeof value === "string" || typeof value === "number" || value === null ? value : undefined;

const getArchiveOutputOptions = (compression: string, settings: ArchiveOutputSettings) => ({
  sevenZipCodec:
    compression === "7z"
      ? OutputCompressionManager.getArchiveCodec("7z", {
          sevenZipCodec: getOptionalString(settings.sevenZipCodec),
          zipCodec: getOptionalString(settings.zipCodec),
        }) || undefined
      : getOptionalString(settings.sevenZipCodec),
  sevenZipLevel: getOptionalCompressionLevel(settings.sevenZipLevel),
  zipCodec:
    compression === "zip"
      ? OutputCompressionManager.getArchiveCodec("zip", {
          sevenZipCodec: getOptionalString(settings.sevenZipCodec),
          zipCodec: getOptionalString(settings.zipCodec),
        }) || undefined
      : getOptionalString(settings.zipCodec),
  zipLevel: getOptionalCompressionLevel(settings.zipLevel),
});

const getCompressedOutputFileName = (
  fileName: string,
  compression: string,
  settings: ArchiveOutputSettings,
  source?: SourceFileLike | null,
): string => {
  if (compression === "7z" || compression === "zip") {
    return appendFileNameExtension(
      fileName,
      OutputCompressionManager.getArchiveOutputExtension(compression, getArchiveOutputOptions(compression, settings)),
    );
  }

  const sourceExtension = source ? getSourceExtension(source, "") : "";
  const resolvedSourceFileName = withOutputExtension(fileName, sourceExtension);
  const compressionSource =
    source && typeof source === "object"
      ? {
          ...source,
          fileName: resolvedSourceFileName,
        }
      : { fileName: resolvedSourceFileName };
  return OutputCompressionManager.getCompressedFileName(
    compressionSource,
    compression,
    getArchiveOutputOptions(compression, settings),
  );
};

const getChdIntermediateFileName = (
  fileName: string,
  source: SourceFileLike | null | undefined,
  chdOutputMode: string | null | undefined,
): string => {
  if (!source) return fileName;
  const defaultExtension = getSourceExtension(source, chdModeFromMetadata(source?.metadata) === "cd" ? "bin" : "iso");
  if (!hasKnownOutputExtension(fileName, defaultExtension)) return appendFileNameExtension(fileName, defaultExtension);
  if (CHD_EXTENSION_REGEX.test(fileName)) {
    const sourceExtension = getSourceExtension(source, chdOutputMode === "cd" ? "bin" : "iso");
    return appendFileNameExtension(
      removeKnownOutputExtension(fileName),
      sourceExtension || (chdModeFromMetadata(source?.metadata) === "cd" ? "bin" : "iso"),
    );
  }
  return fileName;
};

const getArchiveIntermediateFileName = (fileName: string, source: SourceFileLike | null | undefined): string => {
  if (!source) return fileName;
  const defaultExtension = getSourceExtension(source, "bin");
  if (!hasKnownOutputExtension(fileName, defaultExtension)) return appendFileNameExtension(fileName, defaultExtension);
  if (ARCHIVE_EXTENSION_REGEX.test(fileName))
    return appendFileNameExtension(removeKnownOutputExtension(fileName), defaultExtension);
  return fileName;
};

const getRvzIntermediateFileName = (fileName: string, source: SourceFileLike | null | undefined): string => {
  if (!source) return fileName;
  const normalizeRvzSourceExtension = (extension: string) =>
    extension && hasRomSpecificExtension(RVZ_DECOMPRESSION_INPUT_EXTENSIONS, extension) ? "iso" : extension;
  const defaultExtension = normalizeRvzSourceExtension(getSourceExtension(source, "iso"));
  if (!hasKnownOutputExtension(fileName, defaultExtension)) return appendFileNameExtension(fileName, defaultExtension);
  if (RVZ_EXTENSION_REGEX.test(fileName))
    return appendFileNameExtension(removeKnownOutputExtension(fileName), defaultExtension || "iso");
  return fileName;
};

const getZ3dsDecompressedSourceExtension = (source: SourceFileLike | null | undefined): string => {
  const sourceExtension = getSourceExtension(source, "");
  const specific = z3dsUnderlyingExtensionForCompressedExtension(sourceExtension);
  if (specific) return specific;
  const magicExtension = z3dsUnderlyingExtensionForMagic(source?.metadata?.underlyingMagic);
  if (sourceExtension === "z3ds") return magicExtension || "3ds";
  return sourceExtension || magicExtension || "3ds";
};

const getZ3dsIntermediateFileName = (fileName: string, source: SourceFileLike | null | undefined): string => {
  if (!source) return fileName;
  const sourceExtension = getZ3dsDecompressedSourceExtension(source);
  if (!hasKnownOutputExtension(fileName, sourceExtension)) return appendFileNameExtension(fileName, sourceExtension);
  if (isZ3dsCompressedExtension(getLiteralFileNameExtension(fileName))) {
    return appendFileNameExtension(removeKnownOutputExtension(fileName), sourceExtension);
  }
  return fileName;
};

const getPbpIntermediateFileName = (fileName: string, source: SourceFileLike | null | undefined): string => {
  if (!source) return fileName;
  const defaultExtension = getSourceExtension(source, "bin");
  if (!hasKnownOutputExtension(fileName, defaultExtension)) return appendFileNameExtension(fileName, defaultExtension);
  if (/\.pbp$/i.test(fileName))
    return appendFileNameExtension(removeKnownOutputExtension(fileName), defaultExtension || "bin");
  return fileName;
};

// The `.iso` a CSO or ZSO run compresses, under the output's name.
const getBlockImageIntermediateFileName = (fileName: string, source: SourceFileLike | null | undefined): string => {
  if (!source) return fileName;
  const defaultExtension = getSourceExtension(source, "iso");
  if (!hasKnownOutputExtension(fileName, defaultExtension)) return appendFileNameExtension(fileName, defaultExtension);
  if (/\.(cso|zso)$/i.test(fileName))
    return appendFileNameExtension(removeKnownOutputExtension(fileName), defaultExtension);
  return fileName;
};

const getRawIntermediateFileName = (fileName: string, source: SourceFileLike | null | undefined): string => {
  return source ? withOutputExtension(fileName, getSourceExtension(source, "")) : fileName;
};

const getCompressionIntermediateFileName = (
  fileName: string,
  compression: string,
  source?: SourceFileLike | null,
  options?: CompressionIntermediateOptions | null,
): string => {
  if (compression === "chd") return getChdIntermediateFileName(fileName, source || null, options?.chdOutputMode);
  if (compression === "cso" || compression === "zso")
    return getBlockImageIntermediateFileName(fileName, source || null);
  if (compression === "pbp") return getPbpIntermediateFileName(fileName, source || null);
  if (compression === "rvz") return getRvzIntermediateFileName(fileName, source || null);
  if (compression === "z3ds") return getZ3dsIntermediateFileName(fileName, source || null);
  if (compression === "7z" || compression === "zip") return getArchiveIntermediateFileName(fileName, source || null);
  return getRawIntermediateFileName(fileName, source || null);
};

export { getCompressedOutputFileName, getCompressionIntermediateFileName };
