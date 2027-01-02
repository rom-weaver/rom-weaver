import { Play, RotateCcw } from "lucide-react";
import { useEffect, useRef } from "react";
import { join } from "./components/ds/cx.ts";
import { usePictureUrl } from "./emulator-picture-url.ts";
import { FileProgress } from "./components/ds/feedback.tsx";
import type { SavingGame, StoppedGame } from "./emulator-stopped-game.ts";
import { useUiLocalizer } from "./settings-context.tsx";

/** Per outcome, what to say with an in-game save and what to say without one. */
const STOPPED_MESSAGES = {
  failed: ["ui.player.stopped.failed", "ui.player.stopped.failedNoSave"],
  noStates: ["ui.player.stopped.noStates", "ui.player.stopped.noStatesNoSave"],
  page: ["ui.player.stopped.page", "ui.player.stopped.page"],
  saved: ["ui.player.stopped.saved", "ui.player.stopped.savedNoSave"],
  unsaved: ["ui.player.stopped.unsaved", "ui.player.stopped.unsavedNoSave"],
  unstored: ["ui.player.stopped.unstored", "ui.player.stopped.unstored"],
} as const;

/** Storage refused the place, so only this page has it. */
const isUnstoredPlace = ({ resume, kind }: StoppedGame) =>
  Boolean(resume) && (kind === "failed" || kind === "unstored");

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
  const { thumbnail, resume } = stopped;
  const picture = usePictureUrl(thumbnail);
  const [withSave, withoutSave] = STOPPED_MESSAGES[stopped.kind];
  useEffect(() => mainRef.current?.focus({ preventScroll: true }), []);
  return (
    <div className="emulator-stopped">
      {picture ? <img alt="" src={picture} /> : null}
      <div className="emulator-stopped-card">
        <h3>{localizer.message("ui.player.stopped.title")}</h3>
        <p>{localizer.message(stopped.hasInGameSave ? withSave : withoutSave)}</p>
        {isUnstoredPlace(stopped) ? <p>{localizer.message("ui.player.stopped.held")}</p> : null}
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

const SavingCover = ({ saving }: { saving: SavingGame }) => {
  const localizer = useUiLocalizer();
  const picture = usePictureUrl(saving.picture);
  return (
    <div className={join("emulator-saving", picture && "has-picture")} role="status">
      {picture ? <img alt="" src={picture} /> : null}
      <FileProgress indeterminate label={localizer.message("ui.player.saving")} percent={undefined} value="" />
    </div>
  );
};

/** Lies over a player that still works on its place, so the game looks paused. */
const SavingView = ({ saving }: { saving: SavingGame | undefined }) =>
  saving ? <SavingCover saving={saving} /> : null;

export { SavingView, StoppedView };
