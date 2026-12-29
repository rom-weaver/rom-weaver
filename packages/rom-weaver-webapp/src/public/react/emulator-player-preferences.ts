import { setEmulatorPlayerPreferences, useEmulatorSettings } from "../../storage/browser/emulator-settings.ts";

/** The player's own choices, kept in this browser. */
const usePlayerPreferences = () => ({
  change: setEmulatorPlayerPreferences,
  preferences: useEmulatorSettings().global.player,
});

export { usePlayerPreferences };
