import { useEffect, useState } from "react";
import { readEmulatorStopState } from "../../storage/browser/emulator-saves.ts";
import { ConfirmDialog } from "./components/ds/modal.tsx";
import type { useStoppedGame } from "./emulator-stopped-game.ts";
import { useUiLocalizer } from "./settings-context.tsx";

/** A file dropped on the open dialog MUST NOT reach the game behind it. */
const swallowDrop = (event: Event) => {
  event.preventDefault();
  event.stopPropagation();
};

/** Stop on a running game stops it. Stop on a stopped game asks before it closes the game. */
const useCloseConfirm = ({
  stoppedGame: { stop, stopKey, stopped },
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

  useEffect(() => {
    if (!open) return undefined;
    // Escape in the browser's fullscreen reaches no key handler, and the dialog's place goes with fullscreen.
    const cancel = () => setAsking(undefined);
    document.addEventListener("fullscreenchange", cancel);
    window.addEventListener("dragover", swallowDrop, true);
    window.addEventListener("drop", swallowDrop, true);
    return () => {
      document.removeEventListener("fullscreenchange", cancel);
      window.removeEventListener("dragover", swallowDrop, true);
      window.removeEventListener("drop", swallowDrop, true);
    };
  }, [open]);

  const pressStop = async () => {
    if (!stopped) return stop();
    const { entryId, kind } = stopped;
    // The stored place can have been deleted since the game stopped.
    const stored =
      kind === "saved" && storageEnabled && stopKey
        ? await readEmulatorStopState(stopKey).catch(() => undefined)
        : undefined;
    return setAsking({ entryId, isStored: stored !== undefined });
  };

  const losesPlace = Boolean(stopped?.resume) && !asking?.isStored;
  const lostOrNone = losesPlace ? "ui.player.close.held" : "ui.player.close.plain";
  const dialog = (
    <ConfirmDialog
      body={localizer.message(asking?.isStored ? "ui.player.close.stored" : lostOrNone)}
      cancelLabel={localizer.message("ui.common.cancel")}
      confirmLabel={localizer.message("ui.player.close.confirm")}
      danger={losesPlace}
      onCancel={() => setAsking(undefined)}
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
