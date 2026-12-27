import { ArrowLeft, Maximize, Minimize } from "lucide-react";
import type { CSSProperties, Ref, RefCallback, RefObject } from "react";
import { join } from "./components/ds/cx.ts";
import { createEmulatorDocument, type createEmulatorGameIdentity } from "./components/emulator-document.ts";
import {
  emulatorAssetUrl,
  emulatorBiosUrl,
  emulatorSystemZipUrl,
  getEmulatorJsAspectRatio,
  isWiiPlatform,
  PS2_CORE,
} from "./components/emulatorjs.ts";
import { prepareEmulatorAudioContext } from "./emulator-audio-context.ts";
import { EmulatorPlayerBar } from "./emulator-player-bar.tsx";
import type { EmulatorSessionEntry } from "./emulator-session-store.ts";
import { PlayerPlaceholder } from "./emulator-test-view-parts.tsx";

const PlayerHeaderButtons = ({
  canPlay,
  fullscreen,
  onStop,
  onToggleFullscreen,
  source,
}: {
  canPlay: boolean;
  fullscreen: boolean;
  onStop: () => void;
  onToggleFullscreen: () => void;
  source: EmulatorSessionEntry["source"];
}) => (
  <div className="step-head-buttons">
    {source === "apply" ? (
      <a className="btn ghost slim" href="apply-patch">
        <ArrowLeft aria-hidden="true" /> Back to Apply
      </a>
    ) : null}
    <button aria-label="Stop and unload game" className="btn ghost slim" onClick={onStop} type="button">
      Stop
    </button>
    {canPlay ? (
      <button
        aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
        className="btn ghost slim emulator-fullscreen-btn"
        onClick={onToggleFullscreen}
        type="button"
      >
        {fullscreen ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}
      </button>
    ) : null}
  </div>
);

type EmulatorPlayerProps = {
  core: string;
  dialogRef: Ref<HTMLDialogElement>;
  fdsBios: boolean;
  fullscreen: boolean;
  game: EmulatorSessionEntry;
  gameUrl: string;
  identity: ReturnType<typeof createEmulatorGameIdentity>;
  iframeRef: RefObject<HTMLIFrameElement | null>;
  msu1Files: Record<string, string> | undefined;
  onFrameLoad: () => void;
  onRestartPlayer: () => void;
  onToggleFullscreen: () => void;
  /** The element that holds the game picture, which the save offer is portalled into. */
  playerFrameRef: RefCallback<HTMLDivElement>;
  pseudoFullscreen: boolean;
  registerFrame: RefCallback<HTMLIFrameElement>;
  savePreviewRevision: number;
  /** The element that goes fullscreen: the game picture and the player bar. */
  shellRef: Ref<HTMLDivElement>;
  storageEnabled: boolean;
};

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
  playerFrameRef,
  pseudoFullscreen,
  registerFrame,
  savePreviewRevision,
  shellRef,
  storageEnabled,
}: EmulatorPlayerProps) => {
  const playerKey = `${game.id}:${gameUrl}:${savePreviewRevision}`;
  return (
    <dialog className="emulator-fullscreen-dialog" ref={dialogRef}>
      <div className={join("emulator-player-shell", pseudoFullscreen && "is-pseudo-fullscreen")} ref={shellRef}>
        <div
          className={join("emulator-player-frame", core === PS2_CORE && "has-two-sticks")}
          ref={playerFrameRef}
          style={{ "--emulator-aspect": getEmulatorJsAspectRatio(core) } as CSSProperties}
        >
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
        </div>
        <EmulatorPlayerBar
          fileName={game.fileName}
          frameRef={iframeRef}
          fullscreen={fullscreen}
          key={playerKey}
          onBeforeRestartPlayer={() => prepareEmulatorAudioContext(identity.gameName)}
          onRestartPlayer={onRestartPlayer}
          onExitFullscreen={onToggleFullscreen}
          saveId={identity.saveId}
          storageEnabled={storageEnabled}
        />
      </div>
    </dialog>
  );
};

/** The player once the game can play, and what holds its place until then. */
const EmulatorPlayerArea = ({
  blocked,
  canPlay,
  core,
  gameUrl,
  identity,
  preparing,
  ...player
}: Omit<EmulatorPlayerProps, "core" | "gameUrl" | "identity"> & {
  blocked: boolean;
  canPlay: boolean;
  core: string | null | undefined;
  gameUrl: string | null;
  identity: EmulatorPlayerProps["identity"] | null;
  preparing: boolean;
}) =>
  canPlay && core && gameUrl && identity ? (
    <EmulatorPlayer {...player} core={core} gameUrl={gameUrl} identity={identity} />
  ) : (
    <PlayerPlaceholder blocked={blocked} preparing={Boolean(core && preparing)} />
  );

export { EmulatorPlayerArea, PlayerHeaderButtons };
