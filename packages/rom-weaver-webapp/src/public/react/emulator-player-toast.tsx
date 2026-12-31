import { X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useUiLocalizer } from "./settings-context.tsx";
import { useLatestRef } from "./use-latest-ref.ts";

const TOAST_MS = 5200;

type PlayerToast = { game: string | undefined; id: number; slot?: number; text: string; undo?: () => void };

/**
 * One short message at a time. One with an Undo stays until the visitor uses or closes it, or another Undo takes its
 * place. A message without one shows for a while, and then the Undo is back, unless both are about the same state
 * `slot`: that Undo would overwrite what the slot holds now. Another `game` never shows either.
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
  // An Undo can hold a whole save state, so it goes with its game.
  useEffect(() => {
    if (undoable.current && undoable.current.game !== game) hideToast();
  }, [game, hideToast]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { hideToast, showToast, toast: toast?.game === game ? toast : undefined };
};

const PlayerToastView = ({ toast, onDone }: { toast: PlayerToast | undefined; onDone: () => void }) => {
  const localizer = useUiLocalizer();
  return (
    <div className="emulator-toast" role="status">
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
              <button
                aria-label={localizer.message("ui.common.dismiss")}
                className="emulator-pending-discard"
                onClick={onDone}
                title={localizer.message("ui.common.dismiss")}
                type="button"
              >
                <X aria-hidden="true" />
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export { PlayerToastView, usePlayerToast };
