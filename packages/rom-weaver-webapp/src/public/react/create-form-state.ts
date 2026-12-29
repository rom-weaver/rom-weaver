import { getPreferredCreatePatchFormat } from "../../lib/create/patch-format-limits.ts";
import {
  type CreateDisplaySourceState,
  type CreateMessagePlacement,
  type CreatePatchFormatCandidateState,
  resolveCreateExecutionOutputName,
} from "./create-patch-output-model.ts";
import type { BinarySource } from "./patcher-form.ts";
import type { CreatePatchFormSettings } from "./public-types.ts";
import { getBareDefaultCompressionMode, getDefaultCompressionArchive } from "./settings-context.tsx";
import { getDefaultCreateOutputName } from "./workflow-adapters.ts";
import { hasSourceQueueWarning } from "./workflow-form-utils.ts";

/** Pure projections of the Create form's state: what may run, and the patch's format, name and archive. */

const getCreateReadiness = ({
  busy,
  createQueued,
  disabled,
  hasOutput,
  message,
  messagePlacement,
  modified,
  modifiedState,
  original,
  originalState,
  progressStage,
  stagingRole,
}: {
  busy: boolean;
  createQueued: boolean;
  disabled: boolean;
  hasOutput: boolean;
  message: string;
  messagePlacement: CreateMessagePlacement | null;
  modified: BinarySource | null;
  modifiedState: CreateDisplaySourceState | null;
  original: BinarySource | null;
  originalState: CreateDisplaySourceState | null;
  progressStage: string | undefined;
  stagingRole: "modified" | "original" | null;
}) => {
  // A ROM that failed to load or has a warning blocks a run. After a failed run, the next one is the retry.
  const sourceFailed = messagePlacement !== "output" && !!message;
  const canQueueCreate = !!(original && modified);
  const createSourcesReady = canQueueCreate && originalState?.status === "ready" && modifiedState?.status === "ready";
  const createPreparationPending =
    !!stagingRole || progressStage === "input" || (canQueueCreate && !(originalState && modifiedState));
  return {
    actionDisabled: disabled || createQueued || !(busy || hasOutput || canQueueCreate),
    canQueueCreate,
    canStartCreate: createSourcesReady && !createPreparationPending,
    createPreparationPending,
    createQueueBlocked: sourceFailed || hasSourceQueueWarning(originalState) || hasSourceQueueWarning(modifiedState),
    createSourcesEmpty: !(original || modified || createPreparationPending),
  };
};

/** The patch type to create, chosen from the candidates that were resolved for the current pair of ROMs. */
const resolvePatchType = ({
  candidateKey,
  candidates,
  configuredType,
  modifiedSize,
  originalSize,
  pickedManually,
  pickedType,
}: {
  candidateKey: string;
  candidates: CreatePatchFormatCandidateState | null;
  configuredType: string | undefined;
  modifiedSize: number | undefined;
  originalSize: number | undefined;
  pickedManually: boolean;
  pickedType: string;
}) => {
  const activePatchFormatCandidates = candidates?.key === candidateKey ? candidates : null;
  return {
    activePatchFormatCandidates,
    patchType: getPreferredCreatePatchFormat({
      automaticFormatSelection: configuredType === undefined && !pickedManually,
      candidateDefaultFormat: activePatchFormatCandidates?.defaultFormat,
      candidateFormats: activePatchFormatCandidates?.formats,
      modifiedSize,
      originalSize,
      requestedFormat: configuredType || pickedType,
    }),
  };
};

const resolveCreateOutputNames = ({
  configuredOutputName,
  identifiedTitle,
  modified,
  modifiedFileName,
  original,
  originalFileName,
  patchType,
  typedOutputName,
  useIdentifiedTitle,
}: {
  configuredOutputName: string;
  identifiedTitle: string | null;
  modified: BinarySource | null;
  /** The staged ROM's own name, which a source inside an archive does not carry. */
  modifiedFileName: string | undefined;
  original: BinarySource | null;
  originalFileName: string | undefined;
  patchType: string;
  typedOutputName: string;
  useIdentifiedTitle: boolean;
}) => {
  const originalNameSource = originalFileName ? new File([], originalFileName) : original;
  const nameSource = modifiedFileName ? new File([], modifiedFileName) : modified || originalNameSource;
  const automaticTitle = useIdentifiedTitle ? identifiedTitle : null;
  const generatedOutputName = configuredOutputName || automaticTitle || getDefaultCreateOutputName(nameSource);
  const resolvedOutputName = typedOutputName.trim() || generatedOutputName;
  return {
    executionOutputName:
      resolveCreateExecutionOutputName(resolvedOutputName, patchType) ||
      resolveCreateExecutionOutputName(generatedOutputName, patchType),
    resolvedOutputName,
  };
};

const resolveCreateCompression = (settings: CreatePatchFormSettings): "7z" | "none" | "zip" => {
  const normalized = String(
    settings.output?.compression || getDefaultCompressionArchive(getBareDefaultCompressionMode(settings)),
  )
    .trim()
    .toLowerCase();
  return normalized === "7z" || normalized === "none" ? normalized : "zip";
};

export { getCreateReadiness, resolveCreateCompression, resolveCreateOutputNames, resolvePatchType };
