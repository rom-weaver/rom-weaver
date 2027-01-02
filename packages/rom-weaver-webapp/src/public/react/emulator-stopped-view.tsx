import { Play, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { join } from "./components/ds/cx.ts";
import { usePictureUrl } from "./emulator-picture-url.ts";
import { formatAge } from "./emulator-save-age.ts";
import { FileProgress } from "./components/ds/feedback.tsx";
import type { SavingGame, StoppedGame } from "./emulator-stopped-game.ts";
import { useUiLocalizer } from "./settings-context.tsx";

/** Per outcome, what to say with an in-game save and what to say without one. */
const STOPPED_MESSAGES = {
  failed: ["ui.player.stopped.failed", "ui.player.stopped.failedNoSave"],
  noStates: ["ui.player.stopped.noStates", "ui.player.stopped.noStatesNoSave"],
  page: ["ui.player.stopped.page", "ui.player.stopped.page"],
  skipped: ["ui.player.stopped.skipped", "ui.player.stopped.skippedNoSave"],
  saved: ["ui.player.stopped.saved", "ui.player.stopped.savedNoSave"],
  unsaved: ["ui.player.stopped.unsaved", "ui.player.stopped.unsavedNoSave"],
  unstored: ["ui.player.stopped.unstored", "ui.player.stopped.unstored"],
} as const;

/** Storage refused the place, so only this page has it. */
const isUnstoredPlace = ({ resume, kind }: StoppedGame) =>
  Boolean(resume) && (kind === "failed" || kind === "unstored");

/** What to know before going back to a place from an earlier visit. */
const StoredPlaceNotes = ({ stored }: { stored: NonNullable<StoppedGame["stored"]> }) => {
  const localizer = useUiLocalizer();
  return (
    <>
      {stored.isOutdated ? <p>{localizer.message("ui.player.stopped.newerSave")}</p> : null}
      {stored.isOtherBuild ? <p>{localizer.message("ui.player.stopped.otherBuild")}</p> : null}
    </>
  );
};

/** What was saved, and what to know before going back to it. */
const StoppedNotes = ({ stopped }: { stopped: StoppedGame }) => {
  const localizer = useUiLocalizer();
  const { kind, stored } = stopped;
  // From an earlier visit that no Stop ended.
  const isOffer = kind === "saved" && stored?.isAuto === true;
  // Read once: the age is that of the moment the view opened.
  const [now] = useState(Date.now);
  const [withSave, withoutSave] = STOPPED_MESSAGES[kind];
  const showsAge = isOffer || kind === "skipped";
  return (
    <>
      <h3>{localizer.message(isOffer ? "ui.player.autoSave" : "ui.player.stopped.title")}</h3>
      {isOffer ? null : <p>{localizer.message(stopped.hasInGameSave ? withSave : withoutSave)}</p>}
      {stored && showsAge ? (
        <p>
          {localizer.message("ui.player.stopped.lastAutoSave", {
            age: formatAge(stored.savedAt, now, localizer.locale),
          })}
        </p>
      ) : null}
      {stored ? <StoredPlaceNotes stored={stored} /> : null}
      {isUnstoredPlace(stopped) ? <p>{localizer.message("ui.player.stopped.held")}</p> : null}
    </>
  );
};

/** The ways back into the game. The first one takes the focus. */
const StoppedActions = ({
  canResume,
  onResume,
  onStartOver,
}: {
  canResume: boolean;
  onResume: () => void;
  onStartOver: () => void;
}) => {
  const localizer = useUiLocalizer();
  const mainRef = useRef<HTMLButtonElement>(null);
  useEffect(() => mainRef.current?.focus({ preventScroll: true }), []);
  return (
    <div className="emulator-stopped-actions">
      {canResume ? (
        <button className="btn primary" onClick={onResume} ref={mainRef} type="button">
          <Play aria-hidden="true" />
          {localizer.message("ui.player.resume")}
        </button>
      ) : null}
      <button
        className={canResume ? "btn" : "btn primary"}
        onClick={onStartOver}
        ref={canResume ? undefined : mainRef}
        type="button"
      >
        <RotateCcw aria-hidden="true" />
        {localizer.message("ui.player.stopped.startOver")}
      </button>
    </div>
  );
};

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
  const picture = usePictureUrl(stopped.thumbnail);
  return (
    <div className="emulator-stopped">
      {picture ? <img alt="" src={picture} /> : null}
      <div className="emulator-stopped-card">
        <StoppedNotes stopped={stopped} />
        <StoppedActions canResume={Boolean(stopped.resume)} onResume={onResume} onStartOver={onStartOver} />
      </div>
    </div>
  );
};

/** Covers the player while it saves its place, so the game looks paused. */
const SavingView = ({ saving }: { saving: SavingGame | undefined }) => {
  const localizer = useUiLocalizer();
  const picture = usePictureUrl(saving?.picture);
  if (!saving) return null;
  return (
    <div className={join("emulator-saving", picture && "has-picture")} role="status">
      {picture ? <img alt="" src={picture} /> : null}
      <FileProgress indeterminate label={localizer.message("ui.player.saving")} percent={undefined} value="" />
    </div>
  );
};

export { SavingView, StoppedView };
