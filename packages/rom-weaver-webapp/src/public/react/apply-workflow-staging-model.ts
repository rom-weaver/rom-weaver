import type { ParsedWeavePatchInput } from "../../types/weave.ts";
import { hasDiscImageEvidence } from "../../lib/compression/disc-image-policy.ts";
import { resolveAutomaticCompressionFormat } from "../../lib/compression/container-format-registry.ts";
import { getBaseFileName } from "../../lib/input/path-utils.ts";
import { buildPatchedOutputBaseName } from "../../lib/output/output-name-composition.ts";
import { getFileNameWithoutExtension } from "../../lib/path-utils.ts";
import type { ApplyWorkflow, BrowserApplyResult, WorkflowProgress } from "../../platform/browser/browser-api.ts";
import type { ApplyWorkflowInputState, ApplyWorkflowPatchState } from "../../types/apply-workflow.ts";
import type { ParsedIdentifyResolution } from "../../types/identify.ts";
import { formatIdentifyTitle, uniqueIdentifyDisplayNames } from "../../presentation/identify-title.ts";
import type { CompressionFormat } from "../../types/settings.ts";
import type { ApplyWorkflowResult, ProgressEvent } from "../../types/workflow-runtime-types.ts";
import { createStageSettingsKey } from "./apply-session-settings.ts";
import { isReverseUpsPatch } from "./apply-workflow-snapshot-store.ts";
import { getBinarySourceFileName, getBinarySourceListStableIds, getBinarySourceSize } from "./input-session-helpers.ts";
import type { BinarySource } from "./patcher-form.ts";
import type { ApplyPatchFormSettings } from "./public-types.ts";
import { toApplyWorkflowSettings } from "./settings-context.tsx";
import { createWorkflowFormError, getReactBinarySourceFileName } from "./workflow-adapters.ts";
import { formatChecksumTiming } from "./workflow-form-utils.ts";

/** Derive staging snapshots, display models, and result metadata without React state. */

/** Per-patch user options (Options drawer state) that must survive a run
 * re-stage: a filtered run (disabled patches stripped) rebuilds the workflow
 * stages from scratch, so the run replays these onto the fresh stages. */
type ApplyPatchRunOptions = {
  id?: string;
  input?: ParsedWeavePatchInput;
  target?: ParsedWeavePatchInput;
  inputChecks?: string;
  outputChecks?: string;
  basis?: "base" | "previous";
  header?: "keep" | "strip";
  n64ByteOrder?: "keep" | "big-endian" | "little-endian" | "byte-swapped";
  ppfUndo?: boolean;
  validateInputChecksum?: string;
  validateOutputChecksum?: string;
};

type ApplyWorkflowSessionInput = {
  inputs: BinarySource[];
  patches: BinarySource[];
  /** Index-aligned with `patches`. */
  patchOptions?: ApplyPatchRunOptions[];
  defaultPatchBasis?: "auto" | "base" | "previous";
  options: ApplyPatchFormSettings & {
    output: NonNullable<ApplyPatchFormSettings["output"]> & {
      compression: "auto" | CompressionFormat;
    };
    signal?: AbortSignal;
    threads?: number | string;
    containerInputsEnabled?: boolean;
    onProgress?: (event: ProgressEvent) => void;
  };
};

type ApplyWorkflowPrepareHandlers = {
  onChecksumReady?: (input: ApplyWorkflowInputState) => void;
  onInputPrepared?: (input: ApplyWorkflowInputState | null) => void;
  onInputState?: (input: ApplyWorkflowInputState | null) => void;
  onPatchState?: (patches: ApplyWorkflowPatchState[]) => void;
  onProgress?: (event: WorkflowProgress) => void;
  selection?: {
    promptInputSelection?: boolean;
    promptPatchSelection?: boolean;
  };
};

type PreparedApplyWorkflow = {
  checksums: Record<string, string> | null;
  input: ApplyWorkflowInputState | null;
  patches: ApplyWorkflowPatchState[];
  workflow: ApplyWorkflow;
};

// A single staging member (one bucket) folded into a coalesced prepareWorkflow pass. Progress is
// emitted once at the merged-handler level and routed by role, so the one concurrent extraction
// drives the ROM rows (input role) AND the patch cards (patch role) instead of one bucket's pass
// dropping the other bucket's progress events.
type StageBatchHandlers = {
  onChecksumReady?: ApplyWorkflowPrepareHandlers["onChecksumReady"];
  onInputPrepared?: ApplyWorkflowPrepareHandlers["onInputPrepared"];
  onInputProgress?: (event: ProgressEvent) => void;
  onInputState?: ApplyWorkflowPrepareHandlers["onInputState"];
  onPatchProgress?: (event: ProgressEvent) => void;
  // Fires the moment a patch finishes its eager parse (before its addPatch mutation, which is queued
  // behind the ROM's setInput). Lets the card show the parsed info immediately instead of holding
  // "Reading…" until the ROM finishes staging.
  onPatchStaged?: (info: PatchStageInfo, order: number) => void;
  selection?: ApplyWorkflowPrepareHandlers["selection"];
};

type StageBatchMember = {
  handlers: StageBatchHandlers;
  run: (prepared: PreparedApplyWorkflow) => Promise<void>;
  fail: (error: unknown) => void;
};

type ApplyWorkflowSyncState = {
  executionSettingsKey: string;
  inputs: BinarySource[];
  patches: BinarySource[];
  preparationSettingsKey: string;
};

const getOutputSourceKey = (inputs: BinarySource[], patches: BinarySource[]) =>
  JSON.stringify({
    inputs: getBinarySourceListStableIds(inputs),
    patches: getBinarySourceListStableIds(patches),
  });

const getApplyOutputCompression = (
  snapshot: ApplyWorkflowSessionInput,
  input: ApplyWorkflowInputState | null,
): CompressionFormat => {
  const configuredCompression = snapshot.options.output?.compression || "auto";
  if (configuredCompression !== "auto") return configuredCompression;
  const sourceName = snapshot.inputs[0] ? getReactBinarySourceFileName(snapshot.inputs[0], "") : "";
  return resolveAutomaticCompressionFormat({
    parentCompressions: input?.parentCompressions,
    sourceFileName: sourceName,
    sourceSize: input?.size ?? getBinarySourceSize(snapshot.inputs[0]),
    sourcePlatform: input?.romType?.platform,
    hasDiscEvidence: hasDiscImageEvidence(input?.romType?.recommendedFormat, input?.chdMode),
  });
};

// Pre-stage estimate only (the controller owns the post-stage resolved name, including the
// disc-name special-casing). Pre-stage there is no staged input, so the dropped file name is used.
const getAutomaticApplyOutputName = (
  snapshot: ApplyWorkflowSessionInput,
  input: ApplyWorkflowInputState | null,
  patches: ApplyWorkflowPatchState[],
) => {
  const inputFileName = input?.fileName || getReactBinarySourceFileName(snapshot.inputs[0], "patched.bin");
  const inputBase = getFileNameWithoutExtension(inputFileName) || "patched";
  const patchNames = patches
    .map((patch, index) => {
      const patchFileName =
        patch.fileName || getReactBinarySourceFileName(snapshot.patches[index], `patch ${index + 1}`);
      // Keep any trailing `[label]`; `buildPatchedOutputBaseName` extracts and formats it.
      return getFileNameWithoutExtension(patchFileName);
    })
    .filter(Boolean);
  return buildPatchedOutputBaseName(inputBase, patchNames);
};

const formatPatchValidationValue = (label: string, value: number | string | undefined) => {
  if (value === undefined || value === "") return "";
  if (typeof value === "number" && Number.isFinite(value)) return `${label}=${Math.floor(value)}`;
  return `${label}=${String(value).trim()}`;
};

const formatRomIdentification = (identification: ParsedIdentifyResolution | undefined): string => {
  if (!identification?.matches.length) return "";
  const names = uniqueIdentifyDisplayNames(identification.matches);
  if (identification.status === "matched") return names[0] || "";
  return `Possible titles: ${names.join("; ")}`;
};

// The engine's plan-mode dry run also honors file-name checksum tokens (`[crc32:..]`, `[md5:..]`, `[sha1:..]`,
// `[size:..]`, `(bytes=..)`) for every patch, like native. The cheap preflight only covers the first patch's
// crc32 token, so a preflight file-name mismatch still outranks a passing dry run as a guard. Other deep
// verdicts (invalid, deferred, unknown, pending) keep winning.
const isPreflightMismatchOverridingDeep = (patch: ApplyWorkflowPatchState): boolean =>
  patch.checksumPreflight?.status === "invalid" &&
  !!patch.checksumPreflight.requiredCrc32FromFilename &&
  patch.patchValidation?.status === "valid";

const getPatchValidationStatus = (patch: ApplyWorkflowPatchState, requirementValues: string[]): string => {
  const deep = patch.patchValidation;
  if (deep && !isPreflightMismatchOverridingDeep(patch)) return deep.status;
  if (patch.checksumPreflight?.status === "invalid") return "invalid";
  if (patch.checksumPreflight) return "verifying";
  return requirementValues.length ? "pending" : "unknown";
};

const getPatchValidationMessage = (status: string, deep: ApplyWorkflowPatchState["patchValidation"]): string => {
  if (status === "verifying") return "Checking patch against the ROM…";
  if (deep?.status === "deferred")
    return deep.message || "Applies to the previous patch's output; verified during apply";
  if (deep?.status === "valid") return "Patch validation passed";
  if (deep?.status === "invalid") return deep.message || "Patch validation failed";
  if (deep?.status === "pending") return "Patch validation pending";
  if (status === "valid") return "Source requirements matched";
  if (status === "invalid") return "Source requirements mismatch";
  if (status === "pending") return "Source requirements pending";
  return "Patch does not provide source requirements";
};

/** A reversed UPS patch swaps its ends. Its declared target is what it reads. */
const getEnforceableRequirementValues = (requirements: ApplyWorkflowPatchState["requirements"], reverse: boolean) =>
  [
    formatPatchValidationValue("in size", reverse ? requirements?.targetSize : requirements?.sourceSize),
    formatPatchValidationValue("in min size", reverse ? undefined : requirements?.minimumSourceSize),
    formatPatchValidationValue("in crc32", reverse ? requirements?.targetCrc32 : requirements?.sourceCrc32),
    formatPatchValidationValue("out size", reverse ? requirements?.sourceSize : requirements?.targetSize),
    formatPatchValidationValue("out crc32", reverse ? requirements?.sourceCrc32 : requirements?.targetCrc32),
  ].filter(Boolean);

const getPatchValidationDetails = (patch: ApplyWorkflowPatchState) => {
  const reverse = isReverseUpsPatch(patch);
  const requirements = patch.requirements;
  const sourceTitleValues = (reverse ? [] : requirements?.sourceTitles || []).map((title) =>
    formatPatchValidationValue("in rom", formatIdentifyTitle(title)),
  );
  const enforceableRequirementValues = getEnforceableRequirementValues(requirements, reverse);
  const requirementValues = [...sourceTitleValues, ...enforceableRequirementValues];
  const actualValue = "";
  // The deep preflight validation is deferred and runs silently after staging. Until its verdict
  // lands, a targeted patch (its cheap preflight computed) reads as "verifying"; a preflight checksum
  // mismatch fails immediately without waiting for preflight. Once the verdict lands it wins.
  const deep = isPreflightMismatchOverridingDeep(patch) ? undefined : patch.patchValidation;
  const status = getPatchValidationStatus(patch, enforceableRequirementValues);
  const validationValues = requirementValues.length
    ? requirementValues
    : deep || patch.checksumPreflight
      ? ["preflight validation"]
      : [];
  const message =
    status === "unknown" && sourceTitleValues.length
      ? "Expected ROM title identified"
      : getPatchValidationMessage(status, deep);
  return {
    // An unreadable patch is not a checksum mismatch: the override cannot help, so it must block Apply.
    checksumMismatch: status === "invalid" && !deep?.unreadable,
    checksumTiming: formatChecksumTiming(patch.checksumTimeMs),
    sourceTitles: reverse ? undefined : requirements?.sourceTitles,
    validationActualValue: actualValue,
    validationLabel: requirementValues.length ? "Expected" : "Validation",
    validationMessage: message,
    validationState: status,
    validationValues,
  };
};

/** Formats whose only checks on the source are the ones their parse reports. APSGBA, APS and
 * the Paper Mario format check the ROM in ways the report leaves out, so they are not listed. */
const REPORTS_SOURCE_CHECKSUMS = new Set([
  "BDF/BSDIFF40",
  "DPS",
  "EBP",
  "GDIFF",
  "IPS",
  "IPS32",
  "PAT",
  "PPF",
  "VCDIFF",
  "XDELTA",
]);

/** True only when a parsed patch is known to declare no checksum. An unparsed patch is unknown. */
const declaresNoChecksum = (requirements: ApplyWorkflowPatchState["requirements"]) =>
  !!requirements?.format &&
  REPORTS_SOURCE_CHECKSUMS.has(requirements.format.toUpperCase()) &&
  !(requirements.hasSourceChecksums || requirements.sourceCrc32 || requirements.targetCrc32);

const toPatchStageInfo = (
  patch: ApplyWorkflowPatchState | undefined,
  originalName: string,
  order: number,
  targetLabel: string,
) => {
  if (!patch) return null;
  const selectedCandidatePath =
    patch.selectedCandidateId &&
    patch.candidates.find(
      (candidate): candidate is Extract<(typeof patch.candidates)[number], { type: "file" }> =>
        candidate.type === "file" && candidate.id === patch.selectedCandidateId && !!candidate.fileName,
    )?.fileName;
  const fileName = selectedCandidatePath || patch.fileName || originalName;
  let archiveName = "";
  if (patch.parentCompressions?.length) {
    archiveName = [...patch.parentCompressions]
      .sort((left, right) => left.depth - right.depth)
      .map((entry) => entry.fileName)
      .filter((entry): entry is string => !!entry)
      .join(" > ");
  } else if (originalName && fileName && originalName !== fileName) {
    archiveName = originalName;
  }
  const validation = getPatchValidationDetails(patch);
  return {
    archiveName,
    basisChoice: patch.basisChoice,
    chainVerdict: patch.chainVerdict,
    // The preflight's required input CRC32 (embedded, filename token, or a pasted 8-hex CRC32).
    // A pasted SHA-1/MD5 is only enforced at apply, so it never counts.
    checksumCompared: !!patch.checksumPreflight?.requiredCrc32,
    checksumPreflightMismatch: validation.checksumMismatch,
    checksumTiming: validation.checksumTiming,
    dcp: patch.dcp === true,
    decompressionTimeMs: patch.decompressionTimeMs,
    fileName,
    format: patch.requirements?.format,
    headerAutoDecided: patch.headerResolution?.decided === true,
    headerAutoMode: patch.headerResolution?.mode,
    headerChoice: patch.headerChoice,
    headerStrippedBytes: patch.headerResolution?.strippedBytes,
    n64AutoDecided: patch.n64Resolution?.decided === true,
    n64AutoMode: patch.n64Resolution?.mode,
    n64ByteOrderChoice: patch.n64ByteOrderChoice,
    n64SourceOrder: patch.n64Resolution?.sourceOrder,
    noChecksum: declaresNoChecksum(patch.requirements),
    id: patch.id,
    order,
    parentCompressions: patch.parentCompressions,
    // Surface the header choice whenever the target ROM has a strippable header -
    // Auto reflects the checksum-driven decision; Keep/Strip pin an override.
    showHeaderOption: !!patch.headerResolution,
    showN64ByteOrderOption: !!patch.n64Resolution,
    size: patch.size,
    sourceTitles: validation.sourceTitles,
    sourceChecksumState:
      patch.checksumPreflight?.status === "invalid" && validation.validationState === "valid"
        ? "valid"
        : patch.checksumPreflight?.status || "",
    sourceSize: patch.sourceSize,
    targetInputFileName: patch.targetInputFileName,
    targetInputId: patch.targetInputId,
    targetLabel,
    validateInputChecksum: patch.validateInputChecksum,
    validateOutputChecksum: patch.validateOutputChecksum,
    validationActualValue: validation.validationActualValue,
    validationLabel: validation.validationLabel,
    validationMessage: validation.validationMessage,
    validationState: validation.validationState,
    validationErrorCode: patch.patchValidation?.errorCode,
    validationUnreadable: !!patch.patchValidation?.unreadable,
    validationValues: validation.validationValues,
    wasDecompressed: patch.wasDecompressed,
  };
};

const createPatchStageInfoMapper = (inputs: readonly { id?: string; fileName?: string }[]) => {
  const inputLabelById = new Map(inputs.map((entry) => [entry.id || "", entry.fileName || "Input"]));
  return (patch: ApplyWorkflowPatchState | undefined, order: number, originalName: string) => {
    const targetName =
      patch?.targetInputFileName ||
      (patch?.targetInputId ? inputLabelById.get(patch.targetInputId) : undefined) ||
      "None selected";
    return toPatchStageInfo(patch, originalName, order, `Target: ${targetName}`);
  };
};

type PatchStageInfo = ReturnType<typeof toPatchStageInfo>;

const getPatchTargetSelectionError = (input: ApplyWorkflowInputState | null, patches: ApplyWorkflowPatchState[]) => {
  if (!input || input.status !== "ready") return null;
  for (const patch of patches) {
    if (!(patch.status === "needsSelection" && patch.selectedCandidateId)) continue;
    const warning = patch.warnings.find(
      (entry) => entry.code === "AMBIGUOUS_SELECTION" || entry.code === "PATCH_TARGET_MISMATCH",
    );
    return createWorkflowFormError(
      warning?.code || "AMBIGUOUS_SELECTION",
      warning?.message || `${patch.fileName || "Patch"} target selection is required`,
    );
  }
  return null;
};

const getWorkflowReadinessError = (input: ApplyWorkflowInputState | null, patches: ApplyWorkflowPatchState[]) => {
  if (!input) return createWorkflowFormError("INVALID_INPUT", "Input source is required");
  if (input.status !== "ready" || !input.selectedCandidateId)
    return createWorkflowFormError("AMBIGUOUS_SELECTION", "Input selection is required");
  const patchTargetError = getPatchTargetSelectionError(input, patches);
  if (patchTargetError) return patchTargetError;
  const unresolvedPatch = patches.find((patch) => patch.status !== "ready");
  if (!unresolvedPatch) return null;
  return createWorkflowFormError("AMBIGUOUS_SELECTION", `${unresolvedPatch.fileName || "Patch"} requires selection`);
};

const normalizeApplyResult = (result: BrowserApplyResult): ApplyWorkflowResult => {
  const outputs = result.outputs.map((output) => ({
    cleanup: output.dispose,
    dispose: output.dispose,
    fileName: output.fileName,
    getBlob: output.getBlob,
    id: output.id,
    mediaType: undefined,
    path: "" as ApplyWorkflowResult["output"]["path"],
    prepareDownload: output.prepareDownload,
    saveAs: (destination?: unknown) => output.saveAs(destination as Parameters<typeof output.saveAs>[0]),
    size: output.size || 0,
    vfs: {} as ApplyWorkflowResult["output"]["vfs"],
  })) as unknown as ApplyWorkflowResult["outputs"];
  return {
    ...(result.cheats ? { cheats: result.cheats } : {}),
    inputs: result.inputs,
    output: outputs[0] as ApplyWorkflowResult["output"],
    outputs,
    patches: result.patches,
    rom: {
      fileName: result.inputs[0]?.fileName || "",
      size: result.inputs[0]?.size || 0,
    },
    sizeSummary: result.sizeSummary,
    ...(result.warnings?.length ? { warnings: result.warnings } : {}),
  } as ApplyWorkflowResult;
};

const createBaseApplyWorkflowSettings = (options: ApplyWorkflowSessionInput["options"], threads?: number | string) => {
  const {
    containerInputsEnabled,
    onProgress: _onProgress,
    signal: _signal,
    threads: optionThreads,
    ...settingsInput
  } = options;
  const settings = toApplyWorkflowSettings(
    {
      ...settingsInput,
      input: {
        ...settingsInput.input,
        containerInputsEnabled,
      },
    },
    optionThreads || threads,
  );
  return {
    ...settings,
    output: {
      ...settings.output,
      compression: undefined,
      outputName: undefined,
    },
  };
};

const createWorkflowSettingsKey = (settings: Partial<ApplyPatchFormSettings>) =>
  JSON.stringify(settings, (_key, value) => (typeof value === "function" ? "[function]" : value));

const createWorkflowPreparationSettingsKey = (settings: ApplyPatchFormSettings) =>
  createStageSettingsKey({
    containerInputsEnabled: settings.input?.containerInputsEnabled,
    settings,
    threads: settings.workers?.threads,
  });

const createWorkflowOutputOverridesKey = (snapshot: ApplyWorkflowSessionInput) =>
  JSON.stringify({
    compression: snapshot.options.output?.compression || "auto",
    outputName:
      typeof snapshot.options.output?.outputName === "string" ? snapshot.options.output.outputName.trim() : "",
  });

const emitApplyWorkflowTrace = (
  options: ApplyWorkflowSessionInput["options"],
  message: string,
  details?: Record<string, unknown>,
) => {
  if (String(options.logging?.level || "").toLowerCase() !== "trace") return;
  options.logging?.sink?.({
    ...(details ? { details } : {}),
    level: "trace",
    message,
    namespace: "react:apply-workflow",
    timestamp: new Date().toISOString(),
  });
};

const summarizeApplyWorkflowSource = (source: BinarySource, fallback: string) => ({
  fileName: getBinarySourceFileName(source, fallback),
  size: getBinarySourceSize(source) ?? undefined,
});

const summarizeApplyWorkflowSources = (sources: BinarySource[], fallbackPrefix: string) =>
  sources.map((source, index) => summarizeApplyWorkflowSource(source, `${fallbackPrefix} ${index + 1}`));

const isReactBinarySource = (source: unknown): source is BinarySource =>
  (typeof File !== "undefined" && source instanceof File) ||
  (!!source &&
    typeof source === "object" &&
    (source as { kind?: unknown }).kind === "file" &&
    typeof (source as { getFile?: unknown }).getFile === "function");

const getSelectedFileCandidatePath = (
  candidates: ApplyWorkflowInputState["candidates"],
  selectedCandidateId: string | undefined,
) =>
  selectedCandidateId
    ? candidates.find(
        (candidate): candidate is Extract<ApplyWorkflowInputState["candidates"][number], { type: "file" }> =>
          candidate.type === "file" && candidate.id === selectedCandidateId && !!candidate.fileName,
      )?.fileName || ""
    : "";

const shouldPreferSelectedCandidatePath = (selectedCandidatePath: string, resolvedFileName: string | undefined) => {
  if (!selectedCandidatePath) return false;
  if (!resolvedFileName) return true;
  return getBaseFileName(selectedCandidatePath).toLowerCase() === getBaseFileName(resolvedFileName).toLowerCase();
};

const getResolvedInputArchiveName = (
  resolved: NonNullable<ApplyWorkflowInputState["resolvedInputs"]>[number],
  input: ApplyWorkflowInputState,
  originals: BinarySource[],
  index: number,
) => {
  if (resolved.parentCompressions?.length) {
    return [...resolved.parentCompressions]
      .sort((left, right) => left.depth - right.depth)
      .map((entry) => entry.fileName)
      .filter((entry): entry is string => !!entry)
      .join(" > ");
  }

  const originalName = getReactBinarySourceFileName(originals[resolved.order ?? index], "");
  const selectedCandidatePath = getSelectedFileCandidatePath(input.candidates, resolved.selectedCandidateId);
  const resolvedFileName = resolved.fileName || input.fileName;
  const resolvedName = shouldPreferSelectedCandidatePath(selectedCandidatePath, resolvedFileName)
    ? selectedCandidatePath
    : resolvedFileName;
  return originalName && resolvedName && originalName !== resolvedName ? originalName : "-";
};

const getStagedInputFileName = (
  resolved: NonNullable<ApplyWorkflowInputState["resolvedInputs"]>[number],
  input: ApplyWorkflowInputState,
  originals: BinarySource[],
  index: number,
) => {
  const selectedCandidatePath = getSelectedFileCandidatePath(input.candidates, resolved.selectedCandidateId);
  const resolvedFileName =
    resolved.fileName ||
    input.fileName ||
    getReactBinarySourceFileName(originals[resolved.order ?? index], `Input ${index + 1}`);
  return shouldPreferSelectedCandidatePath(selectedCandidatePath, resolvedFileName)
    ? selectedCandidatePath
    : resolvedFileName;
};

const toStagedInputInfos = (input: ApplyWorkflowInputState | null, originals: BinarySource[]) => {
  if (!input) return [];
  const fallbackResolvedInput: NonNullable<ApplyWorkflowInputState["resolvedInputs"]>[number] = {
    checksums: input.checksums,
    checksumTimeMs: input.checksumTimeMs,
    decompressionTimeMs: input.decompressionTimeMs,
    fileName: input.fileName,
    id: input.id,
    identification: input.identification,
    order: 0,
    parentCompressions: input.parentCompressions,
    romProbe: input.romProbe,
    romType: input.romType,
    selected: true,
    selectedCandidateId: input.selectedCandidateId,
    size: input.size,
    sourceSize: input.sourceSize,
    wasDecompressed: input.wasDecompressed,
  };
  const resolvedInputs = input.resolvedInputs?.length ? input.resolvedInputs : [fallbackResolvedInput];
  const checksumTimeByGroup = new Map<string, number>();
  for (const resolved of resolvedInputs) {
    if (!resolved.groupId || typeof resolved.checksumTimeMs !== "number" || !Number.isFinite(resolved.checksumTimeMs)) {
      continue;
    }
    checksumTimeByGroup.set(
      resolved.groupId,
      (checksumTimeByGroup.get(resolved.groupId) ?? 0) + resolved.checksumTimeMs,
    );
  }
  return resolvedInputs.map((resolved, index) => {
    const identification = resolved.identification || input.identification;
    return {
      archiveName: getResolvedInputArchiveName(resolved, input, originals, index),
      chdCodecMode: resolved.chdCodecMode ?? null,
      chdMode: resolved.chdMode ?? input.chdMode,
      checksums: resolved.checksums || undefined,
      checksumTiming: formatChecksumTiming(
        (resolved.groupId ? checksumTimeByGroup.get(resolved.groupId) : undefined) ??
          resolved.checksumTimeMs ??
          input.checksumTimeMs,
      ),
      checksumVariants: resolved.checksumVariants || input.checksumVariants,
      cueText: resolved.cueText,
      decompressionTimeMs: resolved.decompressionTimeMs,
      fileName: getStagedInputFileName(resolved, input, originals, index),
      gdiText: resolved.gdiText,
      cueFileName: resolved.cueFileName,
      gdiFileName: resolved.gdiFileName,
      groupId: resolved.groupId,
      id: resolved.id,
      identification,
      identificationStatus: identification?.status,
      kind: resolved.kind,
      order: resolved.order ?? index,
      parentCompressions: resolved.parentCompressions,
      patchable: resolved.patchable ?? (resolved.kind !== "cue" && resolved.kind !== "gdi"),
      romProbe: resolved.romProbe || input.romProbe,
      romInfo: formatRomIdentification(identification),
      romType: resolved.romType || input.romType,
      size: resolved.size,
      sourceSize: resolved.sourceSize,
      splitBinAvailable: resolved.splitBinAvailable,
      wasDecompressed: resolved.wasDecompressed,
    };
  });
};

export {
  type ApplyPatchRunOptions,
  type ApplyWorkflowPrepareHandlers,
  type ApplyWorkflowSessionInput,
  type ApplyWorkflowSyncState,
  createBaseApplyWorkflowSettings,
  createPatchStageInfoMapper,
  createWorkflowOutputOverridesKey,
  createWorkflowPreparationSettingsKey,
  createWorkflowSettingsKey,
  emitApplyWorkflowTrace,
  getApplyOutputCompression,
  getAutomaticApplyOutputName,
  getOutputSourceKey,
  getWorkflowReadinessError,
  isReactBinarySource,
  normalizeApplyResult,
  type PatchStageInfo,
  type PreparedApplyWorkflow,
  type StageBatchHandlers,
  type StageBatchMember,
  summarizeApplyWorkflowSources,
  toPatchStageInfo,
  toStagedInputInfos,
};
