/** Slot 1 lives in a save record's `state`; slots 2 and up keep their bytes in the state store. */
const EMULATOR_STATE_SLOTS = 9;

/** How many recent in-game saves a game can keep, and how many it keeps until the player picks another. */
const EMULATOR_RECENT_SAVE_COUNTS = [3, 5, 10, 20] as const;
const EMULATOR_RECENT_SAVE_DEFAULT = 10;

/** Dispatched on the window after a player's save state is stored or fails to store. */
const EMULATOR_STATES_CHANGED_EVENT = "rom-weaver-emulator-states-changed";
/** Dispatched on the window after a player's in-game save or its list of recent saves changes. */
const EMULATOR_SAVES_CHANGED_EVENT = "rom-weaver-emulator-saves-changed";

export {
  EMULATOR_RECENT_SAVE_COUNTS,
  EMULATOR_RECENT_SAVE_DEFAULT,
  EMULATOR_SAVES_CHANGED_EVENT,
  EMULATOR_STATE_SLOTS,
  EMULATOR_STATES_CHANGED_EVENT,
};
