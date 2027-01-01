import { type CSSProperties, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import type { Localizer } from "../../presentation/localization/index.ts";
import { getEmulatorJsAspectRatio } from "./components/emulatorjs.ts";
import { hasAnalogPad, padSystem } from "./emulator-pad-layouts.ts";
import { padShown, usePadPreferences } from "./emulator-pad-preferences.ts";
import { EmulatorPad } from "./emulator-pad.tsx";
import type { HeldInputs } from "./netplay-input.ts";
import { joinNetplay, type NetplayGame, type NetplayStatus } from "./netplay-session.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import { useNetplayGuestInputs } from "./use-netplay-guest-inputs.ts";
import { dropNetplayInvite, useNetplayInvite } from "./use-netplay-invite.ts";

type MessageId = Parameters<Localizer["message"]>[0];

const GUEST_MESSAGES = {
  connected: "ui.netplay.guest.connected",
  full: "ui.netplay.guest.full",
  lost: "ui.netplay.guest.lost",
  offline: "ui.netplay.offline",
  unreachable: "ui.netplay.unreachable",
  waiting: "ui.netplay.guest.waiting",
} as const satisfies Record<NetplayStatus, MessageId>;

const NO_KEYS: ReadonlyMap<number, string> = new Map();
const NO_INPUTS: ReadonlySet<number> = new Set();

/** Plays the stream, without its sound where the browser refuses that. Returns whether it is silent. */
const playStream = async (video: HTMLVideoElement): Promise<boolean> => {
  video.muted = false;
  try {
    await video.play();
    return false;
  } catch {
    video.muted = true;
    await video.play().catch(() => undefined);
    return true;
  }
};

const useGuestSession = (roomId: string, videoRef: RefObject<HTMLVideoElement | null>) => {
  const [status, setStatus] = useState<NetplayStatus>("waiting");
  const [game, setGame] = useState<NetplayGame>();
  const [silent, setSilent] = useState(false);
  const sessionRef = useRef<ReturnType<typeof joinNetplay>>(undefined);
  const play = useCallback(() => {
    const video = videoRef.current;
    if (video) void playStream(video).then(setSilent);
  }, [videoRef]);
  useEffect(() => {
    const session = joinNetplay({
      onGame: (stream, details) => {
        setGame(details);
        if (videoRef.current) videoRef.current.srcObject = stream;
        play();
      },
      onStatus: setStatus,
      roomId,
    });
    sessionRef.current = session;
    return () => {
      sessionRef.current = undefined;
      session.end();
    };
  }, [play, roomId, videoRef]);
  const hold = useCallback((held: HeldInputs) => sessionRef.current?.hold(held), []);
  return { game, hold, play, silent, status };
};

/** What the friend sees after Join: the host's game as video, with a pad that plays as player two. */
const GuestPlayer = ({
  roomId,
  touch,
  videoRef,
}: {
  roomId: string;
  touch: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
}) => {
  const localizer = useUiLocalizer();
  const { game, hold, play, silent, status } = useGuestSession(roomId, videoRef);
  const { gamepad, keyHandlers, pressPad } = useNetplayGuestInputs(hold);
  const preferences = usePadPreferences();
  const gameRef = useRef<HTMLDivElement>(null);
  const [padHost, setPadHost] = useState<HTMLElement | null>(null);
  const connected = status === "connected";
  // The keys work only while the game has the focus.
  useEffect(() => {
    if (connected) gameRef.current?.focus({ preventScroll: true });
  }, [connected]);
  const core = game?.core ?? "";
  return (
    <>
      <div className="emulator-player-shell" hidden={!game}>
        <div className="emulator-player-stage">
          <div
            aria-label={localizer.message("ui.netplay.guest.game")}
            className="emulator-player-frame"
            ref={gameRef}
            role="application"
            style={{ "--emulator-aspect": getEmulatorJsAspectRatio(core) } as CSSProperties}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: quality-reason: The game takes the keys, like the emulator's own frame, so it needs the focus.
            tabIndex={0}
            {...keyHandlers}
          >
            {/* biome-ignore lint/a11y/useMediaCaption: quality-reason: A live game has no captions to show. */}
            <video playsInline ref={videoRef} />
            <div className="emulator-pad-host" ref={setPadHost} />
            {padHost && game
              ? createPortal(
                  <EmulatorPad
                    analog={hasAnalogPad(undefined, core)}
                    host={padHost}
                    keys={NO_KEYS}
                    lit={NO_INPUTS}
                    preferences={preferences}
                    send={pressPad}
                    shown={padShown(preferences.mode, { gamepad, touch })}
                    system={padSystem(core, game.wii)}
                    touch={touch}
                  />,
                  padHost,
                )
              : null}
          </div>
        </div>
      </div>
      <div className="netplay-panel">
        <p role="status">{localizer.message(GUEST_MESSAGES[status])}</p>
        <div className="netplay-actions">
          {silent ? (
            <button className="btn slim primary" onClick={play} type="button">
              {localizer.message("ui.netplay.guest.sound")}
            </button>
          ) : null}
          <button className="btn slim" onClick={dropNetplayInvite} type="button">
            {localizer.message("ui.netplay.guest.leave")}
          </button>
        </div>
      </div>
    </>
  );
};

/** The page of a friend who opened an invite link. Nothing connects before Join. */
const NetplayGuest = ({ roomId, touch }: { roomId: string; touch: boolean }) => {
  const localizer = useUiLocalizer();
  const [joined, setJoined] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const joinGame = () => {
    flushSync(() => setJoined(true));
    // Safari plays a video with its sound later only when a press has started that video once.
    void videoRef.current?.play().catch(() => undefined);
  };
  return (
    <section aria-label={localizer.message("ui.netplay.title")} className="card emulator-player netplay-guest">
      {joined ? (
        <GuestPlayer roomId={roomId} touch={touch} videoRef={videoRef} />
      ) : (
        <div className="netplay-panel">
          <h3>{localizer.message("ui.netplay.guest.title")}</h3>
          <p>{localizer.message("ui.netplay.guest.intro")}</p>
          <p className="netplay-note">{localizer.message("ui.netplay.privacy")}</p>
          <div className="netplay-actions">
            <button className="btn slim primary" onClick={joinGame} type="button">
              {localizer.message("ui.netplay.guest.join")}
            </button>
            <button className="btn slim" onClick={dropNetplayInvite} type="button">
              {localizer.message("ui.netplay.guest.decline")}
            </button>
          </div>
        </div>
      )}
    </section>
  );
};

/** The invitation in the page's address, if there is one. */
const NetplayInvite = ({ active, touch }: { active: boolean; touch: boolean }) => {
  const roomId = useNetplayInvite();
  return active && roomId ? <NetplayGuest key={roomId} roomId={roomId} touch={touch} /> : null;
};

export { NetplayInvite };
