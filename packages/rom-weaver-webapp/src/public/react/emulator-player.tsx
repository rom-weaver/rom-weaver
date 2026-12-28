import { ArrowLeft } from "lucide-react";
import { type CSSProperties, type Ref, type RefCallback, type RefObject, useState } from "react";
import { join } from "./components/ds/cx.ts";
import { createEmulatorDocument, type createEmulatorGameIdentity } from "./components/emulator-document.ts";
import {
  emulatorAssetUrl,
  emulatorBiosUrl,
  emulatorSystemZipUrl,
  getEmulatorJsAspectRatio,
  isWiiPlatform,
  N3DS_CORE,
  PS2_CORE,
  coreKeepsSaveList,
} from "./components/emulatorjs.ts";
import { prepareEmulatorAudioContext } from "./emulator-audio-context.ts";
import { useCloseConfirm } from "./emulator-close-confirm.tsx";
import { EmulatorPlayerBar } from "./emulator-player-bar.tsx";
import { PlayerToastView, type usePlayerToast } from "./emulator-player-toast.tsx";
import { PlayerTitleRow } from "./emulator-player-title.tsx";
import type { EmulatorSessionEntry } from "./emulator-session-store.ts";
import type { useStoppedGame } from "./emulator-stopped-game.ts";
import { StoppedView } from "./emulator-stopped-view.tsx";
import { PlayerPlaceholder } from "./emulator-test-view-parts.tsx";
import { usePlayerMenu } from "./use-player-menu.ts";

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
  pseudoFullscreen: boolean;
  registerFrame: RefCallback<HTMLIFrameElement>;
  savePreviewRevision: number;
  /** The element that goes fullscreen: the title, the game picture and the player bar. */
  shellRef: RefObject<HTMLDivElement | null>;
  stoppedGame: ReturnType<typeof useStoppedGame>;
  storageEnabled: boolean;
  touch: boolean;
};

/**
 * The player: its title, the picture and whatever lies over it, and the controls. The whole of it goes fullscreen.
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
  onFrameLoad,
  onRestartPlayer,
  onToggleFullscreen,
  offerSlotRef,
  onCopySlot,
  onImportSave,
  onRestartWithSave,
  playerToast,
  pseudoFullscreen,
  registerFrame,
  savePreviewRevision,
  shellRef,
  stoppedGame,
  storageEnabled,
  touch,
}: EmulatorPlayerProps) => {
  const playerKey = `${game.id}:${gameUrl}:${savePreviewRevision}`;
  // No player while the game is stopped, or while its stop state is looked up.
  const mounted = !(stoppedGame.checking || stoppedGame.stopped);
  const menuState = usePlayerMenu(playerKey, identity.saveId);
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
  const menuGame = {
    core,
    fileName: game.fileName,
    frameRef: iframeRef,
    // With storage off or full, only the stopped view holds the place.
    heldPlace:
      stopped?.resume && stopped.kind !== "saved" ? { data: stopped.resume, thumbnail: stopped.thumbnail } : undefined,
    onCopySlot,
    onImportSave,
    onRestartWithSave: () => {
      prepareEmulatorAudioContext(identity.gameName);
      onRestartWithSave();
    },
    resumeWith: stoppedGame.resumeWith,
    saveId: identity.saveId,
    showToast: playerToast.showToast,
    stopKey,
    wii: isWiiPlatform(game.platform),
  };
  return (
    <dialog className="emulator-fullscreen-dialog" ref={dialogRef}>
      <div
        className={join(
          "emulator-player-shell",
          fullscreen && "is-fullscreen",
          pseudoFullscreen && "is-pseudo-fullscreen",
        )}
        ref={shellRef}
      >
        <PlayerTitleRow
          onOpenSaves={() => menuState.open("menu", "save")}
          saveId={identity.saveId}
          hasSaveList={coreKeepsSaveList(core)}
          system={game.platform || core.toUpperCase()}
          title={game.fileName}
        />
        <div className={join("emulator-player-stage", menuState.menu && "has-menu")}>
          <div
            className={join("emulator-player-frame", (core === PS2_CORE || core === N3DS_CORE) && "has-two-sticks")}
            style={{ "--emulator-aspect": getEmulatorJsAspectRatio(core) } as CSSProperties}
          >
            {mounted && gameUrl ? (
              <iframe
                allow="autoplay; fullscreen; gamepad"
                allowFullScreen
                key={playerKey}
                // The view can be hidden before the player exists to hear about it.
                onLoad={onFrameLoad}
                ref={registerFrame}
                referrerPolicy="no-referrer"
                srcDoc={createEmulatorDocument(emulatorAssetUrl("emulatorjs/data/"), gameUrl, identity.gameName, core, {
                  gameId: identity.gameId,
                  saveId: identity.saveId,
                  gameLabel: game.fileName,
                  biosUrl: emulatorBiosUrl(core, fdsBios),
                  systemZipUrl: emulatorSystemZipUrl(core),
                  msu1Files,
                  wii: isWiiPlatform(game.platform),
                })}
                title={`EmulatorJS test for ${game.fileName}`}
              />
            ) : null}
            <div className="emulator-pad-host" ref={setPadHost} />
          </div>
          {stopped ? (
            <StoppedView onResume={stoppedGame.resume} onStartOver={stoppedGame.startOver} stopped={stopped} />
          ) : null}
          {/* A message lies just under the copy row, so it never moves a button. */}
          <div className="emulator-player-notes">
            <div className="emulator-offer-slot" ref={offerSlotRef} />
            <PlayerToastView onDone={playerToast.hideToast} toast={playerToast.toast} />
          </div>
          <div className="emulator-menu-host" ref={setMenuHost} />
        </div>
        <EmulatorPlayerBar
          canResume={Boolean(stopped?.resume)}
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
