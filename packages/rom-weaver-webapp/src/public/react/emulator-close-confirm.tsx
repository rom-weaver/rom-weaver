import { useEffect, useState, type RefObject } from "react";
import { readEmulatorStopState } from "../../storage/browser/emulator-saves.ts";
import { ConfirmDialog } from "./components/ds/modal.tsx";
import type { useStoppedGame } from "./emulator-stopped-game.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import { useLatestRef } from "./use-latest-ref.ts";

/** A file dropped on the open dialog MUST NOT reach the game behind it. */
const swallowDrop = (event: Event) => {
  event.preventDefault();
  event.stopPropagation();
};

/** While a dialog over the game is open. Escape in the browser's fullscreen reaches no key handler, so it cancels here. */
const useDialogGuards = (open: boolean, cancelRef: RefObject<() => void>) => {
  useEffect(() => {
    if (!open) return undefined;
    // A fullscreen change also cancels the dialog.
    const cancel = () => cancelRef.current();
    document.addEventListener("fullscreenchange", cancel);
    window.addEventListener("dragover", swallowDrop, true);
    window.addEventListener("drop", swallowDrop, true);
    return () => {
      document.removeEventListener("fullscreenchange", cancel);
      window.removeEventListener("dragover", swallowDrop, true);
      window.removeEventListener("drop", swallowDrop, true);
    };
  }, [cancelRef, open]);
};

/**
 * Stop on a running game stops it, and first asks whether to auto save when the visitor wants that. Stop on a stopped
 * game asks before it closes the game.
 */
const useCloseConfirm = ({
  stoppedGame: { askBeforeStop, stop, stopKey, stopped },
  storageEnabled,
  onClose,
}: {
  stoppedGame: ReturnType<typeof useStoppedGame>;
  storageEnabled: boolean;
  /** Runs before the confirmed close. */
  onClose: () => void;
}) => {
  const localizer = useUiLocalizer();
  const [asking, setAsking] = useState<{ entryId: string; isStored: boolean }>();
  if (asking && !stopped) setAsking(undefined);
  const open = asking !== undefined && asking.entryId === stopped?.entryId;

  // The running game that waits for an answer.
  const [waiting, setWaiting] = useState<{ goOn: () => void }>();
  const cancel = () => {
    waiting?.goOn();
    setWaiting(undefined);
    setAsking(undefined);
  };
  useDialogGuards(open || waiting !== undefined, useLatestRef(cancel));

  const pressStop = async () => {
    if (!stopped) {
      const game = askBeforeStop();
      return game ? setWaiting(game) : stop();
    }
    const { entryId, kind } = stopped;
    // The stored place can have been deleted since the game stopped.
    const stored =
      (kind === "saved" || kind === "skipped") && storageEnabled && stopKey
        ? await readEmulatorStopState(stopKey).catch(() => undefined)
        : undefined;
    return setAsking({ entryId, isStored: stored !== undefined });
  };

  const losesPlace = Boolean(stopped?.resume) && !asking?.isStored;
  const lostOrNone = losesPlace ? "ui.player.close.held" : "ui.player.close.plain";
  const answer = (savesPlace: boolean) => {
    // A Stop that fails leaves the game as it found it, so the dialog's pause ends first.
    waiting?.goOn();
    setWaiting(undefined);
    void stop({ savesPlace });
  };
  const dialog = waiting ? (
    <ConfirmDialog
      body={localizer.message("ui.player.stopSave.body")}
      cancelLabel={localizer.message("ui.common.cancel")}
      confirmLabel={localizer.message("ui.player.stopSave.confirm")}
      extraAction={
        <button className="btn" onClick={() => answer(false)} type="button">
          {localizer.message("ui.player.stopSave.skip")}
        </button>
      }
      onCancel={cancel}
      onConfirm={() => answer(true)}
      open
      title={localizer.message("ui.player.stopSave.title")}
    />
  ) : (
    <ConfirmDialog
      body={localizer.message(asking?.isStored ? "ui.player.close.stored" : lostOrNone)}
      cancelLabel={localizer.message("ui.common.cancel")}
      confirmLabel={localizer.message("ui.player.close.confirm")}
      danger={losesPlace}
      onCancel={cancel}
      onConfirm={() => {
        setAsking(undefined);
        onClose();
        void stop();
      }}
      open={open}
      title={localizer.message("ui.player.close.title")}
    />
  );
  return { dialog, pressStop: () => void pressStop() };
};

export { useCloseConfirm };
