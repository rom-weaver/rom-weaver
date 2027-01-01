import { ArrowLeft } from "lucide-react";
import { type CSSProperties, type Ref, type RefCallback, type RefObject, useRef, useState } from "react";
import {
  createDefaultEmulatorSettingsStore,
  EMULATOR_SYSTEMS,
  resolveEmulatorSettings,
  resolveInheritedControls,
  type EmulatorAspectRatio,
  type EmulatorSettingsStore,
  type ResolvedEmulatorSettings,
} from "../../storage/browser/emulator-settings-schema.ts";
import { useEmulatorSettings } from "../../storage/browser/emulator-settings.ts";
import { areAlphaToolsEnabled } from "../../lib/alpha-tools.ts";
import { installPspMemoryStickHost } from "../../storage/browser/psp-memory-stick.ts";
import { ACCENTS, DEFAULT_ACCENT } from "../../webapp/accent-palette.mjs";
import { join } from "./components/ds/cx.ts";
import {
  createEmulatorDocument,
  type createEmulatorGameIdentity,
  type EmulatorDocumentOptions,
} from "./components/emulator-document.ts";
import {
  emulatorAssetUrl,
  emulatorBiosUrl,
  emulatorSystemZipUrl,
  isWiiPlatform,
  mapLocaleToEmulatorJsLanguage,
  N3DS_CORE,
  PS2_CORE,
  coreKeepsSaveList,
  resolveEmulatorAspectCss,
} from "./components/emulatorjs.ts";
import { prepareEmulatorAudioContext } from "./emulator-audio-context.ts";
import { useCloseConfirm } from "./emulator-close-confirm.tsx";
import { EmulatorPlayerBar } from "./emulator-player-bar.tsx";
import { padSystem, type PadSystem } from "./emulator-pad-layouts.ts";
import { PlayerStatusView } from "./emulator-player-status-view.tsx";
import { PlayerToastView, useIsToastBehindMenu, type usePlayerToast } from "./emulator-player-toast.tsx";
import { PlayerHeading } from "./emulator-player-title.tsx";
import type { EmulatorSessionEntry } from "./emulator-session-store.ts";
import type { useStoppedGame } from "./emulator-stopped-game.ts";
import { StoppedView } from "./emulator-stopped-view.tsx";
import { NetplayHostPanel } from "./netplay-host-panel.tsx";
import { useRomWeaverSettings } from "./settings-context.tsx";
import { PlayerPlaceholder } from "./emulator-test-view-parts.tsx";
import { useNetplayHost } from "./use-netplay-host.ts";
import { usePlayerMenu } from "./use-player-menu.ts";
import { isPlayerOver, type PlayerStatus } from "./use-player-status.ts";
import { useStartupRecovery } from "./use-startup-recovery.ts";

const THEME_COLORS = {
  dark: { backgroundColor: "#13120f", backgroundInk: "#edf0f5" },
  light: { backgroundColor: "#ece9e1", backgroundInk: "#1a1d22" },
} as const;

const readThemeColors = () => {
  const theme = typeof document === "undefined" ? "dark" : document.documentElement.getAttribute("data-theme");
  return theme === "light" ? THEME_COLORS.light : THEME_COLORS.dark;
};

const readAccentColors = () => {
  const accent = typeof document === "undefined" ? null : document.documentElement.getAttribute("data-accent");
  return (
    ACCENTS.find((entry) => entry.value === accent) ??
    ACCENTS.find((entry) => entry.value === DEFAULT_ACCENT) ?? { swatch: "#e87208", threadInk: "#1c1206" }
  );
};

const controlSchemeFor = (core: string, wii: boolean): string | undefined => {
  const system = padSystem(core, wii);
  return EMULATOR_SYSTEMS.find((entry) => entry.system === system)?.controlScheme;
};

const inheritedControlsFor = (store: EmulatorSettingsStore, checksum: string, system: PadSystem) => {
  const sha1 = checksum.toLowerCase();
  const game = store.games[sha1];
  const withSystem =
    game?.system || system === "generic"
      ? store
      : {
          ...store,
          games: { ...store.games, [sha1]: { ...(game ?? { updatedAt: 0 }), system } },
        };
  return resolveInheritedControls(withSystem, { kind: "game", sha1 });
};

type LaunchSnapshot = {
  playerKey: string;
  srcDoc?: string;
  aspectRatio: EmulatorAspectRatio;
  aspect: { aspectRatio: string; stretch: boolean };
};

type LaunchInput = {
  playerKey: string;
  gameUrl: string | null;
  core: string;
  gameName: string;
  gameId: number;
  saveId: string;
  fileName: string;
  fdsBios: boolean;
  msu1Files?: Record<string, string>;
  wii: boolean;
  checksum: string;
  language: string;
  settingsStore: EmulatorSettingsStore;
  resolved: ResolvedEmulatorSettings;
};

const documentOptionsFor = (input: LaunchInput, system: PadSystem): EmulatorDocumentOptions => {
  const { core, language, resolved, settingsStore, wii } = input;
  const theme = readThemeColors();
  const accent = readAccentColors();
  return {
    aspectRatio: resolved.aspectRatio,
    backgroundColor: theme.backgroundColor,
    backgroundInk: theme.backgroundInk,
    biosUrl: emulatorBiosUrl(core, input.fdsBios),
    cheats: resolved.cheats,
    color: accent.swatch,
    colorInk: accent.threadInk,
    controlScheme: controlSchemeFor(core, wii),
    defaultControls: resolved.controls,
    defaultOptions: resolved.options,
    gameId: input.gameId,
    gameLabel: input.fileName,
    inheritedControls: inheritedControlsFor(settingsStore, input.checksum, system),
    language,
    msu1Files: input.msu1Files,
    muted: resolved.muted,
    saveId: input.saveId,
    systemZipUrl: emulatorSystemZipUrl(core),
    volume: resolved.volume,
    wii,
  };
};

const createLaunchSnapshot = (input: LaunchInput): LaunchSnapshot => {
  const { core, gameName, resolved, wii } = input;
  const system = padSystem(core, wii);
  // Here, so that every route that starts a player has it.
  if (core === "psp") installPspMemoryStickHost();
  const options = documentOptionsFor(input, system);
  const srcDoc = input.gameUrl
    ? createEmulatorDocument(emulatorAssetUrl("emulatorjs/data/"), input.gameUrl, gameName, core, options)
    : undefined;
  return {
    aspect: resolveEmulatorAspectCss(core, resolved.aspectRatio),
    aspectRatio: resolved.aspectRatio,
    playerKey: input.playerKey,
    srcDoc,
  };
};

const useLaunchSnapshot = (input: LaunchInput, mounted: boolean) => {
  const ref = useRef<(LaunchSnapshot & { mounted: boolean }) | null>(null);
  if (ref.current?.playerKey !== input.playerKey || (mounted && !ref.current.mounted)) {
    ref.current = { ...createLaunchSnapshot(input), mounted };
  }
  ref.current.mounted = mounted;
  return ref.current;
};

const emulatorLanguage = (settings: unknown): string => {
  const language = (settings as { language?: unknown }).language;
  return mapLocaleToEmulatorJsLanguage(typeof language === "string" ? language : "en");
};

const stoppedPlace = (stopped: ReturnType<typeof useStoppedGame>["stopped"]) => {
  if (!(stopped?.resume && stopped.kind !== "saved")) return undefined;
  return { data: stopped.resume, thumbnail: stopped.thumbnail };
};

const PlayerHeaderButtons = ({
  hasBar,
  onStop,
  source,
}: {
  hasBar: boolean;
  onStop: () => void;
  source: EmulatorSessionEntry["source"];
}) => (
  <div className="step-head-buttons">
    {source === "apply" ? (
      <a className="btn ghost slim" href="apply-patch">
        <ArrowLeft aria-hidden="true" /> Back to Apply
      </a>
    ) : null}
    {/* A game without a player has no bar to stop it from. */}
    {hasBar ? null : (
      <button className="btn ghost slim" onClick={onStop} type="button">
        Stop
      </button>
    )}
  </div>
);

/** The card over a player that ended says what happened. A short message about it would say it twice. */
const toastBeside = (status: PlayerStatus | undefined, toast: ReturnType<typeof usePlayerToast>["toast"]) =>
  isPlayerOver(status) && !toast?.undo ? undefined : toast;

type EmulatorPlayerProps = {
  core: string;
  dialogRef: Ref<HTMLDialogElement>;
  fdsBios: boolean;
  fullscreen: boolean;
  game: EmulatorSessionEntry;
  /** Null while the player restarts. */
  gameUrl: string | null;
  identity: ReturnType<typeof createEmulatorGameIdentity>;
  iframeRef: RefObject<HTMLIFrameElement | null>;
  msu1Files: Record<string, string> | undefined;
  /** The way out of a game that the core refused. */
  onChooseRom: () => void;
  onFrameLoad: () => void;
  onRestartPlayer: () => void;
  onToggleFullscreen: () => void;
  /** The element over the game picture that the save offer is portalled into. */
  offerSlotRef: RefCallback<HTMLDivElement>;
  /** Holds the menu's copies from other versions of the game. */
  onCopySlot: (element: HTMLElement | null) => void;
  onImportSave: (file: File) => void;
  onRestartWithSave: () => void;
  playerToast: ReturnType<typeof usePlayerToast>;
  playerStatus: PlayerStatus | undefined;
  pseudoFullscreen: boolean;
  registerFrame: RefCallback<HTMLIFrameElement>;
  /** Where the game card above the player shows when the game was last saved. */
  saveAgeSlot: HTMLElement | null;
  savePreviewRevision: number;
  /** The element that goes fullscreen: the game picture, the player bar and, in fullscreen, the title. */
  shellRef: RefObject<HTMLDivElement | null>;
  stoppedGame: ReturnType<typeof useStoppedGame>;
  storageEnabled: boolean;
  touch: boolean;
};

/**
 * The player: the picture and whatever lies over it, and the controls. The whole of it goes fullscreen, with a title.
 * Where the browser has no fullscreen, a dialog stands in for it. It stays mounted while the game restarts or is
 * stopped, so fullscreen does too.
 */
const EmulatorPlayer = ({
  core,
  dialogRef,
  fdsBios,
  fullscreen,
  game,
  gameUrl,
  identity,
  iframeRef,
  msu1Files,
  onChooseRom,
  onFrameLoad,
  onRestartPlayer,
  onToggleFullscreen,
  offerSlotRef,
  onCopySlot,
  onImportSave,
  onRestartWithSave,
  playerToast,
  playerStatus,
  pseudoFullscreen,
  registerFrame,
  saveAgeSlot,
  savePreviewRevision,
  shellRef,
  stoppedGame,
  storageEnabled,
  touch,
}: EmulatorPlayerProps) => {
  const playerKey = `${game.id}:${gameUrl}:${savePreviewRevision}`;
  const uiSettings = useRomWeaverSettings();
  const emulatorSettings = useEmulatorSettings();
  const wii = isWiiPlatform(game.platform);
  const checksum = identity.checksum || game.checksum || "";
  const settingsTarget = { core, sha1: checksum, system: padSystem(core, wii) };
  const userSettings = resolveEmulatorSettings(emulatorSettings, settingsTarget);
  const attempt = useStartupRecovery({
    // Public bug reports include this log, so it has no file name or cheat text.
    details: { core, settings: { ...userSettings, cheats: userSettings.cheats.length } },
    iframeRef,
    playerKey,
    saveId: identity.saveId,
    showToast: playerToast.showToast,
  });
  // The last try leaves out the stored settings without changing them.
  const settingsStore = attempt === 2 ? createDefaultEmulatorSettingsStore() : emulatorSettings;
  // Sound stays as the user left it. Sound cannot stop a game.
  // A muted game MUST NOT turn loud.
  const resolvedSettings =
    attempt === 2
      ? {
          ...resolveEmulatorSettings(settingsStore, settingsTarget),
          muted: userSettings.muted,
          volume: userSettings.volume,
        }
      : userSettings;
  const launchKey = `${playerKey}:${attempt}`;
  const language = emulatorLanguage(uiSettings);
  // No player while the game is stopped, or while its stop state is looked up.
  const mounted = !(stoppedGame.checking || stoppedGame.stopped);
  const launch = useLaunchSnapshot(
    {
      checksum,
      core,
      fdsBios,
      fileName: game.fileName,
      gameId: identity.gameId,
      gameName: identity.gameName,
      gameUrl,
      language,
      msu1Files,
      playerKey: launchKey,
      resolved: resolvedSettings,
      saveId: identity.saveId,
      settingsStore,
      wii,
    },
    mounted,
  );
  const menuState = usePlayerMenu(playerKey, identity.saveId);
  const isToastBehindMenu = useIsToastBehindMenu(Boolean(menuState.menu), playerToast.toast);
  const [menuHost, setMenuHost] = useState<HTMLDivElement | null>(null);
  const [padHost, setPadHost] = useState<HTMLDivElement | null>(null);
  const { stopped, stopKey } = stoppedGame;
  const closeConfirm = useCloseConfirm({
    // Closing from fullscreen leaves fullscreen.
    onClose: () => {
      if (fullscreen || pseudoFullscreen) onToggleFullscreen();
    },
    stoppedGame,
    storageEnabled,
  });
  const netplay = useNetplayHost({
    core,
    frameRef: iframeRef,
    playerKey: mounted ? launchKey : "stopped",
    showToast: playerToast.showToast,
    wii,
  });
  const menuGame = {
    checksum,
    core,
    fileName: game.fileName,
    frameRef: iframeRef,
    // With storage off or full, only the stopped view holds the place.
    heldPlace: stoppedPlace(stopped),
    launchedAspectRatio: launch.aspectRatio,
    netplay: areAlphaToolsEnabled()
      ? { isHosting: Boolean(netplay.hosting), toggle: netplay.hosting ? netplay.end : netplay.start }
      : undefined,
    onCopySlot,
    onImportSave,
    platform: game.platform,
    onRestartWithSave: () => {
      prepareEmulatorAudioContext(identity.gameName);
      onRestartWithSave();
    },
    resumeWith: stoppedGame.resumeWith,
    saveId: identity.saveId,
    showToast: playerToast.showToast,
    stopKey,
    wii,
  };
  return (
    <>
      <dialog className="emulator-fullscreen-dialog" ref={dialogRef}>
        <div
          className={join(
            "emulator-player-shell",
            fullscreen && "is-fullscreen",
            pseudoFullscreen && "is-pseudo-fullscreen",
          )}
          ref={shellRef}
        >
          <PlayerHeading
            fullscreen={fullscreen}
            onOpenSaves={() => menuState.open("menu", "save")}
            saveId={identity.saveId}
            saveAgeSlot={saveAgeSlot}
            hasSaveList={coreKeepsSaveList(core)}
            system={game.platform || core.toUpperCase()}
            title={game.fileName}
          />
          <div className={join("emulator-player-stage", menuState.menu && "has-menu")}>
            <div
              className={join(
                "emulator-player-frame",
                (core === PS2_CORE || core === N3DS_CORE) && "has-two-sticks",
                launch.aspect.stretch && "is-stretch",
              )}
              style={{ "--emulator-aspect": launch.aspect.aspectRatio } as CSSProperties}
            >
              {mounted && gameUrl ? (
                <iframe
                  allow="autoplay; fullscreen; gamepad"
                  allowFullScreen
                  data-start-attempt={attempt}
                  key={launchKey}
                  // The view can be hidden before the player exists to hear about it.
                  onLoad={onFrameLoad}
                  ref={registerFrame}
                  referrerPolicy="no-referrer"
                  srcDoc={launch.srcDoc}
                  title={`EmulatorJS test for ${game.fileName}`}
                />
              ) : null}
              <div className="emulator-pad-host" ref={setPadHost} />
            </div>
            {stopped ? (
              <StoppedView onResume={stoppedGame.resume} onStartOver={stoppedGame.startOver} stopped={stopped} />
            ) : (
              <PlayerStatusView
                game={{ core, fileName: game.fileName, wii }}
                onChooseRom={onChooseRom}
                onPlay={() => {
                  const frame = iframeRef.current;
                  prepareEmulatorAudioContext(identity.gameName);
                  // EmulatorJS starts from its own button, which stays hidden.
                  frame?.contentDocument?.querySelector<HTMLElement>(".ejs_start_button")?.click();
                  frame?.focus({ preventScroll: true });
                }}
                onRestart={() => {
                  prepareEmulatorAudioContext(identity.gameName);
                  onRestartPlayer();
                }}
                saveId={identity.saveId}
                status={playerStatus}
              />
            )}
            {/* A message lies just under the copy row, so it never moves a button. */}
            <div className="emulator-player-notes">
              <div className="emulator-offer-slot" ref={offerSlotRef} />
              <PlayerToastView
                isBehindMenu={isToastBehindMenu}
                onDone={playerToast.hideToast}
                toast={toastBeside(playerStatus, playerToast.toast)}
              />
            </div>
            <div className="emulator-menu-host" ref={setMenuHost} />
          </div>
          <EmulatorPlayerBar
            canResume={Boolean(stopped?.resume)}
            dead={isPlayerOver(playerStatus)}
            frameRef={iframeRef}
            fullscreen={fullscreen}
            game={menuGame}
            key={playerKey}
            menuHost={menuHost}
            menuState={menuState}
            padHost={padHost}
            onBeforeRestartPlayer={() => prepareEmulatorAudioContext(identity.gameName)}
            onRestartPlayer={onRestartPlayer}
            onResume={stoppedGame.resume}
            onStop={closeConfirm.pressStop}
            onToggleFullscreen={onToggleFullscreen}
            shellRef={shellRef}
            stopped={Boolean(stopped)}
            storageEnabled={storageEnabled}
            touch={touch}
          />
          {closeConfirm.dialog}
        </div>
      </dialog>
      {netplay.hosting ? <NetplayHostPanel hosting={netplay.hosting} onEnd={netplay.end} /> : null}
    </>
  );
};

/** The player once the game has its place on the page. Until then, what holds that place. */
const EmulatorPlayerArea = ({
  blocked,
  core,
  identity,
  preparing,
  showStage,
  ...player
}: Omit<EmulatorPlayerProps, "core" | "identity"> & {
  blocked: boolean;
  core: string | null | undefined;
  identity: EmulatorPlayerProps["identity"] | null;
  preparing: boolean;
  showStage: boolean;
}) =>
  showStage && core && identity ? (
    <EmulatorPlayer {...player} core={core} identity={identity} />
  ) : (
    <PlayerPlaceholder blocked={blocked} preparing={Boolean(core && preparing)} />
  );

export { EmulatorPlayerArea, PlayerHeaderButtons };
