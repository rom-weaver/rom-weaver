import { useMemo } from "react";
import { getFileNameExtension } from "../../lib/path-utils.ts";
import {
  isRomSpecificCompressionFormat,
  resolveAutomaticCompressionFormat,
} from "../../lib/compression/container-format-registry.ts";
import {
  hasDiscImageEvidence,
  isAmbiguousDiscImageExtension,
  isLikelyDiscImageSize,
} from "../../lib/compression/disc-image-policy.ts";
import OutputCompressionManager from "../../lib/compression/output-compression-manager.ts";
import {
  hasRomSpecificExtension,
  hasUnambiguousRomSpecificCompressionInputExtension,
  RVZ_COMPRESSION_INPUT_EXTENSIONS,
} from "../../lib/compression/rom-specific-format-support.ts";
import type { CompressionFormat } from "../../types/settings.ts";
import { getBinarySourceFileName, getBinarySourceSize } from "./input-session-helpers.ts";
import { createApplyOutputOptions } from "./output-view-model.ts";
import type { ApplyPatchFormSettings, BinarySource } from "./patcher-form.ts";
import type { RomInputRowState } from "./patcher-ui-state.ts";
import {
  allowsDefaultCompressionSpecial,
  getBareDefaultCompressionMode,
  getDefaultCompressionArchive,
} from "./settings-context.tsx";

/** The engine's verdict on a ROM arrives with its checksums, so a row without them has none yet. */
const isAwaitingChecksums = (rom: RomInputRowState) =>
  rom.loading || !!rom.progress || !(rom.info?.crc32 || rom.info?.sha1 || rom.info?.md5);

// A shared extension (`.iso`, and `.bin` when its size could be a disc) names an RVZ-capable disc only once the
// engine's verdict arrives with the row's checksums, so until then an RVZ pick on such a file is undecided rather
// than unsupported.
const isRvzVerdictPending = (firstRom: RomInputRowState | undefined, sourceSize: number | null | undefined) => {
  if (!firstRom) return false;
  const extension = getFileNameExtension(String(firstRom.info?.fileName || ""));
  const mayBeDisc =
    (hasRomSpecificExtension(RVZ_COMPRESSION_INPUT_EXTENSIONS, extension) &&
      !hasUnambiguousRomSpecificCompressionInputExtension(RVZ_COMPRESSION_INPUT_EXTENSIONS, extension)) ||
    (isAmbiguousDiscImageExtension(extension) && isLikelyDiscImageSize(sourceSize));
  return mayBeDisc && !firstRom.info?.romType?.recommendedFormat && isAwaitingChecksums(firstRom);
};

const isSpecialOutputCompression = (compression: CompressionFormat | string | null | undefined) =>
  isRomSpecificCompressionFormat(compression);

// A `.bin` is a disc only on header evidence, which the engine reports while the ROM row is still
// staging (before its checksums land). Until then the default is unknown, so the picker waits instead of showing one value and
// flipping to another.
const isDiscEvidencePending = (firstRom: RomInputRowState | undefined, sourceSize: number | null | undefined) => {
  if (!(firstRom && isAwaitingChecksums(firstRom))) return false;
  const extension = getFileNameExtension(String(firstRom.info?.fileName || ""));
  const mayBeDisc = isAmbiguousDiscImageExtension(extension) && isLikelyDiscImageSize(sourceSize);
  return mayBeDisc && !hasDiscImageEvidence(firstRom.info?.romType?.recommendedFormat, firstRom.chdMode);
};

const doesDiscEvidenceDecideDefault = (mode: ReturnType<typeof getBareDefaultCompressionMode>) =>
  allowsDefaultCompressionSpecial(mode) || mode === "auto";

const hasConfiguredOutputCompression = (settings: ApplyPatchFormSettings) => {
  const compression = settings.output?.compression;
  return compression !== undefined && compression !== null && String(compression).trim() !== "";
};

/** The compression a run requests when neither the user nor the settings picked one for it. */
const resolveDefaultCompression = ({
  defaultCompressionMode,
  defaultResolvedCompression,
  effectiveActiveCompression,
  specialCompressionFormat,
}: {
  defaultCompressionMode: ReturnType<typeof getBareDefaultCompressionMode>;
  defaultResolvedCompression: ReturnType<typeof resolveAutomaticCompressionFormat>;
  effectiveActiveCompression: CompressionFormat | "auto";
  specialCompressionFormat: CompressionFormat | "auto" | null;
}) => {
  if (allowsDefaultCompressionSpecial(defaultCompressionMode) && specialCompressionFormat) {
    return specialCompressionFormat;
  }
  if (defaultCompressionMode === "auto") return defaultResolvedCompression;
  return effectiveActiveCompression === "auto"
    ? getDefaultCompressionArchive(defaultCompressionMode)
    : effectiveActiveCompression;
};

interface CompressionResolverInput {
  activeSettings: ApplyPatchFormSettings;
  effectiveInputs: BinarySource[];
  outputCompressionEdited: boolean;
  resolvedOutputCompression?: CompressionFormat;
  romInputs: RomInputRowState[];
  z3dsLabelSource: BinarySource | undefined;
}

// Pure derivation of the output compression a run should request and the value the UI should display.
// Mirrors the precedence rules in the container compression registry; kept free of hooks so it can be
// unit-tested in isolation from the React session hook.
const resolveCompressionState = ({
  activeSettings,
  effectiveInputs,
  outputCompressionEdited,
  resolvedOutputCompression,
  romInputs,
  z3dsLabelSource,
}: CompressionResolverInput) => {
  const defaultCompressionMode = getBareDefaultCompressionMode(activeSettings);
  const defaultArchiveCompression = getDefaultCompressionArchive(defaultCompressionMode);
  const activeCompression = activeSettings.output?.compression || defaultArchiveCompression;
  const firstRom = romInputs[0];
  const resolvedSourceSize = firstRom?.size ?? getBinarySourceSize(effectiveInputs[0]);
  // An explicit RVZ pick survives a ROM swap: it is only dropped once the new ROM's verdict says it is no disc.
  const keepsPendingRvzChoice =
    outputCompressionEdited && activeCompression === "rvz" && isRvzVerdictPending(firstRom, resolvedSourceSize);
  const isActiveCompressionAvailable =
    activeCompression === "auto" ||
    keepsPendingRvzChoice ||
    OutputCompressionManager.supportsOutputCompression(z3dsLabelSource, activeCompression);
  const effectiveActiveCompression = isActiveCompressionAvailable ? activeCompression : "none";
  const automaticFormatContext = {
    hasDiscEvidence: hasDiscImageEvidence(firstRom?.info?.romType?.recommendedFormat, firstRom?.chdMode),
    parentCompressions: firstRom?.archivePathEntries,
    sourceFileName: String(firstRom?.info?.fileName || getBinarySourceFileName(effectiveInputs[0], "")),
    sourcePlatform: firstRom?.info?.romType?.platform,
    sourceSize: resolvedSourceSize,
  };
  const autoResolvedCompression = resolveAutomaticCompressionFormat({ ...automaticFormatContext, fallback: "zip" });
  const defaultResolvedCompression = resolveAutomaticCompressionFormat({
    ...automaticFormatContext,
    fallback: defaultArchiveCompression,
  });
  const automaticSpecialCompression = OutputCompressionManager.resolveOutputCompression(z3dsLabelSource, {
    compressionFormat: "auto",
  });
  const usesConfiguredCompression = hasConfiguredOutputCompression(activeSettings) && activeCompression !== "auto";
  const isCompressionPicked = outputCompressionEdited || usesConfiguredCompression;
  const requestedCompression = isCompressionPicked
    ? effectiveActiveCompression
    : resolveDefaultCompression({
        defaultCompressionMode,
        defaultResolvedCompression,
        effectiveActiveCompression,
        specialCompressionFormat:
          [defaultResolvedCompression, automaticSpecialCompression].find(isSpecialOutputCompression) ?? null,
      });
  const autoDisplayedCompression =
    (effectiveInputs.length ? resolvedOutputCompression : undefined) || autoResolvedCompression;
  const displayedCompression = requestedCompression === "auto" ? autoDisplayedCompression : requestedCompression;
  // A held RVZ choice is not offered in the picker until the verdict lands (RVZ is not a valid option for a
  // plain disc), so the picker waits too: showing the first option would misstate the pending RVZ output.
  const formatPending =
    keepsPendingRvzChoice ||
    (!isCompressionPicked &&
      doesDiscEvidenceDecideDefault(defaultCompressionMode) &&
      isDiscEvidencePending(firstRom, resolvedSourceSize));
  return {
    activeCompression,
    displayedCompression,
    effectiveActiveCompression,
    formatPending,
    requestedCompression,
  };
};

/** What the engine's identity pass says about the ROM, for the panels that read it from the label source. */
const createLabelSourceMetadata = (firstRom: RomInputRowState | undefined) => {
  const romType = firstRom?.info?.romType;
  const metadata = {
    // Native `chd` auto-inference verdict for the source's bytes (Rust ingest), read by the panel mode.
    chdCreateMode: romType?.chdCreateMode,
    // Coarse CHD codec mode discovered pre-identity (drives codec selection, not the label).
    mode: firstRom?.chdCodecMode === "dvd" ? undefined : firstRom?.chdMode,
    // A staged disc track carries its sheet, which makes the uncompressed output several files.
    cueText: firstRom?.cueText,
    // Engine-derived optical medium ("CD"/"GD-ROM"/"DVD") from the ingest/checksum
    // identity pass; the CHD output panel reads it for the disc label instead of
    // re-deriving GD-vs-CD from the cue text / file name in TS.
    format: romType?.discFormat,
    gdiText: firstRom?.gdiText,
    // Engine platform verdict; "Microsoft Xbox" keeps CHD out of the format list for an XISO.
    platform: romType?.platform,
    // Engine-recommended rom-specific container (chd/rvz/z3ds) from the ingest identity
    // pass. Content-detected (works on a bare .iso), so it drives the auto output format
    // ahead of the extension heuristics - a GameCube .iso picks RVZ, not 7z/CHD.
    recommendedFormat: romType?.recommendedFormat,
  };
  const known = Object.entries(metadata).filter(([, value]) => !!value);
  return known.length ? Object.fromEntries(known) : undefined;
};

const createCompressionLabelSource = (
  baseSource: BinarySource | undefined,
  firstRom: RomInputRowState | undefined,
): BinarySource | undefined => {
  const selectedInputFileName = String(firstRom?.info?.fileName || "").trim();
  if (!selectedInputFileName) return baseSource;
  if (baseSource && typeof baseSource === "object") {
    const metadata = createLabelSourceMetadata(firstRom);
    // Spreading a File drops its prototype getters (size included), so the
    // byte size is carried over explicitly for disc-image heuristics.
    const baseSize = firstRom?.size ?? getBinarySourceSize(baseSource);
    return {
      ...(baseSource as unknown as Record<string, unknown>),
      ...(metadata ? { metadata } : {}),
      ...(typeof baseSize === "number" && Number.isFinite(baseSize) ? { size: baseSize } : {}),
      chdCodecMode: firstRom?.chdCodecMode,
      fileName: selectedInputFileName,
      name: selectedInputFileName,
    } as unknown as BinarySource;
  }
  if (typeof File === "function") return new File([], selectedInputFileName);
  return { fileName: selectedInputFileName } as unknown as BinarySource;
};

interface CompressionResolverHookInput extends Omit<CompressionResolverInput, "z3dsLabelSource"> {
  compressionOptions: string[];
}

// Builds the z3ds-aware label source, supported option list, and resolved compression values for the
// apply session. Memoizes the source/option derivations so downstream panels keep referential stability.
const useCompressionResolver = ({
  activeSettings,
  compressionOptions,
  effectiveInputs,
  outputCompressionEdited,
  resolvedOutputCompression,
  romInputs,
}: CompressionResolverHookInput) => {
  const z3dsLabelSource = useMemo<BinarySource | undefined>(
    () => createCompressionLabelSource(effectiveInputs[0], romInputs[0]),
    [effectiveInputs, romInputs],
  );
  const supportedCompressionOptions = useMemo(
    () =>
      compressionOptions.filter((option) =>
        OutputCompressionManager.supportsOutputCompression(z3dsLabelSource, option),
      ),
    [compressionOptions, z3dsLabelSource],
  );
  const { activeCompression, displayedCompression, effectiveActiveCompression, formatPending, requestedCompression } =
    resolveCompressionState({
      activeSettings,
      effectiveInputs,
      outputCompressionEdited,
      resolvedOutputCompression,
      romInputs,
      z3dsLabelSource,
    });
  const splitBin = !!activeSettings.output?.splitBin;
  const outputOptions = useMemo(
    () => createApplyOutputOptions(supportedCompressionOptions, z3dsLabelSource, splitBin),
    [splitBin, supportedCompressionOptions, z3dsLabelSource],
  );
  const selectedOutputOptionLabel = useMemo(
    () => outputOptions.find((option) => option.value === displayedCompression)?.label,
    [displayedCompression, outputOptions],
  );
  return {
    activeCompression,
    displayedCompression,
    effectiveActiveCompression,
    formatPending,
    outputOptions,
    requestedCompression,
    selectedOutputOptionLabel,
    z3dsLabelSource,
  };
};

export { resolveCompressionState, useCompressionResolver };
