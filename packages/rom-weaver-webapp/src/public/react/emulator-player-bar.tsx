import { Disc3, FastForward, Menu, Minimize, Pause, Play, Rewind, Save, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { triggerBrowserDownload } from "../../platform/browser/browser-download.ts";
import { listEmulatorStateSlots, type EmulatorStateSlot } from "../../storage/browser/emulator-saves.ts";
import { EMULATOR_STATES_CHANGED_EVENT } from "../../storage/browser/emulator-state-slots.ts";
import { join } from "./components/ds/cx.ts";
import type { EmulatorPlayerCommand, EmulatorPlayerState } from "./components/emulator-player-controls.ts";
import type { PlayerMenuData } from "./components/emulator-player-menu-script.ts";
import { EmulatorPlayerMenu, type PlayerMenuTab, type PlayerStatus } from "./emulator-player-menu.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

/** What the frame posts to the bar. */
type FrameMessage = {
  source?: string;
  kind: string;
  gameId?: string;
  state?: EmulatorPlayerState;
  data?: Uint8Array;
  format?: string;
  menu?: PlayerMenuData;
};

const downloadScreenshot = ({ data, format = "png" }: FrameMessage, fileName: string) => {
  if (!data) return undefined;
  const stem = fileName.replace(/\.[^.]*$/, "");
  return triggerBrowserDownload(new Blob([new Uint8Array(data)], { type: `image/${format}` }), `${stem}.${format}`, {
    interactive: true,
  });
};

type EmulatorPlayerBarProps = {
  /** Read when a message arrives or a command goes out, so it follows the mounted frame. */
  frameRef: RefObject<HTMLIFrameElement | null>;
  saveId: string;
  /** Names a downloaded screenshot. */
  fileName: string;
  storageEnabled: boolean;
  /** The player fills the screen, by the browser's own fullscreen or by the dialog that stands in for it. */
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
  className = "ghost",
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
    className={join("btn emulator-bar-btn", className)}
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
  const [player, setPlayer] = useState<EmulatorPlayerState>();
  const [menuTab, setMenuTab] = useState<PlayerMenuTab>();
  const [menuData, setMenuData] = useState<PlayerMenuData>();
  const [slots, setSlots] = useState<EmulatorStateSlot[]>([]);
  const [status, setStatus] = useState<PlayerStatus>({ text: "" });
  const [restartNeeded, setRestartNeeded] = useState(false);
  const focusGameRef = useRef(false);
  const thumbnails = useThumbnailUrls(slots);
  const menuOpen = menuTab !== undefined;

  /** `focus` hands the keyboard back to the game, after a pointer press only, so keyboard users stay on the bar. */
  const send = useCallback(
    (command: EmulatorPlayerCommand, value?: unknown, focus = false) => {
      const frame = frameRef.current;
      if (focus) frame?.focus({ preventScroll: true });
      frame?.contentWindow?.postMessage(
        { command, focus, gameId: saveId, kind: "player-command", source: "rom-weaver-emulator", value },
        "*",
      );
    },
    [frameRef, saveId],
  );
  const press = (event: MouseEvent, command: EmulatorPlayerCommand, value?: boolean | number | string) =>
    send(command, value, event.detail > 0);
  const fail = useCallback(
    (reason: unknown) => setStatus({ failed: true, text: reason instanceof Error ? reason.message : String(reason) }),
    [],
  );

  const refreshSlots = useCallback(async () => {
    try {
      setSlots(await listEmulatorStateSlots(saveId));
    } catch (reason) {
      setSlots([]);
      fail(reason);
    }
  }, [fail, saveId]);

  useEffect(() => {
    const handlers = new Map<string, (message: FrameMessage) => void>([
      ["menu-data", ({ menu }) => menu && setMenuData(menu)],
      ["player-state", ({ state }) => state && setPlayer(state)],
      ["rewind-saved", () => onRestartPlayer()],
      ["screenshot", (message) => void downloadScreenshot(message, fileName)?.catch(fail)],
      ["state-failed", () => setStatus({ failed: true, text: localizer.message("ui.player.stateFailed") })],
    ]);
    const receive = (event: MessageEvent) => {
      if (!frameRef.current || event.source !== frameRef.current.contentWindow) return;
      const data = event.data as FrameMessage | null;
      if (data?.source !== "rom-weaver-emulator" || data.gameId !== saveId) return;
      handlers.get(data.kind)?.(data);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [fail, fileName, frameRef, localizer, onRestartPlayer, saveId]);

  useEffect(() => {
    const changed = (event: Event) => {
      const { detail } = event as CustomEvent<{ gameId: string; ok: boolean; slot: number }>;
      if (detail.gameId !== saveId) return;
      setStatus(
        detail.ok
          ? { text: localizer.message("ui.player.stateSaved", { slot: detail.slot }) }
          : { failed: true, text: localizer.message("ui.player.stateFailed") },
      );
      // A failed save leaves the slots as they were, and the page already reports why it failed.
      if (detail.ok) void refreshSlots();
    };
    window.addEventListener(EMULATOR_STATES_CHANGED_EVENT, changed);
    return () => window.removeEventListener(EMULATOR_STATES_CHANGED_EVENT, changed);
  }, [localizer, refreshSlots, saveId]);

  useEffect(() => {
    if (menuTab === "states") void refreshSlots();
  }, [menuTab, refreshSlots]);

  // The game waits while its menu is up. The closing menu has let go of the page by the time this hands focus on.
  useEffect(() => {
    if (!menuOpen) return undefined;
    focusGameRef.current = false;
    send("menu-open");
    return () => send("menu-close", undefined, focusGameRef.current);
  }, [menuOpen, send]);

  const ready = Boolean(player);
  const canSaveState = player?.canSaveState === true;
  const discCount = player?.discCount ?? 1;
  const disc = player?.disc ?? 0;
  const volume = Math.round((player?.volume ?? 0) * 100);
  const openMenu = (tab: PlayerMenuTab) => {
    setStatus({ text: "" });
    setMenuTab(tab);
  };
  const closeMenu = useCallback((focusGame = false) => {
    focusGameRef.current = focusGame;
    setMenuTab(undefined);
  }, []);
  const nextDisc = () => send("disc", (disc + 1) % discCount);
  const toggleRewind = () => {
    onBeforeRestartPlayer();
    send("rewind-setting", !player?.rewind);
  };
  const restartPlayer = () => {
    onBeforeRestartPlayer();
    onRestartPlayer();
  };
  const holdRewind = (held: boolean) => send("rewind", held, !held);

  const playLabel = localizer.message(player?.paused ? "ui.player.play" : "ui.player.pause");
  const muteLabel = localizer.message(player?.muted ? "ui.player.unmute" : "ui.player.mute");
  const discLabel = localizer.message("ui.player.disc", { count: discCount, disc: disc + 1 });

  return (
    <>
      {menuTab ? (
        <EmulatorPlayerMenu
          data={menuData}
          fullscreen={fullscreen}
          onClose={closeMenu}
          onExitFullscreen={onExitFullscreen}
          onNextDisc={nextDisc}
          onRestartGame={() => {
            send("restart");
            closeMenu(true);
          }}
          onRestartNeeded={() => setRestartNeeded(true)}
          onRestartPlayer={restartPlayer}
          onTabChange={openMenu}
          onToggleRewind={toggleRewind}
          player={player}
          restartNeeded={restartNeeded}
          send={send}
          slots={slots}
          status={status}
          storageEnabled={storageEnabled}
          tab={menuTab}
          thumbnails={thumbnails}
        />
      ) : null}
      <div className="emulator-bar" role="toolbar" aria-label={localizer.message("ui.player.toolbar")}>
        <BarButton
          className="primary"
          disabled={!ready}
          label={playLabel}
          onClick={(event) => press(event, player?.paused ? "play" : "pause")}
        >
          {player?.paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
        </BarButton>
        {player?.rewind ? (
          <button
            aria-label={localizer.message("ui.player.rewind")}
            className="btn emulator-bar-btn ghost"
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
          <BarButton
            disabled={!ready}
            label={localizer.message("ui.player.states")}
            onClick={() => openMenu("states")}
            text={localizer.message("ui.player.states")}
          >
            <Save aria-hidden="true" />
          </BarButton>
        ) : null}
        <span className="emulator-bar-space" role="status">
          {menuOpen ? "" : status.text}
        </span>
        {discCount > 1 ? (
          <BarButton className="ghost is-wide" label={discLabel} onClick={nextDisc} text={String(disc + 1)}>
            <Disc3 aria-hidden="true" />
          </BarButton>
        ) : null}
        <BarButton
          className="ghost is-wide"
          disabled={!ready}
          label={muteLabel}
          onClick={(event) => press(event, "mute", !player?.muted)}
        >
          {player?.muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
        </BarButton>
        <span className="is-wide">
          <input
            aria-label={localizer.message("ui.player.volume")}
            className="emulator-bar-volume"
            disabled={!ready}
            max="100"
            min="0"
            onChange={(event) => send("volume", Number(event.currentTarget.value) / 100)}
            onPointerUp={() => send("volume", volume / 100, true)}
            type="range"
            value={volume}
          />
        </span>
        <BarButton
          disabled={!ready}
          className="ghost emulator-bar-menu"
          label={localizer.message("ui.player.menu")}
          onClick={() => openMenu("game")}
          text={localizer.message("ui.player.menu")}
        >
          <Menu aria-hidden="true" />
        </BarButton>
        {/* The header's button is out of reach while the player fills the screen. */}
        {fullscreen ? (
          <BarButton
            className="ghost emulator-pseudo-exit"
            label={localizer.message("ui.player.exitFullscreen")}
            onClick={onExitFullscreen}
          >
            <Minimize aria-hidden="true" />
          </BarButton>
        ) : null}
      </div>
    </>
  );
};

export { EmulatorPlayerBar };
