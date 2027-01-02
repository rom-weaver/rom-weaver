import { getDefaultCreatePatchOutputFileName } from "../../lib/input/binary-service.ts";
import { getPrimaryInputAsset } from "../../lib/input/input-assets.ts";
import { prepareInputAssets } from "../../lib/input/input-preparation-service.ts";
import { toRomWeaverError } from "../errors.ts";
import { getProgressEventPercent } from "../../presentation/workflow-presentation.ts";
import type { SourceRef } from "../../types/source.ts";
import type { PatchFileInstance } from "../../types/workflow-internal.ts";
import type { WorkflowRuntime } from "../../types/workflow-runtime-adapter.ts";
import type { CreatePatchInput, CreatePatchResult, JsonValue } from "../../types/workflow-runtime-types.ts";
import {
  createSingleFileArchiveOutput,
  getArchiveOutputCompression,
  hasArchiveFileName,
} from "../output/archive-output-service.ts";
import { requireOutputName } from "../output/output-name-validation.ts";
import { reportProgress } from "../progress/progress-reporting.ts";
import { disposeOutputOnFailure } from "../runtime/dispose-output-on-failure.ts";
import { createPatchFileFromPublicOutput } from "../runtime/public-output-bin-file.ts";
import {
  getWorkflowSourceFileName,
  roundElapsedMs,
  shouldPrepareWorkflowSource,
} from "../workflow/source-preparation.ts";
import { createWorkflowTracer } from "../workflow/workflow-tracing.ts";

type JsonObject = { [key: string]: JsonValue };
type CreateSourceInput = PatchFileInstance | SourceRef;

const CRC32_HEX_REGEX = /^[0-9a-f]{8}$/;

const getCreateMetadata = (options: CreateOptions): JsonObject => (options.patch?.metadata || {}) as JsonObject;
const { traceWorkflowStage, traceWorkflowStageBlock } = createWorkflowTracer("create");

type CreateOptions = NonNullable<CreatePatchInput["options"]>;
type CreateSourceRole = "original" | "modified";
type CreateContext = { options: CreateOptions; runtime: WorkflowRuntime };

const optionsForRole = (options: CreateOptions, role: CreateSourceRole) => {
  const { onCandidatesFound } = options;
  return {
    ...options,
    onCandidatesFound: onCandidatesFound
      ? (event: Parameters<typeof onCandidatesFound>[0]) => onCandidatesFound({ ...event, role } as typeof event)
      : undefined,
  };
};

const prepareCreateSource = (
  { options, runtime }: CreateContext,
  source: SourceRef,
  role: CreateSourceRole,
  selectedArchiveEntry?: string,
): Promise<CreateSourceInput> => {
  if (!shouldPrepareWorkflowSource(source, options, selectedArchiveEntry)) {
    traceWorkflowStage(options, "stage.skip", "source.prepare", role, {
      reason: "direct source",
      sourceName: getWorkflowSourceFileName(source, `${role}.bin`),
    });
    return Promise.resolve(source);
  }
  return traceWorkflowStageBlock(
    options,
    "source.prepare",
    role,
    () =>
      prepareInputAssets(source, optionsForRole(options, role), 0, runtime, selectedArchiveEntry).then((assets) => {
        const selected = getPrimaryInputAsset(assets);
        if (!selected) throw new Error(`${role} source did not contain a patchable file`);
        return selected.file;
      }),
    () => ({
      selectedArchiveEntry,
      sourceName: getWorkflowSourceFileName(source, `${role}.bin`),
    }),
  );
};

const compressCreateResult = async (
  { options, runtime }: CreateContext,
  {
    basePatchFileName,
    compression,
    format,
    result,
  }: {
    basePatchFileName: string;
    compression: ReturnType<typeof getArchiveOutputCompression>;
    format: string;
    result: CreatePatchResult;
  },
): Promise<CreatePatchResult> => {
  if (compression === "none") return result;
  const patchFile = await createPatchFileFromPublicOutput(result.output, basePatchFileName, {
    materializeBlob: false,
    preferExternalFilePath: true,
  });
  const output = await disposeOutputOnFailure(result.output, () =>
    createSingleFileArchiveOutput({
      compression,
      entryFile: patchFile,
      entryNameDetailKey: "patchEntryName",
      fallbackEntryName: patchFile.fileName || `patch.${format}`,
      options,
      runtime,
      trace: (operation, details) => traceWorkflowStageBlock(options, "compress", "output", operation, details),
      unsupportedRuntimeMessage: "Patch output compression requires the rom-weaver wasm runtime",
    }),
  );
  const compressionTimeMs = roundElapsedMs(output.timing);
  return {
    format,
    output,
    ...(result.warnings?.length ? { warnings: result.warnings } : {}),
    sizeSummary: {
      ...result.sizeSummary,
      ...(compressionTimeMs === undefined ? {} : { compressionTimeMs }),
      outputSize: output.size,
      rawSize: patchFile.fileSize,
    },
  };
};

/** An out-of-memory failure names the patch format, so its message can suggest another one. */
const withFailedPatchFormat = async <T>(format: string, created: Promise<T>): Promise<T> => {
  try {
    return await created;
  } catch (error) {
    const failure = toRomWeaverError(error);
    if (failure.code !== "OUT_OF_MEMORY") throw error;
    failure.details = { ...failure.details, patchFormat: format };
    throw failure;
  }
};

const resolveCreateOutput = ({
  format,
  modified,
  original,
  requestedCompression,
  requestedFileName,
}: {
  format: string;
  modified: CreateSourceInput | undefined;
  original: CreateSourceInput;
  requestedCompression: NonNullable<CreateOptions["output"]>["compression"];
  requestedFileName: string;
}) => {
  const defaultPatchFileName = getDefaultCreatePatchOutputFileName(
    getWorkflowSourceFileName(modified ?? original, modified ? "modified.bin" : "original.bin"),
    format,
  );
  const compression = getArchiveOutputCompression(requestedCompression, "create patch");
  const basePatchFileName =
    compression !== "none" && hasArchiveFileName(requestedFileName, compression)
      ? defaultPatchFileName
      : requestedFileName;
  return { basePatchFileName, compression };
};

const toKnownCrc32 = (value: string | undefined): string | undefined =>
  value?.trim().toLowerCase().match(CRC32_HEX_REGEX)?.[0];

/** The cheat-code source arguments, each absent when it is not set. */
const getCodeArgs = (input: CreatePatchInput, codes: string[]) => ({
  ...(codes.length ? { codes } : {}),
  ...(input.codeKind ? { codeKind: input.codeKind } : {}),
  ...(input.codeSystem ? { codeSystem: input.codeSystem } : {}),
});

const runCreateWorkflow = async (input: CreatePatchInput, runtime: WorkflowRuntime): Promise<CreatePatchResult> => {
  const options = input.options || {};
  const requestedFileName = requireOutputName(options.output?.outputName);
  const format = options.format || "bps";
  const context: CreateContext = { options, runtime };
  const createPatchCapability = runtime.patch.createPatch;
  const shouldUseWorkerCreate = !!createPatchCapability;
  const original = await prepareCreateSource(context, input.original, "original", input.selectedOriginalEntryName);

  if (shouldUseWorkerCreate) {
    reportProgress(options, {
      label: "Creating patch...",
      percent: null,
      stage: "create",
    });
    // Cheat-code mode has no modified ROM: the engine bakes the codes into the
    // original and diffs the result, so the patch is named after the original.
    const codes = (input.codes || []).map((code) => String(code || "").trim()).filter((code) => !!code);
    const modified = codes.length
      ? undefined
      : await prepareCreateSource(context, input.modified as SourceRef, "modified", input.selectedModifiedEntryName);
    const { basePatchFileName, compression } = resolveCreateOutput({
      format,
      modified,
      original,
      requestedCompression: options.output?.compression,
      requestedFileName,
    });
    // Embed the source crc32 into the patch file name via Rust `--checksum-name`
    // (the engine owns the parse/embed; see patch_filename_checksum.rs) so
    // checksumless formats round trip a "right ROM?" guard back into apply/validate.
    // Pass the already-known crc32 so Rust need not re-read the original; it renames
    // the emitted file, which flows back as the output name.
    const sourceCrc32 = toKnownCrc32(input.originalCrc32);
    const creation = traceWorkflowStageBlock(
      options,
      "create",
      "output",
      () =>
        createPatchCapability({
          checksumName: !!sourceCrc32,
          format,
          logLevel: options.logging?.level,
          ...getCodeArgs(input, codes),
          metadata: getCreateMetadata(options),
          ...(modified ? { modified: modified as SourceRef } : {}),
          onLog: options.onLog,
          onProgress: (progress) =>
            reportProgress(options, {
              label: typeof progress.label === "string" && progress.label ? progress.label : "Creating patch...",
              percent: getProgressEventPercent(progress),
              stage: "create",
            }),
          original: original as SourceRef,
          outputName: basePatchFileName,
          signal: options.signal,
          sourceCrc32,
          threads: options.workers?.threads,
        }),
      () => ({ codeCount: codes.length, patchType: format, worker: true }),
    );
    const result = await withFailedPatchFormat(format, creation);
    return compressCreateResult(context, { basePatchFileName, compression, format, result });
  }

  throw new Error("Patch creation requires the rom-weaver wasm runtime");
};

export { runCreateWorkflow };
