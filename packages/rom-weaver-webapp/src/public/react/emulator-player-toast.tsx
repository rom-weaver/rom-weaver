import { useCallback, useEffect, useRef, useState } from "react";
import { join } from "./components/ds/cx.ts";
import { EmulatorDismissButton } from "./components/emulator-dismiss-button.tsx";
import { EMULATOR_STATES_CHANGED_EVENT } from "../../storage/browser/emulator-state-slots.ts";
import { subscribeGameRestart } from "./emulator-session-store.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import { useLatestRef } from "./use-latest-ref.ts";

const TOAST_MS = 5200;

type PlayerToast = { game: string | undefined; id: number; slot?: number; text: string; undo?: () => void };

/**
 * One short message at a time for `game`. A message without an Undo shows briefly, and then the last Undo is back,
 * unless both are about the same state `slot`: that Undo would overwrite what the slot holds now.
 */
const usePlayerToast = (game: string | undefined) => {
  const [toast, setToast] = useState<PlayerToast>();
  const nextId = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const undoable = useRef<PlayerToast>(undefined);
  const gameRef = useLatestRef(game);
  const showToast = useCallback(
    (text: string, undo?: () => void, slot?: number) => {
      // An action of an earlier game ended late.
      if (game !== gameRef.current) return;
      clearTimeout(timer.current);
      nextId.current += 1;
      const next = { game, id: nextId.current, slot, text, undo };
      if (slot !== undefined && undoable.current?.slot === slot) undoable.current = undefined;
      setToast(next);
      if (undo) undoable.current = next;
      else timer.current = setTimeout(() => setToast(undoable.current), TOAST_MS);
    },
    [game, gameRef],
  );
  const hideToast = useCallback(() => {
    clearTimeout(timer.current);
    undoable.current = undefined;
    setToast(undefined);
  }, []);
  const dropUndo = useCallback(() => {
    undoable.current = undefined;
    setToast((current) => (current?.undo ? undefined : current));
  }, []);
  // An Undo can hold a whole save state, so it goes with its game.
  useEffect(() => {
    if (undoable.current && undoable.current.game !== game) hideToast();
  }, [game, hideToast]);
  // An Undo would bring back the save that the restart replaced.
  useEffect(() => subscribeGameRestart(dropUndo), [dropUndo]);
  // An Undo would write over a state that was imported after it.
  useEffect(() => {
    const changed = (event: Event) => {
      const { detail } = event as CustomEvent<{ gameId: string; isImported?: boolean }>;
      if (detail.isImported && detail.gameId === game) dropUndo();
    };
    window.addEventListener(EMULATOR_STATES_CHANGED_EVENT, changed);
    return () => window.removeEventListener(EMULATOR_STATES_CHANGED_EVENT, changed);
  }, [game, dropUndo]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { hideToast, showToast, toast: toast?.game === game ? toast : undefined };
};

/** Whether an Undo was there before the menu opened. A message without one closes soon, so it stays in front. */
const useIsToastBehindMenu = (isMenuOpen: boolean, toast: PlayerToast | undefined) => {
  const opened = useRef({ isMenuOpen, lastId: 0 });
  if (opened.current.isMenuOpen !== isMenuOpen) opened.current = { isMenuOpen, lastId: toast?.id ?? 0 };
  return Boolean(isMenuOpen && toast?.undo && toast.id <= opened.current.lastId);
};

const PlayerToastView = ({
  isBehindMenu = false,
  toast,
  onDone,
}: {
  /** A menu that fills the player hides the message until it closes. */
  isBehindMenu?: boolean;
  toast: PlayerToast | undefined;
  onDone: () => void;
}) => {
  const localizer = useUiLocalizer();
  return (
    <div className={join("emulator-toast", isBehindMenu && "is-behind-menu")} role="status">
      {toast ? (
        <div className="emulator-toast-card" key={toast.id}>
          <span>{toast.text}</span>
          {toast.undo ? (
            <>
              <button
                className="btn slim"
                onClick={() => {
                  onDone();
                  toast.undo?.();
                }}
                type="button"
              >
                {localizer.message("ui.player.undo")}
              </button>
              <EmulatorDismissButton onDismiss={onDone} />
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export { PlayerToastView, useIsToastBehindMenu, usePlayerToast };
