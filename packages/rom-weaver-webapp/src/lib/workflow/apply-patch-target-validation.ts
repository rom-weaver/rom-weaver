import type { WorkflowProgress } from "../../types/progress.ts";
import type { ApplySettings } from "../../types/settings.ts";
import type {
  PatchValidatePerPatchVerdict,
  PatchValidateResult,
  WorkflowRuntime,
} from "../../types/workflow-runtime-adapter.ts";
import { getEngineError, toRomWeaverError } from "../errors.ts";
import { getPatchFileExternalSource } from "../input/binary-service.ts";
import type { InputAsset } from "../input/input-assets.ts";
import {
  composeApplyPatchValidationKey,
  createApplyPatchValidationKey,
} from "./apply-patch-readiness-state-machine.ts";
import type { InternalPatchChecksumPreflight, StagedSource } from "./apply-workflow-state.ts";
import { getInputAssetChecksums } from "./staged-source-checksums.ts";

// An aborted or transient worker failure is not a verdict on the patch. Caching one as a terminal
// "invalid" (keyed on the stable inputs) would pin the poisoned result forever, because the
// short-circuit in validateApplyPatchTarget only skips re-validation for terminal statuses. Treat
// these as a retryable "unknown" so the next readiness pass re-validates.
const TRANSIENT_VALIDATION_ERROR_CODES: ReadonlySet<string> = new Set([
  "CANCELLED",
  "OUT_OF_MEMORY",
  "WORKER_FAILED",
  "WORKER_UNAVAILABLE",
]);

const isTransientValidationError = (error: unknown): boolean =>
  TRANSIENT_VALIDATION_ERROR_CODES.has(toRomWeaverError(error).code);

type PatchTargetValidationAdapters = {
  defaultPatchBasis?: "auto" | "base" | "previous";
  emitProgress: (event: {
    details?: Record<string, unknown>;
    id: string;
    label: string;
    percent?: number | null;
    role: WorkflowProgress["role"];
    stage: WorkflowProgress["stage"];
    workflow: WorkflowProgress["workflow"];
  }) => void;
  /** Receives each target chain's verification plan as its batched call resolves. */
  onChainPlan?: (targetId: string, plan: NonNullable<PatchValidateResult["plan"]>) => void;
  runtime: WorkflowRuntime;
  settings: Partial<ApplySettings>;
  signal: AbortSignal;
  /** The supplied ROM's verdict against the active weave's `rom.checks`, when it did not match. A
   * mismatch makes every validated patch that the engine does not already fail read as a checksum
   * mismatch, so strict validation offers its override. A ROM that could not be hashed (transient)
   * leaves every patch a retryable "unknown". */
  weaveRom?: { message: string; status: "mismatch" | "unavailable" };
  workflowId: string;
};

/** Declared chain metadata for one patch, forwarded verbatim into the plan-mode call. */
type PatchChainDeclaration = {
  /** Declared basis (`auto` defers to the engine's checksum inference). */
  basis?: "auto" | "base" | "previous";
  /** Declared input checks as comma-separable `algo=hex` tokens. */
  inputChecks?: string;
  /** Declared output checks as comma-separable `algo=hex` tokens. */
  outputChecks?: string;
};

type PatchTargetValidationEntry<TSource> = {
  /** This patch's declared chain metadata (weave/user), when any. */
  chain?: PatchChainDeclaration;
  /** Fingerprint of the enabled chain this entry belongs to (ordered ids + declarations +
   * target). Order/enablement/check changes change it, invalidating every member's cached
   * verdict - chain position determines a plan-mode verdict, so per-patch caching alone is
   * not sound. */
  chainFingerprint?: string;
  preflight: InternalPatchChecksumPreflight;
  stage: StagedSource<TSource>;
  target: InputAsset;
};

const isHeaderRemoved = <TSource>(stage: StagedSource<TSource>, settings: Partial<ApplySettings>): boolean =>
  !!settings.compatibility?.removeHeader ||
  (stage.state.headerChoice ?? (stage.state.headerResolution?.decided ? stage.state.headerResolution.mode : "keep")) ===
    "strip";

const getEffectiveN64ByteOrder = <TSource>(stage: StagedSource<TSource>) =>
  stage.state.n64ByteOrderChoice ?? stage.state.n64Resolution?.mode;

const getStageChecksumCache = <TSource>(
  stage: StagedSource<TSource>,
  target: InputAsset,
  headerRemoved: boolean,
  n64ByteOrder: ReturnType<typeof getEffectiveN64ByteOrder>,
) => {
  if (headerRemoved) return stage.state.headerResolution?.headerlessChecksums;
  if (!(n64ByteOrder && n64ByteOrder !== "keep")) return getInputAssetChecksums(target);
  return target.checksumVariants?.find(
    (variant) =>
      (variant.applyCompatibility?.n64ByteOrder || variant.applyCompatibility?.n64_byte_order) === n64ByteOrder,
  )?.checksums;
};

// Write a resolved verdict onto a stage. A cancelled/transient failure is not a "patch does not
// apply" verdict; storing it as terminal "invalid" against the stable validationKey would make the
// short-circuit reuse it forever, so those become a non-terminal "unknown" that is retried.
const applyPatchVerdict = <TSource>(
  stage: StagedSource<TSource>,
  target: InputAsset,
  validationKey: string,
  startedAt: number,
  verdict: {
    errorCode?: string;
    message: string;
    status: "valid" | "invalid" | "unknown" | "deferred";
    unreadable?: boolean;
  },
) => {
  stage.state.patchValidation = {
    ...(verdict.errorCode ? { errorCode: verdict.errorCode } : {}),
    message: verdict.message,
    status: verdict.status,
    targetInputId: target.id,
    validationKey,
    ...(verdict.unreadable ? { unreadable: true } : {}),
  };
  stage.state.checksumTimeMs = Date.now() - startedAt;
};

// A prepared, runnable validation entry: the stage/target plus its resolved sources and the shared
// per-input options. `null` means the entry resolved to a terminal state (short-circuited cache hit,
// or an "unavailable" verdict) and needs no worker call.
type PreparedValidation<TSource> = {
  /** Terminal verdict already cached for this exact chain state: the entry still rides in its
   * group's patch list (plan verdicts are position-dependent) but a group of only cached entries
   * skips the worker call entirely. */
  cached: boolean;
  entry: PatchTargetValidationEntry<TSource>;
  headerRemoved: boolean;
  inputSource: unknown;
  n64ByteOrder?: "keep" | "big-endian" | "little-endian" | "byte-swapped";
  patchFile: NonNullable<StagedSource<TSource>["preparedPatchFile"]>;
  patchSource: unknown;
  startedAt: number;
  validationKey: string;
};

const isCachedValidation = (
  validation: PatchTargetValidationEntry<unknown>["stage"]["state"]["patchValidation"],
  key: string,
) => validation?.validationKey === key && ["valid", "invalid", "deferred"].includes(validation.status);

const markValidationUnavailable = <TSource>(
  entry: PatchTargetValidationEntry<TSource>,
  validationKey: string,
  startedAt: number,
  reason: "missing-source" | "unavailable",
) => {
  const { stage, target, preflight } = entry;
  const failedPreflight = preflight.status === "invalid";
  if (reason === "missing-source" && !failedPreflight) {
    stage.state.patchValidation = undefined;
    stage.state.checksumTimeMs = Date.now() - startedAt;
    return;
  }
  stage.state.patchValidation = {
    message: failedPreflight ? "Patch source requirements failed" : "Patch validation is unavailable for this source",
    status: failedPreflight ? "invalid" : "unknown",
    targetInputId: target.id,
    validationKey,
  };
  stage.state.checksumTimeMs = Date.now() - startedAt;
};

const prepareValidation = <TSource>(
  entry: PatchTargetValidationEntry<TSource>,
  adapters: PatchTargetValidationAdapters,
): PreparedValidation<TSource> | null => {
  const { stage, target, preflight } = entry;
  const validationKey = composeApplyPatchValidationKey(
    createApplyPatchValidationKey(stage, target, preflight),
    entry.chainFingerprint,
  );
  const existingValidation = stage.state.patchValidation;
  const cached = isCachedValidation(existingValidation, validationKey);
  const startedAt = Date.now();
  const validatePatch = adapters.runtime.patch.validatePatch;
  const patchFile = stage.preparedPatchFile;
  if (!(validatePatch && patchFile && stage.parsedPatch)) {
    markValidationUnavailable(
      entry,
      validationKey,
      startedAt,
      preflight.status === "invalid" ? "unavailable" : "missing-source",
    );
    return null;
  }
  const patchSource = getPatchFileExternalSource(patchFile, patchFile.fileName || stage.state.fileName || "patch.bin");
  const inputSource = getPatchFileExternalSource(target.file, target.fileName || "input.bin");
  if (!(patchSource && inputSource)) {
    markValidationUnavailable(entry, validationKey, startedAt, "unavailable");
    return null;
  }
  if (!cached) {
    stage.state.patchValidation = {
      message: "Validating patch against selected target",
      status: "pending",
      targetInputId: target.id,
      validationKey,
    };
  }
  return {
    cached,
    entry,
    headerRemoved: isHeaderRemoved(stage, adapters.settings),
    inputSource,
    n64ByteOrder: getEffectiveN64ByteOrder(stage),
    patchFile,
    patchSource,
    startedAt,
    validationKey,
  };
};

// Group validations with the same input and options so one plan-mode call can reuse their mount.
const groupKeyFor = <TSource>(prepared: PreparedValidation<TSource>, settings: Partial<ApplySettings>): string =>
  JSON.stringify({
    headerRemoved: prepared.headerRemoved,
    n64ByteOrder: prepared.n64ByteOrder,
    sourcePath: (prepared.entry.target.file as { filePath?: string } | undefined)?.filePath,
    targetId: prepared.entry.target.id,
    threads: settings.workers?.threads ?? null,
  });

type PlanValidationVerdict = NonNullable<PatchValidateResult["plan"]>["per_patch"][number];

const toChainMatch = (
  matched: PlanValidationVerdict["matched"],
): NonNullable<StagedSource<unknown>["state"]["chainVerdict"]>["matched"] => {
  if (matched.kind === "patch_output") return { index: matched.index, kind: "patch_output" };
  if (matched.kind === "base") return { kind: "base", variant: matched.variant };
  return { kind: "none" };
};

const applyPlanValidationResult = <TSource>(
  prepared: PreparedValidation<TSource>,
  planVerdict: PlanValidationVerdict,
  startedAt: number,
  validationKey: string,
) => {
  const status =
    planVerdict.input_verdict === "passed"
      ? "valid"
      : planVerdict.input_verdict === "failed"
        ? "invalid"
        : planVerdict.input_verdict === "chain_deferred"
          ? "deferred"
          : "unknown";
  applyPatchVerdict(prepared.entry.stage, prepared.entry.target, validationKey, startedAt, {
    errorCode: planVerdict.error_code,
    message:
      planVerdict.message ||
      (status === "valid"
        ? "Patch validation passed"
        : status === "invalid"
          ? "Patch cannot be applied to this ROM"
          : "Input state is only provable while applying"),
    status,
    // An unsupported patch (e.g. an interactive BSP menu) fails on every ROM: block Apply, no override.
    unreadable: planVerdict.unreadable === true || (status === "invalid" && planVerdict.unsupported === true),
  });
  prepared.entry.stage.state.chainVerdict = {
    ...(planVerdict.execution ? { direction: planVerdict.execution.direction } : {}),
    basis: planVerdict.basis,
    basisSource: planVerdict.basis_source,
    matched: toChainMatch(planVerdict.matched),
    ...(planVerdict.expected_predecessor === undefined
      ? {}
      : { expectedPredecessor: planVerdict.expected_predecessor }),
  };
};

const applyPerPatchValidationResult = <TSource>(
  prepared: PreparedValidation<TSource>,
  verdict: PatchValidatePerPatchVerdict,
  startedAt: number,
  validationKey: string,
) => {
  applyPatchVerdict(prepared.entry.stage, prepared.entry.target, validationKey, startedAt, {
    errorCode: verdict.errorCode,
    message:
      verdict.message ||
      (verdict.status === "passed" ? "Patch validation passed" : "Patch cannot be applied to this ROM"),
    status: verdict.status === "passed" ? "valid" : "invalid",
    unreadable: verdict.unreadable,
  });
};

const applyFallbackValidationResult = <TSource>(
  prepared: PreparedValidation<TSource>,
  result: PatchValidateResult,
  startedAt: number,
  validationKey: string,
) => {
  // A resolved call means the batch passed unless the aggregate is explicitly mixed.
  applyPatchVerdict(prepared.entry.stage, prepared.entry.target, validationKey, startedAt, {
    message: result.message || "Patch validation passed",
    status: result.status === "mixed" ? "unknown" : "valid",
  });
};

const applyPreparedValidationResult = <TSource>(
  prepared: PreparedValidation<TSource>[],
  result: PatchValidateResult,
  adapters: PatchTargetValidationAdapters,
) => {
  const first = prepared[0];
  if (result.plan && first) adapters.onChainPlan?.(first.entry.target.id, result.plan);
  const planVerdicts = new Map<number, NonNullable<PatchValidateResult["plan"]>["per_patch"][number]>();
  for (const verdict of result.plan?.per_patch || []) planVerdicts.set(verdict.index, verdict);
  const perPatch = new Map<number, PatchValidatePerPatchVerdict>();
  for (const verdict of result.perPatch || []) perPatch.set(verdict.index, verdict);
  for (const [index, preparedEntry] of prepared.entries()) {
    const { startedAt, validationKey } = preparedEntry;
    const planVerdict = planVerdicts.get(index);
    if (planVerdict) {
      applyPlanValidationResult(preparedEntry, planVerdict, startedAt, validationKey);
      continue;
    }
    const verdict = perPatch.get(index);
    if (verdict) {
      applyPerPatchValidationResult(preparedEntry, verdict, startedAt, validationKey);
      continue;
    }
    applyFallbackValidationResult(preparedEntry, result, startedAt, validationKey);
  }
};

const applyFailedValidation = <TSource>(
  prepared: PreparedValidation<TSource>[],
  error: unknown,
  adapters: PatchTargetValidationAdapters,
) => {
  const normalized = toRomWeaverError(error);
  // A cancelled run or transient worker failure marks the WHOLE batch retryable "unknown"; a real
  // non-transient failure (e.g. the shared input mismatches its requirements) fails every grouped
  // patch as "invalid" - they all target the same input.
  const transient = adapters.signal.aborted || TRANSIENT_VALIDATION_ERROR_CODES.has(normalized.code);
  for (const { entry, startedAt, validationKey } of prepared) {
    applyPatchVerdict(entry.stage, entry.target, validationKey, startedAt, {
      errorCode: getEngineError(error)?.code,
      message: normalized.message,
      status: transient ? "unknown" : "invalid",
    });
  }
};

const validatePreparedGroup = async <TSource>(
  prepared: PreparedValidation<TSource>[],
  adapters: PatchTargetValidationAdapters,
): Promise<void> => {
  const first = prepared[0];
  if (!first) return;
  if (adapters.weaveRom?.status === "unavailable") {
    for (const { entry, startedAt, validationKey } of prepared) {
      applyPatchVerdict(entry.stage, entry.target, validationKey, startedAt, {
        message: adapters.weaveRom.message,
        status: "unknown",
      });
    }
    return;
  }
  // Every member's verdict is cached for this exact chain state: nothing to run. When any member
  // needs work the WHOLE chain rides in one plan-mode call - verdicts depend on chain position.
  if (prepared.every((preparedEntry) => preparedEntry.cached)) return;
  const validatePatch = adapters.runtime.patch.validatePatch;
  if (!validatePatch) return;

  const progressTargets = prepared.map(({ entry }) => ({
    details: {
      fileName: entry.stage.state.fileName,
      order: entry.stage.state.order,
      sourceId: entry.stage.state.id,
      targetInputId: entry.target.id,
      targetInputName: entry.target.fileName,
    },
    id: `${adapters.workflowId}:${entry.stage.state.id}:patch-validate`,
  }));
  // Preflight usually reports no incremental percent, so start indeterminate and only switch to a
  // determinate bar once real forward progress (> 0%) arrives. One shared worker call feeds every
  // patch in the group, so its progress is broadcast to each stage's row.
  const emitToAll = (label: string, percent: number | null) => {
    for (const progressTarget of progressTargets) {
      adapters.emitProgress({
        details: progressTarget.details,
        id: progressTarget.id,
        label,
        percent,
        role: "patch",
        stage: "verify",
        workflow: "apply",
      });
    }
  };
  emitToAll("Validating patch against selected target", null);

  try {
    const result = await validatePatch({
      input: first.inputSource as never,
      logLevel: adapters.settings.logging?.level,
      onLog: adapters.settings.logging?.sink,
      onProgress: (progress) =>
        emitToAll(
          String(progress.label || progress.message || "Validating patch..."),
          typeof progress.percent === "number" && Number.isFinite(progress.percent) && progress.percent > 0
            ? progress.percent
            : null,
        ),
      options: {
        // The effective header decision (drawer choice, else checksum-proven auto) must reach the
        // preflight too: a headerless-targeting patch validates against the stripped bytes - strip in
        // the engine and cache the headerless checksums, not the raw file's. All grouped patches
        // share the same target + header decision, so one cache/mode applies to the whole batch.
        checksumCache: getStageChecksumCache(
          first.entry.stage,
          first.entry.target,
          first.headerRemoved,
          first.n64ByteOrder,
        ),
        defaultPatchBasis: adapters.defaultPatchBasis ?? "auto",
        n64ByteOrder: first.n64ByteOrder,
        ...(prepared.some(({ entry }) => entry.chain?.basis && entry.chain.basis !== "auto")
          ? { patchBasis: prepared.map(({ entry }) => entry.chain?.basis ?? "auto") }
          : {}),
        ...(prepared.some(({ entry }) => entry.chain?.inputChecks)
          ? { patchInputChecks: prepared.map(({ entry }) => entry.chain?.inputChecks ?? "") }
          : {}),
        ...(prepared.some(({ entry }) => entry.chain?.outputChecks)
          ? { patchOutputChecks: prepared.map(({ entry }) => entry.chain?.outputChecks ?? "") }
          : {}),
        plan: true,
        removeHeader: first.headerRemoved,
        threads: adapters.settings.workers?.threads,
      },
      patches: prepared.map(({ entry, patchFile, patchSource }) => ({
        patchFile: patchSource as never,
        patchFileName: patchFile.fileName || entry.stage.state.fileName || "patch.bin",
        patchFormat: entry.stage.state.requirements?.format,
        requirements: entry.stage.state.requirements,
      })),
      signal: adapters.signal,
    });
    applyPreparedValidationResult(prepared, result, adapters);
    applyWeaveRomMismatch(prepared, adapters);
  } catch (error) {
    applyFailedValidation(prepared, error, adapters);
  }
};

// A weave ROM mismatch still lets the engine judge each patch, so a patch the engine fails keeps
// its own verdict and message; every other patch becomes the weave's checksum mismatch.
const applyWeaveRomMismatch = <TSource>(
  prepared: PreparedValidation<TSource>[],
  adapters: PatchTargetValidationAdapters,
) => {
  if (adapters.weaveRom?.status !== "mismatch") return;
  for (const { entry, startedAt, validationKey } of prepared) {
    if (entry.stage.state.patchValidation?.status === "invalid") continue;
    applyPatchVerdict(entry.stage, entry.target, validationKey, startedAt, {
      message: adapters.weaveRom.message,
      status: "invalid",
    });
  }
};

// Validate each group in one plan-mode call while independent groups run concurrently.
// The plan reports each patch separately and defers checks that need a preceding patch output.
const validateApplyPatchTargets = async <TSource>(
  entries: PatchTargetValidationEntry<TSource>[],
  adapters: PatchTargetValidationAdapters,
): Promise<void> => {
  const groups = new Map<string, PreparedValidation<TSource>[]>();
  for (const entry of entries) {
    const prepared = prepareValidation(entry, adapters);
    if (!prepared) continue;
    const key = groupKeyFor(prepared, adapters.settings);
    const bucket = groups.get(key);
    if (bucket) bucket.push(prepared);
    else groups.set(key, [prepared]);
  }
  await Promise.all(Array.from(groups.values()).map((group) => validatePreparedGroup(group, adapters)));
};

const validateApplyPatchTarget = async <TSource>(
  stage: StagedSource<TSource>,
  target: InputAsset,
  preflight: InternalPatchChecksumPreflight,
  adapters: PatchTargetValidationAdapters,
): Promise<void> => validateApplyPatchTargets([{ preflight, stage, target }], adapters);

export type { PatchTargetValidationAdapters };
export { isTransientValidationError, validateApplyPatchTarget, validateApplyPatchTargets };
