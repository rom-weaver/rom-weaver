import { Play, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { StoppedGame } from "./emulator-stopped-game.ts";
import { useUiLocalizer } from "./settings-context.tsx";

const STOPPED_MESSAGES = {
  failed: "ui.player.stopped.failed",
  noStates: "ui.player.stopped.noStates",
  page: "ui.player.stopped.page",
  saved: "ui.player.stopped.saved",
  unsaved: "ui.player.stopped.unsaved",
} as const;

/** The picture's place after Stop: what was saved, and the ways back into the game. */
const StoppedView = ({
  stopped,
  onResume,
  onStartOver,
}: {
  stopped: StoppedGame;
  onResume: () => void;
  onStartOver: () => void;
}) => {
  const localizer = useUiLocalizer();
  const mainRef = useRef<HTMLButtonElement>(null);
  const [picture, setPicture] = useState<string>();
  const { thumbnail, resume } = stopped;
  useEffect(() => {
    if (!thumbnail || typeof URL.createObjectURL !== "function") return undefined;
    const url = URL.createObjectURL(new Blob([new Uint8Array(thumbnail)]));
    setPicture(url);
    return () => {
      URL.revokeObjectURL(url);
      setPicture(undefined);
    };
  }, [thumbnail]);
  useEffect(() => mainRef.current?.focus({ preventScroll: true }), []);
  return (
    <div className="emulator-stopped">
      {picture ? <img alt="" src={picture} /> : null}
      <div className="emulator-stopped-card">
        <h3>{localizer.message("ui.player.stopped.title")}</h3>
        <p>{localizer.message(STOPPED_MESSAGES[stopped.kind])}</p>
        <div className="emulator-stopped-actions">
          {resume ? (
            <button className="btn primary" onClick={onResume} ref={mainRef} type="button">
              <Play aria-hidden="true" />
              {localizer.message("ui.player.resume")}
            </button>
          ) : null}
          <button
            className={resume ? "btn" : "btn primary"}
            onClick={onStartOver}
            ref={resume ? undefined : mainRef}
            type="button"
          >
            <RotateCcw aria-hidden="true" />
            {localizer.message("ui.player.stopped.startOver")}
          </button>
        </div>
      </div>
    </div>
  );
};

export { StoppedView };
