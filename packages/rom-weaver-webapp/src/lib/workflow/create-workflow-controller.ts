import type { ChecksumVariant, RomTypeTag } from "../../types/checksum.ts";
import type { CreateWorkflowParentCompression, CreateWorkflowSourceState } from "../../types/create-workflow.ts";
import type { ParsedIdentifyResolution } from "../../types/identify.ts";
import type { CreateResult } from "../../types/public.ts";
import type { SelectionCandidate } from "../../types/selection.ts";
import type { CreateSettings, PatchFormat } from "../../types/settings.ts";
import type { WorkflowOptions, WorkflowWarning } from "../../types/workflow-controller.ts";
import type { WorkflowRuntime } from "../../types/workflow-runtime-adapter.ts";
import type { CreatePatchInput, CreateWorkflowOptions, ProgressEvent } from "../../types/workflow-runtime-types.ts";
import { ROM_WEAVER_CREATE_PATCH_FORMAT_POLICY } from "../../wasm/generated/rom-weaver-format-metadata.ts";
import { CREATE_ARCHIVE_COMPRESSION_FORMATS } from "../compression/container-format-registry.ts";
import { getCreatePatchFormatsForSizes, normalizeCreatePatchFormat } from "../create/patch-format-limits.ts";
import { runCreateWorkflow } from "../create/workflow.ts";
import { reidentifyAssetWhenLoaded } from "./apply-input-checksums.ts";
import { RomWeaverError, withAbortSignal } from "../errors.ts";
import { getPrimaryInputAsset, type InputAsset, isChecksummableInputAsset } from "../input/input-assets.ts";
import { getFileNameWithoutExtension } from "../input/path-utils.ts";
import { sanitizeTypedOutputName } from "../path-utils.ts";
import { wrapPublicOutput } from "../output/index.ts";
import { BaseWorkflowController, type BaseWorkflowSnapshot, type SourceValidator } from "./base-workflow-controller.ts";
import { cloneCandidate, cloneValue, cloneWarning, getPreparationProgressStage, isRecord } from "./controller-utils.ts";
import type { SharedRomSourceSession, SharedRomStagedSource, StagedRomSourceController } from "./staged-rom-source.ts";
import {
  getAssetChecksumState,
  calculateStandardInputChecksumsForFile,
  cloneChecksumVariants,
  cloneIdentification,
  cloneRomType,
  getInputAssetChecksums,
  getPatchFilePrecomputedChecksums,
  getPatchFilePrecomputedChecksumVariants,
  getPatchFilePrecomputedIdentification,
  getPatchFilePrecomputedIdentifyRetry,
  getPatchFilePrecomputedRomType,
  type StandardWorkflowChecksums,
} from "./staged-source-checksums.ts";

type SourceRole = "modified" | "original";
type SourceStatus = CreateWorkflowSourceState["status"];
type ParentCompression = CreateWorkflowParentCompression;
type CreateWorkflowChecksums = StandardWorkflowChecksums;
type InternalSourceState = {
  id: string;
  fileName?: string;
  status: SourceStatus;
  candidates: SelectionCandidate[];
  parentCompressions: ParentCompression[];
  selectedCandidateId?: string;
  size?: number;
  sourceSize?: number;
  chdMode?: string;
  checksums?: CreateWorkflowChecksums;
  checksumTimeMs?: number;
  checksumVariants?: ChecksumVariant[];
  decompressionTimeMs?: number;
  identification?: ParsedIdentifyResolution;
  romType?: RomTypeTag;
  wasDecompressed?: boolean;
  warnings: WorkflowWarning[];
  role: SourceRole;
};

const getCreateProgressStage = (progress: ProgressEvent) => {
  if (progress.stage === "output") return "compress";
  if (progress.stage === "create") return "create";
  return getPreparationProgressStage(progress);
};

const getCreateProgressLabel = (progress: ProgressEvent, stage: string) => {
  if (progress.label) return progress.label;
  if (stage === "compress") return "Compressing output...";
  if (stage === "create") return "Creating patch...";
  return "Preparing input...";
};
type StagedSource<TSource> = SharedRomStagedSource<TSource, InternalSourceState>;
type SourceSession<TSource> = SharedRomSourceSession<TSource, InternalSourceState>;

const SUPPORTED_CREATE_PATCH_TYPES = new Set<PatchFormat | string>(
  ROM_WEAVER_CREATE_PATCH_FORMAT_POLICY.supportedCreateFormats,
);
const CREATE_OUTPUT_FORMATS = new Set(["none", ...CREATE_ARCHIVE_COMPRESSION_FORMATS]);

const cloneSourceState = (state: InternalSourceState | null | undefined) =>
  state
    ? ({
        candidates: state.candidates.map(cloneCandidate),
        chdMode: state.chdMode,
        checksums: state.checksums ? cloneValue(state.checksums) : undefined,
        checksumTimeMs: state.checksumTimeMs,
        checksumVariants: cloneChecksumVariants(state.checksumVariants),
        decompressionTimeMs: state.decompressionTimeMs,
        fileName: state.fileName,
        id: state.id,
        identification: cloneIdentification(state.identification),
        romType: cloneRomType(state.romType),
        parentCompressions: state.parentCompressions.map((entry) => ({ ...entry })),
        selectedCandidateId: state.selectedCandidateId,
        size: state.size,
        sourceSize: state.sourceSize,
        status: state.status,
        warnings: state.warnings.map(cloneWarning),
        wasDecompressed: state.wasDecompressed,
      } satisfies CreateWorkflowSourceState)
    : null;

/** Reactive snapshot of the create workflow's staged state (see {@link BaseWorkflowController.getSnapshot}). */
type CreateWorkflowSnapshot = BaseWorkflowSnapshot & {
  original: CreateWorkflowSourceState | null;
  modified: CreateWorkflowSourceState | null;
  patchType: string;
  outputName: string;
  manualOutputName: boolean;
};

class CreateWorkflowController<TSource, TDestination> extends BaseWorkflowController<
  TSource,
  CreateSettings,
  CreateWorkflowSnapshot
> {
  private readonly sourceStages: StagedRomSourceController<TSource, InternalSourceState>;
  private patchType?: PatchFormat | string;
  private outputName = "";
  private manualOutputName = false;
  private originalSession?: SourceSession<TSource>;
  private modifiedSession?: SourceSession<TSource>;
  /**
   * Cheat codes that stand in for a modified ROM. When set, the engine bakes
   * them into the original and diffs the result, so no modified source is
   * staged and none is required to run.
   */
  private cheatCodes: string[] = [];
  private cheatCodeSystem?: string;
  private cheatCodeKind?: string;

  constructor(
    runtime: WorkflowRuntime,
    options: WorkflowOptions<CreateSettings> = {},
    validateSources?: SourceValidator<TSource>,
  ) {
    super("create", runtime, options, validateSources);
    this.sourceStages = this.createStagedController<InternalSourceState>({
      getExecutionOptions: () => this.createExecutionOptions(),
      getSessionId: (role) => role,
      getSourceId: (role, index) => `${role}-${index + 1}`,
    });
    this.patchType = this.settings.format;
    if (sanitizeTypedOutputName(this.settings.output?.outputName)) {
      this.manualOutputName = true;
      this.outputName = this.settings.output?.outputName ?? "";
    }
    if (!this.manualOutputName) this.outputName = this.buildAutomaticOutputName();
  }

  getOriginal(): CreateWorkflowSourceState | null {
    return cloneSourceState(this.originalSession?.view.state);
  }

  getModified(): CreateWorkflowSourceState | null {
    return cloneSourceState(this.modifiedSession?.view.state);
  }

  async setOriginal(source: TSource | TSource[]): Promise<void> {
    return this.setSource("setOriginal", "original", source);
  }

  async setModified(source: TSource | TSource[]): Promise<void> {
    return this.setSource("setModified", "modified", source);
  }

  /**
   * Replace the modified ROM with cheat codes. An empty list restores the
   * modified-source requirement. Callers MUST clear any staged modified source
   * themselves; a staged source and codes together are rejected by the engine.
   */
  async setCheatCodes(codes: readonly string[], system?: string, kind?: string): Promise<void> {
    return this.mutate("setCheatCodes", async () => {
      this.cheatCodes = codes.map((code) => String(code || "").trim()).filter((code) => !!code);
      this.cheatCodeSystem = system;
      this.cheatCodeKind = kind;
      if (!this.manualOutputName) this.outputName = this.buildAutomaticOutputName();
    });
  }

  private usesCheatCodes(): boolean {
    return this.cheatCodes.length > 0;
  }

  /**
   * Swap the original and modified sources without re-staging them. The sessions
   * already hold the extracted/prepared source, so the swap is a slot exchange -
   * no decompression or checksum work is repeated. Used by the UI's "Swap"
   * action so flipping the patch direction stays instant.
   */
  async swap(): Promise<void> {
    return this.mutate("swap", async () => {
      const original = this.originalSession;
      this.originalSession = this.modifiedSession;
      this.modifiedSession = original;
      if (!this.manualOutputName) this.outputName = this.buildAutomaticOutputName();
    });
  }

  async setPatchType(patchType: PatchFormat | string): Promise<void> {
    return this.mutate("setPatchType", async () => {
      this.patchType = patchType;
      if (!this.manualOutputName) this.outputName = this.buildAutomaticOutputName();
    });
  }

  async setOutputName(name: string): Promise<void> {
    return this.mutate("setOutputName", async () => {
      const normalizedName = sanitizeTypedOutputName(name);
      this.manualOutputName = !!normalizedName;
      this.outputName = this.manualOutputName ? name : this.buildAutomaticOutputName();
    });
  }

  async setSettings(settings: Partial<CreateSettings>): Promise<void> {
    return this.mutate("setSettings", async () => {
      this.settings = cloneValue(settings || {});
      if (this.settings.format) this.patchType = this.settings.format;
      if (sanitizeTypedOutputName(this.settings.output?.outputName)) {
        this.manualOutputName = true;
        this.outputName = this.settings.output?.outputName ?? "";
      } else if (!this.manualOutputName) {
        this.outputName = this.buildAutomaticOutputName();
      }
    });
  }

  async run(): Promise<CreateResult<TDestination>> {
    return this.mutate("run", async () => {
      const [original, modified] = this.getRunSourcesReady();
      const patchType = this.getPatchType();
      if (!SUPPORTED_CREATE_PATCH_TYPES.has(patchType))
        throw new RomWeaverError("UNSUPPORTED_FORMAT", `Unsupported patch type: ${patchType}`);
      // Cheat-code mode has no modified file; the cheat-patched ROM keeps the original's size.
      const supportedCreateFormats = getCreatePatchFormatsForSizes(
        original.state.size,
        modified ? modified.state.size : original.state.size,
      );
      if (!supportedCreateFormats.includes(patchType)) {
        throw new RomWeaverError(
          "UNSUPPORTED_FORMAT",
          `Patch type ${patchType} is not available for these input sizes; supported: ${supportedCreateFormats.join(", ")}`,
        );
      }
      this.getOutputCompression();
      const outputName = this.outputName.trim();
      if (!outputName) throw new RomWeaverError("INVALID_SETTINGS", "Output name is required");
      const creating = runCreateWorkflow(this.createPatchInput(), this.runtime);
      const result = await withAbortSignal(creating, this.abortController.signal).catch((error: unknown) => {
        // A cancel does not wait for the run. If the run still finishes, nobody else holds its file.
        void creating.then((late) => late.output.dispose()).catch(() => undefined);
        throw error;
      });
      const output = wrapPublicOutput<TDestination>(result.output, this.runtime, 0);
      const rawSize = result.sizeSummary?.rawSize ?? result.sizeSummary?.outputSize ?? result.output.size;
      return {
        ...(modified ? { modified: this.toSelectedInputInfo(modified, "modified") } : {}),
        original: this.toSelectedInputInfo(original, "original"),
        output,
        sizeSummary: { ...result.sizeSummary, outputSize: output.size, rawSize },
        type: result.format as PatchFormat,
        ...(result.warnings?.length ? { warnings: result.warnings } : {}),
      };
    });
  }

  /**
   * A cancel that arrives while no operation is active or queued has nothing to stop; storing it
   * would reject the next unrelated operation. Disposal still aborts unconditionally.
   */
  override abort(reason?: unknown): void {
    if (!(this.disposed || this.isBusy())) return;
    super.abort(reason);
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.abort();
    // See settleMutations: releasing while an aborted operation is still going
    // strands whatever it stages next.
    await this.settleMutations();
    await this.releaseSourceSession(this.originalSession);
    await this.releaseSourceSession(this.modifiedSession);
    this.originalSession = undefined;
    this.modifiedSession = undefined;
    this.clearListeners();
  }

  private mutate<TValue>(operation: string, callback: () => Promise<TValue>): Promise<TValue> {
    return this.runQueuedMutation(operation, callback, { rearmAbort: true });
  }

  protected computeSnapshot(): CreateWorkflowSnapshot {
    return {
      busy: this.isBusy(),
      id: this.id,
      manualOutputName: this.manualOutputName,
      modified: this.getModified(),
      original: this.getOriginal(),
      outputName: this.outputName,
      patchType: this.getPatchType(),
      ready: this.computeReady(),
    };
  }

  /**
   * Require a selected original, a resolved output name, and either cheat codes or a selected modified source.
   */
  private computeReady(): boolean {
    const original = this.getSelectedSourceOwner(this.originalSession);
    const modified = this.getSelectedSourceOwner(this.modifiedSession);
    if (!original) return false;
    if (original.state.status !== "ready" || !original.state.selectedCandidateId) return false;
    if (this.usesCheatCodes()) return !!this.outputName.trim();
    if (!modified) return false;
    if (modified.state.status !== "ready" || !modified.state.selectedCandidateId) return false;
    return !!this.outputName.trim();
  }

  private async setSource(operation: string, role: SourceRole, source: TSource | TSource[]): Promise<void> {
    return this.mutate(operation, async () => {
      this.validateSources?.(source);
      const sources = Array.isArray(source) ? [...source] : [source];
      if (!sources.length) throw new RomWeaverError("INVALID_INPUT", `No ${role} source was provided`);
      try {
        await this.releaseRoleSession(role);
        await this.runtime.preload?.preloadCapability?.("compression", () => undefined, {
          threads: this.settings.workers?.threads,
        });
        const session = (await this.sourceStages.stageSession(role, sources)) as SourceSession<TSource>;
        if (role === "original") this.originalSession = session;
        else this.modifiedSession = session;
        await this.sourceStages.maybeResolveBlockingSessionSelection(session);
        await this.finalizeSourceStableState(session);
        if (!this.manualOutputName) this.outputName = this.buildAutomaticOutputName();
      } catch (error) {
        await this.releaseRoleSession(role);
        await this.sourceStages.releaseRuntimeSources(sources);
        throw error;
      }
    });
  }

  private syncSourceSessionView(session: SourceSession<TSource>) {
    this.sourceStages.syncSessionView(session);
  }

  private getSelectedSourceOwner(session: SourceSession<TSource> | undefined): StagedSource<TSource> | undefined {
    return this.sourceStages.getSelectedOwner(session) as StagedSource<TSource> | undefined;
  }

  private async finalizeSourceStableState(session: SourceSession<TSource>) {
    const selected = this.getSelectedSourceOwner(session);
    if (!(selected && session.view.state.status === "ready" && selected.preparedInputAssets?.[0]?.file)) return;
    const checksumStages = session.synthetic ? session.stages : [selected];
    for (let index = 0; index < checksumStages.length; index += 1) {
      const stage = checksumStages[index] as StagedSource<TSource> | undefined;
      if (!(stage && stage.state.status === "ready" && stage.preparedInputAssets?.[0]?.file)) continue;
      const assets = stage.preparedInputAssets || [];
      for (let assetIndex = 0; assetIndex < assets.length; assetIndex += 1) {
        const asset = assets[assetIndex];
        if (!(asset?.file && isChecksummableInputAsset(asset))) continue;
        if (asset.checksums) continue;
        const precomputed = getPatchFilePrecomputedChecksums(asset.file);
        if (precomputed) {
          asset.checksums = precomputed;
          asset.checksumVariants = getPatchFilePrecomputedChecksumVariants(asset.file);
          asset.identification = getPatchFilePrecomputedIdentification(asset.file);
          asset.romType = getPatchFilePrecomputedRomType(asset.file);
          asset.checksumTimeMs = 0;
          const precomputedRetry = getPatchFilePrecomputedIdentifyRetry(asset.file);
          if (precomputedRetry) this.reidentifyWhenLoaded(session, stage, asset, precomputedRetry);
          continue;
        }
        const checksumStartedAt = Date.now();
        const checksumResult = await calculateStandardInputChecksumsForFile({
          emitProgress: (event) => this.emitProgress(event),
          file: asset.file,
          logLevel: this.settings.logging?.level,
          onLog: this.settings.logging?.sink,
          progressId: session.synthetic
            ? `${this.id}:${stage.state.id}:${index}:${assetIndex}`
            : `${this.id}:${stage.state.id}:${assetIndex}`,
          role: stage.state.role,
          runtime: this.runtime,
          signal: this.abortController.signal,
          state: getAssetChecksumState(asset, stage, assetIndex),
          workflow: "create",
        });
        asset.checksums = checksumResult.checksums;
        asset.checksumVariants = checksumResult.variants;
        asset.identification = checksumResult.identification;
        asset.romProbe = checksumResult.romProbe;
        asset.romType = checksumResult.romType;
        asset.checksumTimeMs = Date.now() - checksumStartedAt;
        if (checksumResult.identifyRetry)
          this.reidentifyWhenLoaded(session, stage, asset, checksumResult.identifyRetry);
      }
      const primaryAsset = getPrimaryInputAsset(assets);
      const primaryChecksums = getInputAssetChecksums(primaryAsset);
      if (primaryChecksums) {
        stage.state.checksums = primaryChecksums;
        stage.state.checksumVariants = cloneChecksumVariants(primaryAsset?.checksumVariants);
        stage.state.checksumTimeMs = primaryAsset?.checksumTimeMs;
        stage.state.identification = cloneIdentification(primaryAsset?.identification);
        stage.state.romType = cloneRomType(primaryAsset?.romType);
      }
    }
    if (session.synthetic) this.syncSourceSessionView(session);
  }

  /** Upgrade a timed-out (`unavailable`) identification once the pack loads; dropped if the input changed. */
  private reidentifyWhenLoaded(
    session: SourceSession<TSource>,
    stage: StagedSource<TSource>,
    asset: InputAsset,
    retry: Promise<boolean>,
  ) {
    reidentifyAssetWhenLoaded({
      asset,
      isCurrent: () => !this.disposed && (this.originalSession === session || this.modifiedSession === session),
      onIdentified: () => {
        if (getPrimaryInputAsset(stage.preparedInputAssets || []) === asset) {
          stage.state.identification = cloneIdentification(asset.identification);
        }
        if (session.synthetic) this.syncSourceSessionView(session);
        this.emitChange();
      },
      retry,
    });
  }

  private getPreparedPatchSource(stage: StagedSource<TSource>): unknown | undefined {
    return getPrimaryInputAsset(stage.preparedInputAssets || [])?.file;
  }

  private async releaseRoleSession(role: SourceRole) {
    if (role === "original") {
      await this.releaseSourceSession(this.originalSession);
      this.originalSession = undefined;
      return;
    }
    await this.releaseSourceSession(this.modifiedSession);
    this.modifiedSession = undefined;
  }

  private async releaseSourceSession(session?: SourceSession<TSource>) {
    if (!session) return;
    await this.sourceStages.releaseSession(session);
  }

  private getPatchType() {
    return normalizeCreatePatchFormat(String(this.patchType || this.settings.format || "bps"));
  }

  private getOutputCompression() {
    const compression = this.settings.output?.compression || "none";
    if (!CREATE_OUTPUT_FORMATS.has(String(compression))) {
      throw new RomWeaverError("INVALID_SETTINGS", `Unsupported create output compression: ${compression}`);
    }
    return compression as "7z" | "none" | "zip";
  }

  private buildAutomaticOutputName() {
    const modified = this.usesCheatCodes() ? null : this.getModified();
    const original = this.getOriginal();
    const sourceFileName = modified?.fileName || original?.fileName;
    if (!sourceFileName) return this.outputName;
    const baseName = getFileNameWithoutExtension(sourceFileName) || "patch";
    return `${baseName}.${this.getPatchType()}`;
  }

  private createExecutionOptions(): CreateWorkflowOptions {
    const patchType = this.getPatchType();
    return {
      format: patchType,
      input: cloneValue(this.settings.input || {}),
      logging: cloneValue(this.settings.logging || {}),
      onLog: this.settings.logging?.sink,
      output: {
        ...cloneValue(this.settings.output || {}),
        compression: this.getOutputCompression(),
        outputName:
          (this.manualOutputName ? sanitizeTypedOutputName(this.outputName) : this.outputName) ||
          this.buildAutomaticOutputName(),
      },
      patch: this.settings.patch?.metadata ? { metadata: cloneValue(this.settings.patch.metadata) } : undefined,
      signal: this.abortController.signal,
      workers: cloneValue(this.settings.workers || {}),
    };
  }

  private createPatchInput(): CreatePatchInput {
    const original = this.getSelectedSourceOwner(this.originalSession);
    const modified = this.usesCheatCodes() ? undefined : this.getSelectedSourceOwner(this.modifiedSession);
    if (!original) throw new RomWeaverError("INVALID_INPUT", "Original and modified sources are required");
    if (!(modified || this.usesCheatCodes()))
      throw new RomWeaverError("INVALID_INPUT", "Original and modified sources are required");
    const preparedOriginal = this.getPreparedPatchSource(original);
    const preparedModified = modified ? this.getPreparedPatchSource(modified) : undefined;
    return {
      ...(this.usesCheatCodes()
        ? {
            codes: [...this.cheatCodes],
            ...(this.cheatCodeKind ? { codeKind: this.cheatCodeKind } : {}),
            ...(this.cheatCodeSystem ? { codeSystem: this.cheatCodeSystem } : {}),
          }
        : { modified: ((preparedModified || modified?.source) ?? undefined) as never }),
      options: {
        ...this.createExecutionOptions(),
        onProgress: (progress) => {
          const stage = getCreateProgressStage(progress);
          this.emitProgress({
            details: isRecord(progress.details) ? progress.details : undefined,
            hasProgress: progress.hasProgress,
            id: `${this.id}:worker:${stage}`,
            label: getCreateProgressLabel(progress, stage),
            percent:
              typeof progress.percent === "number" && Number.isFinite(progress.percent) ? progress.percent : null,
            role: progress.stage === "output" ? "output" : "worker",
            stage,
            workflow: "create",
          });
        },
      },
      original: (preparedOriginal || original.source) as never,
      originalCrc32: original.state.checksums?.crc32,
      selectedModifiedEntryName: preparedModified ? undefined : modified?.selectedArchiveEntry,
      selectedOriginalEntryName: preparedOriginal ? undefined : original.selectedArchiveEntry,
    };
  }

  private getRunSourcesReady(): [StagedSource<TSource>, StagedSource<TSource> | undefined] {
    const original = this.getSelectedSourceOwner(this.originalSession);
    const modified = this.usesCheatCodes() ? undefined : this.getSelectedSourceOwner(this.modifiedSession);
    if (!original) throw new RomWeaverError("INVALID_INPUT", "Original and modified sources are required");
    if (original.state.status !== "ready" || !original.state.selectedCandidateId)
      throw new RomWeaverError("AMBIGUOUS_SELECTION", "Original source requires candidate selection");
    if (this.usesCheatCodes()) return [original, undefined];
    if (!modified) throw new RomWeaverError("INVALID_INPUT", "Original and modified sources are required");
    if (modified.state.status !== "ready" || !modified.state.selectedCandidateId)
      throw new RomWeaverError("AMBIGUOUS_SELECTION", "Modified source requires candidate selection");
    return [original, modified];
  }
}

export { CreateWorkflowController };
