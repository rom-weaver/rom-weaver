import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { createLogger } from "../../lib/logging.ts";
import {
  flushEmulatorPlayerSave,
  readEmulatorStopState,
  saveEmulatorStopState,
} from "../../storage/browser/emulator-saves.ts";
import { PS2_CORE } from "./components/emulatorjs.ts";

const logger = createLogger("emulator-stopped-game");

type TakenState = {
  data: Uint8Array;
  gameName: string;
  gameLabel: string;
  thumbnail: Promise<Uint8Array | undefined>;
};

/** What the page calls inside the player's frame. */
type PlayerWindow = Window & {
  __romWeaverGameStarted?: boolean;
  __romWeaverTakeStopState?: () => TakenState | null;
  EJS_emulator?: { gameManager?: { supportsStates?: () => boolean }; pause?: () => void };
};

/**
 * `saved`: the place is stored. `page`: storage is off, so only this page holds it. The other kinds offer no Resume.
 */
type StopOutcome = {
  kind: "saved" | "page" | "noStates" | "unsaved" | "failed";
  resume?: Uint8Array;
  thumbnail?: Uint8Array;
};

type StoppedGame = StopOutcome & { entryId: string; revision: number };

const playerWindow = (frame: HTMLIFrameElement | null) => (frame?.contentWindow ?? null) as PlayerWindow | null;

const hasStartedGame = (frame: HTMLIFrameElement | null) => playerWindow(frame)?.__romWeaverGameStarted === true;

/** The running game's state, or undefined when the player can't give one now. */
const takePlayerState = (frame: HTMLIFrameElement | null) => {
  try {
    return playerWindow(frame)?.__romWeaverTakeStopState?.() ?? undefined;
  } catch (error) {
    logger.warn("could not take a save state", { message: String(error) });
    return undefined;
  }
};

/**
 * Stores the running game's place and its in-game save while its player is still mounted. Rejects only when the
 * in-game save could not be stored.
 */
const storeStop = async (
  frame: HTMLIFrameElement,
  { saveId, stopKey, storageEnabled }: { saveId: string; stopKey: string; storageEnabled: boolean },
): Promise<StopOutcome> => {
  const player = playerWindow(frame);
  let taken: TakenState | null | undefined;
  let takeFailed = false;
  try {
    taken = player?.__romWeaverTakeStopState?.();
  } catch (error) {
    logger.warn("could not take the stop state", { message: String(error) });
    takeFailed = true;
  }
  const picture = await taken?.thumbnail.catch(() => undefined);
  // Copies, because the originals belong to the frame that is about to go.
  const thumbnail = picture ? new Uint8Array(picture) : undefined;
  player?.EJS_emulator?.pause?.();
  await flushEmulatorPlayerSave(saveId);
  if (takeFailed) return { kind: "failed" };
  if (!taken) {
    const hasStates = player?.EJS_emulator?.gameManager?.supportsStates?.() !== false;
    return { kind: hasStates ? "unsaved" : "noStates" };
  }
  const resume = new Uint8Array(taken.data);
  if (!storageEnabled) return { kind: "page", resume, thumbnail };
  try {
    await saveEmulatorStopState({
      data: resume,
      gameId: stopKey,
      gameName: taken.gameName,
      label: taken.gameLabel,
      thumbnail,
    });
  } catch (error) {
    logger.warn("could not store the stop state", { message: String(error) });
    return { kind: "failed", thumbnail };
  }
  return { kind: "saved", resume, thumbnail };
};

/**
 * The stopped view of the loaded game: set by Stop, or by a stop state stored for a ROM that was just added.
 * `checking` is true until that lookup ends, and the player MUST NOT start before it does.
 */
const useStoppedGame = ({
  frameRef,
  entryId,
  revision,
  saveId,
  checksum,
  core,
  storageEnabled,
  busy,
  onUnload,
  onStopped,
  onStopFailed,
  onLeave,
}: {
  frameRef: RefObject<HTMLIFrameElement | null>;
  entryId: string | undefined;
  /** Above zero once a save was loaded into this game, which the visitor wants to play. */
  revision: number;
  saveId: string | undefined;
  checksum: string | undefined;
  core: string | undefined;
  storageEnabled: boolean;
  /** A ROM is loading, which Stop cancels. */
  busy: boolean;
  onUnload: () => void;
  /** The player MUST be replaced: it is stopped, and EmulatorJS revoked the game URL it read. */
  onStopped: () => void;
  /** The in-game save could not be stored, so the game still runs. */
  onStopFailed: (reason: unknown) => void;
  /** Runs on the press that leaves the stopped view, while the browser still counts it as a user action. */
  onLeave: () => void;
}) => {
  // PS2 games share one save ID, so each keeps its place under its ROM's checksum.
  const stopKey = core === PS2_CORE ? checksum : saveId;
  const [stopped, setStopped] = useState<StoppedGame>();
  const [checkedId, setCheckedId] = useState<string>();
  const needsCheck = Boolean(entryId && stopKey && storageEnabled && !revision && checkedId !== entryId);
  useEffect(() => {
    if (!(needsCheck && entryId && stopKey)) return undefined;
    let current = true;
    void readEmulatorStopState(stopKey)
      .then((state) => {
        if (current && state) {
          setStopped({ entryId, kind: "saved", resume: state.data, revision, thumbnail: state.thumbnail });
        }
      })
      // Only the offer to resume is lost; the player reports storage it cannot read.
      .catch((reason: unknown) => logger.warn("could not read the stop state", { message: String(reason) }))
      .finally(() => {
        if (current) setCheckedId(entryId);
      });
    return () => {
      current = false;
    };
  }, [entryId, needsCheck, revision, stopKey]);

  const stoppingRef = useRef(false);
  // The game whose last Stop could not store its in-game save; its next Stop goes through.
  const unstoredRef = useRef<string>(undefined);
  const storeAndShow = async (frame: HTMLIFrameElement, game: { entryId: string; saveId: string; stopKey: string }) => {
    let outcome: StopOutcome;
    try {
      outcome = await storeStop(frame, { saveId: game.saveId, stopKey: game.stopKey, storageEnabled });
    } catch (reason) {
      if (unstoredRef.current !== game.entryId) {
        unstoredRef.current = game.entryId;
        onStopFailed(reason);
        return;
      }
      outcome = { kind: "failed" };
    }
    unstoredRef.current = undefined;
    // Another game can have replaced this one while its place was stored.
    if (frameRef.current !== frame) return;
    setCheckedId(game.entryId);
    setStopped({ ...outcome, entryId: game.entryId, revision });
    onStopped();
  };

  // The state the next player returns to, handed over once.
  const resumeRef = useRef<Uint8Array>(undefined);
  const takeResumeState = useCallback(() => {
    const data = resumeRef.current;
    resumeRef.current = undefined;
    return data;
  }, []);
  const shown = stopped && stopped.entryId === entryId && stopped.revision === revision ? stopped : undefined;
  /** Stores a running game's place and save, then removes its player. Any other game is unloaded. */
  const stop = async () => {
    const frame = frameRef.current;
    if (busy || shown || !(frame && hasStartedGame(frame) && entryId && saveId && stopKey)) return onUnload();
    if (stoppingRef.current) return undefined;
    stoppingRef.current = true;
    try {
      await storeAndShow(frame, { entryId, saveId, stopKey });
    } finally {
      stoppingRef.current = false;
    }
    return undefined;
  };
  const leave = (resume: Uint8Array | undefined) => {
    onLeave();
    resumeRef.current = resume;
    setStopped(undefined);
  };
  return {
    checking: needsCheck,
    resume: () => leave(shown?.resume),
    /** The next player returns to this state. It also leaves the stopped view. */
    resumeWith: leave,
    startOver: () => leave(undefined),
    stop,
    /** Where this game's stop state is stored. */
    stopKey,
    stopped: shown,
    takeResumeState,
  };
};

export type { StoppedGame };
export { takePlayerState, useStoppedGame };
