import { getInputPreparationMetrics, getPrimaryInputAsset, type InputAsset } from "../../lib/input/input-assets.ts";
import { getInputSourceFileName } from "../../lib/input/input-classification.ts";
import {
  getBinarySourceSize,
  prepareInput,
  prepareInputAssets,
  prepareMultipleDirectInputAssets,
} from "../../lib/input/input-preparation-service.ts";
import { getBaseFileName } from "../../lib/input/path-utils.ts";
import { sanitizeTypedOutputName } from "../path-utils.ts";
import {
  applySidecarPatchOutputLabel,
  getSidecarPatchOutputLabel,
  resolveSidecarPatchEntries,
} from "../../lib/input/sidecar-patch-resolution.ts";
import { buildSessionOutputFiles } from "../../lib/output/output-build-service.ts";
import { requireOutputName, withOutputExtension } from "../../lib/output/output-name-validation.ts";
import { reportProgress } from "../../lib/progress/progress-reporting.ts";
import { createLogger } from "../logging.ts";
import { getNamedSourcePath } from "../../storage/shared/binary/source-file-utils.ts";
import { copyRuntimeOutputToPath } from "../../storage/vfs/runtime-output.ts";
import { isVfsFileRef } from "../../storage/vfs/source-ref.ts";
import { identifyHashAlgorithm } from "../../types/identify.ts";
import type { SourceRef } from "../../types/source.ts";
import type { PatchApplySummary, PatchFileInstance } from "../../types/workflow-internal.ts";
import type { WorkflowRuntime } from "../../types/workflow-runtime-adapter.ts";
import type { ApplyWorkflowResult, PatchInput } from "../../types/workflow-runtime-types.ts";
import type { ParsedPatchLike } from "../../workers/protocol/patch-engine.ts";
import { type createPatchFile, getPatchFileExternalSource } from "../input/binary-service.ts";
import { createPatchFileFromPublicOutput } from "../runtime/public-output-bin-file.ts";
import { RomWeaverError } from "../errors.ts";
import {
  createRawDeclaredDiscSheet,
  DCP_DISC_REQUIRED_MESSAGE,
  DCP_PATCH_ALONE_MESSAGE,
  findDcpDiscSheet,
  isDcpPatchName,
} from "../workflow/apply-dcp-patch.ts";
import { roundElapsedMs } from "../workflow/source-preparation.ts";
import { getPatchFilePrecomputedChecksumVariants } from "../workflow/staged-source-checksums.ts";
import { createWorkflowTracer } from "../workflow/workflow-tracing.ts";
import { type BareMemberRule, createRunBareMemberRule, findMemberAssets } from "./bare-member-target.ts";
import { parsePatchForApply, resolvePatchTargets, toPublicOutput } from "./patch-apply-service.ts";

type PublicOutputWithApplySummary = ApplyWorkflowResult["output"] & {
  _applySummary?: PatchApplySummary;
};

type AppliedWorkerOutput = PublicOutputWithApplySummary;

const getApplyLogLevel = (options: PatchInput["options"]) => options?.logging?.level;
const getApplyThreads = (options: PatchInput["options"]) => options?.workers?.threads;
const getApplyPatchTargets = (options: PatchInput["options"]) => options?.patchTargets;
const { traceWorkflowStage, traceWorkflowStageBlock } = createWorkflowTracer("apply");

const getRuntimeExternalPath = (
  sourceRef: ReturnType<typeof getPatchFileExternalSource>,
  runtime: WorkflowRuntime,
): string | null => {
  if (!sourceRef?.source) return null;
  if (typeof sourceRef.source === "string" && sourceRef.source.trim()) return sourceRef.source.trim();
  if (isVfsFileRef(sourceRef.source) && sourceRef.source.vfs === runtime.vfs) {
    const path = String(sourceRef.source.path || "").trim();
    if (path) return path;
  }
  return null;
};

const hasMissingPreparedInputPaths = async (assets: InputAsset[], runtime: WorkflowRuntime) => {
  for (const asset of assets) {
    const sourceRef = getPatchFileExternalSource(asset.file, asset.fileName);
    const externalPath = getRuntimeExternalPath(sourceRef, runtime);
    if (!externalPath) continue;
    if (await runtime.vfs.stat(externalPath)) continue;
    return true;
  }
  return false;
};

const getMissingPreparedPatchPaths = async (patchFiles: PatchFileInstance[], runtime: WorkflowRuntime) => {
  const missingPaths: string[] = [];
  for (const patchFile of patchFiles) {
    const sourceRef = getPatchFileExternalSource(patchFile, patchFile.fileName || "patch.bin");
    const externalPath = getRuntimeExternalPath(sourceRef, runtime);
    if (!externalPath) continue;
    if (await runtime.vfs.stat(externalPath)) continue;
    missingPaths.push(externalPath);
  }
  return missingPaths;
};

const toWorkerSourceRef = (file: PatchFileInstance, fallbackFileName: string): SourceRef => {
  const sourceRef = getPatchFileExternalSource(file, fallbackFileName);
  if (sourceRef) return sourceRef;
  throw new Error(`Patch worker source is not file-backed: ${file.fileName || fallbackFileName || "input.bin"}`);
};

const getParsedPatchFormatHint = (patch: ParsedPatchLike): string | undefined => {
  const directFormat = typeof patch?.format === "string" ? patch.format.trim() : "";
  if (directFormat) return directFormat;
  if ((patch as { isXdeltaPatch?: unknown })?.isXdeltaPatch === true) return "vcdiff";
  const constructorFormat = String((patch as { constructor?: { name?: unknown } })?.constructor?.name || "").trim();
  return constructorFormat || undefined;
};

type PreparedInputMetrics = {
  inputDecompressionTimeMs: number;
  inputSourceSize: number;
  hasInputSourceSize: boolean;
  wasDecompressed: boolean;
};

const addPreparedInputMetrics = (asset: InputAsset, metrics: PreparedInputMetrics): void => {
  const preparation = getInputPreparationMetrics([asset]);
  if (!preparation) return;
  if (typeof preparation.sourceSize === "number" && Number.isFinite(preparation.sourceSize)) {
    metrics.inputSourceSize += preparation.sourceSize;
    metrics.hasInputSourceSize = true;
  }
  if (!preparation.wasDecompressed) return;
  metrics.wasDecompressed = true;
  if (typeof preparation.decompressionTimeMs === "number" && Number.isFinite(preparation.decompressionTimeMs))
    metrics.inputDecompressionTimeMs += preparation.decompressionTimeMs;
};

const summarizePreparedInputMetrics = (assets: InputAsset[]) => {
  const seen = new Set<string>();
  const metrics: PreparedInputMetrics = {
    hasInputSourceSize: false,
    inputDecompressionTimeMs: 0,
    inputSourceSize: 0,
    wasDecompressed: false,
  };
  for (const asset of assets) {
    const key = asset.groupId || asset.id;
    if (seen.has(key)) continue;
    seen.add(key);
    addPreparedInputMetrics(asset, metrics);
  }
  return {
    inputDecompressionTimeMs: metrics.wasDecompressed ? metrics.inputDecompressionTimeMs : undefined,
    inputSourceSize: metrics.hasInputSourceSize ? metrics.inputSourceSize : undefined,
  };
};

const getInputAssetExtension = (asset: InputAsset): string => {
  const extension = typeof asset.file?.getExtension === "function" ? asset.file.getExtension() : "";
  return String(extension || "").trim();
};

const resolveWorkerApplyOutputName = (options: PatchInput["options"], asset: InputAsset): string | undefined => {
  const outputName = sanitizeTypedOutputName(options?.output?.outputName);
  if (!outputName) return undefined;
  return withOutputExtension(outputName, getInputAssetExtension(asset));
};

const createWorkerApplyOptions = (options: PatchInput["options"], outputName?: string) => ({
  addHeader: !!options?.compatibility?.addHeader,
  appendOutputSuffix: !!options?.output?.suffix,
  fixChecksum: !!options?.compatibility?.fixChecksum,
  outputExtension: options?.output?.extension,
  outputName,
  removeHeader: !!options?.compatibility?.removeHeader,
  requireInputChecksumMatch:
    typeof options?.validation?.requireInputChecksumMatch === "boolean"
      ? options.validation.requireInputChecksumMatch
      : false,
  threads: getApplyThreads(options),
});

const prepareApplyInputAssets = async (input: PatchInput, runtime: WorkflowRuntime) => {
  const options = input.options || {};
  const inputSources = Array.isArray(input.inputs) ? input.inputs : [input.inputs];
  if (!inputSources.length) throw new Error("No input file provided");
  const inputAssets = input.preparedInputAssets ? [...input.preparedInputAssets] : [];
  const shouldReprepare =
    !!input.preparedInputAssets?.length &&
    inputSources.some((source) => !!source) &&
    (await hasMissingPreparedInputPaths(inputAssets, runtime));
  if (input.preparedInputAssets && !shouldReprepare) {
    traceWorkflowStage(options, "stage.skip", "input.prepare", "input", {
      preparedAssetCount: inputAssets.length,
      reason: "prepared input assets supplied",
    });
    return { inputAssets, inputSources };
  }

  inputAssets.length = 0;
  await traceWorkflowStageBlock(
    options,
    "input.prepare",
    "input",
    async () => {
      const directAssets =
        inputSources.length > 1 ? await prepareMultipleDirectInputAssets(inputSources, options, runtime) : null;
      inputAssets.push(...(directAssets || []));
      if (directAssets) return;
      for (const [index, inputSource] of inputSources.entries()) {
        if (!inputSource) throw new Error(`Input ${index + 1} was not provided`);
        inputAssets.push(
          ...(await prepareInputAssets(inputSource, options, index, runtime, input.selectedInputEntryName)),
        );
      }
    },
    () => ({
      inputCount: inputSources.length,
      preparedAssetCount: inputAssets.length,
      reprepare: shouldReprepare,
      selectedEntryName: input.selectedInputEntryName,
    }),
  );
  return { inputAssets, inputSources };
};

const prepareExplicitPatchFiles = async (input: PatchInput, runtime: WorkflowRuntime) => {
  const options = input.options || {};
  const patchSources =
    input.patches === undefined ? [] : Array.isArray(input.patches) ? input.patches : [input.patches];
  let patchFiles: PatchFileInstance[] = input.preparedPatchFiles ? [...input.preparedPatchFiles] : [];
  const hasPatchSources = patchSources.some((source) => !!source);
  const missingPreparedPatchPaths = input.preparedPatchFiles
    ? await getMissingPreparedPatchPaths(patchFiles, runtime)
    : [];
  const shouldReprepare = missingPreparedPatchPaths.length > 0 && hasPatchSources;
  if (input.preparedPatchFiles && !shouldReprepare) {
    traceWorkflowStage(options, "stage.skip", "patch.prepare", "patch", {
      missingPreparedPatchPathCount: missingPreparedPatchPaths.length,
      missingPreparedPatchPaths,
      patchCount: patchFiles.length,
      reason: "prepared patch files supplied",
    });
    return { patchFiles, patchSources };
  }
  if (input.preparedPatchFiles && missingPreparedPatchPaths.length && !hasPatchSources) {
    throw new Error(
      `Prepared patch source path is not available and patch source cannot be re-prepared: ${missingPreparedPatchPaths[0]}`,
    );
  }

  patchFiles = [];
  await traceWorkflowStageBlock(
    options,
    "patch.prepare",
    "patch",
    async () => {
      const preparedPatchFiles = await Promise.all(
        patchSources.map(async (patchSource, index) => {
          if (!patchSource) throw new Error(`Patch ${index + 1} was not provided`);
          const patchFile = await prepareInput(
            patchSource,
            "patch",
            options,
            runtime,
            input.selectedPatchEntryNames?.[index],
            index,
          );
          applySidecarPatchOutputLabel(patchFile, options.sidecarPatchOutputLabels?.[index]);
          return patchFile;
        }),
      );
      patchFiles.push(...preparedPatchFiles);
    },
    () => ({
      missingPreparedPatchPathCount: missingPreparedPatchPaths.length,
      missingPreparedPatchPaths,
      patchCount: patchFiles.length,
      patchSourceCount: patchSources.length,
      reprepare: shouldReprepare,
      selectedEntryNames: input.selectedPatchEntryNames,
    }),
  );
  return { patchFiles, patchSources };
};

const discoverImplicitPatches = async (
  inputAssets: InputAsset[],
  inputSources: SourceRef[],
  patchFiles: PatchFileInstance[],
  options: PatchInput["options"],
  runtime: WorkflowRuntime,
) => {
  const listSiblingFiles = runtime.sidecars.list;
  await traceWorkflowStageBlock(
    options,
    "patch.autodiscover",
    "patch",
    async () => {
      const sidecars = inputAssets
        .flatMap((asset) => asset.sidecarPatches ?? [])
        .filter((leaf) => typeof leaf.sidecarOrder === "number")
        .sort((left, right) => (left.sidecarOrder ?? 0) - (right.sidecarOrder ?? 0));
      for (const leaf of sidecars) {
        applySidecarPatchOutputLabel(leaf.file, getSidecarPatchOutputLabel(leaf.file.fileName));
        patchFiles.push(leaf.file);
      }
    },
    () => ({ inputCount: inputSources.length, patchCount: patchFiles.length }),
  );
  if (!patchFiles.length && inputSources.length === 1 && listSiblingFiles) {
    await traceWorkflowStageBlock(
      options,
      "patch.sidecar",
      "patch",
      async () => {
        const source = inputSources[0];
        const sourcePath = getNamedSourcePath(source as Parameters<typeof getNamedSourcePath>[0]);
        if (!sourcePath) return;
        const siblingSources = await listSiblingFiles(sourcePath);
        const sidecarPatches = await resolveSidecarPatchEntries(
          getBaseFileName(getInputSourceFileName(source) || sourcePath),
          siblingSources.map((siblingSource) => ({
            fileName: getBaseFileName(getInputSourceFileName(siblingSource)),
            source: siblingSource,
          })),
        );
        for (const sidecarPatch of sidecarPatches) {
          const patchFile = await prepareInput(sidecarPatch.entry.source as SourceRef, "patch", options, runtime);
          applySidecarPatchOutputLabel(patchFile, sidecarPatch.outputLabel);
          patchFiles.push(patchFile);
        }
      },
      () => ({ patchCount: patchFiles.length }),
    );
  } else if (patchFiles.length) {
    traceWorkflowStage(options, "stage.skip", "patch.sidecar", "patch", {
      patchCount: patchFiles.length,
      reason: "patch files already prepared",
    });
  } else {
    traceWorkflowStage(options, "stage.skip", "patch.sidecar", "patch", {
      inputCount: inputSources.length,
      reason: listSiblingFiles ? "requires single input source" : "sidecar capability unavailable",
    });
  }
};

const prepareApplyPatches = async ({
  input,
  inputAssets,
  inputSources,
  options,
  patchFiles,
  runtime,
}: {
  input: PatchInput;
  inputAssets: InputAsset[];
  inputSources: SourceRef[];
  options: NonNullable<PatchInput["options"]>;
  patchFiles: PatchFileInstance[];
  runtime: WorkflowRuntime;
}) => {
  const shouldDiscoverImplicitPatches =
    input.patches === undefined && input.preparedPatchFiles === undefined && input.parsedPatches === undefined;
  if (patchFiles.length) {
    traceWorkflowStage(options, "stage.skip", "patch.autodiscover", "patch", {
      patchCount: patchFiles.length,
      reason: "patch files already prepared",
    });
    traceWorkflowStage(options, "stage.skip", "patch.sidecar", "patch", {
      patchCount: patchFiles.length,
      reason: "patch files already prepared",
    });
  } else if (shouldDiscoverImplicitPatches) {
    await discoverImplicitPatches(inputAssets, inputSources, patchFiles, options, runtime);
  } else {
    traceWorkflowStage(options, "stage.skip", "patch.autodiscover", "patch", {
      patchCount: 0,
      reason: "explicit patch list provided",
    });
    traceWorkflowStage(options, "stage.skip", "patch.sidecar", "patch", {
      patchCount: 0,
      reason: "explicit patch list provided",
    });
  }

  const suppliedParsedPatches = input.parsedPatches ? [...input.parsedPatches] : [];
  if (!patchFiles.length && suppliedParsedPatches.length)
    throw new Error("Parsed patches were provided without patch files");
  const patches = patchFiles.length
    ? suppliedParsedPatches.length === patchFiles.length
      ? suppliedParsedPatches
      : await traceWorkflowStageBlock(
          options,
          "parse",
          "patch",
          () =>
            Promise.all(
              patchFiles.map(async (patchFile) => {
                const patch = await parsePatchForApply(patchFile, runtime);
                if (!patch) throw new Error(`Invalid patch file: ${patchFile.fileName}`);
                return patch;
              }),
            ),
          () => ({ patchCount: patchFiles.length }),
        )
    : [];
  if (patches.length && suppliedParsedPatches.length === patchFiles.length) {
    traceWorkflowStage(options, "stage.skip", "parse", "patch", {
      patchCount: patches.length,
      reason: "parsed patches supplied",
    });
  } else if (!patches.length) {
    traceWorkflowStage(options, "stage.skip", "parse", "patch", {
      patchCount: 0,
      reason: "no patches provided",
    });
  }
  return { patches, patchFiles };
};

type ApplyPatchOptions = NonNullable<PatchInput["options"]>;
type ApplyPatchWorker = NonNullable<NonNullable<WorkflowRuntime["patch"]>["applyPatch"]>;

const groupPatchesByTarget = (targets: InputAsset[], patches: ParsedPatchLike[]) => {
  const patchesByTarget = new Map<string, ParsedPatchLike[]>();
  for (let index = 0; index < patches.length; index += 1) {
    const target = targets[index];
    if (!target) throw new Error(`Patch ${index + 1} target was not resolved`);
    const patch = patches[index];
    if (!patch) throw new Error(`Patch ${index + 1} was not parsed`);
    const targetPatches = patchesByTarget.get(target.id) || [];
    targetPatches.push(patch);
    patchesByTarget.set(target.id, targetPatches);
  }
  return patchesByTarget;
};

const getSelectedPatchInputs = (
  assetPatches: ParsedPatchLike[],
  patches: ParsedPatchLike[],
  patchFiles: PatchFileInstance[],
) =>
  assetPatches.map((patch) => {
    const patchIndex = patches.indexOf(patch);
    const patchFile = patchFiles[patchIndex];
    if (!patchFile) throw new Error("Patch worker source was not found");
    return {
      patchFile: toWorkerSourceRef(patchFile, `patch-${patchIndex + 1}.bin`),
      patchFileName: patchFile.fileName || `patch-${patchIndex + 1}.bin`,
      patchFormat: getParsedPatchFormatHint(patch),
    };
  });

// Explicit header choices win; all other positions send Auto so the engine can infer the patch basis.
// A proven headerless basis reaches the command through removeHeader.
const getPatchHeaderModes = (patchIndices: number[], patchOptions: PatchInput["patchOptions"]) =>
  patchIndices.map((patchIndex) => {
    const header = patchOptions?.[patchIndex]?.header;
    if (header === "strip" || header === "keep") return header;
    return "auto" as const;
  });

// Only a checksum-proven order is resolved during staging; other positions preserve engine Auto inference.
const getPatchN64ByteOrders = (patchIndices: number[], patchOptions: PatchInput["patchOptions"]) =>
  patchIndices.map((patchIndex) => {
    const patchOption = patchOptions?.[patchIndex];
    return patchOption?.n64ByteOrder || patchOption?.resolvedN64ByteOrder || ("auto" as const);
  });

const getPatchBases = (patchIndices: number[], patchOptions: PatchInput["patchOptions"]) => {
  const bases = patchIndices.map((patchIndex) => patchOptions?.[patchIndex]?.basis || ("auto" as const));
  return bases.some((basis) => basis !== "auto") ? bases : undefined;
};

const getPatchIds = (patchIndices: number[], patchOptions: PatchInput["patchOptions"]) => {
  const ids = patchIndices.map((patchIndex) => patchOptions?.[patchIndex]?.id || "");
  return ids.some(Boolean) ? ids : undefined;
};

// A member reference names this asset when it is the asset's own member or a bare file standing in for it.
const memberIsAsset = (asset: InputAsset, member: string, rule: BareMemberRule) =>
  asset.member === member || findMemberAssets(member, [asset], rule).length > 0;

const getPatchInputs = (
  patchIndices: number[],
  patchOptions: PatchInput["patchOptions"],
  asset: InputAsset,
  rule: BareMemberRule,
) => {
  const inputs = patchIndices.map((patchIndex) => {
    const input = patchOptions?.[patchIndex]?.input;
    // Member selection already happened against prepared InputAssets. The Rust worker receives
    // that leaf directly, so carrying the member selector into patch-apply would select it twice.
    if (input && "rom" in input && input.member && memberIsAsset(asset, input.member, rule))
      return { rom: true } as const;
    return input || null;
  });
  return inputs.some(Boolean) ? inputs : undefined;
};

const getPatchTargets = (
  patchIndices: number[],
  patchOptions: PatchInput["patchOptions"],
  asset: InputAsset,
  rule: BareMemberRule,
) => {
  const targets = patchIndices.map((patchIndex) => {
    const target = patchOptions?.[patchIndex]?.target;
    // The worker receives the selected leaf, so the member is already resolved.
    // Keep the ROM target slot to distinguish this explicit lane from an unscoped patch.
    if (target && "rom" in target && target.member && memberIsAsset(asset, target.member, rule))
      return { rom: true } as const;
    return target || null;
  });
  return targets.some(Boolean) ? targets : undefined;
};

const getPatchChecks = (
  patchIndices: number[],
  patchOptions: PatchInput["patchOptions"],
  field: "inputChecks" | "outputChecks",
) => {
  const checks = patchIndices.map((patchIndex) => patchOptions?.[patchIndex]?.[field] || "");
  return checks.some(Boolean) ? checks : undefined;
};

// The declared final-output check (digest tokens such as "crc32=deadbeef,sha1=...", or a bare digest)
// joins the last step's own output checks. That keeps it on the per-step path: judged in the
// normalised layout (header stripped, N64 big-endian) and skipped when validation is not strict,
// exactly like every other per-step check.
const parseDeclaredOutputChecks = (declared: string) =>
  declared
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((token) => {
      if (token.includes("=")) return token;
      const checksum = token.replace(/^0x/, "");
      const algorithm = identifyHashAlgorithm(checksum);
      if (!algorithm) throw new Error("Output checksum must be a CRC32, MD5, or SHA-1 hex digest");
      return `${algorithm}=${checksum}`;
    });

// The CLI judges a weave's output.checks on the FINISHED output (header re-added, N64 order restored,
// checksum repaired) and ignores them for discs. The per-step path sees the normalised last step, so the
// declared final check joins it only when finishing cannot change those bytes; otherwise it is skipped
// (a correct apply must never be rejected). A user cheat placed before the last patch likewise. Disc assets are skipped like the CLI skips disc inputs.
const logger = createLogger("apply-workflow");

const finishingMayChangeBytes = (
  asset: InputAsset,
  patchIndices: number[],
  patchOptions: PatchInput["patchOptions"],
  options: ApplyPatchOptions,
  selectedCheatPositions?: number[],
) =>
  !!asset.discGroupId ||
  // A cheat is baked in before the step at its position, so one ahead of the last patch changes the
  // last step's bytes; one after it runs past the check.
  !!selectedCheatPositions?.some((position) => position < patchIndices.length) ||
  asset.kind !== "rom" ||
  !!(options.compatibility?.addHeader || options.compatibility?.fixChecksum || options.compatibility?.removeHeader) ||
  (!!options.output?.header && options.output.header !== "auto") ||
  patchIndices.some((patchIndex) => patchOptions?.[patchIndex]?.header === "strip") ||
  patchIndices.some((patchIndex) =>
    [patchOptions?.[patchIndex]?.n64ByteOrder, patchOptions?.[patchIndex]?.resolvedN64ByteOrder].some(
      (order) => !!order && order !== "keep",
    ),
  ) ||
  // A re-prepared asset has no variants of its own; the file still carries the precomputed ones.
  !!(
    asset.checksumVariants?.length ? asset.checksumVariants : getPatchFilePrecomputedChecksumVariants(asset.file)
  )?.some((variant) => Object.values(variant.applyCompatibility || {}).some(Boolean));

const getPatchOutputChecks = (
  patchIndices: number[],
  patchOptions: PatchInput["patchOptions"],
  finalCheckApplies: boolean,
) => {
  const checks = getPatchChecks(patchIndices, patchOptions, "outputChecks");
  const lastIndex = patchIndices.at(-1);
  const declared = patchOptions?.[lastIndex ?? -1]?.validateOutputChecksum?.trim();
  if (!(declared && finalCheckApplies)) return checks;
  const merged = patchIndices.map((patchIndex) => patchOptions?.[patchIndex]?.outputChecks || "");
  const own = merged.at(-1) ?? "";
  const ownTokens = own.toLowerCase().split(/[\s,]+/);
  const added = parseDeclaredOutputChecks(declared).filter((token) => !ownTokens.includes(token));
  merged[merged.length - 1] = [own, ...added].filter(Boolean).join(",");
  return merged;
};

const canReuseWorkerOutputPath = (output: PublicOutputWithApplySummary) =>
  !!(
    output &&
    typeof output === "object" &&
    "path" in output &&
    typeof output.path === "string" &&
    output.path &&
    "vfs" in output &&
    output.vfs
  );

/** What the progress label says is applied: the one patch's name, the patch count, or the cheat count. */
const describeAppliedChanges = (
  selectedPatches: ReturnType<typeof getSelectedPatchInputs>,
  cheatRecords: PatchInput["cheatRecords"],
): string => {
  const patchNames = selectedPatches.map((entry) => entry.patchFileName).filter(Boolean);
  if (!patchNames.length) return `${cheatRecords?.length || 0} ROM cheats`;
  return patchNames.length === 1 ? patchNames[0] || "patch" : `${patchNames.length} patches`;
};

/** The per-patch declarations that are set. One that is not set leaves no key behind. */
const createPatchDeclarations = ({
  defaultPatchBasis,
  patchBasis,
  patchIds,
  patchInputs,
  patchTargets,
  patchInputChecks,
  patchOutputChecks,
}: {
  defaultPatchBasis: PatchInput["defaultPatchBasis"];
  patchBasis: ReturnType<typeof getPatchBases>;
  patchIds: ReturnType<typeof getPatchIds>;
  patchInputs: ReturnType<typeof getPatchInputs>;
  patchTargets: ReturnType<typeof getPatchTargets>;
  patchInputChecks: ReturnType<typeof getPatchChecks>;
  patchOutputChecks: ReturnType<typeof getPatchOutputChecks>;
}) => ({
  ...(defaultPatchBasis ? { defaultPatchBasis } : {}),
  ...(patchBasis ? { patchBasis } : {}),
  ...(patchIds ? { patchIds } : {}),
  ...(patchInputs ? { patchInputs } : {}),
  ...(patchTargets ? { patchTargets } : {}),
  ...(patchInputChecks ? { patchInputChecks } : {}),
  ...(patchOutputChecks ? { patchOutputChecks } : {}),
});

const applyPatchesToAsset = async ({
  applyPatchInRuntime,
  asset,
  assetPatches,
  cheatRecords,
  cheatPositions,
  options,
  defaultPatchBasis,
  patchOptions,
  patchFiles,
  patches,
  bareMemberRule,
  workerOutputName,
}: {
  applyPatchInRuntime: ApplyPatchWorker;
  asset: InputAsset;
  assetPatches: ParsedPatchLike[];
  cheatRecords: PatchInput["cheatRecords"];
  cheatPositions: PatchInput["cheatPositions"];
  options: ApplyPatchOptions;
  defaultPatchBasis?: PatchInput["defaultPatchBasis"];
  patchOptions: PatchInput["patchOptions"];
  patchFiles: PatchFileInstance[];
  patches: ParsedPatchLike[];
  bareMemberRule: BareMemberRule;
  workerOutputName?: string;
}) => {
  const patchIndices = assetPatches.map((patch) => patches.indexOf(patch));
  const selectedCheatPositions = cheatPositions?.map(
    (position) => patchIndices.filter((patchIndex) => patchIndex < position).length,
  );
  const patchBasis = getPatchBases(patchIndices, patchOptions);
  const patchIds = getPatchIds(patchIndices, patchOptions);
  const patchInputs = getPatchInputs(patchIndices, patchOptions, asset, bareMemberRule);
  const patchTargets = getPatchTargets(patchIndices, patchOptions, asset, bareMemberRule);
  const patchInputChecks = getPatchChecks(patchIndices, patchOptions, "inputChecks");
  const finalCheckApplies = !finishingMayChangeBytes(
    asset,
    patchIndices,
    patchOptions,
    options,
    selectedCheatPositions,
  );
  if (!finalCheckApplies && patchOptions?.[patchIndices.at(-1) ?? -1]?.validateOutputChecksum?.trim())
    logger.debug("weave final-output check skipped: finishing may change the output bytes", {
      asset: asset.fileName,
    });
  const patchOutputChecks = getPatchOutputChecks(patchIndices, patchOptions, finalCheckApplies);
  const selectedPatches = getSelectedPatchInputs(assetPatches, patches, patchFiles);
  const applyLabel = `Applying ${describeAppliedChanges(selectedPatches, cheatRecords)} to ${asset.fileName || "ROM"}`;
  const workerOutput = (await applyPatchInRuntime({
    input: toWorkerSourceRef(asset.file, asset.fileName || "input.bin"),
    logLevel: getApplyLogLevel(options),
    onLog: options.onLog,
    onProgress: (progress) =>
      reportProgress(options, {
        label: applyLabel,
        percent: typeof progress.percent === "number" && Number.isFinite(progress.percent) ? progress.percent : null,
        stage: "apply",
      }),
    options: {
      ...createWorkerApplyOptions(options, workerOutputName),
      ...(cheatRecords?.length ? { cheatRecords } : {}),
      ...(selectedCheatPositions?.length ? { cheatPositions: selectedCheatPositions } : {}),
      headerModes: getPatchHeaderModes(patchIndices, patchOptions),
      n64ByteOrders: getPatchN64ByteOrders(patchIndices, patchOptions),
      outputHeader: options.output?.header || ("auto" as const),
      ...createPatchDeclarations({
        defaultPatchBasis,
        patchBasis,
        patchIds,
        patchInputs,
        patchTargets,
        patchInputChecks,
        patchOutputChecks,
      }),
    },
    patches: selectedPatches,
    signal: options.signal,
  })) as PublicOutputWithApplySummary;
  const applyTimeMs = roundElapsedMs(workerOutput._applySummary?.timing);
  const file = await createPatchFileFromPublicOutput(
    workerOutput as unknown as Parameters<typeof createPatchFile>[0],
    workerOutput.fileName || asset.fileName || "patched.bin",
    canReuseWorkerOutputPath(workerOutput) ? { materializeBlob: false, preferExternalFilePath: true } : undefined,
  );
  return { applyTimeMs, file, output: workerOutput };
};

// A `.dcp` rebuilds the disc's GD-ROM data track rather than patching bytes, so it runs alone on the
// whole disc (sheet plus tracks) and the rebuilt track replaces the input track the engine picked.
// The checks mirror the CLI's `.dcp` validation.
const applyDcpPatchToDisc = async ({
  cheatRecords,
  inputAssets,
  options,
  patchFiles,
  runtime,
  workerOutputsById,
}: {
  cheatRecords: PatchInput["cheatRecords"];
  inputAssets: InputAsset[];
  options: ApplyPatchOptions;
  patchFiles: PatchFileInstance[];
  runtime: WorkflowRuntime;
  workerOutputsById: Map<string, AppliedWorkerOutput>;
}) => {
  const [patchFile] = patchFiles;
  if (!patchFile || patchFiles.length !== 1) throw new RomWeaverError("INVALID_INPUT", DCP_PATCH_ALONE_MESSAGE);
  if (cheatRecords?.length) throw new RomWeaverError("INVALID_INPUT", DCP_PATCH_ALONE_MESSAGE);
  const applyDcpPatch = runtime.patch?.applyDcpPatch;
  if (!applyDcpPatch)
    throw new RomWeaverError("UNSUPPORTED_FORMAT", "Dreamcast DCP patches are not supported in this runtime");
  const sheet = findDcpDiscSheet(inputAssets);
  if (!sheet) throw new RomWeaverError("INVALID_INPUT", DCP_DISC_REQUIRED_MESSAGE);
  const isInDisc = (asset: InputAsset) => !sheet.groupId || asset.groupId === sheet.groupId;
  const tracks = inputAssets.filter((asset) => asset.kind === "track" && isInDisc(asset));
  const patchFileName = patchFile.fileName || "patch.dcp";
  const applyLabel = `Applying ${patchFileName} to ${sheet.fileName}`;
  reportProgress(options, { label: applyLabel, percent: null, stage: "apply" });
  const { output, trackFileName, warnings } = await traceWorkflowStageBlock(
    options,
    "apply",
    "output",
    () =>
      applyDcpPatch({
        logLevel: getApplyLogLevel(options),
        onLog: options.onLog,
        onProgress: (progress) =>
          reportProgress(options, {
            label: applyLabel,
            percent:
              typeof progress.percent === "number" && Number.isFinite(progress.percent) ? progress.percent : null,
            stage: "apply",
          }),
        patch: { patchFile: toWorkerSourceRef(patchFile, patchFileName), patchFileName },
        sheet: { fileName: sheet.fileName, source: toWorkerSourceRef(sheet.file, sheet.fileName) },
        signal: options.signal,
        tracks: tracks.map((track) => ({
          fileName: track.fileName,
          source: toWorkerSourceRef(track.file, track.fileName),
        })),
      }),
    () => ({ patchFormat: "dcp", sheet: sheet.fileName, trackCount: tracks.length }),
  );
  const target = tracks.find((track) => track.fileName === trackFileName);
  if (!target) throw new Error(`DCP apply rebuilt a track that is not part of the disc: ${trackFileName}`);
  const workerOutput: AppliedWorkerOutput = Object.assign(output, {
    _applySummary: {
      outputSize: output.size,
      patches: [{ fileName: patchFileName, format: "DCP" }],
      rom: { fileName: target.fileName, size: target.size },
      warnings,
    },
  });
  workerOutputsById.set(target.id, workerOutput);
  const file = await createPatchFileFromPublicOutput(
    workerOutput as unknown as Parameters<typeof createPatchFile>[0],
    target.fileName,
    canReuseWorkerOutputPath(workerOutput) ? { materializeBlob: false, preferExternalFilePath: true } : undefined,
  );
  file.fileName = target.fileName;
  const patchedById = new Map([[target.id, file]]);
  for (const discSheet of inputAssets.filter(
    (asset) => (asset.kind === "cue" || asset.kind === "gdi") && isInDisc(asset),
  )) {
    const rawSheet = createRawDeclaredDiscSheet(discSheet, target.fileName);
    if (rawSheet) patchedById.set(discSheet.id, rawSheet);
  }
  return {
    applyTimeMs: 0,
    hasApplyTimeMs: false,
    patchedById,
    targets: [target],
  };
};

const resolveRunPatchTargets = ({
  bareMemberRule,
  inputAssets,
  options,
  patchOptions,
  patches,
  patchTargets,
}: {
  bareMemberRule: BareMemberRule;
  inputAssets: InputAsset[];
  options: ApplyPatchOptions;
  patchOptions: PatchInput["patchOptions"];
  patches: ParsedPatchLike[];
  patchTargets: Array<"auto" | string> | undefined;
}) =>
  traceWorkflowStageBlock(
    options,
    "patch.target.resolve",
    "patch",
    () =>
      resolvePatchTargets(
        inputAssets,
        patches,
        patchTargets,
        patchOptions?.map((option) => option?.input),
        patchOptions?.map((option) => option?.id),
        patchOptions?.map((option) => option?.target),
        bareMemberRule,
      ),
    () => ({
      inputCount: inputAssets.length,
      patchCount: patches.length,
      strategy: patchTargets?.length ? "explicit" : "auto",
    }),
  );

/** The assets that a patch or a ROM cheat changes, each with its own patches and cheats. */
const selectChangedAssets = ({
  assets,
  cheatRecords,
  cheatTarget,
  patchesByTarget,
}: {
  assets: InputAsset[];
  cheatRecords: PatchInput["cheatRecords"];
  cheatTarget: InputAsset | null | undefined;
  patchesByTarget: ReturnType<typeof groupPatchesByTarget>;
}) =>
  assets
    .map((asset) => ({
      asset,
      assetPatches: patchesByTarget.get(asset.id) ?? [],
      assetCheatRecords: asset.id === cheatTarget?.id ? cheatRecords : undefined,
    }))
    .filter(({ assetPatches, assetCheatRecords }) => assetPatches.length || assetCheatRecords?.length);

const applyPreparedPatches = async ({
  assetCount,
  assets,
  cheatRecords,
  cheatPositions,
  inputAssets,
  options,
  patchOptions,
  defaultPatchBasis,
  patchFiles,
  patches,
  patchTargets,
  rootMember,
  bareFileChecksums,
  runtime,
  workerOutputsById,
}: {
  assetCount: number;
  assets: InputAsset[];
  cheatRecords: PatchInput["cheatRecords"];
  cheatPositions: PatchInput["cheatPositions"];
  inputAssets: InputAsset[];
  options: ApplyPatchOptions;
  patchOptions: PatchInput["patchOptions"];
  defaultPatchBasis?: PatchInput["defaultPatchBasis"];
  patchFiles: PatchFileInstance[];
  patches: ParsedPatchLike[];
  patchTargets: Array<"auto" | string> | undefined;
  rootMember?: string;
  bareFileChecksums?: Record<string, string>;
  runtime: WorkflowRuntime;
  /** Filled as each output lands, so the caller can release them when a later step fails. */
  workerOutputsById: Map<string, AppliedWorkerOutput>;
}) => {
  const targets: InputAsset[] = [];
  const patchedById = new Map<string, PatchFileInstance>();
  let applyTimeMs = 0;
  let hasApplyTimeMs = false;
  if (!(patches.length || cheatRecords?.length)) {
    traceWorkflowStage(options, "stage.skip", "patch.target.resolve", "patch", {
      inputCount: inputAssets.length,
      reason: "no patches or ROM cheats provided",
    });
    traceWorkflowStage(options, "stage.skip", "apply", "output", {
      inputCount: inputAssets.length,
      reason: "no patches or ROM cheats provided",
    });
    return { applyTimeMs, hasApplyTimeMs, patchedById, targets };
  }
  if (patchFiles.some((patchFile) => isDcpPatchName(patchFile.fileName)))
    return applyDcpPatchToDisc({ cheatRecords, inputAssets, options, patchFiles, runtime, workerOutputsById });
  reportProgress(options, { label: "Applying patch...", percent: null, stage: "apply" });
  const bareMemberRule = createRunBareMemberRule(patchOptions, rootMember, bareFileChecksums);
  if (patches.length) {
    targets.push(
      ...(await resolveRunPatchTargets({ bareMemberRule, inputAssets, options, patchOptions, patches, patchTargets })),
    );
  }
  const patchesByTarget = groupPatchesByTarget(targets, patches);
  const cheatTarget = cheatRecords?.length ? getPrimaryInputAsset(inputAssets) : undefined;
  const applyPatchInRuntime = runtime.patch?.applyPatch;
  if (!applyPatchInRuntime) throw new Error("Patch worker support is required for apply workflows");
  for (const { asset, assetPatches, assetCheatRecords } of selectChangedAssets({
    assets,
    cheatRecords,
    cheatTarget,
    patchesByTarget,
  })) {
    const workerOutputName = resolveWorkerApplyOutputName(options, asset);
    const patched = await traceWorkflowStageBlock(
      options,
      "apply",
      "output",
      () =>
        applyPatchesToAsset({
          applyPatchInRuntime,
          asset,
          assetPatches,
          cheatRecords: assetCheatRecords,
          cheatPositions,
          options,
          patchOptions,
          defaultPatchBasis,
          patchFiles,
          patches,
          bareMemberRule,
          workerOutputName,
        }),
      () => ({
        cheatCount: assetCheatRecords?.length || 0,
        patchCount: assetPatches.length,
        patchFormats: assetPatches.map((patch) => patch.constructor?.name || "patch"),
        requestedOutputName: options.output?.outputName,
        sourceExtension: getInputAssetExtension(asset),
        sourceName: asset.fileName,
        sourceSize: asset.size,
        workerOutputName,
        workerReason: "worker apply required",
      }),
    );
    if (patched.applyTimeMs !== undefined) {
      applyTimeMs += patched.applyTimeMs;
      hasApplyTimeMs = true;
    }
    if (assetCount > 1) patched.file.fileName = asset.fileName;
    patchedById.set(asset.id, patched.file);
    workerOutputsById.set(asset.id, patched.output);
  }
  return { applyTimeMs, hasApplyTimeMs, patchedById, targets };
};

const reportRetentionFailure = (
  options: ApplyPatchOptions,
  { error, fileName, size }: { error: string; fileName: string; size: number },
): void => {
  try {
    options.onLog?.({
      details: { error, fileName, size },
      level: "warn",
      message: "Uncompressed emulator output retention failed; continuing.",
      namespace: "workflow:apply",
      timestamp: new Date().toISOString(),
    });
  } catch {
    // Retention must remain non-fatal even when a host log sink fails.
  }
  try {
    traceWorkflowStage(options, "stage.fail", "emulator.retention", "output", {
      error,
      fileName,
      size,
    });
  } catch {
    // Retention must remain non-fatal even when a trace sink fails.
  }
};

const retainUncompressedWorkerOutputs = async ({
  inputAssets,
  options,
  workerOutputsById,
}: {
  inputAssets: InputAsset[];
  options: ApplyPatchOptions;
  workerOutputsById: Map<string, AppliedWorkerOutput>;
}): Promise<void> => {
  const retain = options.retainUncompressedOutput;
  if (!retain || options.output?.compression === "none") return;
  for (const [assetId, workerOutput] of workerOutputsById) {
    if (!canReuseWorkerOutputPath(workerOutput)) continue;
    const asset = inputAssets.find((candidate) => candidate.id === assetId);
    // The worker output carries the resolved applied name, including the automatic
    // ROM-plus-patch name. Keep that name on the retained test entry.
    const fileName = workerOutput.fileName || asset?.fileName || "patched.bin";
    const size = Math.max(0, Math.floor(workerOutput.size || asset?.size || 0));
    const romType = workerOutput.romType || asset?.romType;
    try {
      await retain({
        fileName,
        inputSha1: asset?.checksums?.sha1,
        output: workerOutput,
        platform: romType?.platform,
        retain: () => copyRuntimeOutputToPath(workerOutput, fileName),
        romType,
        size,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      reportRetentionFailure(options, { error: message, fileName, size });
    }
  }
};

const releaseWorkerOutputs = async (outputs: Iterable<AppliedWorkerOutput>): Promise<void> => {
  await Promise.allSettled([...outputs].map(async (output) => output.dispose()));
};

const createApplySizeSummary = (
  output: ApplyWorkflowResult["output"] | undefined,
  sizes: {
    /** Absent when no patch reported its apply time. */
    applyTimeMs?: number;
    compressionTimeMs: number | undefined;
    inputCompressedSize: number;
    patchCompressedSize: number;
    patchSize: number;
    preparedInputMetrics: ReturnType<typeof summarizePreparedInputMetrics>;
    preparedInputSize: number;
    rawOutputSize: number | undefined;
  },
): ApplyWorkflowResult["sizeSummary"] => {
  if (!output) return undefined;
  const { applyTimeMs, compressionTimeMs, patchSize, preparedInputMetrics, preparedInputSize } = sizes;
  return {
    inputCompressedSize: sizes.inputCompressedSize || preparedInputMetrics.inputSourceSize || preparedInputSize,
    inputDecompressionTimeMs: preparedInputMetrics.inputDecompressionTimeMs,
    inputSize: preparedInputSize,
    ...(applyTimeMs === undefined ? {} : { applyTimeMs }),
    ...(compressionTimeMs === undefined ? {} : { compressionTimeMs }),
    outputSize: output.size || 0,
    patchCompressedSize: sizes.patchCompressedSize || patchSize,
    patchSize,
    rawSize: sizes.rawOutputSize || output.size || 0,
  };
};

const runApplyWorkflowSteps = async (
  input: PatchInput,
  runtime: WorkflowRuntime,
  workerOutputsById: Map<string, AppliedWorkerOutput>,
): Promise<ApplyWorkflowResult> => {
  const options = input.options || {};
  requireOutputName(options.output?.outputName);
  const { inputAssets, inputSources } = await prepareApplyInputAssets(input, runtime);
  const { patchFiles: preparedPatchFiles, patchSources } = await prepareExplicitPatchFiles(input, runtime);
  const inputCompressedSize = inputSources.reduce((total, source) => total + (getBinarySourceSize(source) || 0), 0);
  const patchCompressedSize = patchSources.reduce((total, source) => total + (getBinarySourceSize(source) || 0), 0);

  const patchFiles = preparedPatchFiles;
  const { patches } = await prepareApplyPatches({
    input,
    inputAssets,
    inputSources,
    options,
    patchFiles,
    runtime,
  });
  const preparedInputSize = inputAssets.reduce((total, asset) => total + asset.size, 0);
  const preparedInputMetrics = summarizePreparedInputMetrics(inputAssets);
  const patchSize = patchFiles.reduce((total, patchFile) => total + patchFile.fileSize, 0);

  const patchTargets = input.patchTargets || getApplyPatchTargets(options);
  const { applyTimeMs, hasApplyTimeMs, patchedById, targets } = await applyPreparedPatches({
    assetCount: inputAssets.length,
    assets: inputAssets,
    cheatRecords: input.cheatRecords,
    cheatPositions: input.cheatPositions,
    inputAssets,
    options,
    patchOptions: input.patchOptions,
    defaultPatchBasis: input.defaultPatchBasis,
    patchFiles,
    patches,
    patchTargets,
    rootMember: input.rootMember,
    ...(input.bareFileChecksums ? { bareFileChecksums: input.bareFileChecksums } : {}),
    runtime,
    workerOutputsById,
  });
  await retainUncompressedWorkerOutputs({ inputAssets, options, workerOutputsById });

  const romCheatCount = input.cheatRecords?.length || 0;
  const materialized = await traceWorkflowStageBlock(
    options,
    "output.materialization",
    "output",
    () => buildSessionOutputFiles(inputAssets, patchedById, options, runtime),
    () => ({
      inputCount: inputAssets.length,
      patchedCount: patchedById.size,
    }),
  );
  const { compressionTimeMs, files: outputFiles, rawOutputSize, warnings: layoutWarnings = [] } = materialized;
  const outputs = await Promise.all(outputFiles.map((file) => toPublicOutput(file, runtime)));
  const primaryInput = targets[0] || getPrimaryInputAsset(inputAssets);
  if (!primaryInput) throw new Error("No input file provided");

  traceWorkflowStage(options, "stage.finish", "result", "output", {
    inputCount: inputAssets.length,
    outputCount: outputs.length,
    patchCount: patches.length,
    patchedCount: patchedById.size,
    rawOutputSize,
    romCheatCount,
  });

  const patchWarnings = [...workerOutputsById.values()].flatMap((output) => output._applySummary?.warnings ?? []);
  const warnings = [...new Set([...patchWarnings, ...layoutWarnings])];

  return {
    ...(romCheatCount ? { cheats: { rom: romCheatCount } } : {}),
    ...(warnings.length ? { warnings } : {}),
    inputs: inputAssets.map((asset) => ({
      fileName: asset.fileName,
      id: asset.id,
      kind: asset.kind,
      patchable: asset.patchable,
      size: asset.size,
    })),
    output: outputs[0] as ApplyWorkflowResult["output"],
    outputs,
    patches: patches.map((patch, index) => ({
      fileName: patchFiles[index]?.fileName || `patch-${index + 1}`,
      format: patch.constructor?.name || "patch",
      targetInputId: targets[index]?.id,
    })),
    rom: {
      fileName: primaryInput.fileName,
      size: primaryInput.size,
    },
    sizeSummary: createApplySizeSummary(outputs[0], {
      ...(hasApplyTimeMs ? { applyTimeMs } : {}),
      compressionTimeMs,
      inputCompressedSize,
      patchCompressedSize,
      patchSize,
      preparedInputMetrics,
      preparedInputSize,
      rawOutputSize,
    }),
  };
};

const runApplyWorkflow = async (input: PatchInput, runtime: WorkflowRuntime): Promise<ApplyWorkflowResult> => {
  const workerOutputsById = new Map<string, AppliedWorkerOutput>();
  try {
    return await runApplyWorkflowSteps(input, runtime, workerOutputsById);
  } catch (error) {
    // Compression releases the uncompressed patched ROM once it has finished. When it fails or is cancelled,
    // nothing else holds that ROM, which is as large as the game.
    await releaseWorkerOutputs(workerOutputsById.values());
    throw error;
  }
};

export {
  finishingMayChangeBytes,
  getPatchHeaderModes,
  getPatchN64ByteOrders,
  retainUncompressedWorkerOutputs,
  runApplyWorkflow,
};
