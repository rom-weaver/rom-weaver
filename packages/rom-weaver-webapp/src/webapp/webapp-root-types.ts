import type { CreatorMode, RequestedOutput } from "./app-routes.ts";
import type { WORKFLOW_ENTRY_ROUTES } from "./workflow-seo.mjs";
import type { PageUpdateState } from "./page-update-state.ts";
import type { GuidedSample } from "../public/react/guided-sample-start.ts";
import type { ServiceWorkerStatus } from "./pwa/service-worker-cache-state.ts";
import type { UrlSessionParseResult } from "./url-session/url-session-request.ts";
import type {
  CreatorSessionState,
  PatcherSessionState,
  StartupState,
  TrimSessionState,
  ValidationState,
  WebappView,
} from "./webapp-state-types.ts";

type ConfirmationDialogState = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  /** A second way to accept, beside `confirmLabel`. */
  alternateLabel?: string;
  /** What confirming loses: `discard` throws work away here, `leave` does it by going elsewhere. */
  level: "discard" | "leave";
};

const createEmptyConfirmationDialogState = (): ConfirmationDialogState => ({
  cancelLabel: "Cancel",
  confirmLabel: "Continue",
  level: "discard",
  message: "",
  open: false,
  title: "",
});

/** How a picked game gets onto a page that cannot just take it. */
type PickResetChoice = "replace" | "reset";

type WebappRootProps = {
  docsSlug?: string;
  workflowEntry?: keyof typeof WORKFLOW_ENTRY_ROUTES | null;
  /** A `?mode=` request for Create; switching to another tab drops it from the URL. */
  creatorMode?: CreatorMode | null;
  /** A `?output=` request for Compress; held until the reader leaves Compress. */
  requestedOutput?: RequestedOutput | null;
  /** Render the normal app chrome with a not-found workbench. */
  notFound?: boolean;
  state: {
    creatorSession: CreatorSessionState;
    compressSession: { active: boolean };
    convertSession: { active: boolean };
    currentView: WebappView;
    patcherSession: PatcherSessionState;
    ppfUndoSession: { active: boolean };
    playlistSession: { active: boolean };
    saveEditorSession: { active: boolean };
    trimSession: TrimSessionState;
    settingsDialogOpen: boolean;
    settings: {
      [key: string]: RuntimeValue;
    };
    draftSettings: Record<string, RuntimeValue>;
    validation: ValidationState;
    startup: StartupState;
  };
  serviceWorkerCache: {
    label: string;
    serviceWorkerStatus: ServiceWorkerStatus | null;
    title: string;
  };
  pageUpdate: PageUpdateState;
  confirmationDialog: ConfirmationDialogState;
  agentApprovalDialog?: {
    state: ConfirmationDialogState;
    onCancel: () => void;
    onConfirm: () => void;
  };
  /** Boot-time `?weave=` / `?rom=&patch=` session request, when present. */
  urlSession?: UrlSessionParseResult | null;
  actions: {
    onStartGuide: (guide: GuidedSample) => void;
    onSelectView: (view: WebappView, options?: { leaveEntryPage: boolean }) => void;
    onDetailedViewEnabledChange: (enabled: boolean) => void;
    /** Masthead quick pickers commit straight to settings. */
    onAccentChange: (accent: string) => void;
    onLanguageChange: (language: string) => void;
    onDraftChange: (field: string, value: string | boolean) => void;
    onLogLevelChange: (level: string) => void;
    onOfflineCopyEnabledChange: (enabled: boolean) => void;
    onOpenSettings: () => void;
    onReset: () => void;
    onResetView?: (view: WebappView) => void;
    onCloseSettings: () => void;
    onReloadUpdate: () => void;
    onRestoreDefaults: () => void;
    onCancelConfirmation: () => void;
    onConfirmConfirmation: () => void;
    /** Asks before a picked game replaces what the Apply page holds. Resolves false to keep it. */
    onAlternateConfirmation: () => void;
    onConfirmPickReset: (scope: "apply" | "cheats", replaceable: boolean) => Promise<PickResetChoice | null>;
    /** Resolves false to block an external link (footer GitHub/donate) when staged work would be lost. */
    onConfirmExternalNavigation: (href: string) => Promise<boolean>;
    onCreatorModifiedChange: (file: unknown) => void;
    onCreatorOriginalChange: (file: unknown) => void;
    onCreatorPatchTypeChange: (patchType: string) => void;
    onCreatorSettingsChange: (settings: unknown) => void;
    onAlwaysPatchAnyway: () => void;
    onPatcherWeavePackageChange: (value: string) => void;
    onPatcherInputsChange: (inputs: readonly unknown[]) => void;
    onPatcherPatchesChange: (patches: readonly unknown[]) => void;
    onPatcherSettingsChange: (settings: unknown) => void;
    onTrimSourceChange: (file: unknown) => void;
    onTrimOutputFormatChange: (format: string) => void;
    onTrimSettingsChange: (settings: unknown) => void;
    onPpfUndoSessionChange: (active: boolean) => void;
    onPlaylistSessionChange: (active: boolean) => void;
    onCompressSessionChange: (active: boolean) => void;
    onConvertSessionChange: (active: boolean) => void;
    onSaveEditorSessionChange: (active: boolean) => void;
  };
};

export type { ConfirmationDialogState, WebappRootProps, PickResetChoice };
export { createEmptyConfirmationDialogState };
