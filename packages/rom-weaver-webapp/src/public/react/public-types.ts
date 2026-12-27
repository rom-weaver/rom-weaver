import type { ReactNode } from "react";
import type {
  ApplySettings,
  BrowserApplyResult,
  BrowserCreateResult,
  BrowserTrimResult,
  CandidateSelectionRequest,
  CreateSettings,
} from "../../platform/browser/browser-api.ts";
import type { ProgressEvent } from "../../types/workflow-runtime-types.ts";
import type { PostApplyActionBehavior } from "../../types/settings.ts";
import type {
  BinarySource,
  ApplyPatchFormProps as BaseApplyPatchFormProps,
  LinkedRom,
  PageFileDrop,
  StartupState,
} from "./patcher-form.ts";

type RomWeaverReactSettings = ApplySettings &
  CreateSettings & {
    detailedViewEnabled?: boolean;
    offlineCopyEnabled?: boolean;
    postApplyDownloadBehavior?: PostApplyActionBehavior;
    postApplyTestBehavior?: PostApplyActionBehavior;
    /** Show the support prompt after a successful run. */
    supportPromptEnabled?: boolean;
    /** Boot the Apply result in a hidden emulator and report whether it draws a picture. */
    verifyBootAfterApply?: boolean;
  };
type ApplyWorkflowSettings = ApplySettings;
type CreateWorkflowSettings = CreateSettings;
type CandidateSelectionPrompt = CandidateSelectionRequest;
/** `id` is the primary pick; `ids` carries the full ordered set for a multi-select prompt. `keepSource`
 * means the host asked for the source itself, so `id` and `ids` are empty. */
type CandidateSelectionChoice = { id: string; ids?: string[]; keepSource?: boolean };
type ApplyPatchFormSettings = ApplySettings;

type ApplyPatchFormProps = Omit<BaseApplyPatchFormProps, "onApplyComplete"> & {
  active?: boolean;
  createCheatSampleRequestId?: number;
  createSettings?: CreateSettings;
  createModeControls?: ReactNode;
  patchType?: string;
  defaultPatchType?: string;
  onPatchTypeChange?: (patchType: string) => void;
  /** `asModified` marks one ROM the user chose as the Modified ROM; it replaces a filled Modified slot. */
  onCreateRomDrop?: (files: File[], asModified?: boolean) => void;
  onCreateComplete?: (result: BrowserCreateResult) => void;
  onBusyChange?: (busy: boolean) => void;
  onApplyComplete?: (result: BrowserApplyResult) => void;
};

type RomWeaverSettingsProviderProps = {
  assetBaseUrl?: string;
  children: ReactNode;
  settings?: Partial<RomWeaverReactSettings>;
};

type CreatePatchFormSettings = CreateSettings;

type CreatePatchFormProps = {
  entry?: "cheats" | "rom";
  assetBaseUrl?: string;
  original?: BinarySource | null;
  modified?: BinarySource | null;
  defaultOriginal?: BinarySource | null;
  defaultModified?: BinarySource | null;
  settings?: CreatePatchFormSettings;
  defaultSettings?: CreatePatchFormSettings;
  pageDrop?: PageFileDrop | null;
  patchType?: string;
  defaultPatchType?: string;
  disabled?: boolean;
  threads?: number | string;
  onOriginalChange?: (file: BinarySource | null) => void;
  onModifiedChange?: (file: BinarySource | null) => void;
  /** The nav's own tab-switch handler, threaded down for the result's related-links strip. */
  onSelectTab?: (id: string) => void;
  onSettingsChange?: (settings: CreatePatchFormSettings) => void;
  onPatchTypeChange?: (patchType: string) => void;
  onProgress?: (event: ProgressEvent) => void;
  onCreateComplete?: (result: BrowserCreateResult) => void;
  /** Opens Apply with the original ROM and the finished patch. Left out while Apply holds other files. */
  onTryPatch?: (files: File[]) => void;
  onError?: (error: Error) => void;
};

type TrimPatchFormSettings = CreateSettings;

type TrimPatchFormProps = {
  assetBaseUrl?: string;
  source?: BinarySource | null;
  defaultSource?: BinarySource | null;
  settings?: TrimPatchFormSettings;
  defaultSettings?: TrimPatchFormSettings;
  pageDrop?: PageFileDrop | null;
  outputFormat?: string;
  defaultOutputFormat?: string;
  disabled?: boolean;
  threads?: number | string;
  onSourceChange?: (file: BinarySource | null) => void;
  /** The nav's own tab-switch handler, threaded down for the result's related-links strip. */
  onSelectTab?: (id: string) => void;
  onSettingsChange?: (settings: TrimPatchFormSettings) => void;
  onOutputFormatChange?: (format: string) => void;
  onProgress?: (event: ProgressEvent) => void;
  onTrimComplete?: (result: BrowserTrimResult) => void;
  onError?: (error: Error) => void;
};

export type {
  ApplyPatchFormProps,
  ApplyPatchFormSettings,
  ApplyWorkflowSettings,
  CandidateSelectionChoice,
  CandidateSelectionPrompt,
  CreatePatchFormProps,
  CreatePatchFormSettings,
  CreateWorkflowSettings,
  LinkedRom,
  PageFileDrop,
  RomWeaverReactSettings,
  RomWeaverSettingsProviderProps,
  StartupState,
  TrimPatchFormProps,
  TrimPatchFormSettings,
};
