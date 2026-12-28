import { useEffect, useState } from "react";
import { getRunningSaveId, readEmulatorRecentSaveTime } from "../../storage/browser/emulator-saves.ts";
import { EMULATOR_SAVES_CHANGED_EVENT } from "../../storage/browser/emulator-state-slots.ts";
import { formatAge } from "./emulator-save-age.ts";
import { useUiLocalizer } from "./settings-context.tsx";

/** When this game's newest in-game save was stored, for cores that list their saves. */
const useStoredSaveTime = (saveId: string, hasSaveList: boolean) => {
  const [time, setTime] = useState<{ savedAt: number; readAt: number }>();
  useEffect(() => {
    if (!hasSaveList) return undefined;
    let current = true;
    const read = () =>
      void readEmulatorRecentSaveTime(getRunningSaveId(saveId))
        .then((savedAt) => {
          if (current) setTime(savedAt === undefined ? undefined : { readAt: Date.now(), savedAt });
        })
        // The line only informs, and the player reports a save it cannot read.
        .catch(() => undefined);
    const changed = (event: Event) => {
      if ((event as CustomEvent<{ gameId: string }>).detail.gameId === saveId) read();
    };
    read();
    // The age is text, so it is read again as it grows.
    const timer = setInterval(read, 30_000);
    window.addEventListener(EMULATOR_SAVES_CHANGED_EVENT, changed);
    return () => {
      current = false;
      clearInterval(timer);
      window.removeEventListener(EMULATOR_SAVES_CHANGED_EVENT, changed);
    };
  }, [hasSaveList, saveId]);
  return time;
};

const PlayerTitleRow = ({
  title,
  system,
  saveId,
  hasSaveList,
  onOpenSaves,
}: {
  title: string;
  system: string;
  saveId: string;
  hasSaveList: boolean;
  onOpenSaves: () => void;
}) => {
  const localizer = useUiLocalizer();
  const time = useStoredSaveTime(saveId, hasSaveList);
  const age = time ? formatAge(time.savedAt, time.readAt, localizer.locale) : "";
  // Under a second, the formatted age is a bare "now". In some languages that reads badly after the verb.
  const justNow = time !== undefined && time.readAt - time.savedAt < 1000;
  return (
    <div className="emulator-player-title">
      {/* A long name is cut short to fit, so the full name is on hover. */}
      <b title={title}>{title}</b>
      <span>{system}</span>
      {age ? (
        <button className="emulator-save-age" onClick={onOpenSaves} type="button">
          <span className="is-long">
            {justNow
              ? localizer.message("ui.player.saveStoredJustNow")
              : localizer.message("ui.player.saveStored", { age })}
          </span>
          <span className="is-short">
            {justNow
              ? localizer.message("ui.player.saveStoredShortJustNow")
              : localizer.message("ui.player.saveStoredShort", { age })}
          </span>
        </button>
      ) : null}
    </div>
  );
};

export { PlayerTitleRow };
