import { Play, RotateCcw, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import type { Localizer } from "../../presentation/localization/index.ts";
import { EMULATOR_SYSTEMS } from "../../storage/browser/emulator-settings-schema.ts";
import { CopyDetailsButton } from "./components/ds/copy-details-button.tsx";
import { join } from "./components/ds/cx.ts";
import { FileProgress } from "./components/ds/feedback.tsx";
import { isWiiPlatform } from "./components/emulatorjs.ts";
import { padSystem } from "./emulator-pad-layouts.ts";
import type { EmulatorSessionEntry } from "./emulator-session-store.ts";
import { readHasInGameSave } from "./emulator-stopped-game.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import type { PlayerStatus } from "./use-player-status.ts";

/** Systems better known by a short name than by the one in the settings. */
const SHORT_SYSTEM_NAMES: Readonly<Record<string, string>> = { nes: "NES", snes: "SNES" };

const systemName = (core: string, wii: boolean) => {
  const system = padSystem(core, wii);
  return (
    SHORT_SYSTEM_NAMES[system] ?? EMULATOR_SYSTEMS.find((entry) => entry.system === system)?.label ?? core.toUpperCase()
  );
};

type StatusGame = { core: string; fileName: string; wii: boolean };

/** Why the player ended, and the one step that helps. */
const describePlayerEnd = (localizer: Localizer, status: PlayerStatus | undefined, game: StatusGame) => {
  if (status?.phase === "crashed") return { summary: localizer.message("ui.player.crashed.title") };
  if (status?.phase !== "failed") return undefined;
  const connection = localizer.message("ui.test.playerFailed.detail");
  const didNotStart = localizer.message("ui.player.failed.title");
  switch (status.reason) {
    case "core":
      return {
        detail: status.detail,
        needsOtherRom: true,
        summary: localizer.message("ui.player.failed.core"),
      };
    case "game":
      return {
        detail: localizer.message("ui.player.failed.game", {
          fileName: game.fileName,
          system: systemName(game.core, game.wii),
        }),
        needsOtherRom: true,
        summary: didNotStart,
      };
    case "download":
      return { detail: connection, summary: localizer.message("ui.player.failed.download") };
    case "loader":
      return { detail: connection, summary: localizer.message("ui.test.playerFailed.summary") };
    default:
      return { detail: localizer.message("ui.player.failed.start"), summary: didNotStart };
  }
};

const describeGameEnd = (
  localizer: Localizer,
  status: PlayerStatus | undefined,
  game: EmulatorSessionEntry | null | undefined,
  core: string | null | undefined,
) =>
  game && core
    ? describePlayerEnd(localizer, status, { core, fileName: game.fileName, wii: isWiiPlatform(game.platform) })
    : undefined;

/** Lies outside the card's place, which is in the dialog that stands in for fullscreen and is closed otherwise. */
const PlayerEndAnnouncement = ({ end }: { end: ReturnType<typeof describePlayerEnd> }) =>
  end ? (
    <p className="sr-only" role="alert">
      {[end.summary, end.detail].filter(Boolean).join(" ")}
    </p>
  ) : null;

const LOADING_LABELS = {
  download: "ui.player.loading.download",
  start: "ui.player.loading.start",
  unpack: "ui.player.loading.unpack",
} as const;

/** Says that the save is safe, but only once storage confirms that there is one. */
const KeptSaveLine = ({ saveId }: { saveId: string }) => {
  const localizer = useUiLocalizer();
  const [hasSave, setHasSave] = useState(false);
  useEffect(() => {
    let current = true;
    void readHasInGameSave(saveId).then((found) => {
      if (current) setHasSave(found);
    });
    return () => {
      current = false;
    };
  }, [saveId]);
  return hasSave ? <p>{localizer.message("ui.player.crashed.saved")}</p> : null;
};

type PlayerStatusViewProps = {
  game: StatusGame;
  onChooseRom: () => void;
  onPlay: () => void;
  /** Mounts a fresh player for the same game. */
  onRestart: () => void;
  saveId: string;
  status: PlayerStatus | undefined;
};

const PlayerEndCard = ({ game, onChooseRom, onRestart, saveId, status }: Omit<PlayerStatusViewProps, "onPlay">) => {
  const localizer = useUiLocalizer();
  const end = describePlayerEnd(localizer, status, game);
  if (!end) return null;
  const crashed = status?.phase === "crashed";
  return (
    <div className="emulator-stopped-card">
      <h3>{end.summary}</h3>
      {end.detail ? <p>{end.detail}</p> : null}
      {crashed ? <KeptSaveLine saveId={saveId} /> : null}
      <div className="emulator-stopped-actions">
        {end.needsOtherRom ? (
          <button className="btn primary" onClick={onChooseRom} type="button">
            <Upload aria-hidden="true" />
            {localizer.message("ui.wrongRom.choose")}
          </button>
        ) : (
          <button className="btn primary" onClick={onRestart} type="button">
            <RotateCcw aria-hidden="true" />
            {localizer.message(crashed ? "ui.player.crashed.startAgain" : "ui.storageFull.tryAgain")}
          </button>
        )}
      </div>
      <CopyDetailsButton text={[end.summary, end.detail].filter(Boolean).join(" ")} />
    </div>
  );
};

/**
 * Lies over the player while there is no game to see: its loading, the wait for a tap, a start that failed, and a
 * crash. EmulatorJS's own versions of these stay hidden under it.
 */
const PlayerStatusView = ({ onPlay, ...props }: PlayerStatusViewProps) => {
  const localizer = useUiLocalizer();
  const { game, status } = props;
  if (!status || status.phase === "running") return null;
  return (
    <div className={join("emulator-status", status.phase === "crashed" && "is-crashed")}>
      {status.phase === "loading" ? (
        <FileProgress
          indeterminate={status.percent === undefined}
          label={localizer.message(LOADING_LABELS[status.step], { system: systemName(game.core, game.wii) })}
          percent={status.percent}
          value={status.percent === undefined ? "" : `${status.percent}%`}
        />
      ) : null}
      {status.phase === "waiting" ? (
        <button className="btn primary" onClick={onPlay} type="button">
          <Play aria-hidden="true" />
          {localizer.message("ui.keptRoms.play")}
        </button>
      ) : null}
      <PlayerEndCard {...props} />
    </div>
  );
};

export { describeGameEnd, PlayerEndAnnouncement, PlayerStatusView };
