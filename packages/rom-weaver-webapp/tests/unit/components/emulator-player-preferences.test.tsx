// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { usePlayerPreferences } from "../../../src/public/react/emulator-player-preferences.ts";
import {
  EMULATOR_SETTINGS_STORAGE_KEY,
  createDefaultEmulatorSettingsStore,
} from "../../../src/storage/browser/emulator-settings-schema.ts";
import { readEmulatorSettings } from "../../../src/storage/browser/emulator-settings.ts";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it("keeps another tab's save count when the open menu changes slot size", () => {
  const { result } = renderHook(usePlayerPreferences);
  const otherTab = createDefaultEmulatorSettingsStore();
  otherTab.global.player.savesKept = 20;
  const newValue = JSON.stringify(otherTab);

  act(() => {
    localStorage.setItem(EMULATOR_SETTINGS_STORAGE_KEY, newValue);
    window.dispatchEvent(new StorageEvent("storage", { key: EMULATOR_SETTINGS_STORAGE_KEY, newValue }));
  });
  const savesKeptInOpenMenu = result.current.preferences.savesKept;
  act(() => {
    result.current.change({ slotSize: "large" });
  });

  expect(readEmulatorSettings().global.player).toEqual({ savesKept: 20, slotSize: "large" });
  expect(savesKeptInOpenMenu).toBe(20);
  expect(result.current.preferences).toEqual({ savesKept: 20, slotSize: "large" });
});
