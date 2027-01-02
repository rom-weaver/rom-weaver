import { useCallback, useEffect, useRef, type RefObject } from "react";
import { createLogger } from "../../lib/logging.ts";
import {
  isEmulatorPlaceContinued,
  keepEmulatorPlace,
  prepareEmulatorPlaces,
} from "../../storage/browser/emulator-saves.ts";
import { EMULATOR_SAVES_CHANGED_EVENT } from "../../storage/browser/emulator-state-slots.ts";
import { coreHasLargeState, N3DS_CORE } from "./components/emulatorjs.ts";
import { autoSaveChoices, usePlayerPreferences } from "./emulator-player-preferences.ts";
import { getEmulatorSessionState } from "./emulator-session-store.ts";
import { hasStartedGame, playerWindow, type PlayerWindow } from "./emulator-stopped-game.ts";
import { useLatestRef } from "./use-latest-ref.ts";
import type { PlayerStatus } from "./use-player-status.ts";

const logger = createLogger("kept-place");

/** A game that only showed its title has no place worth keeping. This is about ten seconds of play. */
const MIN_NEW_GAME_FRAMES = 600;
const CHECK_INTERVAL_MS = 5000;
/** The least time between two places of a running game, per 8 MiB of its state, so a large state does not wear out storage. */
const MIN_KEEP_INTERVAL_MS = 60_000;
const INTERVAL_STATE_BYTES = 8 * 1024 * 1024;
/** An in-game save makes the last place an older one, so the next comes this much sooner. */
const SAVED_SPEEDUP = 4;
/** Taking a state halts the game. Past this, it would be seen. */
const MAX_HALT_MS = 50;

/** What the page knows about the places of one player. */
type PlayerPlaces = {
  /** The core's frame number at the last place. A paused game has no new place. */
  frame: number;
  keptAt: number;
  /** The least time to the next place, for the size of its state. */
  minIntervalMs: number;
  thumbnail?: Uint8Array;
  hasNewSave?: boolean;
  /** It is taken only as the visitor leaves from now on. */
  isSlow?: boolean;
};

type KeptPlaceOptions = {
  frameRef: RefObject<HTMLIFrameElement | null>;
  /** The loaded game in the session. */
  entryId: string | undefined;
  core: string | undefined;
  saveId: string | undefined;
  /** Where the place is stored. */
  stopKey: string | undefined;
  storageEnabled: boolean;
  playerStatus: PlayerStatus | undefined;
  /** False while another workflow tab is shown, which pauses the game. */
  active: boolean;
  /** A phone or a tablet. It can close a page for the memory that a large state takes. */
  touch: boolean;
};

const report = (error: unknown) => logger.warn("could not keep the place", { message: String(error) });

/** The picture of a place, or the one before it. The next places taken on leaving show it too. */
const takePicture = async (thumbnail: Promise<Uint8Array | undefined>, known: PlayerPlaces) => {
  const picture = await thumbnail.catch(() => undefined);
  if (picture) known.thumbnail = new Uint8Array(picture);
  return known.thumbnail;
};

/** The running game's frame number, or undefined when it has no place to keep since the last one. */
const findNewPlace = (player: PlayerWindow, known: PlayerPlaces, stopKey: string) => {
  const frame = player.EJS_emulator?.gameManager?.getFrameNum?.() ?? 0;
  if (frame < known.frame) known.frame = 0;
  const wanted = isEmulatorPlaceContinued(stopKey) ? 1 : MIN_NEW_GAME_FRAMES;
  return frame - known.frame < wanted ? undefined : frame;
};

type Keeping = { player: PlayerWindow; known: PlayerPlaces; ids: { saveId: string; stopKey: string }; frame: number };

const storePlace = (
  { ids, known }: Keeping,
  { data, gameName, gameLabel: label }: { data: Uint8Array; gameName: string; gameLabel: string },
  picture?: Promise<Uint8Array | undefined>,
) =>
  keepEmulatorPlace({
    data,
    gameId: ids.stopKey,
    gameName,
    isLeaving: !picture,
    label,
    picture,
    saveId: ids.saveId,
    thumbnail: known.thumbnail,
  });

/** Runs up to the storage's own write without a wait, because a closing page gets no second turn. */
const keepState = (keeping: Keeping, isLeaving: boolean): boolean => {
  const { player, known, frame } = keeping;
  const startedAt = performance.now();
  const taken = player.__romWeaverTakeStopState?.(true);
  if (!taken) return false;
  known.isSlow ||= performance.now() - startedAt > MAX_HALT_MS;
  known.minIntervalMs = MIN_KEEP_INTERVAL_MS * Math.max(1, taken.data.byteLength / INTERVAL_STATE_BYTES);
  Object.assign(known, { frame, hasNewSave: false, keptAt: Date.now() });
  // A hidden page draws nothing, so a place taken on leaving shows the picture of the one before it.
  void storePlace(keeping, taken, isLeaving ? undefined : takePicture(taken.thumbnail, known)).catch(report);
  return true;
};

/** A state that takes seconds to compress is kept only while the visitor stays away from the game. */
const keepPackedState = (keeping: Keeping, isAway: () => boolean) => {
  const packing = keeping.player.__romWeaverPackStopState?.(isAway);
  if (!packing) return;
  void packing.data
    .then((data) => {
      keeping.known.frame = keeping.frame;
      return storePlace(keeping, { ...packing, data });
    })
    .catch((error: unknown) => logger.debug("did not keep the place", { message: String(error) }));
};

/**
 * Keeps the place of a running game without a Stop: when its page is hidden or closed, when another game takes over,
 * and now and then while it runs, for a page that is lost. Call what it returns for a player that is about to go.
 */
const useKeptPlace = ({
  frameRef,
  entryId,
  core,
  saveId,
  stopKey,
  storageEnabled,
  playerStatus,
  active,
  touch,
}: KeptPlaceOptions) => {
  const { preferences } = usePlayerPreferences();
  const places = useRef(new WeakMap<Window, PlayerPlaces>());
  const activeRef = useLatestRef(active);
  const isLarge = core !== undefined && coreHasLargeState(core);
  // A crashed game could give a broken state. The 3DS core gives states, but loads none.
  const canSave = playerStatus?.phase !== "crashed" && core !== N3DS_CORE && !(isLarge && touch);
  const isAllowed = storageEnabled && canSave;
  const { autoSave, autoSaveMinutes } = autoSaveChoices(preferences);
  const isOn = isAllowed && autoSave;

  const placesOf = useCallback((player: Window) => {
    const known = places.current.get(player) ?? { frame: 0, keptAt: 0, minIntervalMs: 0 };
    places.current.set(player, known);
    return known;
  }, []);

  const keep = useCallback(
    (isLeaving: boolean) => {
      const player = playerWindow(frameRef.current);
      const ids = saveId && stopKey ? { saveId, stopKey } : undefined;
      const isRunning = hasStartedGame(frameRef.current);
      if (!(isOn && isRunning && player && ids)) return;
      const known = placesOf(player);
      try {
        const frame = findNewPlace(player, known, ids.stopKey);
        if (frame === undefined) return;
        const keeping = { frame, ids, known, player };
        if (!keepState(keeping, isLeaving) && isLeaving) {
          keepPackedState(keeping, () => document.hidden || !activeRef.current);
        }
      } catch (error) {
        // A core that gives no state is asked again only as the visitor leaves.
        known.isSlow = true;
        report(error);
      }
    },
    [activeRef, frameRef, isOn, placesOf, saveId, stopKey],
  );

  useEffect(() => {
    if (!isOn) return undefined;
    void prepareEmulatorPlaces().catch(report);
    const hide = () => {
      if (document.hidden) keep(true);
    };
    const leave = () => keep(true);
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", leave);
    };
  }, [isOn, keep]);

  useEffect(() => {
    if (!active) keep(true);
  }, [active, keep]);

  const keepWhenDue = useCallback(() => {
    const player = playerWindow(frameRef.current);
    if (!player || document.hidden) return;
    const { hasNewSave, isSlow, keptAt, minIntervalMs } = placesOf(player);
    const intervalMs = hasNewSave ? minIntervalMs / SAVED_SPEEDUP : Math.max(minIntervalMs, autoSaveMinutes * 60_000);
    if (!isSlow && Date.now() - keptAt >= intervalMs) keep(false);
  }, [autoSaveMinutes, frameRef, keep, placesOf]);

  useEffect(() => {
    if (!isOn || isLarge || !active) return undefined;
    const noteSave = (event: Event) => {
      const player = playerWindow(frameRef.current);
      if (player && (event as CustomEvent<{ gameId: string }>).detail.gameId === saveId) {
        placesOf(player).hasNewSave = true;
      }
    };
    const timer = window.setInterval(keepWhenDue, CHECK_INTERVAL_MS);
    window.addEventListener(EMULATOR_SAVES_CHANGED_EVENT, noteSave);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(EMULATOR_SAVES_CHANGED_EVENT, noteSave);
    };
  }, [active, frameRef, isLarge, isOn, keepWhenDue, placesOf, saveId]);

  return useCallback(() => {
    // Another game takes over, or this one closes. A restart of this game leaves its place on purpose.
    if (getEmulatorSessionState().currentGameId !== entryId) keep(true);
  }, [entryId, keep]);
};

export { useKeptPlace };
