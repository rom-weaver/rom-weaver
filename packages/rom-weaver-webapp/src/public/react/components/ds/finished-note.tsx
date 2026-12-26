import { CircleCheck } from "lucide-react";
import { savesWithoutTap } from "../../../../platform/browser/browser-download.ts";
import { useUiLocalizer } from "../../settings-context.tsx";

/** Whether the form may say that the file was saved: a save started, and this browser saves without a fresh tap. */
const isKnownSaved = (saveStarted: boolean | undefined): boolean => !!saveStarted && savesWithoutTap();

/** Says that the run is finished and where its file is. It leads the finished step's buttons. */
const FinishedNote = ({ fileName, saveStarted }: { fileName: string; saveStarted?: boolean }) => {
  const localizer = useUiLocalizer();
  return (
    <p className="finished-note" role="status">
      <CircleCheck aria-hidden="true" />
      <span>
        {localizer.message(isKnownSaved(saveStarted) ? "ui.finished.saved" : "ui.finished.ready", { fileName })}
      </span>
    </p>
  );
};

export { FinishedNote, isKnownSaved };
