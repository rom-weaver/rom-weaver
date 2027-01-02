import { useEffect, useRef, useState, type RefObject } from "react";
import { createLogger } from "../../lib/logging.ts";
import {
  flushEmulatorPlayerSave,
  isEmptySram,
  continueEmulatorPlace,
  markEmulatorStopStateOutdated,
  readEmulatorSave,
  readEmulatorStopState,
  releaseEmulatorPlace,
  saveEmulatorStopState,
  type EmulatorStopState,
} from "../../storage/browser/emulator-saves.ts";
import { PS2_CORE } from "./components/emulatorjs.ts";
import { autoSaveChoices, usePlayerPreferences } from "./emulator-player-preferences.ts";
import { useLatestRef } from "./use-latest-ref.ts";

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
  /** False until the player has loaded its save and the place it returns to. */
  __romWeaverCanStop?: () => boolean;
  __romWeaverTakeStopState?: (hasSmallPicture?: boolean) => TakenState | null;
  /** For a state too large to keep as it is. With `isWanted`, it gives way to Stop and ends once that is false. */
  __romWeaverPackStopState?: (
    isWanted?: () => boolean,
  ) => (Omit<TakenState, "data"> & { data: Promise<Uint8Array> }) | null;
  /** A core that saves states in its own way. EmulatorJS then reports that it has none. */
  __romWeaverOwnStates?: object;
  EJS_emulator?: {
    gameManager?: { getFrameNum?: () => number; supportsStates?: () => boolean };
    pause?: () => void;
    paused?: boolean;
    play?: () => void;
  };
};

/**
 * `saved`: the place is stored. `skipped`: the visitor wanted no auto save on this Stop, so `resume` is the last one.
 * `page`: storage is off, so only this page holds the place. `failed`: the place could not be taken or stored.
 * `unstored`: the in-game save could not be stored. A place that was taken but not stored still comes with `resume`.
 * Only this page holds it. The other kinds offer no Resume.
 */
type StopOutcome = {
  kind: "saved" | "skipped" | "page" | "noStates" | "unsaved" | "failed" | "unstored";
  /** Storage holds an in-game save that the game has written to. */
  hasInGameSave?: boolean;
  resume?: Uint8Array;
  thumbnail?: Uint8Array;
  /** What storage says about a place from an earlier visit. */
  stored?: Omit<EmulatorStopState, "data" | "thumbnail">;
};

type StoppedGame = StopOutcome & { entryId: string; revision: number };

/** A Stop that takes a while. The picture comes once the player has drawn it. */
type SavingGame = { frame: HTMLIFrameElement; picture?: Uint8Array };

const playerWindow = (frame: HTMLIFrameElement | null) => (frame?.contentWindow ?? null) as PlayerWindow | null;

const hasStartedGame = (frame: HTMLIFrameElement | null) => playerWindow(frame)?.__romWeaverGameStarted === true;

/** Whether the game runs on from the place its player was to return to. */
const isPastItsPlace = (frame: HTMLIFrameElement) =>
  hasStartedGame(frame) && playerWindow(frame)?.__romWeaverCanStop?.() !== false;

/** The running game's state. It is null when the player can't give one now, undefined when taking it failed. */
const takePlayerState = (frame: HTMLIFrameElement | null) => {
  try {
    return playerWindow(frame)?.__romWeaverTakeStopState?.() ?? null;
  } catch (error) {
    logger.warn("could not take a save state", { message: String(error) });
    return undefined;
  }
};

/** Pauses a game that can give a place, and says how it goes on. */
const pauseForAnswer = (frame: HTMLIFrameElement | null): { goOn: () => void } | undefined => {
  const player = playerWindow(frame);
  const emulator = player?.EJS_emulator;
  const canSave = player?.__romWeaverCanStop?.() !== false && emulator?.gameManager?.supportsStates?.() !== false;
  if (!(emulator && canSave)) return undefined;
  const wasPaused = emulator.paused === true;
  emulator.pause?.();
  return {
    goOn: () => {
      if (!wasPaused) emulator.play?.();
    },
  };
};

/** A player that goes away while it compresses would never answer. */
const PACK_TIMEOUT_MS = 60_000;

/** `takePlayerState`, or the compressed state of a game whose state is too large to keep as it is. */
const takeStopPlace = async (
  frame: HTMLIFrameElement,
  onSaving: (saving: SavingGame) => void,
): Promise<TakenState | null | undefined> => {
  const taken = takePlayerState(frame);
  if (taken !== null) return taken;
  const player = playerWindow(frame);
  let timeout: number | undefined;
  try {
    const packing = player?.__romWeaverPackStopState?.();
    if (!packing) return null;
    onSaving({ frame });
    void packing.thumbnail.then(
      (picture) => picture && onSaving({ frame, picture: new Uint8Array(picture) }),
      () => undefined,
    );
    const [data] = await Promise.race([
      Promise.all([
        packing.data,
        // The game waits once its picture is taken, so its in-game save does not move on from the place.
        packing.thumbnail.catch(() => undefined).then(() => player?.EJS_emulator?.pause?.()),
      ]),
      new Promise<never>((_, reject) => {
        timeout = window.setTimeout(() => reject(new Error("The player did not answer.")), PACK_TIMEOUT_MS);
      }),
    ]);
    return { ...packing, data };
  } catch (error) {
    logger.warn("could not take a save state", { message: String(error) });
    return undefined;
  } finally {
    window.clearTimeout(timeout);
  }
};

/** Whether storage holds an in-game save that the game has written to. */
const readHasInGameSave = async (saveId: string): Promise<boolean> => {
  try {
    const sram = (await readEmulatorSave(saveId))?.sram;
    return !!sram && !isEmptySram(sram);
  } catch (error) {
    // The stopped view then speaks only of the place.
    logger.warn("could not read the in-game save", { message: String(error) });
    return false;
  }
};

/** Rejects when the in-game save could not be stored. The player then stays, so its game goes on. */
const pauseAndStoreSave = async (
  emulator: PlayerWindow["EJS_emulator"],
  saveId: string,
  wasPaused: boolean,
): Promise<void> => {
  emulator?.pause?.();
  try {
    await flushEmulatorPlayerSave(saveId);
  } catch (error) {
    if (!wasPaused) emulator?.play?.();
    throw error;
  }
};

/** The place an earlier Stop stored stays, and can be older than the in-game save, so a Resume keeps its save apart. */
const retireStoredPlace = async (stopKey: string, stopStartedAt: number): Promise<void> => {
  try {
    await markEmulatorStopStateOutdated(stopKey, stopStartedAt);
  } catch (error) {
    logger.warn("could not mark the stored place as older", { message: String(error) });
  }
};

/** Resolves to false when storage refuses the place. */
const tryStorePlace = async (
  place: Parameters<typeof saveEmulatorStopState>[0],
  stopStartedAt: number,
): Promise<boolean> => {
  try {
    await saveEmulatorStopState(place);
    return true;
  } catch (error) {
    logger.warn("could not store the stop state", { message: String(error) });
    await retireStoredPlace(place.gameId, stopStartedAt);
    return false;
  }
};

/** The last auto save, for a Stop that made none. */
const readLastPlace = async (stopKey: string): Promise<Pick<StopOutcome, "resume" | "stored" | "thumbnail">> => {
  try {
    const place = await readEmulatorStopState(stopKey);
    if (!place) return {};
    const { data: resume, thumbnail, ...stored } = place;
    return { resume, stored, thumbnail };
  } catch (error) {
    logger.warn("could not read the last auto save", { message: String(error) });
    return {};
  }
};

type StopRequest = {
  saveId: string;
  stopKey: string;
  storageEnabled: boolean;
  /** Stops also when the in-game save cannot be stored. */
  mustStop: boolean;
};

/** `storeStop` for a visitor who wants no auto save now. The last one stays, and is what the stopped view offers. */
const storeStopWithoutPlace = async (
  frame: HTMLIFrameElement,
  { saveId, stopKey, storageEnabled, mustStop }: StopRequest,
): Promise<StopOutcome> => {
  const emulator = playerWindow(frame)?.EJS_emulator;
  const startedAt = Date.now();
  try {
    await pauseAndStoreSave(emulator, saveId, emulator?.paused === true);
  } catch (error) {
    await retireStoredPlace(stopKey, startedAt);
    if (mustStop) return { kind: "unstored" };
    throw error;
  }
  if (!storageEnabled) return { kind: "skipped" };
  return { ...(await readLastPlace(stopKey)), hasInGameSave: await readHasInGameSave(saveId), kind: "skipped" };
};

const coreHasStates = (player: PlayerWindow | null) =>
  Boolean(player?.__romWeaverOwnStates) || player?.EJS_emulator?.gameManager?.supportsStates?.() !== false;

/**
 * Stores the running game's place and its in-game save while its player is still mounted. Rejects only when the
 * in-game save could not be stored.
 */
const storeStop = async (
  frame: HTMLIFrameElement,
  { saveId, stopKey, storageEnabled, mustStop, onSaving }: StopRequest & { onSaving: (saving: SavingGame) => void },
): Promise<StopOutcome> => {
  const player = playerWindow(frame);
  // A Stop that another game replaced can end after a later Stop stored a newer place.
  const startedAt = Date.now();
  // Read before a state is taken, which pauses a game whose state takes a while.
  const wasPaused = player?.EJS_emulator?.paused === true;
  const taken = await takeStopPlace(frame, onSaving);
  const takeFailed = taken === undefined;
  const picture = await taken?.thumbnail.catch(() => undefined);
  // Copies, because the originals belong to the frame that is about to go.
  const thumbnail = picture ? new Uint8Array(picture) : undefined;
  const resume = taken ? new Uint8Array(taken.data) : undefined;
  try {
    await pauseAndStoreSave(player?.EJS_emulator, saveId, wasPaused);
  } catch (error) {
    await retireStoredPlace(stopKey, startedAt);
    if (mustStop) return { kind: "unstored", resume, thumbnail };
    throw error;
  }
  const hasInGameSave = storageEnabled && (await readHasInGameSave(saveId));
  if (takeFailed) {
    if (storageEnabled) await retireStoredPlace(stopKey, startedAt);
    return { hasInGameSave, kind: "failed" };
  }
  if (!(taken && resume)) {
    return { hasInGameSave, kind: coreHasStates(player) ? "unsaved" : "noStates" };
  }
  if (!storageEnabled) return { kind: "page", resume, thumbnail };
  const { gameLabel: label } = taken;
  const place = { data: resume, gameId: stopKey, gameName: stopKey, label, thumbnail };
  const isStored = await tryStorePlace(place, startedAt);
  return { hasInGameSave, kind: isStored ? "saved" : "failed", resume, thumbnail };
};

/**
 * The stopped view of the loaded game. Stop sets it, and so does a stored stop state when its ROM is added. `checking`
 * is true until that lookup ends. The player MUST NOT start before it does.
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
  crashed,
  onUnload,
  onStopped,
  onStopFailed,
  onLeave,
}: {
  frameRef: RefObject<HTMLIFrameElement | null>;
  entryId: string | undefined;
  /** Above zero once a save was loaded into this game. The visitor wants to play that save. */
  revision: number;
  saveId: string | undefined;
  checksum: string | undefined;
  core: string | undefined;
  storageEnabled: boolean;
  /** A ROM is loading, which Stop cancels. */
  busy: boolean;
  /** The game ran and then ended by itself. */
  crashed: boolean;
  onUnload: () => void;
  /** The player MUST be replaced. It is stopped, and EmulatorJS revoked the game URL it read. */
  onStopped: () => void;
  /** The in-game save could not be stored, so the game still runs. */
  onStopFailed: (reason: unknown) => void;
  /** Runs on the press that leaves the stopped view. The browser still counts it as a user action then. */
  onLeave: () => void;
}) => {
  // PS2 games share one save ID, so each keeps its place under its ROM's checksum.
  const stopKey = core === PS2_CORE ? checksum : saveId;
  const { preferences } = usePlayerPreferences();
  const [stopped, setStopped] = useState<StoppedGame>();
  const [saving, setSaving] = useState<SavingGame>();
  const [checkedId, setCheckedId] = useState<string>();
  const hasGame = Boolean(entryId && stopKey);
  const isUnchecked = checkedId !== entryId;
  const needsCheck = hasGame && storageEnabled && !revision && isUnchecked;
  // A game whose player needs no lookup has started. A later change MUST NOT take that player away.
  if (hasGame && !needsCheck && isUnchecked) setCheckedId(entryId);
  useEffect(() => {
    if (!(needsCheck && entryId && stopKey)) return undefined;
    let current = true;
    const lookUp = async () => {
      const state = await readEmulatorStopState(stopKey);
      if (!state) return;
      const hasInGameSave = await readHasInGameSave(saveId ?? stopKey);
      if (current) {
        const { data: resume, thumbnail, ...stored } = state;
        setStopped({ entryId, hasInGameSave, kind: "saved", resume, revision, stored, thumbnail });
      }
    };
    void lookUp()
      // Only the offer to resume is lost; the player reports storage it cannot read.
      .catch((reason: unknown) => logger.warn("could not read the stop state", { message: String(reason) }))
      .finally(() => {
        if (current) setCheckedId(entryId);
      });
    return () => {
      current = false;
    };
  }, [entryId, needsCheck, revision, saveId, stopKey]);

  // The player whose Stop is under way. Another game can replace it, and that one can be stopped at once.
  const stoppingRef = useRef<HTMLIFrameElement>(undefined);
  // The game whose last Stop could not store its in-game save. Its next Stop goes through.
  const unstoredRef = useRef<string>(undefined);
  // The stopped view that was left last. Its game can be stopped again before it is back at its place.
  const leftRef = useRef<StoppedGame>(undefined);
  // The game ran on from the stopped view that was left, and can have saved since.
  // When the running player started. A place stored since then is its own, and its later saves mark that place.
  const startedAtRef = useRef(0);
  useEffect(() => {
    if (!crashed) {
      startedAtRef.current = Date.now();
      return;
    }
    leftRef.current = undefined;
    if (storageEnabled && stopKey) void retireStoredPlace(stopKey, startedAtRef.current);
  }, [crashed, stopKey, storageEnabled]);
  /** Call this while the frame of a player that goes away is still in the page. */
  const onPlayerRemoved = (frame: HTMLIFrameElement) => {
    // Without storage, only this page holds the place, and no newer save is stored that it could replace.
    if (storageEnabled && isPastItsPlace(frame)) leftRef.current = undefined;
  };
  const takeLeft = () => {
    const left = leftRef.current;
    leftRef.current = undefined;
    return left?.entryId === entryId && left?.revision === revision ? left : undefined;
  };
  const storeAndShow = async (
    frame: HTMLIFrameElement,
    game: { entryId: string; saveId: string; stopKey: string },
    savesPlace: boolean,
  ) => {
    let outcome: StopOutcome;
    try {
      const mustStop = unstoredRef.current === game.entryId;
      const request = { mustStop, saveId: game.saveId, stopKey: game.stopKey, storageEnabled };
      // The picture can come after the Stop has ended, or after another game replaced this one.
      const onSaving = (next: SavingGame) => {
        if (stoppingRef.current === frame && frameRef.current === frame) setSaving(next);
      };
      outcome = savesPlace
        ? await storeStop(frame, { ...request, onSaving })
        : await storeStopWithoutPlace(frame, request);
    } catch (reason) {
      unstoredRef.current = game.entryId;
      onStopFailed(reason);
      return;
    }
    // Another game can have replaced this one while its place was stored.
    if (frameRef.current !== frame) return;
    unstoredRef.current = undefined;
    setCheckedId(game.entryId);
    const left = takeLeft();
    // A player that is still on its way to its place has none to give.
    const hasNoPlace = outcome.kind === "unsaved" || (outcome.kind === "skipped" && !outcome.resume);
    setStopped(left && hasNoPlace ? left : { ...outcome, entryId: game.entryId, revision });
    onStopped();
  };

  // The state the next player of one game returns to, handed over once.
  const resumeRef = useRef<{ data: Uint8Array; entryId: string; stopKey: string; revision: number }>(undefined);
  // An Undo runs a callback from before the restarts in between.
  const revisionRef = useLatestRef(revision);
  const heldForThisGame = () => {
    const held = resumeRef.current;
    // A save chosen after the state was, restarts the player and takes its place.
    const isForThisGame = held?.entryId === entryId && held?.stopKey === stopKey && held?.revision === revision;
    return isForThisGame ? held : undefined;
  };
  /** Call this as a player is added. With no state to return to it starts from boot, whatever restarted it. */
  const onPlayerAdded = () => {
    if (stopKey && !heldForThisGame()) releaseEmulatorPlace(stopKey);
  };
  /** `playerEntryId` is the game of the player that asks. */
  const takeResumeState = (playerEntryId: string | undefined) => {
    const held = heldForThisGame();
    if (!(held && held.entryId === playerEntryId)) return undefined;
    resumeRef.current = undefined;
    return held.data;
  };
  const shown = stopped && stopped.entryId === entryId && stopped.revision === revision ? stopped : undefined;
  /** Stop on a game that does not run. It goes back to the stopped view being left, else unloads the game. */
  const stopIdle = () => {
    resumeRef.current = undefined;
    const left = takeLeft();
    if (!left || busy || shown) return onUnload();
    setStopped(left);
    return onStopped();
  };
  const hasRunningGame = () => !(busy || shown) && hasStartedGame(frameRef.current);
  /** Stores a running game's place and save, then removes its player. Any other game is unloaded. */
  const stop = async ({ savesPlace = autoSaveChoices(preferences).stopSave !== "no" } = {}) => {
    const frame = frameRef.current;
    const game = entryId && saveId && stopKey ? { entryId, saveId, stopKey } : undefined;
    if (!(hasRunningGame() && frame && game)) return stopIdle();
    if (stoppingRef.current === frame) return undefined;
    stoppingRef.current = frame;
    try {
      await storeAndShow(frame, game, savesPlace);
    } finally {
      if (stoppingRef.current === frame) stoppingRef.current = undefined;
      setSaving((current) => (current?.frame === frame ? undefined : current));
    }
    return undefined;
  };
  // The Undo that runs an earlier `leave` can come after a Stop.
  const shownRef = useLatestRef(shown);
  /** `restarts`: the caller restarts the player itself, with the save the state belongs to. */
  const leave = (resume: Uint8Array | undefined, { restarts = false } = {}) => {
    onLeave();
    startedAtRef.current = Date.now();
    leftRef.current = shownRef.current;
    const next = revisionRef.current + (restarts ? 1 : 0);
    resumeRef.current = resume && entryId && stopKey ? { data: resume, entryId, revision: next, stopKey } : undefined;
    setStopped(undefined);
  };
  const resumeShown = () => {
    // A state that another build made may not load. It then stays as the earlier place.
    if (stopKey && shown?.stored && !shown.stored.isOtherBuild) continueEmulatorPlace(stopKey, shown.stored.key);
    leave(shown?.resume);
  };
  /** The game goes on from elsewhere, so the stored place stays as the earlier one. */
  const leaveTo = (...args: Parameters<typeof leave>) => {
    if (stopKey) releaseEmulatorPlace(stopKey);
    leave(...args);
  };
  return {
    /** The running game waits for an answer on its auto save. It gives undefined when a Stop needs none. */
    askBeforeStop: () =>
      hasRunningGame() && autoSaveChoices(preferences).stopSave === "ask"
        ? pauseForAnswer(frameRef.current)
        : undefined,
    checking: needsCheck,
    onPlayerAdded,
    onPlayerRemoved,
    resume: resumeShown,
    /** The next player returns to this state. It also leaves the stopped view. */
    resumeWith: leaveTo,
    /** Set while the running game stores its place, which takes a while on some systems. */
    saving: saving && saving.frame === frameRef.current ? saving : undefined,
    startOver: () => leaveTo(undefined),
    stop,
    /** Where this game's stop state is stored. */
    stopKey,
    stopped: shown,
    takeResumeState,
  };
};

export type { PlayerWindow, SavingGame, StoppedGame };
export { hasStartedGame, playerWindow, readHasInGameSave, takePlayerState, useStoppedGame };
