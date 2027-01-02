import type { ParsedBundleCreateResult } from "../../types/bundle.ts";
import type { WeaveApplySession } from "../../lib/weave/weave-session-model.ts";
import type { BundleApplySession } from "../../lib/bundle/bundle-session-model.ts";
import type { SharedInputPreparationCache } from "../../lib/workflow/shared-input-preparation.ts";
import type { ParsedWeaveCreateResult, ParsedWeavePatchInput } from "../../types/weave.ts";
import type { ApplySettings } from "../../types/settings.ts";
import type { RomLookupResultRequest } from "./use-rom-lookup.ts";
import type { ApplyWorkflowResult, ProgressEvent } from "../../types/workflow-runtime-types.ts";
import type { PatcherOutputState, PatchStackItemState, PatchStackState } from "./patcher-presentation.ts";
import type { NoticeState, PatcherSectionNoticeKey, PatcherUiState, StoreController } from "./patcher-ui-state.ts";

type ApplyPatchFormSettings = ApplySettings;
type ApplyPatchFormMode = "apply" | "weave" | "bundle" | "create";
type BinarySource = File | FileSystemFileHandle;
/** A link's ROM can arrive long after the page opens. It MUST NOT replace a ROM the visitor added since. */
type LinkedRom = {
  file: File;
  /** The form keeps the visitor's ROM and does not use this one. */
  onLeftOut: () => void;
};
type PageFileDrop = {
  onConsumed?: () => void;
  files: File[];
  id: number;
  /** The ROM among `files` that a link brought. */
  linkedRom?: LinkedRom;
  /** The container the drop asks Compress to select once its files can make one. */
  requestedFormat?: string;
  /** The drop holds a weave to apply and open in the Emulator. */
  playWeave?: boolean;
  /** The Convert page's converter the visitor asked for, which wins over the one they last picked. */
  convertMode?: "files" | "saves";
};
type StartupState = {
  status: "loading" | "ready" | "error";
  message: string;
};

type PatcherUiController = StoreController<PatcherUiState> & {
  clearRomInput?: () => void;
  /** Retire a finished run's pending download as soon as new files are accepted for routing. */
  discardCompletedOutput?: () => void;
  hasRomInput?: () => boolean;
  provideRomInputFile?: (file: BinarySource | null) => void;
  provideRomInputFiles?: (files: FileList | BinarySource[] | null) => void;
  removeRomInput?: (id: string) => void;
  /** Take back the ROM just added, bringing back the one it replaced. */
  undoRomInput?: () => void;
  toggleRomInputChecksums?: (id: string, open?: boolean) => void;
  providePatchInputFiles?: (fileList: FileList | BinarySource[] | null) => void;
  setChecksumOverride?: (checked: boolean) => void;
  dismissNotice?: (key: PatcherSectionNoticeKey) => void;
};

type StackPatchItem = PatchStackItemState;

type PatcherStackController = StoreController<PatchStackState> & {
  reorder: (from: number, to: number) => void;
  removeItem: (index: number) => void;
  /** Swap one staged patch for a new file in place, keeping its slot metadata. */
  replaceItem: (index: number, source: BinarySource) => void;
  /** Take back the patch just added at this slot, bringing back the one it replaced. */
  undoItem: (index: number) => void;
  setPatchTarget?: (index: number, targetInputId: string) => void;
  setPatchOption?: (
    index: number,
    option: {
      id?: string;
      input?: ParsedWeavePatchInput;
      target?: ParsedWeavePatchInput;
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
  ) => void | Promise<void>;
};

type PatcherOutputController = StoreController<PatcherOutputState> & {
  /** Names the form's boot checks; see takeBootCheckAudioContext. */
  bootCheckOwner?: string;
  cancelPrimaryAction?: () => void;
  setDisplayFileName: (value: string) => void;
  setUseIdentifiedName: (on: boolean) => void;
  setOutputCompression: (value: string) => void;
  /** ROM copier-header handling on the patched output (auto|keep|strip). */
  setOutputHeader?: (value: "auto" | "keep" | "strip") => void;
  setOutputSplitBin?: (split: boolean) => void;
  /** Apply a per-job compression override (settings key → value) from the output Options panel. */
  setOutputCompressOption?: (key: string, value: string, updates?: Record<string, string>) => void;
  runPrimaryAction: () => void;
};

type NoticeController = StoreController<NoticeState> & {
  dismiss?: () => void;
};

type ApplyPatchFormProps = {
  assetBaseUrl?: string;
  mode?: ApplyPatchFormMode;
  cheatsPage?: boolean;
  /** Shares prepared inputs with another form that stages the same source objects. */
  preparationCache?: SharedInputPreparationCache;
  inputs?: BinarySource[];
  patches?: BinarySource[];
  settings?: ApplyPatchFormSettings;
  defaultInputs?: BinarySource[];
  defaultPatches?: BinarySource[];
  defaultSettings?: ApplyPatchFormSettings;
  pageDrop?: PageFileDrop | null;
  romLookupRequest?: RomLookupResultRequest;
  /**
   * `searchable`: the form can use a game picked elsewhere, with no ROM staged or declared.
   * `replaceable`: removing the staged ROM would make it so.
   */
  onRomSearchableChange?: (searchable: boolean, replaceable: boolean) => void;
  disabled?: boolean;
  threads?: number | string;
  containerInputsEnabled?: boolean;
  compressionOptions?: string[];
  startup?: StartupState;
  /** A `?weave=` boot session: seeds enablement/output defaults once its files land. */
  weaveSession?: WeaveApplySession | null;
  bundleSession?: BundleApplySession | null;
  onInputsChange?: (inputs: BinarySource[]) => void;
  onPatchesChange?: (patches: BinarySource[]) => void;
  onSelectView?: (view: "test") => void;
  /** False while another page is shown, which drops a requested weave play. */
  onScreen?: boolean;
  /** A weave to play would land on another weave. The shell then starts Apply over and delivers it again. */
  onReplaceWeaveToPlay?: (files: File[]) => void;
  /** The nav's own tab-switch handler, threaded down for the result's related-links strip. */
  onSelectTab?: (id: string) => void;
  onSettingsChange?: (settings: ApplyPatchFormSettings) => void;
  /** Fires when the output-card weave dropdown changes, to persist the "Weave" setting ("" hides it). */
  onWeavePackageChange?: (value: string) => void;
  /** Fires when "always patch anyway" is confirmed, to turn off the saved checksum-match setting. */
  onAlwaysPatchAnyway?: () => void;
  onBundlePackageChange?: (value: string) => void;
  onProgress?: (event: ProgressEvent) => void;
  onApplyComplete?: (result: ApplyWorkflowResult) => void;
  /** Fires after an "Export weave…" run with the parsed create result (before the download). */
  onWeaveExportComplete?: (result: ParsedWeaveCreateResult) => void;
  onBundleExportComplete?: (result: ParsedBundleCreateResult) => void;
  onError?: (error: Error) => void;
};

export type {
  ApplyPatchFormProps,
  ApplyPatchFormSettings,
  BinarySource,
  NoticeController,
  LinkedRom,
  PageFileDrop,
  PatcherOutputController,
  PatcherStackController,
  PatcherUiController,
  StackPatchItem,
  StartupState,
};
