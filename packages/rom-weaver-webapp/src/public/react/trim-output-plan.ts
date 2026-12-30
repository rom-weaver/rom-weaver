import { hasDiscImageEvidence, isXboxSource, XBOX_PLATFORM } from "../../lib/compression/disc-image-policy.ts";
import OutputCompressionManager from "../../lib/compression/output-compression-manager.ts";
import {
  CREATE_ROM_SPECIFIC_COMPRESSION_FORMATS,
  getCompressionOutputExtension,
  isCompressionFormat,
  resolveAutomaticCompressionFormat,
} from "../../lib/compression/container-format-registry.ts";
import { isZ3dsCompressedExtension } from "../../lib/compression/z3ds-subtypes.ts";
import { removeKnownOutputExtension, withOutputExtension } from "../../lib/output/output-name-validation.ts";
import { sanitizeTypedOutputName } from "../../lib/path-utils.ts";
import { markTrimOutputStem, type TrimMode } from "../../lib/trim/trim-output-name.ts";
import type { TrimWorkflowSourceState } from "../../types/trim-workflow.ts";
import type { TrimPatchFormSettings } from "./public-types.ts";
import {
  allowsDefaultCompressionSpecial,
  getDefaultCompressionArchive,
  getDefaultCompressionMode,
} from "./settings-context.tsx";

const FILE_EXTENSION_REGEX = /\.[^./\\]+$/;

// Raw extension keeps the trimmed bytes uncompressed; zip/7z wrap the trimmed file in an archive.
const getSourceExtension = (fileName: string) => {
  const match = fileName.match(FILE_EXTENSION_REGEX);
  return match ? match[0].slice(1).toLowerCase() : "raw";
};

const getFileNameStem = (fileName: string) => fileName.replace(FILE_EXTENSION_REGEX, "").trim();

const getTrimOutputExtension = (
  sourceFileName: string,
  outputFormat: string,
  settings?: TrimPatchFormSettings,
  uploadedFileName?: string,
) => {
  if (isCompressionFormat(outputFormat))
    return getCompressionOutputExtension(outputFormat, {
      // A trimmed `.z3ds`/`.zcci` upload keeps its own extension rather than the one the
      // extracted image's subtype maps to (a generic `.z3ds` extracts to `.cci`).
      inputFileName:
        outputFormat === "z3ds" && uploadedFileName && isZ3dsCompressedExtension(getSourceExtension(uploadedFileName))
          ? uploadedFileName
          : sourceFileName,
      settings,
    });
  return outputFormat || getSourceExtension(sourceFileName);
};

// The filename field holds the stem only - the format selector owns the
// extension, which resolveTrimExecutionOutputName appends at run time.
const getDefaultTrimOutputName = (sourceFileName: string, mode: TrimMode, identifiedBase?: string | null) =>
  markTrimOutputStem(identifiedBase || getFileNameStem(sourceFileName), getFileNameStem(sourceFileName), mode);

const ensureTrimmedOutputName = (outputName: string, sourceFileName: string, mode: TrimMode) => {
  const normalizedOutputName = outputName.trim();
  if (!normalizedOutputName) return normalizedOutputName;
  // The typed name is a stem, so only a known extension ends it: `Hack v1.2` keeps its `.2`.
  const outputBaseName = removeKnownOutputExtension(normalizedOutputName).trim().toLowerCase();
  const sourceBaseName = getFileNameStem(sourceFileName).toLowerCase();
  if (outputBaseName && outputBaseName === sourceBaseName) {
    return getDefaultTrimOutputName(sourceFileName, mode);
  }
  return normalizedOutputName;
};

const resolveTrimExecutionOutputName = ({
  outputName,
  outputFormat,
  sourceFileName,
  settings,
  uploadedFileName,
}: {
  outputName: string;
  outputFormat: string;
  sourceFileName: string;
  settings?: TrimPatchFormSettings;
  uploadedFileName?: string;
}) => {
  const normalizedOutputName = sanitizeTypedOutputName(outputName);
  if (!normalizedOutputName) return normalizedOutputName;
  return withOutputExtension(
    normalizedOutputName,
    getTrimOutputExtension(sourceFileName, outputFormat, settings, uploadedFileName),
  );
};

const resolveTrimAutomaticOutputFormat = ({
  automaticCompressionFormat,
  defaultArchiveFormat,
  defaultCompressionMode,
  extractedCompressionFormat,
  rawOutputFormat,
}: {
  automaticCompressionFormat: string;
  defaultArchiveFormat: string;
  defaultCompressionMode: Parameters<typeof allowsDefaultCompressionSpecial>[0];
  /** The format the extracted image alone resolves to, ignoring the archive it came from. */
  extractedCompressionFormat: string;
  rawOutputFormat: string;
}) => {
  // "auto" keeps the input's own container; otherwise a ROM inside a ZIP/7z gets the same
  // ROM-specific default (a `.3ds` -> Z3DS) as the bare ROM would.
  const automaticSpecialOutputFormat =
    getTrimSpecialOutputFormat(automaticCompressionFormat, defaultCompressionMode) ||
    (defaultCompressionMode === "auto"
      ? ""
      : getTrimSpecialOutputFormat(extractedCompressionFormat, defaultCompressionMode));
  const automaticDefaultFormat = getTrimDefaultOutputFormat(
    automaticCompressionFormat,
    automaticSpecialOutputFormat,
    defaultArchiveFormat,
    defaultCompressionMode,
  );
  return automaticSpecialOutputFormat || (automaticDefaultFormat === "none" ? rawOutputFormat : automaticDefaultFormat);
};

const getTrimSpecialOutputFormat = (
  automaticCompressionFormat: string,
  defaultCompressionMode: Parameters<typeof allowsDefaultCompressionSpecial>[0],
) => {
  if (!allowsDefaultCompressionSpecial(defaultCompressionMode)) return "";
  if (!["chd", "z3ds"].includes(automaticCompressionFormat)) return "";
  return automaticCompressionFormat;
};

const getTrimDefaultOutputFormat = (
  automaticCompressionFormat: string,
  automaticSpecialOutputFormat: string,
  defaultArchiveFormat: string,
  defaultCompressionMode: Parameters<typeof allowsDefaultCompressionSpecial>[0],
) => {
  if (defaultCompressionMode === "auto") return automaticCompressionFormat;
  return automaticSpecialOutputFormat || defaultArchiveFormat;
};

/** XISO is the only supported input the engine trims but cannot restore. */
const isXisoInput = (sourceState: TrimWorkflowSourceState | null, fileName: string) =>
  isXboxSource(sourceState?.romType?.platform, fileName) ||
  // The dry-run verdict covers a source whose ingest left no platform tag (an `.iso` staged as a container).
  (sourceState?.trimSupported === true && sourceState.restoreSupported === false);

const getDiscMetadata = (sourceState: TrimWorkflowSourceState | null) => ({
  ...(sourceState?.chdMode ? { mode: sourceState.chdMode } : {}),
  ...(sourceState?.romType?.discFormat ? { format: sourceState.romType.discFormat } : {}),
  ...(sourceState?.romType?.recommendedFormat ? { recommendedFormat: sourceState.romType.recommendedFormat } : {}),
});

// CHD, RVZ, and Z3DS only apply to matching inputs, so a cartridge ROM never offers them (as in Compress).
// An input trim cannot handle (a GameCube/Wii disc) is converted in Compress, so Trim offers no
// CHD, RVZ, or Z3DS output for it either.
const createOutputFormatFilter = (
  sourceState: TrimWorkflowSourceState | null,
  fileName: string,
  sourcePlatform: string | undefined,
) => {
  const formatSource = {
    fileName,
    metadata: {
      ...getDiscMetadata(sourceState),
      // CHD is never offered for an Xbox XISO (the engine rejects it).
      ...(sourcePlatform ? { platform: sourcePlatform } : {}),
    },
    ...(typeof sourceState?.size === "number" ? { size: sourceState.size } : {}),
  };
  return (format: string) =>
    !(CREATE_ROM_SPECIFIC_COMPRESSION_FORMATS as readonly string[]).includes(format) ||
    (sourceState?.trimSupported !== false && OutputCompressionManager.supportsOutputCompression(formatSource, format));
};

const getAutomaticTrimFormat = (
  sourceState: TrimWorkflowSourceState | null,
  fileName: string,
  sourcePlatform: string | undefined,
  settings: TrimPatchFormSettings,
) => {
  const defaultCompressionMode = getDefaultCompressionMode(settings);
  const defaultArchiveFormat = getDefaultCompressionArchive(defaultCompressionMode);
  const extractedFormatInput = {
    fallback: defaultArchiveFormat,
    sourceFileName: fileName,
    sourcePlatform,
    sourceSize: sourceState?.size,
    hasDiscEvidence: hasDiscImageEvidence(sourceState?.romType?.recommendedFormat, sourceState?.chdMode),
  };
  return {
    defaultArchiveFormat,
    format: resolveTrimAutomaticOutputFormat({
      automaticCompressionFormat: resolveAutomaticCompressionFormat({
        ...extractedFormatInput,
        parentCompressions: sourceState?.parentCompressions,
      }),
      defaultArchiveFormat,
      defaultCompressionMode,
      extractedCompressionFormat: resolveAutomaticCompressionFormat(extractedFormatInput),
      rawOutputFormat: getSourceExtension(fileName),
    }),
  };
};

/** The output format a trim writes, and which formats the source may be offered. */
const resolveTrimOutputPlan = ({
  requestedFormat,
  settings,
  sourceFileName,
  sourceState,
}: {
  requestedFormat: string;
  settings: TrimPatchFormSettings;
  /** The ROM's name, after any archive extraction. */
  sourceFileName: string;
  sourceState: TrimWorkflowSourceState | null;
}) => {
  const rawOutputFormat = getSourceExtension(sourceFileName);
  const xisoInput = isXisoInput(sourceState, sourceFileName);
  const sourcePlatform = xisoInput ? XBOX_PLATFORM : sourceState?.romType?.platform;
  const trimUnsupported = sourceState?.trimSupported === false;
  const isOfferedOutputFormat = createOutputFormatFilter(sourceState, sourceFileName, sourcePlatform);
  const automatic = getAutomaticTrimFormat(sourceState, sourceFileName, sourcePlatform, settings);
  const automaticOutputFormat =
    trimUnsupported && !isOfferedOutputFormat(automatic.format) ? rawOutputFormat : automatic.format;
  const configuredOutputFormat = isOfferedOutputFormat(requestedFormat) ? requestedFormat : "";
  const wantedOutputFormat = configuredOutputFormat || automaticOutputFormat;
  // A format outside the offered list (an XISO whose archive default is CHD) falls back to the default archive.
  // An unsupported input keeps its own extension instead, since nothing is written for it.
  const resolvedOutputFormat =
    trimUnsupported || isOfferedOutputFormat(wantedOutputFormat) ? wantedOutputFormat : automatic.defaultArchiveFormat;
  return { isOfferedOutputFormat, rawOutputFormat, resolvedOutputFormat, xisoInput };
};

/** The name shown in the filename field and the full name the run writes. */
const resolveTrimOutputNames = ({
  configuredOutputName,
  identifiedTitle,
  mode,
  outputFormat,
  settings,
  source,
  sourceFileName,
  typedOutputName,
  uploadedFileName,
}: {
  configuredOutputName?: string;
  identifiedTitle: string | null;
  mode: TrimMode;
  outputFormat: string;
  settings: TrimPatchFormSettings;
  source: unknown;
  sourceFileName: string;
  typedOutputName: string;
  uploadedFileName: string;
}) => {
  const generatedOutputName =
    configuredOutputName || (source ? getDefaultTrimOutputName(sourceFileName, mode, identifiedTitle) : "");
  const resolvedOutputName = ensureTrimmedOutputName(
    typedOutputName.trim() || generatedOutputName,
    sourceFileName,
    mode,
  );
  const executionOutputName =
    resolveTrimExecutionOutputName({
      outputName: resolvedOutputName,
      outputFormat,
      sourceFileName,
      settings,
      uploadedFileName,
    }) ||
    resolveTrimExecutionOutputName({
      outputName: generatedOutputName,
      outputFormat,
      sourceFileName,
      settings,
      uploadedFileName,
    });
  return { executionOutputName, resolvedOutputName };
};

export { getSourceExtension, getTrimOutputExtension, resolveTrimOutputNames, resolveTrimOutputPlan };
