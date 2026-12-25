import type { MessageId } from "../presentation/localization/catalog.ts";
import { areSettingsEqual } from "./webapp-controller.ts";
import type { WorkflowView as AppWorkflowView } from "./webapp-state-types.ts";

type UnknownRecord = Record<string, RuntimeValue>;

type WebappState = {
  settings?: UnknownRecord | null;
  draftSettings?: UnknownRecord | null;
};

type CreatorState =
  | {
      modifiedFilePresent?: RuntimeValue;
      originalFileName?: RuntimeValue;
      originalFilePresent?: RuntimeValue;
      modifiedFileName?: RuntimeValue;
      outputName?: RuntimeValue;
      patchType?: RuntimeValue;
      settingsEdited?: RuntimeValue;
      metadataValues?: UnknownRecord | null;
    }
  | null
  | undefined;

type PendingPatchStackState = { items?: unknown[] } | null | undefined;
type PendingOutputState = { pendingDownloadFileName?: RuntimeValue } | null | undefined;

type TrimState =
  | {
      outputName?: RuntimeValue;
      sourceFilePresent?: RuntimeValue;
    }
  | null
  | undefined;

type PendingChangeInputState = {
  patcherFormEdited?: RuntimeValue;
  webappState?: WebappState | null;
  creatorState?: CreatorState;
  trimState?: TrimState;
  ppfUndoActive?: RuntimeValue;
  playlistActive?: RuntimeValue;
  compressActive?: RuntimeValue;
  convertActive?: RuntimeValue;
  saveEditorActive?: RuntimeValue;
  patchStackState?: PendingPatchStackState;
  outputState?: PendingOutputState;
  romFilePresent?: RuntimeValue;
};

type PendingChangeState = Record<AppWorkflowView | "settings", boolean>;

const settingsDraftHasChanges = (webappState?: WebappState | null): boolean => {
  if (!(webappState?.settings && webappState.draftSettings)) return false;
  return !areSettingsEqual(webappState.settings, webappState.draftSettings);
};

const creatorMetadataHasChanges = (metadataValues?: UnknownRecord | null): boolean =>
  !!metadataValues && Object.values(metadataValues).some((value) => String(value || "").trim());

const creatorHasPendingChanges = (creatorState: CreatorState): boolean => {
  if (!creatorState) return false;
  if (
    creatorState.originalFileName ||
    creatorState.modifiedFileName ||
    creatorState.originalFilePresent ||
    creatorState.modifiedFilePresent
  )
    return true;
  if (String(creatorState.outputName || "").trim()) return true;
  if (creatorState.settingsEdited) return true;
  if (creatorState.patchType && creatorState.patchType !== "bps") return true;
  return creatorMetadataHasChanges(creatorState.metadataValues);
};

const trimHasPendingChanges = (trimState: TrimState): boolean => {
  if (!trimState) return false;
  if (trimState.sourceFilePresent) return true;
  if (String(trimState.outputName || "").trim()) return true;
  return false;
};

const patcherHasPendingChanges = ({
  patcherFormEdited,
  patchStackState,
  outputState,
  romFilePresent,
}: Pick<
  PendingChangeInputState,
  "outputState" | "patchStackState" | "patcherFormEdited" | "romFilePresent"
>): boolean => {
  if (patcherFormEdited) return true;
  if (romFilePresent) return true;
  if ((patchStackState?.items?.length || 0) > 0) return true;
  if (outputState?.pendingDownloadFileName) return true;
  return false;
};

const getPendingChangeState = ({
  webappState,
  creatorState,
  trimState,
  ppfUndoActive,
  playlistActive,
  compressActive,
  convertActive,
  saveEditorActive,
  patcherFormEdited,
  patchStackState,
  outputState,
  romFilePresent,
}: PendingChangeInputState): PendingChangeState => ({
  creator: creatorHasPendingChanges(creatorState),
  checksum: false,
  compress: !!compressActive,
  convert: !!convertActive,
  extract: false,
  identify: false,
  patcher: patcherHasPendingChanges({
    outputState,
    patcherFormEdited,
    patchStackState,
    romFilePresent,
  }),
  settings: settingsDraftHasChanges(webappState),
  test: false,
  "ppf-undo": !!ppfUndoActive,
  playlist: !!playlistActive,
  "save-editor": !!saveEditorActive,
  trim: trimHasPendingChanges(trimState),
});

const shouldWarnBeforeUnload = (state: PendingChangeInputState): boolean => {
  const pendingChangeState = getPendingChangeState(state);
  return (
    pendingChangeState.patcher ||
    pendingChangeState.creator ||
    pendingChangeState.compress ||
    pendingChangeState.convert ||
    pendingChangeState.trim ||
    pendingChangeState["ppf-undo"] ||
    pendingChangeState.playlist ||
    pendingChangeState["save-editor"] ||
    pendingChangeState.settings
  );
};

const shouldConfirmDiscardSettings = (webappState?: WebappState | null): boolean =>
  settingsDraftHasChanges(webappState);

const getUnloadConfirmationMessageId = (state: PendingChangeInputState): MessageId => {
  const pendingChangeState = getPendingChangeState(state);
  if (pendingChangeState.settings) return "ui.confirm.reloadSettings";
  if (pendingChangeState.playlist) return "ui.confirm.reloadPlaylist";
  return "ui.confirm.reloadWork";
};

export { getUnloadConfirmationMessageId, shouldConfirmDiscardSettings, shouldWarnBeforeUnload };
