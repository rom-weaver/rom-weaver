import {
  Disc3,
  Ellipsis,
  FastForward,
  FolderOpen,
  Minimize,
  Pause,
  Play,
  Rewind,
  RotateCcw,
  Save,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useCallback, useEffect, useId, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { triggerBrowserDownload } from "../../platform/browser/browser-download.ts";
import { listEmulatorStateSlots, type EmulatorStateSlot } from "../../storage/browser/emulator-saves.ts";
import { EMULATOR_STATE_SLOTS, EMULATOR_STATES_CHANGED_EVENT } from "../../storage/browser/emulator-state-slots.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { join } from "./components/ds/cx.ts";
import { DropdownSelect } from "./components/ds/dropdown-select.tsx";
import type { EmulatorPlayerCommand, EmulatorPlayerState } from "./components/emulator-player-controls.ts";
import { useUiLocalizer } from "./settings-context.tsx";

const FAST_FORWARD_RATIOS = ["1.5", "2.0", "3.0", "5.0", "10.0", "unlimited"];
const SLOTS = Array.from({ length: EMULATOR_STATE_SLOTS }, (_, index) => index + 1);

type Panel = "load" | "more" | "save";

type EmulatorPlayerBarProps = {
  /** Read when a message arrives or a command goes out, so it follows the mounted frame. */
  frameRef: RefObject<HTMLIFrameElement | null>;
  saveId: string;
  /** Names a downloaded screenshot. */
  fileName: string;
  storageEnabled: boolean;
  fullscreen: boolean;
  onExitFullscreen: () => void;
  /** Runs on the press that changes rewind, while the browser still counts it as a user action. */
  onBeforeRestartPlayer: () => void;
  /** Mounts a fresh player, which is the only way the core picks up a changed rewind setting. */
  onRestartPlayer: () => void;
};

/** Thumbnails are stored as image bytes; each gets an object URL for as long as the list shows it. */
const useThumbnailUrls = (slots: readonly EmulatorStateSlot[]) => {
  const [urls, setUrls] = useState<Record<number, string>>({});
  useEffect(() => {
    if (typeof URL.createObjectURL !== "function") return undefined;
    const next = Object.fromEntries(
      slots.flatMap(({ slot, thumbnail }) =>
        thumbnail ? [[slot, URL.createObjectURL(new Blob([new Uint8Array(thumbnail)]))] as const] : [],
      ),
    );
    setUrls(next);
    return () => {
      for (const url of Object.values(next)) URL.revokeObjectURL(url);
    };
  }, [slots]);
  return urls;
};

const BarButton = ({
  children,
  className,
  label,
  onClick,
  pressed,
  disabled,
  text,
}: {
  children: ReactNode;
  className?: string;
  label: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  pressed?: boolean;
  disabled?: boolean;
  text?: string;
}) => (
  <button
    aria-label={label}
    aria-pressed={pressed}
    className={join("emulator-bar-btn", className)}
    disabled={disabled}
    onClick={onClick}
    title={label}
    type="button"
  >
    {children}
    {text ? <span className="emulator-bar-text">{text}</span> : null}
  </button>
);

const EmulatorPlayerBar = ({
  frameRef,
  saveId,
  fileName,
  storageEnabled,
  fullscreen,
  onExitFullscreen,
  onBeforeRestartPlayer,
  onRestartPlayer,
}: EmulatorPlayerBarProps) => {
  const localizer = useUiLocalizer();
  const id = useId();
  const [player, setPlayer] = useState<EmulatorPlayerState>();
  const [panel, setPanel] = useState<Panel>();
  const [slots, setSlots] = useState<EmulatorStateSlot[]>([]);
  const [status, setStatus] = useState("");
  const [confirmRestart, setConfirmRestart] = useState(false);
  const thumbnails = useThumbnailUrls(slots);

  /** `focus` hands the keyboard back to the game, after a pointer press only, so keyboard users stay on the bar. */
  const send = useCallback(
    (command: EmulatorPlayerCommand, value?: boolean | number | string, focus = false) => {
      const frame = frameRef.current;
      if (focus) frame?.focus();
      frame?.contentWindow?.postMessage(
        { command, focus, gameId: saveId, kind: "player-command", source: "rom-weaver-emulator", value },
        "*",
      );
    },
    [frameRef, saveId],
  );
  const press = (event: MouseEvent, command: EmulatorPlayerCommand, value?: boolean | number | string) => {
    setConfirmRestart(false);
    send(command, value, event.detail > 0);
  };

  const refreshSlots = useCallback(async () => {
    try {
      setSlots(await listEmulatorStateSlots(saveId));
    } catch (reason) {
      setSlots([]);
      setStatus(reason instanceof Error ? reason.message : String(reason));
    }
  }, [saveId]);

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (!frameRef.current || event.source !== frameRef.current.contentWindow) return;
      const data = event.data as {
        source?: string;
        kind?: string;
        gameId?: string;
        state?: EmulatorPlayerState;
        data?: Uint8Array;
        format?: string;
      } | null;
      if (data?.source !== "rom-weaver-emulator" || data.gameId !== saveId) return;
      if (data.kind === "player-state" && data.state) setPlayer(data.state);
      if (data.kind === "state-failed") setStatus(localizer.message("ui.player.stateFailed"));
      if (data.kind === "rewind-saved") onRestartPlayer();
      if (data.kind === "screenshot" && data.data) {
        const format = data.format || "png";
        const stem = fileName.replace(/\.[^.]*$/, "");
        void triggerBrowserDownload(
          new Blob([new Uint8Array(data.data)], { type: `image/${format}` }),
          `${stem}.${format}`,
          {
            interactive: true,
          },
        ).catch((reason: unknown) => setStatus(reason instanceof Error ? reason.message : String(reason)));
      }
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [fileName, frameRef, localizer, onRestartPlayer, saveId]);

  useEffect(() => {
    const changed = (event: Event) => {
      const { detail } = event as CustomEvent<{ gameId: string; ok: boolean; slot: number }>;
      if (detail.gameId !== saveId) return;
      setStatus(
        detail.ok
          ? localizer.message("ui.player.stateSaved", { slot: detail.slot })
          : localizer.message("ui.player.stateFailed"),
      );
      // A failed save leaves the slots as they were, and the page already reports why it failed.
      if (detail.ok) void refreshSlots();
    };
    window.addEventListener(EMULATOR_STATES_CHANGED_EVENT, changed);
    return () => window.removeEventListener(EMULATOR_STATES_CHANGED_EVENT, changed);
  }, [localizer, refreshSlots, saveId]);

  useEffect(() => {
    if (panel === "save" || panel === "load") void refreshSlots();
  }, [panel, refreshSlots]);

  const ready = Boolean(player);
  const canSaveState = player?.canSaveState === true;
  const discCount = player?.discCount ?? 1;
  const disc = player?.disc ?? 0;
  const volume = Math.round((player?.volume ?? 0) * 100);
  const togglePanel = (next: Panel) => {
    setConfirmRestart(false);
    setStatus("");
    setPanel((current) => (current === next ? undefined : next));
  };
  const restart = (event: MouseEvent) => {
    if (!confirmRestart) {
      setConfirmRestart(true);
      return;
    }
    press(event, "restart");
    setPanel(undefined);
  };
  const nextDisc = (event: MouseEvent) => press(event, "disc", (disc + 1) % discCount);
  const toggleRewind = () => {
    onBeforeRestartPlayer();
    send("rewind-setting", !player?.rewind);
  };
  const holdRewind = (held: boolean) => send("rewind", held, !held);

  const playLabel = localizer.message(player?.paused ? "ui.player.play" : "ui.player.pause");
  const muteLabel = localizer.message(player?.muted ? "ui.player.unmute" : "ui.player.mute");
  const restartLabel = localizer.message(confirmRestart ? "ui.player.restartConfirm" : "ui.player.restart");
  const discLabel = localizer.message("ui.player.disc", { count: discCount, disc: disc + 1 });
  const volumeSlider = (inputId?: string) => (
    <input
      aria-label={localizer.message("ui.player.volume")}
      className="emulator-bar-volume"
      disabled={!ready}
      id={inputId}
      max="100"
      min="0"
      onChange={(event) => send("volume", Number(event.currentTarget.value) / 100)}
      onPointerUp={() => send("volume", volume / 100, true)}
      type="range"
      value={volume}
    />
  );

  return (
    <div
      className="emulator-bar"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !panel) return;
        // Escape would otherwise also close the fallback fullscreen dialog.
        event.preventDefault();
        event.stopPropagation();
        setPanel(undefined);
      }}
      role="toolbar"
      aria-label={localizer.message("ui.player.toolbar")}
    >
      {panel ? (
        <div className="emulator-bar-panel">
          <div className="emulator-bar-panel-head">
            <strong>
              {localizer.message(
                panel === "more" ? "ui.player.more" : panel === "save" ? "ui.player.saveTitle" : "ui.player.loadTitle",
              )}
            </strong>
            <button className="btn slim ghost" onClick={() => setPanel(undefined)} type="button">
              {localizer.message("ui.player.close")}
            </button>
          </div>
          {status ? <p role="status">{status}</p> : null}
          {panel === "more" ? (
            <div className="emulator-bar-menu">
              <div className="emulator-bar-narrow">
                <button onClick={restart} type="button">
                  {restartLabel}
                </button>
                <button onClick={(event) => press(event, "mute", !player?.muted)} type="button">
                  {muteLabel}
                </button>
                <label htmlFor={`${id}-volume`}>
                  {localizer.message("ui.player.volume")}
                  {volumeSlider(`${id}-volume`)}
                </label>
                {discCount > 1 ? (
                  <button onClick={nextDisc} type="button">
                    {discLabel}
                  </button>
                ) : null}
              </div>
              <button onClick={(event) => press(event, "controls")} type="button">
                {localizer.message("ui.player.controls")}
              </button>
              <button onClick={(event) => press(event, "cheats")} type="button">
                {localizer.message("ui.player.cheats")}
              </button>
              <button onClick={(event) => press(event, "settings")} type="button">
                {localizer.message(player?.settingsOpen ? "ui.player.closeSettings" : "ui.player.settings")}
              </button>
              {player?.shaders.length ? (
                <label htmlFor={`${id}-filter`}>
                  {localizer.message("ui.player.filter")}
                  <DropdownSelect
                    className="select"
                    id={`${id}-filter`}
                    onChange={(event) => send("shader", event.currentTarget.value)}
                    value={player.shader}
                  >
                    <option value="disabled">{localizer.message("ui.player.filterNone")}</option>
                    {player.shaders.map((shader) => (
                      <option key={shader} value={shader}>
                        {shader.replace(/\.glslp?$/, "")}
                      </option>
                    ))}
                  </DropdownSelect>
                </label>
              ) : null}
              <label htmlFor={`${id}-speed`}>
                {localizer.message("ui.player.speed")}
                <DropdownSelect
                  className="select"
                  id={`${id}-speed`}
                  onChange={(event) => send("fast-forward-ratio", event.currentTarget.value)}
                  value={player?.fastForwardRatio ?? "3.0"}
                >
                  {FAST_FORWARD_RATIOS.map((ratio) => (
                    <option key={ratio} value={ratio}>
                      {ratio === "unlimited" ? localizer.message("ui.player.unlimited") : `${Number(ratio)}×`}
                    </option>
                  ))}
                </DropdownSelect>
              </label>
              <button onClick={toggleRewind} type="button">
                {localizer.message(player?.rewind ? "ui.player.rewindOff" : "ui.player.rewindOn")}
              </button>
              <button onClick={(event) => press(event, "screenshot")} type="button">
                {localizer.message("ui.player.screenshot")}
              </button>
              <button onClick={(event) => press(event, "store-save")} type="button">
                {localizer.message("ui.player.storeSave")}
              </button>
            </div>
          ) : storageEnabled ? (
            <ul className="emulator-bar-slots">
              {SLOTS.map((slot) => {
                const entry = slots.find((candidate) => candidate.slot === slot);
                return (
                  <li key={slot}>
                    <button
                      disabled={panel === "load" && !entry}
                      onClick={(event) => {
                        press(event, panel === "save" ? "save-state" : "load-state", slot);
                        if (panel === "load") setPanel(undefined);
                      }}
                      type="button"
                    >
                      <span className="emulator-bar-thumb">
                        {thumbnails[slot] ? <img alt="" src={thumbnails[slot]} /> : null}
                      </span>
                      <strong>{localizer.message("ui.player.slot", { slot })}</strong>
                      <span>
                        {entry
                          ? entry.savedAt
                            ? new Date(entry.savedAt).toLocaleString(localizer.locale, {
                                dateStyle: "short",
                                timeStyle: "short",
                              })
                            : formatByteSize(entry.size)
                          : localizer.message("ui.player.emptySlot")}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p>{localizer.message("ui.player.storageOff")}</p>
          )}
        </div>
      ) : null}
      <BarButton
        className="is-main"
        disabled={!ready}
        label={playLabel}
        onClick={(event) => press(event, player?.paused ? "play" : "pause")}
      >
        {player?.paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
      </BarButton>
      <BarButton
        className="is-wide"
        disabled={!ready}
        label={restartLabel}
        onClick={restart}
        text={confirmRestart ? restartLabel : undefined}
      >
        <RotateCcw aria-hidden="true" />
      </BarButton>
      {player?.rewind ? (
        <button
          aria-label={localizer.message("ui.player.rewind")}
          className="emulator-bar-btn"
          onBlur={() => holdRewind(false)}
          onKeyDown={(event) => {
            if (!event.repeat && (event.key === " " || event.key === "Enter")) send("rewind", true);
          }}
          onKeyUp={(event) => {
            if (event.key === " " || event.key === "Enter") send("rewind", false);
          }}
          onPointerCancel={() => holdRewind(false)}
          onPointerDown={() => send("rewind", true)}
          onPointerLeave={(event) => {
            if (event.buttons) holdRewind(false);
          }}
          onPointerUp={() => holdRewind(false)}
          title={localizer.message("ui.player.rewind")}
          type="button"
        >
          <Rewind aria-hidden="true" />
        </button>
      ) : null}
      <BarButton
        disabled={!ready}
        label={localizer.message("ui.player.fastForward")}
        onClick={(event) => press(event, "fast-forward", !player?.fastForward)}
        pressed={player?.fastForward ?? false}
      >
        <FastForward aria-hidden="true" />
      </BarButton>
      {!ready || canSaveState ? (
        <>
          <BarButton
            disabled={!ready}
            label={localizer.message("ui.player.saveState")}
            onClick={() => togglePanel("save")}
            pressed={panel === "save"}
            text={localizer.message("ui.player.save")}
          >
            <Save aria-hidden="true" />
          </BarButton>
          <BarButton
            disabled={!ready}
            label={localizer.message("ui.player.loadState")}
            onClick={() => togglePanel("load")}
            pressed={panel === "load"}
            text={localizer.message("ui.player.load")}
          >
            <FolderOpen aria-hidden="true" />
          </BarButton>
        </>
      ) : null}
      <span className="emulator-bar-space" role="status">
        {panel ? "" : status}
      </span>
      {discCount > 1 ? (
        <BarButton className="is-wide" label={discLabel} onClick={nextDisc} text={String(disc + 1)}>
          <Disc3 aria-hidden="true" />
        </BarButton>
      ) : null}
      <BarButton
        className="is-wide"
        disabled={!ready}
        label={muteLabel}
        onClick={(event) => press(event, "mute", !player?.muted)}
      >
        {player?.muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
      </BarButton>
      <span className="is-wide">{volumeSlider()}</span>
      <BarButton
        disabled={!ready}
        label={localizer.message("ui.player.more")}
        onClick={() => togglePanel("more")}
        pressed={panel === "more"}
      >
        <Ellipsis aria-hidden="true" />
      </BarButton>
      {/* The header's button is out of reach while the player fills the screen. */}
      {fullscreen ? (
        <BarButton label={localizer.message("ui.player.exitFullscreen")} onClick={onExitFullscreen}>
          <Minimize aria-hidden="true" />
        </BarButton>
      ) : null}
    </div>
  );
};

export { EmulatorPlayerBar };
