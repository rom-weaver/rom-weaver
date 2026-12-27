import { useCallback, useEffect, useRef, useState } from "react";
import { useUiLocalizer } from "./settings-context.tsx";

const TOAST_MS = 5200;

type PlayerToast = { id: number; text: string; undo?: () => void };

/** One short message at a time, with an optional Undo. */
const usePlayerToast = () => {
  const [toast, setToast] = useState<PlayerToast>();
  const nextId = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const showToast = useCallback((text: string, undo?: () => void) => {
    clearTimeout(timer.current);
    nextId.current += 1;
    setToast({ id: nextId.current, text, undo });
    timer.current = setTimeout(() => setToast(undefined), TOAST_MS);
  }, []);
  const hideToast = useCallback(() => {
    clearTimeout(timer.current);
    setToast(undefined);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { hideToast, showToast, toast };
};

const PlayerToastView = ({ toast, onDone }: { toast: PlayerToast | undefined; onDone: () => void }) => {
  const localizer = useUiLocalizer();
  return (
    <div className="emulator-toast" role="status">
      {toast ? (
        <div className="emulator-toast-card" key={toast.id}>
          <span>{toast.text}</span>
          {toast.undo ? (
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
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export { PlayerToastView, usePlayerToast };
