import {
  EMULATOR_AUTO_SAVE_MINUTES_DEFAULT,
  type EmulatorPlayerPreferences,
} from "../../storage/browser/emulator-settings-schema.ts";
import { setEmulatorPlayerPreferences, useEmulatorSettings } from "../../storage/browser/emulator-settings.ts";

/** What the preferences say about auto saves, with the default of each choice that was never made. */
const autoSaveChoices = ({ autoSave, autoSaveMinutes, stopSave }: EmulatorPlayerPreferences) => ({
  autoSave: autoSave !== false,
  autoSaveMinutes: autoSaveMinutes ?? EMULATOR_AUTO_SAVE_MINUTES_DEFAULT,
  stopSave: stopSave ?? ("yes" as const),
});

/** The player's own choices, kept in this browser. */
const usePlayerPreferences = () => ({
  change: setEmulatorPlayerPreferences,
  preferences: useEmulatorSettings().global.player,
});

export { autoSaveChoices, usePlayerPreferences };
