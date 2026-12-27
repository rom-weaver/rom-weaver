import { createLogger } from "../../lib/logging.ts";

/** Slot 1 lives in a save record's `state`; slots 2 and up keep their bytes in the state store. */
const EMULATOR_STATE_SLOTS = 9;

/** How many recent in-game saves a game can keep, and how many it keeps until the player picks another. */
const EMULATOR_RECENT_SAVE_COUNTS = [3, 5, 10, 20] as const;
const EMULATOR_RECENT_SAVE_DEFAULT = 10;

const PLAYER_PREFERENCES_KEY = "rom-weaver-emulator-player";

const SLOT_SIZES = ["small", "medium", "large"] as const;
type SlotSize = (typeof SLOT_SIZES)[number];
type PlayerPreferences = { slotSize: SlotSize; savesKept: number };

const logger = createLogger("emulator-state-slots");

/** The player's choices as this browser stores them, with the default limit when none is stored. */
const readPlayerPreferences = (): PlayerPreferences => {
  let stored: { slotSize?: unknown; savesKept?: unknown } = {};
  try {
    stored = (JSON.parse(globalThis.localStorage?.getItem(PLAYER_PREFERENCES_KEY) ?? "null") as typeof stored) ?? {};
  } catch (error) {
    logger.warn("could not read the player preferences", { message: String(error) });
  }
  return {
    savesKept: EMULATOR_RECENT_SAVE_COUNTS.find((count) => count === stored.savesKept) ?? EMULATOR_RECENT_SAVE_DEFAULT,
    slotSize: SLOT_SIZES.find((size) => size === stored.slotSize) ?? "small",
  };
};

/** Throws when this browser refuses the write. */
const writePlayerPreferences = (preferences: PlayerPreferences) =>
  globalThis.localStorage?.setItem(PLAYER_PREFERENCES_KEY, JSON.stringify(preferences));

/** Dispatched on the window after a player's save state is stored or fails to store. */
const EMULATOR_STATES_CHANGED_EVENT = "rom-weaver-emulator-states-changed";
/** Dispatched on the window after a player's in-game save or its list of recent saves changes. */
const EMULATOR_SAVES_CHANGED_EVENT = "rom-weaver-emulator-saves-changed";

export {
  EMULATOR_RECENT_SAVE_COUNTS,
  EMULATOR_SAVES_CHANGED_EVENT,
  EMULATOR_STATE_SLOTS,
  EMULATOR_STATES_CHANGED_EVENT,
  readPlayerPreferences,
  SLOT_SIZES,
  writePlayerPreferences,
};
export type { PlayerPreferences, SlotSize };
