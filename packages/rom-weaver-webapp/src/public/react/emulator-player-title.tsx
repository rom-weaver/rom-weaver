import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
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

type SaveAgeProps = {
  saveId: string;
  hasSaveList: boolean;
  onOpenSaves: () => void;
};

/** When this game was last saved, in words. */
const useSaveAge = ({ saveId, hasSaveList }: SaveAgeProps) => {
  const localizer = useUiLocalizer();
  const time = useStoredSaveTime(saveId, hasSaveList);
  if (!time) return undefined;
  // Under a second, the formatted age is a bare "now". In some languages that reads badly after the verb.
  if (time.readAt - time.savedAt < 1000) {
    return {
      long: localizer.message("ui.player.saveStoredJustNow"),
      short: localizer.message("ui.player.saveStoredShortJustNow"),
    };
  }
  const age = (style: "long" | "short") => formatAge(time.savedAt, time.readAt, localizer.locale, style);
  return {
    long: localizer.message("ui.player.saveStored", { age: age("long") }),
    short: localizer.message("ui.player.saveStoredShort", { age: age("short") }),
  };
};

/** The save age on the game card above the player. */
const CardSaveAge = (props: SaveAgeProps) => {
  const age = useSaveAge(props);
  if (!age) return null;
  return (
    <button className="btn slim ghost" onClick={props.onOpenSaves} title={age.long} type="button">
      {age.short}
    </button>
  );
};

const PlayerTitleRow = ({ title, system, ...save }: SaveAgeProps & { title: string; system: string }) => {
  const age = useSaveAge(save);
  return (
    <div className="emulator-player-title">
      {/* A long name is cut short to fit, so the full name is on hover. */}
      <b title={title}>{title}</b>
      <span>{system}</span>
      {age ? (
        <button className="emulator-save-age" onClick={save.onOpenSaves} type="button">
          <span className="is-long">{age.long}</span>
          <span className="is-short">{age.short}</span>
        </button>
      ) : null}
    </div>
  );
};

/** In fullscreen, this names the game. Otherwise it shows the save age in `saveAgeSlot`, on the game card. */
const PlayerHeading = ({
  fullscreen,
  saveAgeSlot,
  system,
  title,
  ...save
}: SaveAgeProps & { fullscreen: boolean; saveAgeSlot: HTMLElement | null; title: string; system: string }) => {
  if (fullscreen) return <PlayerTitleRow {...save} system={system} title={title} />;
  return saveAgeSlot ? createPortal(<CardSaveAge {...save} />, saveAgeSlot) : null;
};

export { PlayerHeading, PlayerTitleRow };
