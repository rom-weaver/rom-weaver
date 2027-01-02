import { ArrowLeft, Download, Gamepad, Undo2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import {
  saveValueToText,
  type SaveField,
  type SavePreview,
  type SaveValue,
} from "../../lib/runtime/save-editor-result.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import { FitLabel } from "../../public/react/components/ds/fit-label.tsx";
import { ResultButton } from "../../public/react/components/ds/result-actions.tsx";
import { join } from "../../public/react/components/ds/cx.ts";
import { Notice, RunButton } from "../../public/react/components/ds/feedback.tsx";
import { ConfirmDialog } from "../../public/react/components/ds/modal.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { SaveGameBrowser, type BrowseFilter } from "./save-game-browser.tsx";

/** Asks before an action throws away edits. */
export const DiscardEditsDialog = ({
  onCancel,
  onConfirm,
  open,
}: {
  onCancel: () => void;
  onConfirm: () => void;
  open: boolean;
}) => {
  const localizer = useUiLocalizer();
  return (
    <ConfirmDialog
      body={localizer.message("ui.saves.editor.discardBody")}
      cancelLabel={localizer.message("ui.confirm.discardCancel")}
      confirmLabel={localizer.message("ui.confirm.discardConfirm")}
      danger
      onCancel={onCancel}
      onConfirm={onConfirm}
      open={open}
      title={localizer.message("ui.saves.editor.discardTitle")}
    />
  );
};

type SourceMode = "drop" | "browse";

type PendingChange = { field: SaveField; next: SaveValue; original: SaveValue };

export const displayValue = (value: SaveValue, localizer: Localizer) => {
  const text = saveValueToText(value);
  if (text === "true") return localizer.message("ui.patch.on").toLowerCase();
  if (text === "false") return localizer.message("ui.patch.off").toLowerCase();
  return text;
};

/** Switches between dropping a save and browsing the games that can start one. */
export const SaveSourceTabs = ({
  busy,
  onChange,
  sourceMode,
}: {
  busy: boolean;
  onChange: (mode: SourceMode) => void;
  sourceMode: SourceMode;
}) => {
  const localizer = useUiLocalizer();
  return (
    <fieldset className="seg seg-fit save-editor-source-tabs">
      <legend className="sr-only">{localizer.message("ui.saves.browse.tabs")}</legend>
      {(["drop", "browse"] as const).map((mode) => (
        <button
          aria-pressed={sourceMode === mode}
          className="seg-btn"
          disabled={busy}
          key={mode}
          onClick={() => onChange(mode)}
          type="button"
        >
          {localizer.message(mode === "drop" ? "ui.saves.browse.drop" : "ui.saves.browse.find")}
        </button>
      ))}
    </fieldset>
  );
};

/** The game browser stays mounted while the drop tab shows. Its search and system filter survive a tab switch. */
export const SaveBrowsePanel = ({
  busy,
  error,
  errorIsFailure,
  filter,
  hidden,
  onError,
  onFilterChange,
  onGenerate,
  onOpenProfile,
}: {
  busy: boolean;
  error: string;
  errorIsFailure: boolean;
  filter: BrowseFilter;
  hidden: boolean;
  onError: (message: string) => void;
  onFilterChange: Dispatch<SetStateAction<BrowseFilter>>;
  onGenerate: (game: string) => Promise<void>;
  onOpenProfile: (id: string, name: string) => void;
}) => (
  <div hidden={hidden}>
    <SaveGameBrowser
      disabled={busy}
      filter={filter}
      onError={onError}
      onFilterChange={onFilterChange}
      onGenerate={onGenerate}
      onOpenProfile={onOpenProfile}
    />
    {error ? (
      <Notice copyDetails={errorIsFailure} level="error">
        {error}
      </Notice>
    ) : null}
  </div>
);

export const BackToResultsButton = ({ onClick }: { onClick: () => void }) => {
  const localizer = useUiLocalizer();
  return (
    <button className="btn slim ghost save-editor-back" onClick={onClick} type="button">
      <ArrowLeft aria-hidden="true" /> {localizer.message("ui.saves.browse.back")}
    </button>
  );
};

/** Shows pending edits as chips, or a note when none are pending. Adds the preview summary once it has run. */
export const SaveChangeSummary = ({
  generated,
  pendingChanges,
  preview,
}: {
  generated: boolean;
  pendingChanges: PendingChange[];
  preview: SavePreview | null;
}) => {
  const localizer = useUiLocalizer();
  return (
    <>
      {pendingChanges.length ? (
        <ul aria-live="polite" className="save-editor-ledger">
          {pendingChanges.map(({ field, next, original }) => (
            <li className="save-editor-chip" key={field.id}>
              <span>{field.label}</span>
              <span className="mono">
                {displayValue(original, localizer)} → {displayValue(next, localizer)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="save-editor-empty">
          {generated ? localizer.message("ui.saves.editor.freshReady") : localizer.message("ui.saves.editor.noChanges")}
        </p>
      )}
      {preview ? (
        <div aria-live="polite" className="save-editor-preview mono">
          {localizer.messageCount("ui.saves.editor.previewChanges", preview.changes?.length || 0, {
            integrity: localizer.message(
              preview.output_valid ? "ui.saves.editor.integrityValid" : "ui.saves.editor.integrityInvalid",
            ),
          })}
        </div>
      ) : null}
    </>
  );
};

/** Replace, undo, and remove actions for a save opened from the emulator's storage. */
export const EmulatorSaveActions = ({
  busy,
  onConfirmReplace,
  onRemove,
  onRequestReplace,
  onCancelReplace,
  onUndo,
  pendingReplacement,
  undoAvailable,
}: {
  busy: boolean;
  onCancelReplace: () => void;
  onConfirmReplace: () => void;
  onRemove: () => void;
  onRequestReplace: () => void;
  onUndo: () => void;
  pendingReplacement: boolean;
  undoAvailable: boolean;
}) => {
  const localizer = useUiLocalizer();
  return (
    <section aria-labelledby="save-editor-emulator-save" className="save-editor-replace">
      <strong id="save-editor-emulator-save">{localizer.message("ui.saves.editor.emulatorSave")}</strong>
      <div className="save-editor-replace-actions">
        <button className="btn slim ghost" disabled={busy} onClick={onRequestReplace} type="button">
          {localizer.message("ui.saves.editor.replaceSram")}
        </button>
        {undoAvailable ? (
          <button className="btn slim ghost" onClick={onUndo} type="button">
            <Undo2 aria-hidden="true" /> {localizer.message("ui.saves.editor.undoReplacement")}
          </button>
        ) : null}
        <button className="btn slim ghost" disabled={busy} onClick={onRemove} type="button">
          {localizer.message("ui.saves.editor.removeSave")}
        </button>
      </div>
      {pendingReplacement ? (
        <div className="save-editor-confirm" role="alert">
          <span>{localizer.message("ui.saves.editor.replaceWarning")}</span>
          <button className="btn slim danger" onClick={onConfirmReplace} type="button">
            {localizer.message("ui.saves.editor.confirm")}
          </button>
          <button className="btn slim ghost" onClick={onCancelReplace} type="button">
            {localizer.message("ui.common.cancel")}
          </button>
        </div>
      ) : null}
    </section>
  );
};

export const GroupBulkActions = ({
  allOn,
  busy,
  noneOn,
  onSetAll,
}: {
  allOn: boolean;
  busy: boolean;
  noneOn: boolean;
  onSetAll: (on: boolean) => void;
}) => {
  const localizer = useUiLocalizer();
  return (
    <span className="save-editor-group-bulk">
      <button className="btn slim ghost" disabled={busy || allOn} onClick={() => onSetAll(true)} type="button">
        {localizer.message("ui.saves.editor.selectAll")}
      </button>
      <button className="btn slim ghost" disabled={busy || noneOn} onClick={() => onSetAll(false)} type="button">
        {localizer.message("ui.saves.editor.clearAll")}
      </button>
    </span>
  );
};

/** The write step's main buttons: write or download the edited copy, and send it to Test. */
export const SaveRunRow = ({
  busy,
  canTest,
  downloadReady,
  hasTestTab,
  testDisabled,
  writeDisabled,
  onDownload,
  onTest,
  onWrite,
}: {
  busy: boolean;
  canTest: boolean;
  downloadReady: boolean;
  hasTestTab: boolean;
  onDownload: () => void;
  onTest: () => void;
  onWrite: () => void;
  testDisabled: boolean;
  writeDisabled: boolean;
}) => {
  const localizer = useUiLocalizer();
  return (
    <div className="save-editor-run-row">
      <RunButton
        disabled={downloadReady ? busy : writeDisabled}
        icon={<Download aria-hidden="true" />}
        onClick={downloadReady ? onDownload : onWrite}
      >
        <FitLabel
          full={localizer.message(downloadReady ? "ui.saves.editor.downloadEdited" : "ui.saves.editor.writeEdited")}
          short={downloadReady ? localizer.message("ui.common.download") : undefined}
        />
      </RunButton>
      {hasTestTab ? (
        <ResultButton
          className="go save-editor-test"
          disabled={testDisabled}
          icon={<Gamepad aria-hidden="true" />}
          label={{
            full: localizer.message(canTest ? "ui.saves.editor.testInRom" : "ui.saves.editor.chooseRomTest"),
            short: localizer.message("ui.result.playSave"),
          }}
          note={{
            full: localizer.message("ui.result.opensEmulator"),
            short: localizer.message("ui.result.inEmulator"),
          }}
          onClick={onTest}
        />
      ) : null}
    </div>
  );
};

/** Reset and preview buttons plus the Test readiness line. */
export const SaveEditActions = ({
  busy,
  canTest,
  hasErrors,
  hasPending,
  onPreview,
  onResetAll,
  onUndoReset,
  romMismatch,
  showTestStatus,
  testStatus,
}: {
  busy: boolean;
  canTest: boolean;
  hasErrors: boolean;
  hasPending: boolean;
  onPreview: () => void;
  onResetAll: () => void;
  /** Set while the last Reset all can still be taken back. */
  onUndoReset: (() => void) | undefined;
  romMismatch: boolean;
  showTestStatus: boolean;
  testStatus: string;
}) => {
  const localizer = useUiLocalizer();
  return (
    <>
      <div className="save-editor-actions">
        <button className="btn slim ghost" disabled={!hasPending || busy} onClick={onResetAll} type="button">
          {localizer.message("ui.saves.editor.resetAll")}
        </button>
        {onUndoReset ? (
          <button className="btn slim ghost" disabled={busy} onClick={onUndoReset} type="button">
            {localizer.message("ui.saves.editor.undoReset")}
          </button>
        ) : null}
        <button
          className="btn slim ghost"
          disabled={!hasPending || busy || hasErrors}
          onClick={onPreview}
          type="button"
        >
          {localizer.message("ui.saves.editor.preview")}
        </button>
        {showTestStatus && !romMismatch ? (
          <p className={join("save-status", canTest ? "is-ready" : "is-waiting")}>{testStatus}</p>
        ) : null}
      </div>
      {showTestStatus && romMismatch ? <Notice level="warn">{testStatus}</Notice> : null}
    </>
  );
};

/** The game the next dropped save opens as. Find & browse sets it for games without fresh saves. */
export const RequestedProfileNotice = ({ gameName, onDismiss }: { gameName?: string; onDismiss: () => void }) => {
  const localizer = useUiLocalizer();
  if (!gameName) return null;
  return (
    <Notice level="info" onDismiss={onDismiss}>
      {localizer.message("ui.saves.browse.dropFor", { game: gameName })}
    </Notice>
  );
};
