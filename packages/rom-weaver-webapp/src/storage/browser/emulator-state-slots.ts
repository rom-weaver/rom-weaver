/** Slot 1 lives in a save record's `state`; slots 2 and up keep their bytes in the state store. */
const EMULATOR_STATE_SLOTS = 9;

/** Dispatched on the window after a player's save state is stored or fails to store. */
const EMULATOR_STATES_CHANGED_EVENT = "rom-weaver-emulator-states-changed";

export { EMULATOR_STATE_SLOTS, EMULATOR_STATES_CHANGED_EVENT };
