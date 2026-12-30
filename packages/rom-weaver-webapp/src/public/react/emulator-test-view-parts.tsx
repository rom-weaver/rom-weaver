import { Music, Save, X } from "lucide-react";
import { useRef } from "react";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import type { ProgressViewModel } from "../../presentation/workflow-presentation.ts";
import type { PendingTestSave } from "../../storage/browser/emulator-saves.ts";
import { ChecksumRow } from "./components/ds/checksum-list.tsx";
import { join } from "./components/ds/cx.ts";
import { FileProgress, Notice } from "./components/ds/feedback.tsx";
import { dismissClosedGameNotice, type EmulatorSessionEntry, removeMsu1Pack } from "./emulator-session-store.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import { useServerAddFiles } from "./use-server-add-files.tsx";
import { StorageFullRecovery } from "./storage-full-recovery.tsx";
import type { SaveLoadStatus } from "./use-emulator-save-report.ts";
import { useTimedDismiss } from "./use-timed-dismiss.ts";

type EmulatorError = {
  blocksPlayer?: boolean;
  code?: string;
  detail: string;
  /** The game and kind of save that could not be stored, or `stop`. Loading a ROM again MUST NOT be offered for it. */
  failedSave?: string;
  summary: string;
};

const progressValue = (progress: ProgressViewModel) => {
  if (progress.throughputText) return progress.throughputText;
  return progress.percent === null ? "working" : `${progress.percent}%`;
};

const RomLoadProgress = ({ progress }: { progress: ProgressViewModel | null }) => {
  if (!progress) return null;
  return (
    <div aria-live="polite" className="emulator-load-progress">
      <FileProgress
        indeterminate={progress.indeterminate}
        label={progress.label || "Preparing the ROM..."}
        percent={progress.visualPercent}
        value={progressValue(progress)}
      />
    </div>
  );
};

const TestErrorNotice = ({
  error,
  onDismiss,
  onRetry,
  canRetry,
}: {
  error: EmulatorError;
  onDismiss: () => void;
  onRetry: () => void;
  canRetry: boolean;
}) => (
  <Notice id="emulator-test-error" level="error" onDismiss={error.blocksPlayer ? undefined : onDismiss}>
    <b>{error.summary}</b> {error.detail}
    <StorageFullRecovery
      code={error.code}
      message={error.detail}
      onRetry={canRetry && !error.failedSave ? onRetry : undefined}
    />
  </Notice>
);

/** Which dropped or stored saves the game did not get. */
const SaveNotices = ({
  ignoredSaves,
  onDismissIgnoredSaves,
  onDismissSaveNotice,
  onDismissSkippedSaves,
  saveNotice,
  skippedSaves,
}: {
  ignoredSaves: { names: string[]; used: string } | undefined;
  onDismissIgnoredSaves: () => void;
  onDismissSaveNotice: () => void;
  onDismissSkippedSaves?: () => void;
  saveNotice: { detail: MessageId; summary: MessageId } | undefined;
  skippedSaves?: string[];
}) => {
  const localizer = useUiLocalizer();
  return (
    <>
      {ignoredSaves ? (
        <Notice id="emulator-test-ignored-saves" level="warn" onDismiss={onDismissIgnoredSaves}>
          <b>Only one save loads at a time.</b> Used {ignoredSaves.used}; ignored {ignoredSaves.names.join(", ")}.
        </Notice>
      ) : null}
      {skippedSaves?.length ? (
        <Notice id="emulator-test-weave-saves" level="warn" onDismiss={onDismissSkippedSaves}>
          {localizer.message("ui.test.weaveSavesSkipped", { fileNames: localizer.formatList(skippedSaves) })}
        </Notice>
      ) : null}
      {saveNotice ? (
        <Notice id="emulator-test-save-unread" level="warn" onDismiss={onDismissSaveNotice}>
          <b>{localizer.message(saveNotice.summary)}</b> {localizer.message(saveNotice.detail)}
        </Notice>
      ) : null}
    </>
  );
};

/** What the Test view has to say above its drop zone. */
const TestNotices = ({
  closedGameName,
  currentGame,
  error,
  ignoredSaves,
  invalidFds,
  onDismissError,
  onDismissIgnoredSaves,
  skippedSaves,
  onDismissSkippedSaves,
  onDismissSaveNotice,
  onRetry,
  canRetry,
  saveNotice,
}: {
  closedGameName: string | null;
  currentGame: EmulatorSessionEntry | null;
  error: EmulatorError | null;
  ignoredSaves: { names: string[]; used: string } | undefined;
  invalidFds: boolean;
  onDismissError: () => void;
  onDismissIgnoredSaves: () => void;
  skippedSaves?: string[];
  onDismissSkippedSaves?: () => void;
  onDismissSaveNotice: () => void;
  onRetry: () => void;
  canRetry: boolean;
  saveNotice: { detail: MessageId; summary: MessageId } | undefined;
}) => {
  const localizer = useUiLocalizer();
  return (
    <>
      {!currentGame && closedGameName ? (
        <Notice id="emulator-test-closed-game" level="info" onDismiss={dismissClosedGameNotice}>
          <b>{localizer.message("ui.test.closedGame.summary", { fileName: closedGameName })}</b>{" "}
          {localizer.message("ui.test.closedGame.detail")}
        </Notice>
      ) : null}
      <SaveNotices
        ignoredSaves={ignoredSaves}
        onDismissIgnoredSaves={onDismissIgnoredSaves}
        onDismissSaveNotice={onDismissSaveNotice}
        onDismissSkippedSaves={onDismissSkippedSaves}
        saveNotice={saveNotice}
        skippedSaves={skippedSaves}
      />
      {invalidFds && currentGame ? (
        <Notice id="emulator-test-invalid-fds" level="error">
          <b>Cannot play {currentGame.fileName}.</b> The file does not contain a Famicom Disk System disk signature.
          Choose a valid FDS disk image.
        </Notice>
      ) : null}
      {error ? (
        <TestErrorNotice error={error} canRetry={canRetry} onDismiss={onDismissError} onRetry={onRetry} />
      ) : null}
    </>
  );
};

/**
 * The player title names the game. This row names it only where the title will not show.
 * The ROM byte check is too short for the name to flash in and out.
 */
const GameChecksums = ({
  checking,
  game,
  showStage,
}: {
  checking: boolean;
  game: EmulatorSessionEntry;
  showStage: boolean;
}) => {
  const localizer = useUiLocalizer();
  const showName = !(showStage || checking);
  if (!(showName || game.checksum)) return null;
  return (
    <div className="cks emulator-player-copy">
      <div className="ckrows">
        {showName ? <ChecksumRow label="NAME" value={game.fileName} /> : null}
        {game.checksum ? (
          <ChecksumRow label={game.saveIds ? localizer.message("ui.test.saveId") : "SHA-1"} value={game.checksum} />
        ) : null}
      </div>
    </div>
  );
};

const Msu1RemoveButton = ({ game }: { game: EmulatorSessionEntry }) => {
  const localizer = useUiLocalizer();
  if (!(game.msu1Pack || game.pendingMsu1Files)) return null;
  return (
    <button className="btn ghost slim" onClick={() => removeMsu1Pack(game.id)} type="button">
      {localizer.message("ui.test.msu1.remove")}
    </button>
  );
};

/** Whether the game's MSU-1 pack is loading or attached, and what the pack lacks. */
const Msu1Status = ({ game }: { game: EmulatorSessionEntry }) => {
  const localizer = useUiLocalizer();
  if (game.pendingMsu1Files) return <p role="status">{localizer.message("ui.test.msu1.loading")}</p>;
  if (!game.msu1Pack) return null;
  const { plan } = game.msu1Pack;
  return (
    <>
      <p role="status">{localizer.message("ui.test.msu1.attached")}</p>
      {plan.has_data_file ? null : (
        <Notice level="warn">{localizer.message("ui.msu1.noDataFile", { file: `${plan.pack_name}.msu` })}</Notice>
      )}
      {plan.bad_tracks.length ? (
        <Notice level="warn">{localizer.message("ui.msu1.badTracks", { tracks: plan.bad_tracks.join(", ") })}</Notice>
      ) : null}
    </>
  );
};

/** The held save that waits for its ROM. */
const PendingSaveTray = ({ onDiscard, save }: { onDiscard: () => void; save: PendingTestSave | undefined }) => {
  if (!save) return null;
  return (
    <div className="drop-tray emulator-pending-save">
      <div className="drop-tray-row">
        <span className="drop-tray-label">
          <Save aria-hidden="true" /> Save to load
        </span>
        <div className="drop-tray-control">
          <span className="emulator-pending-file">
            <span className="mono">{save.fileName}</span>
            <button aria-label="Discard save" className="emulator-pending-discard" onClick={onDiscard} type="button">
              <X aria-hidden="true" />
            </button>
          </span>
          <p className="save-status">Add the ROM of the game that made this save.</p>
          {save.memoryOnly ? (
            <p className="save-status is-failed">
              Save storage is off, so reloading or closing this page loses this save.
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
};

/** Why the ROM that was picked could not be kept on this device. */
const KeepNotice = ({ message }: { message: string }) => {
  const localizer = useUiLocalizer();
  if (!message) return null;
  return (
    <p role="status">
      {localizer.message("ui.keptRoms.keepFailed")}
      <StorageFullRecovery message={message} />
    </p>
  );
};

const msu1PickLabel = (pack: EmulatorSessionEntry["msu1Pack"]) => (pack ? "ui.test.msu1.replace" : "ui.test.msu1.add");

/** Adds, replaces, or removes the MSU-1 pack of a Super Nintendo game. */
const Msu1Controls = ({
  disabled,
  game,
  onFiles,
}: {
  disabled: boolean;
  game: EmulatorSessionEntry;
  onFiles: (files: File[]) => void;
}) => {
  const localizer = useUiLocalizer();
  const msu1InputRef = useRef<HTMLInputElement>(null);
  const server = useServerAddFiles(msu1InputRef, { accept: ".msu,.pcm,.zip,.msu1", multiple: true, onPick: onFiles });
  if (game.core !== "snes") return null;
  return (
    <>
      <div className="step-head-buttons">
        <input
          accept=".msu,.pcm,.zip,.msu1"
          hidden
          multiple
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            if (!files.length) return;
            onFiles(files);
          }}
          onClick={server.onClick}
          ref={msu1InputRef}
          type="file"
        />
        {server.dialog}
        <button
          className="btn ghost slim"
          disabled={disabled}
          onClick={() => msu1InputRef.current?.click()}
          type="button"
        >
          <Music aria-hidden="true" />
          {localizer.message(msu1PickLabel(game.msu1Pack))}
        </button>
        <Msu1RemoveButton game={game} />
      </div>
      <Msu1Status game={game} />
    </>
  );
};

/** How the player's load of the save went. */
const SaveLoadMessage = ({
  message,
}: {
  message: { closesItself: boolean; dismiss: () => void; status: SaveLoadStatus; text: string } | undefined;
}) => {
  const localizer = useUiLocalizer();
  const rowRef = useTimedDismiss<HTMLDivElement>(
    () => message?.dismiss(),
    message?.closesItself ? message.text : undefined,
  );
  if (!message) return null;
  return (
    <div className="emulator-save-status" ref={rowRef}>
      <p
        className={join(
          "save-status",
          message.status === "loaded" && "is-ready",
          message.status === "failed" && "is-failed",
        )}
        role="status"
      >
        {message.text}
      </p>
      <button
        aria-label={localizer.message("ui.common.dismiss")}
        className="emulator-pending-discard"
        onClick={message.dismiss}
        title={localizer.message("ui.common.dismiss")}
        type="button"
      >
        <X aria-hidden="true" />
      </button>
    </div>
  );
};

const SaveWarningsNotice = ({ warnings }: { warnings: readonly string[] | undefined }) => {
  const localizer = useUiLocalizer();
  if (!warnings?.length) return null;
  return <Notice level="warn">{localizer.message("ui.test.save.warnings", { warnings: warnings.join("; ") })}</Notice>;
};

/** With save storage off the game saves as usual. Nothing in it shows the save is lost. */
const SaveStorageOffNotice = ({ storageEnabled }: { storageEnabled: boolean }) => {
  const localizer = useUiLocalizer();
  if (storageEnabled) return null;
  return (
    <Notice id="emulator-test-storage-off" level="warn">
      <b>{localizer.message("ui.test.storageOff.summary")}</b> {localizer.message("ui.test.storageOff.detail")}
    </Notice>
  );
};

const PlayerLoadNotice = ({ status }: { status: "failed" | "slow" | undefined }) => {
  const localizer = useUiLocalizer();
  if (status === "failed") {
    return (
      <Notice id="emulator-test-player-failed" level="error">
        <b>{localizer.message("ui.test.playerFailed.summary")}</b> {localizer.message("ui.test.playerFailed.detail")}
      </Notice>
    );
  }
  if (status === "slow") {
    return (
      <Notice id="emulator-test-player-slow" level="warn">
        <b>{localizer.message("ui.test.playerSlow.summary")}</b> {localizer.message("ui.test.playerSlow.detail")}
      </Notice>
    );
  }
  return null;
};

/** Holds the player's place while the game cannot play yet. */
const PlayerPlaceholder = ({ blocked, preparing }: { blocked: boolean; preparing: boolean }) => {
  if (preparing) {
    return (
      <div className="emulator-player-loading">
        <FileProgress indeterminate label="Preparing the ROM..." value="working" />
      </div>
    );
  }
  return blocked ? null : <div className="emulator-player-loading" />;
};

export {
  type EmulatorError,
  GameChecksums,
  KeepNotice,
  Msu1Controls,
  PendingSaveTray,
  PlayerLoadNotice,
  PlayerPlaceholder,
  RomLoadProgress,
  SaveLoadMessage,
  SaveStorageOffNotice,
  SaveWarningsNotice,
  TestNotices,
};
