import type { ParsedWeavePatchInput } from "../../types/weave.ts";
import type { ChecksumVariant } from "../../types/checksum.ts";
import type { ParsedIdentifyResolution, IdentifyStatus } from "../../types/identify.ts";
import type { CompressionFormat } from "../../types/settings.ts";
import type { ApplyWorkflowResult, ProgressEvent } from "../../types/workflow-runtime-types.ts";
import type { ApplyPatchFormProps, ApplyPatchFormSettings, BinarySource } from "./patcher-form.ts";
import type { createOutputSizeSummary } from "./patcher-presentation.ts";
import type { InputProgress, RomInputRowState } from "./patcher-ui-state.ts";
import type { MutableRefObject } from "react";
import type { PlayRequest } from "./use-apply-download-orchestration.ts";

type ArchivePathEntry = {
  fileName: string;
  kind?: string;
  sourceSize?: number;
  outputSize?: number;
  decompressionTimeMs?: number;
};

type StagedInputInfo = {
  id?: string;
  order?: number;
  groupId?: string;
  kind?: string;
  archiveName?: string;
  parentCompressions?: ArchivePathEntry[];
  patchable?: boolean;
  targetInputId?: string;
  targetInputFileName?: string;
  targetLabel?: string;
  checksums?: Record<string, string>;
  checksumVariants?: ChecksumVariant[];
  checksumVariantPlan?: RomInputRowState["info"]["checksumVariantPlan"];
  identificationStatus?: IdentifyStatus;
  identification?: ParsedIdentifyResolution;
  checksumTiming?: string;
  romProbe?: RomInputRowState["info"]["romProbe"];
  romType?: RomInputRowState["info"]["romType"];
  romInfo?: string;
  /** Rust's probe-manifest verdict (`is_rom`): false marks an archive that holds only patches, so the
   * unified drop can reclassify it from the ROM bucket to the patch bucket. Undefined for inputs that
   * never produce a probe manifest (bare ROMs). */
  isRom?: boolean;
  decompressionTimeMs?: number;
  fileName?: string;
  size?: number;
  sourceSize?: number;
  chdMode?: string;
  chdCodecMode?: "dvd" | null;
  splitBinAvailable?: boolean;
  cueText?: string;
  gdiText?: string;
  cueFileName?: string;
  gdiFileName?: string;
  wasDecompressed?: boolean;
  validationActualValue?: string;
  validationLabel?: string;
  validationMessage?: string;
  validationState?: string;
  validationUnreadable?: boolean;
  /** Stable engine code of a failed verdict (see `ROM_WEAVER_ERROR_CODES`). */
  validationErrorCode?: string;
  dcp?: boolean;
  validationValues?: string[];
  sourceTitles?: string[];
  checksumPreflightMismatch?: boolean;
  /** True when the preflight has a source CRC32 to compare (vs. only a dry-run apply). */
  checksumCompared?: boolean;
  /** The parsed patch declares no checksum. */
  noChecksum?: boolean;
  /** This patch's slice of the chain verification plan (drives the chain chip). */
  chainVerdict?: {
    direction?: "forward" | "reverse";
    basis: "base" | "previous";
    basisSource: "declared" | "inferred_base" | "inferred_chain" | "default";
    matched: { kind: "base"; variant: string } | { kind: "patch_output"; index: number } | { kind: "none" };
    expectedPredecessor?: number;
  };
  /** User input-basis pin (`undefined` = Auto). */
  basisChoice?: "base" | "previous";
  sourceChecksumState?: string;
  format?: string;
  validateInputChecksum?: string;
  validateOutputChecksum?: string;
  /** User header pin from the Properties drawer (`undefined` = Auto). */
  headerChoice?: "keep" | "strip";
  /** Detected copier-header size in bytes, for labeling the header option. */
  headerStrippedBytes?: number;
  /** What Auto resolves to when it decided (checksum-proven), for the Auto label. */
  headerAutoMode?: "keep" | "strip";
  /** Whether the checksum preflight proved the Auto mode (vs the ambiguous keep default). */
  headerAutoDecided?: boolean;
  /** Show the header choice: the target ROM has a strippable header. */
  showHeaderOption?: boolean;
  /** User N64 byte-order pin (`undefined` = Auto). */
  n64ByteOrderChoice?: "keep" | "big-endian" | "little-endian" | "byte-swapped";
  n64AutoMode?: "keep" | "big-endian" | "little-endian" | "byte-swapped";
  n64AutoDecided?: boolean;
  n64SourceOrder?: "big-endian" | "little-endian" | "byte-swapped";
  showN64ByteOrderOption?: boolean;
};

type ApplyWorkflowStageSnapshot = {
  defaultPatchBasis?: "auto" | "base" | "previous";
  inputs: BinarySource[];
  patches: BinarySource[];
  options: ApplyPatchFormSettings & {
    output: NonNullable<ApplyPatchFormSettings["output"]> & {
      compression: "auto" | CompressionFormat;
    };
    threads?: number | string;
    containerInputsEnabled?: boolean;
  };
};

type ApplyExecutionTimingTracker = {
  applyStartedAt: number | null;
  compressionStartedAt: number | null;
};

type LocalPatcherSessionState = {
  busy: boolean;
  completedApplyTimeMs: number | null;
  completedCompressionTimeMs: number | null;
  completedSizeSummary: ReturnType<typeof createOutputSizeSummary>;
  completedWarnings: string[];
  failureMessage: string;
  inputStaging: boolean;
  outputErrorMessage: string;
  outputName: string;
  outputNameEdited: boolean;
  patchInfoByKey: Record<string, StagedInputInfo>;
  patchProgress: InputProgress | null;
  patchProgressByKey: Record<string, InputProgress>;
  patchStaging: boolean;
  pendingDownloadFileName: string | null;
  /** The pending output has been saved at least once (automatically or by a tap). */
  pendingDownloadSaved: boolean;
  progress: InputProgress | null;
  romInputs: RomInputRowState[];
};

type LocalPatcherSessionStatePatch =
  | Partial<LocalPatcherSessionState>
  | ((state: LocalPatcherSessionState) => Partial<LocalPatcherSessionState>);

type LocalApplyPatchFormSessionOptions = Pick<
  ApplyPatchFormProps,
  | "inputs"
  | "patches"
  | "settings"
  | "defaultInputs"
  | "defaultPatches"
  | "defaultSettings"
  | "disabled"
  | "threads"
  | "containerInputsEnabled"
  | "compressionOptions"
  | "onInputsChange"
  | "onPatchesChange"
  | "onSettingsChange"
  | "onSelectView"
  | "onProgress"
  | "onApplyComplete"
  | "onError"
> & {
  defaultPatchBasis?: "auto" | "base" | "previous";
  applyPatches: (input: {
    inputs: BinarySource[];
    patches: BinarySource[];
    /** Index-aligned per-patch run options (header/PPF-undo/checks) replayed onto re-staged runs. */
    patchOptions?: Array<{
      id?: string;
      input?: ParsedWeavePatchInput;
      inputChecks?: string;
      outputChecks?: string;
      basis?: "base" | "previous";
      header?: "keep" | "strip";
      n64ByteOrder?: "keep" | "big-endian" | "little-endian" | "byte-swapped";
      ppfUndo?: boolean;
      validateInputChecksum?: string;
      validateOutputChecksum?: string;
    }>;
    defaultPatchBasis?: "auto" | "base" | "previous";
    options: ApplyPatchFormSettings & {
      output: NonNullable<ApplyPatchFormSettings["output"]> & {
        compression: "auto" | CompressionFormat;
      };
      signal?: AbortSignal;
      threads?: number | string;
      containerInputsEnabled?: boolean;
      onProgress: (event: ProgressEvent) => void;
    };
  }) => Promise<ApplyWorkflowResult>;
  downloadOutput: (result: ApplyWorkflowResult, fileName?: string, options?: { interactive?: boolean }) => unknown;
  applyReady?: boolean;
  applyDisabled?: boolean;
  /** Set while a weave waits to be played; see `useWeavePlay`. */
  playRequestRef?: MutableRefObject<PlayRequest | null>;
  applyValidationError?: string;
  resolvedOutputCompression?: CompressionFormat;
  resolvedOutputName?: string;
  resolvedOutputNameKey?: string;
  cheatNames?: readonly string[];
  disabledPatchIds?: ReadonlySet<string>;
  /** Slot ids index-aligned with the patch list; `disabledPatchIds` is keyed by these. */
  getPatchSlotIds?: () => readonly string[];
  stageInput?: (
    input: ApplyWorkflowStageSnapshot,
    handlers: {
      onChecksum: (info: StagedInputInfo) => void;
      onImplicitPatches?: (patches: BinarySource[], infos?: Array<StagedInputInfo | null | undefined>) => void;
      onPrepared?: (infos: StagedInputInfo[]) => void;
      onProgress: (event: ProgressEvent) => void;
      onState: (info: StagedInputInfo) => void;
    },
  ) => Promise<StagedInputInfo[]>;
  stagePatches?: (
    input: ApplyWorkflowStageSnapshot,
    handlers: {
      onImplicitPatches?: (patches: BinarySource[], infos: Array<StagedInputInfo | null | undefined>) => void;
      /** Fires the moment a patch finishes its eager parse (before the ROM finishes staging) so the
       * card can show the parsed info immediately instead of holding its "Reading…" state. */
      onPatchStaged?: (info: StagedInputInfo | null | undefined, order: number) => void;
      onProgress: (event: ProgressEvent) => void;
    },
  ) => Promise<Array<StagedInputInfo | null | undefined>>;
  /** Run the deferred deep dry-run patch validation (it runs silently after the patch cards already
   * show their info + cheap preflight verdict) and resolve with the refreshed patch infos carrying
   * the validation result. */
  validatePatches?: (
    input: ApplyWorkflowStageSnapshot,
    onVerifying?: (infos: Array<StagedInputInfo | null | undefined>) => void,
  ) => Promise<Array<StagedInputInfo | null | undefined>>;
  setPatchTarget?: (
    input: ApplyWorkflowStageSnapshot,
    patchIndex: number,
    targetInputId: string,
  ) => Promise<Array<StagedInputInfo | null | undefined>>;
  setPatchOption?: (
    input: ApplyWorkflowStageSnapshot,
    patchIndex: number,
    option: {
      id?: string;
      input?: ParsedWeavePatchInput;
      inputChecks?: string;
      outputChecks?: string;
      basis?: "base" | "previous";
      validateInputChecksum?: string;
      validateOutputChecksum?: string;
      header?: "keep" | "strip";
      n64ByteOrder?: "keep" | "big-endian" | "little-endian" | "byte-swapped";
      /** A user edit: rerun the deep validation so the card verdict reflects the change. */
      revalidate?: boolean;
    },
  ) => Promise<Array<StagedInputInfo | null | undefined>>;
};

export type {
  ApplyExecutionTimingTracker,
  ApplyWorkflowStageSnapshot,
  ArchivePathEntry,
  LocalApplyPatchFormSessionOptions,
  LocalPatcherSessionState,
  LocalPatcherSessionStatePatch,
  StagedInputInfo,
};
