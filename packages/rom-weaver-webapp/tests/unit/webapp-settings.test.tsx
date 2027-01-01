// @vitest-environment happy-dom
import { act, fireEvent, render, within } from "@testing-library/react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { preloadCatalog } from "../../src/presentation/localization/index.ts";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import {
  getDefaultSettings,
  getSettingsUiState,
  SETTINGS_FIELD_METADATA,
  STORAGE_TAB_FIELDS,
} from "../../src/webapp/settings/settings-state.ts";
import { setHostDefaultSettings } from "../../src/webapp/settings/settings-metadata.ts";
import { setAdvancedSettings } from "../../src/webapp/advanced-settings.ts";
import { SettingsPanel, SettingsSwitch } from "../../src/webapp/webapp-settings.tsx";
import { createEmptyValidationState } from "../../src/webapp/webapp-state-types.ts";

describe("SettingsPanel sections", () => {
  it("hides threads and codec settings until Advanced is on", () => {
    setAdvancedSettings(false);
    const draftSettings = getDefaultSettings();
    const { container, queryByRole } = render(
      <RomWeaverSettingsProvider settings={draftSettings}>
        <SettingsPanel
          draftSettings={draftSettings}
          onDraftChange={() => undefined}
          uiState={getSettingsUiState(draftSettings)}
          validation={createEmptyValidationState()}
        />
      </RomWeaverSettingsProvider>,
    );
    const titles = () => Array.from(container.querySelectorAll(".setgroup .gtitle"), (title) => title.textContent);

    expect(container.querySelector("#settings-worker-threads")).toBeNull();
    expect(titles()).toEqual(["Webapp", "Compression", "Behavior", "Emulator", "Your server"]);
    // The console's Advanced switch is the only control for these fields.
    expect(queryByRole("button", { name: /advanced/i })).toBeNull();
    act(() => setAdvancedSettings(true));
    expect(container.querySelector("#settings-worker-threads")).not.toBeNull();
    expect(titles()).toEqual([
      "Webapp",
      "Codecs",
      "RVZ",
      "File names",
      "Compression",
      "Behavior",
      "Emulator",
      "Your server",
    ]);
    act(() => setAdvancedSettings(false));
  });

  it("lets a visitor empty the replacement character a server set", () => {
    setHostDefaultSettings({ fileNameReplaceChar: "_" });
    const draftSettings = getDefaultSettings();
    const onDraftChange = vi.fn();
    act(() => setAdvancedSettings(true));
    onTestFinished(() => {
      act(() => setAdvancedSettings(false));
      setHostDefaultSettings({});
    });
    const { container } = render(
      <RomWeaverSettingsProvider settings={draftSettings}>
        <SettingsPanel
          draftSettings={draftSettings}
          onDraftChange={onDraftChange}
          uiState={getSettingsUiState(draftSettings)}
          validation={createEmptyValidationState()}
        />
      </RomWeaverSettingsProvider>,
    );
    const field = container.querySelector<HTMLInputElement>("#settings-file-name-replace-char");
    if (!field) throw new Error("The replacement character field is missing");
    expect(field.value).toBe("_");
    fireEvent.change(field, { target: { value: "" } });
    expect(onDraftChange).toHaveBeenLastCalledWith("fileNameReplaceChar", "");
  });

  it("starts with the offline-copy choice enabled and stages changes", () => {
    const draftSettings = getDefaultSettings();
    const onDraftChange = vi.fn();
    const { getByRole } = render(
      <RomWeaverSettingsProvider settings={draftSettings}>
        <SettingsPanel
          draftSettings={draftSettings}
          onDraftChange={onDraftChange}
          uiState={getSettingsUiState(draftSettings)}
          validation={createEmptyValidationState()}
        />
      </RomWeaverSettingsProvider>,
    );
    const checkbox = getByRole("checkbox", { name: "Keep an offline copy" }) as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
    fireEvent.click(checkbox);
    expect(onDraftChange).toHaveBeenCalledWith("offlineCopyEnabled", false);
  });

  it("shows one switch for a section that places it, with its help", () => {
    const draftSettings = getDefaultSettings();
    const onDraftChange = vi.fn();
    const { container } = render(
      <RomWeaverSettingsProvider settings={draftSettings}>
        {STORAGE_TAB_FIELDS.map((key) => (
          <SettingsSwitch
            draftSettings={draftSettings}
            fieldKey={key}
            key={key}
            onDraftChange={onDraftChange}
            validation={createEmptyValidationState()}
          />
        ))}
      </RomWeaverSettingsProvider>,
    );
    const panel = within(container);
    expect(panel.getAllByRole("checkbox").map(({ id }) => id)).toEqual([
      "settings-emulator-save-storage-enabled",
      "settings-keep-tested-roms-enabled",
    ]);
    expect(container.querySelector(".gtitle")).toBeNull();
    for (const key of STORAGE_TAB_FIELDS) {
      const name = SETTINGS_FIELD_METADATA[key].label;
      expect(panel.getByRole("button", { name: `About ${name}` })).toBeTruthy();
      const checkbox = panel.getByRole("checkbox", { name }) as HTMLInputElement;
      const before = checkbox.checked;
      fireEvent.click(checkbox);
      expect(onDraftChange).toHaveBeenLastCalledWith(key, !before);
    }
  });

  it("explains every setting that turns something on or off", () => {
    const draftSettings = getDefaultSettings();
    const { container, getByRole } = render(
      <RomWeaverSettingsProvider settings={draftSettings}>
        <SettingsPanel
          draftSettings={draftSettings}
          onDraftChange={() => undefined}
          uiState={getSettingsUiState(draftSettings)}
          validation={createEmptyValidationState()}
        />
      </RomWeaverSettingsProvider>,
    );
    const names = Object.values(SETTINGS_FIELD_METADATA)
      .filter((field) => field.kind === "checkbox" && container.querySelector(`#${field.id}`))
      .map((field) => field.label);
    expect(names).toContain("Enable alpha tools");
    for (const name of names) expect(getByRole("button", { name: `About ${name}` })).toBeTruthy();
  });

  it("separates Webapp presentation and Behavior workflow settings", () => {
    const draftSettings = getDefaultSettings();
    const { container } = render(
      <RomWeaverSettingsProvider settings={draftSettings}>
        <SettingsPanel
          draftSettings={draftSettings}
          onDraftChange={() => undefined}
          uiState={getSettingsUiState(draftSettings)}
          validation={createEmptyValidationState()}
        />
      </RomWeaverSettingsProvider>,
    );
    const groupFor = (id: string) => container.querySelector(id)?.closest(".setgroup");
    const webappGroup = groupFor("#settings-theme");
    const behaviorGroup = groupFor("#settings-weave-package");

    expect(webappGroup?.querySelector(".gtitle")?.textContent).toBe("Webapp");
    for (const id of [
      "#settings-language",
      "#settings-accent",
      "#settings-byte-units",
      "#settings-log-level",
      "#settings-offline-copy-enabled",
      "#settings-onboarding-enabled",
      "#settings-support-prompt-enabled",
      "#settings-alpha-tools-enabled",
    ])
      expect(groupFor(id)).toBe(webappGroup);

    expect(behaviorGroup?.querySelector(".gtitle")?.textContent).toBe("Behavior");
    for (const id of [
      "#settings-post-apply-download-behavior",
      "#settings-post-apply-test-behavior",
      "#settings-fix-checksum",
      "#settings-require-input-checksum-match",
    ])
      expect(groupFor(id)).toBe(behaviorGroup);

    // These two sit beside their lists, in Saves & storage.
    expect(groupFor("#settings-emulator-save-storage-enabled")).toBeUndefined();
    expect(groupFor("#settings-keep-tested-roms-enabled")).toBeUndefined();

    expect(webappGroup).not.toBe(behaviorGroup);
    expect(container.querySelector("#settings-apply-play-button-enabled")).toBeNull();
  });
});

describe("SettingsPanel localization", () => {
  it("renders group titles, option labels, and details in German", async () => {
    await preloadCatalog("de");
    setAdvancedSettings(true);
    const draftSettings = { ...getDefaultSettings(), language: "de" };
    const { container, getAllByRole } = render(
      <RomWeaverSettingsProvider settings={draftSettings}>
        <SettingsPanel
          draftSettings={draftSettings}
          onDraftChange={() => undefined}
          uiState={getSettingsUiState(draftSettings)}
          validation={createEmptyValidationState()}
        />
      </RomWeaverSettingsProvider>,
    );
    const titles = Array.from(container.querySelectorAll(".setgroup .gtitle"), (title) => title.textContent);
    expect(titles).toEqual(expect.arrayContaining(["Web-App", "Verhalten", "Komprimierung"]));
    // Group anchors keep their stable English ids in every locale.
    expect(container.querySelector("#settings-group-compression")).not.toBeNull();
    const logLevel = container.querySelector("#settings-log-level") as HTMLSelectElement;
    expect(Array.from(logLevel.options, (option) => option.textContent)).toContain("Fehler");
    const byteUnits = container.querySelector("#settings-byte-units") as HTMLSelectElement;
    expect(byteUnits.options[0]?.textContent).toBe("Dezimal (KB, MB, GB) (Standard)");
    expect(getAllByRole("button", { name: /Info zu / }).length).toBeGreaterThan(0);
    // The slider announces its level name, not the bare index.
    const slider = container.querySelector("#settings-compression-profile") as HTMLInputElement;
    expect(slider.getAttribute("aria-valuetext")).toBeTruthy();
    setAdvancedSettings(false);
  });
});
