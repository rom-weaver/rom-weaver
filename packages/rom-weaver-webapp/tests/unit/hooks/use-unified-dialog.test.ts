// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SETTINGS_FIELD_METADATA } from "../../../src/webapp/settings/settings-metadata.ts";
import { useUnifiedDialog } from "../../../src/webapp/use-unified-dialog.ts";

vi.mock("../../../src/webapp/components/log-dialog.tsx", () => ({ LogDialog: () => null }));
vi.mock("../../../src/webapp/webapp-settings.tsx", () => ({ SettingsPanel: () => null }));

type Arguments = Parameters<typeof useUnifiedDialog>;

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

describe("opening the console on one setting", () => {
  it.each([
    ["logLevel", "settings"],
    ["emulatorSaveStorageEnabled", "storage"],
    ["keepTestedRomsEnabled", "storage"],
  ] as const)("shows %s in the %s section, with fresh values", (key, tab) => {
    const onOpenSettings = vi.fn();
    const actions = { onOpenSettings } as unknown as Arguments[0];
    const state = { settingsDialogOpen: false } as unknown as Arguments[1];
    const { result } = renderHook(() => useUnifiedDialog(actions, state));

    act(() => result.current.openSettingsTab(SETTINGS_FIELD_METADATA[key].id));

    expect(result.current.logTab).toBe(tab);
    expect(result.current.settingsFocusHint?.fieldId).toBe(SETTINGS_FIELD_METADATA[key].id);
    expect(onOpenSettings).toHaveBeenCalledOnce();
  });

  it("does not ask for the setting again on a later visit to its section", () => {
    const actions = { onOpenSettings: vi.fn() } as unknown as Arguments[0];
    const state = { settingsDialogOpen: false } as unknown as Arguments[1];
    const { result } = renderHook(() => useUnifiedDialog(actions, state));

    act(() => result.current.openSettingsTab(SETTINGS_FIELD_METADATA.keepTestedRomsEnabled.id));
    act(() => result.current.closeDialog());
    act(() => result.current.openStorageTab());

    expect(result.current.logTab).toBe("storage");
    expect(result.current.settingsFocusHint).toBeNull();
  });
});
