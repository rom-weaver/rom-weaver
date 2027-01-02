// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLocalizer } from "../../../src/presentation/localization/index.ts";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import {
  EMULATOR_SETTINGS_STORAGE_KEY,
  EMULATOR_SYSTEMS,
} from "../../../src/storage/browser/emulator-settings-schema.ts";
import {
  saveCoreOptionsCatalog,
  setEmulatorAspectRatio,
  setEmulatorGameCheats,
  setEmulatorOption,
} from "../../../src/storage/browser/emulator-settings.ts";
import { EmulatorSettingsSection } from "../../../src/webapp/components/emulator-settings.tsx";
import { createFindIndex, searchFind } from "../../../src/webapp/find-index.ts";

vi.mock("../../../src/presentation/react/overlay-portal.ts", () => ({
  getOverlayPortalTarget: () => document.body,
}));

type StoredBinding = { keyCode?: number; gamepad?: string; autofire?: boolean };

type StoredSettings = {
  global: {
    aspectRatio: string;
    controls: Record<string, Record<string, StoredBinding>>;
    muted: boolean;
    options: Record<string, string>;
    pad: {
      mode: string;
      size: string;
      opacity: string;
      keyLabels: boolean;
      leftHanded: boolean;
      doubleTapClick: boolean;
    };
    player: {
      savesKept: number;
      slotSize: string;
      autoSave?: boolean;
      autoSaveMinutes?: number;
      stopSave?: string;
    };
    volume: number;
  };
  systems: Record<string, { options?: Record<string, string>; aspectRatio?: string; padDirection?: string }>;
  games: Record<string, { label?: string; options?: Record<string, string>; aspectRatio?: string; cheats?: unknown[] }>;
};

const stored = (): StoredSettings =>
  JSON.parse(localStorage.getItem(EMULATOR_SETTINGS_STORAGE_KEY) ?? "{}") as StoredSettings;

const renderSection = () =>
  render(
    <RomWeaverSettingsProvider settings={{}}>
      <div className="rw-app">
        <EmulatorSettingsSection />
      </div>
    </RomWeaverSettingsProvider>,
  );

const scopeFieldset = () => screen.getByRole("group", { name: "Scope" });

const chooseScope = (name: "All games" | "System" | "Game") => {
  fireEvent.click(within(scopeFieldset()).getByRole("button", { name }));
};

const changeSelect = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};

const openControls = () => {
  const toggle = screen.getByRole("button", { name: /controls & on-screen pad/i });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
};

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

describe("EmulatorSettingsSection", () => {
  it("sets when a game auto saves, for all games only", () => {
    renderSection();
    changeSelect("Auto save every", "10");
    changeSelect("Auto save on Stop", "no");
    expect(stored().global.player).toMatchObject({ autoSaveMinutes: 10, stopSave: "no" });
    fireEvent.click(screen.getByLabelText("Auto save as you play"));
    expect(stored().global.player.autoSave).toBe(false);
    expect(screen.queryByLabelText("Auto save every")).toBeNull();
    chooseScope("System");
    expect(screen.queryByLabelText("Auto save on Stop")).toBeNull();
  });

  it("persists system overrides immediately and clears them back to inherited", () => {
    setEmulatorOption({ kind: "global" }, { name: "shader", value: "crt-geom.glslp" });
    renderSection();

    const shader = screen.getByLabelText("Screen filter") as HTMLSelectElement;
    expect(shader.value).toBe("crt-geom.glslp");
    expect(screen.getByText("Preferences apply to the browser Emulator and save immediately.")).toBeTruthy();
    expect(screen.getByText(/System \/ Game/)).toBeTruthy();

    chooseScope("System");
    expect(within(scopeFieldset()).getByRole("button", { name: "System" }).getAttribute("aria-pressed")).toBe("true");
    const systemSelect = screen.getByLabelText("System") as HTMLSelectElement;
    expect(systemSelect.options).toHaveLength(EMULATOR_SYSTEMS.length);
    expect(screen.getByText("Volume and mute apply to all games.")).toBeTruthy();

    fireEvent.change(systemSelect, { target: { value: "snes" } });
    const inheritedShader = screen.getByLabelText("Screen filter") as HTMLSelectElement;
    expect(inheritedShader.value).toBe("");
    expect(inheritedShader.options[0]?.textContent).toBe("Inherited (CRT geom)");

    fireEvent.change(inheritedShader, { target: { value: "sabr" } });
    expect(stored().systems.snes?.options?.shader).toBe("sabr");

    const aspect = screen.getByLabelText("Aspect ratio") as HTMLSelectElement;
    expect(aspect.value).toBe("");
    expect(aspect.options[0]?.textContent).toBe("Inherited (Automatic (core default))");
    fireEvent.change(aspect, { target: { value: "4:3" } });
    expect(stored().systems.snes?.aspectRatio).toBe("4:3");
    fireEvent.change(aspect, { target: { value: "" } });
    expect(stored().systems.snes?.aspectRatio).toBeUndefined();

    fireEvent.change(screen.getByLabelText("Screen filter"), { target: { value: "" } });
    expect(stored().systems.snes).toBeUndefined();
  });

  it("renders game scope with saved games, cheats count, and per-game edits", () => {
    const sha1 = "a".repeat(40);
    const meta = { core: "nes", label: "Super Mario", system: "nes" as const };
    setEmulatorGameCheats(sha1, [{ checked: true, code: "AAAA", desc: "Infinite lives" }], meta);
    setEmulatorAspectRatio({ kind: "game", sha1 }, "4:3", meta);
    renderSection();

    chooseScope("Game");
    const gameSelect = screen.getByLabelText("Game") as HTMLSelectElement;
    expect(gameSelect.value).toBe(sha1);
    expect(gameSelect.options[0]?.textContent).toBe("Super Mario · aaaaaaaa");
    expect(screen.getByText("1 saved cheat")).toBeTruthy();

    const aspect = screen.getByLabelText("Aspect ratio") as HTMLSelectElement;
    expect(aspect.value).toBe("4:3");
    fireEvent.change(aspect, { target: { value: "" } });
    expect(stored().games[sha1]?.aspectRatio).toBeUndefined();
    expect(screen.getByText("1 saved cheat")).toBeTruthy();

    const vsync = screen.getByLabelText("VSync") as HTMLSelectElement;
    expect(vsync.value).toBe("");
    fireEvent.change(vsync, { target: { value: "disabled" } });
    expect(stored().games[sha1]?.options?.vsync).toBe("disabled");
    fireEvent.change(vsync, { target: { value: "" } });
    expect(stored().games[sha1]?.options?.vsync).toBeUndefined();
  });

  it("offers no rewind setting or rewind key for the 3DS", () => {
    renderSection();
    chooseScope("System");
    changeSelect("System", "3ds");
    openControls();
    expect(screen.getByText("Fast forward", { selector: "strong" })).toBeTruthy();
    expect(screen.queryByText("Rewind", { selector: "strong" })).toBeNull();
    expect(screen.queryByLabelText("Rewind")).toBeNull();
    expect(screen.queryByLabelText("Rewind step")).toBeNull();
    changeSelect("System", "snes");
    expect(screen.getByLabelText("Rewind step")).toBeTruthy();
  });

  it("shows an empty hint when there are no saved games", () => {
    renderSection();
    chooseScope("Game");
    expect(screen.getByText("Play a game and save a per-game setting to manage it here.")).toBeTruthy();
    expect(screen.queryByLabelText("Game")).toBeNull();
  });

  it("mutes and changes volume without losing the saved level", () => {
    renderSection();
    const slider = screen.getByLabelText("Volume") as HTMLInputElement;
    expect(slider.value).toBe("50");

    fireEvent.change(slider, { target: { value: "40" } });
    expect(stored().global.volume).toBeCloseTo(0.4);
    expect(stored().global.muted).toBe(false);

    const mute = screen.getByRole("checkbox", { name: "Mute" }) as HTMLInputElement;
    fireEvent.click(mute);
    expect(stored().global.muted).toBe(true);
    expect(stored().global.volume).toBeCloseTo(0.4);
    expect((screen.getByLabelText("Volume") as HTMLInputElement).value).toBe("0");

    fireEvent.click(screen.getByRole("checkbox", { name: "Mute" }));
    expect(stored().global.muted).toBe(false);
    expect((screen.getByLabelText("Volume") as HTMLInputElement).value).toBe("40");

    fireEvent.change(screen.getByLabelText("Volume"), { target: { value: "0" } });
    expect(stored().global.muted).toBe(true);
    expect(stored().global.volume).toBeCloseTo(0.4);
  });

  it("captures control bindings and edits the on-screen pad and player preferences", () => {
    renderSection();
    openControls();

    fireEvent.click(screen.getByRole("button", { name: "Set: A" }));
    expect(screen.getByRole("button", { name: "Cancel: A" })).toBeTruthy();
    expect(screen.getAllByText("Press a key...").length).toBeGreaterThan(0);
    fireEvent.keyDown(window, { key: "a", keyCode: 65 });
    expect(stored().global.controls["0"]?.["8"]).toEqual({ gamepad: "BUTTON_1", keyCode: 65 });

    const autofire = screen.getByRole("checkbox", { name: "Autofire: A" }) as HTMLInputElement;
    fireEvent.click(autofire);
    expect(stored().global.controls["0"]?.["8"]?.autofire).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Clear: A" }));
    expect(stored().global.controls["0"]?.["8"]).toEqual({ keyCode: 0 });

    fireEvent.click(screen.getByRole("button", { name: "Reset to defaults" }));
    expect(stored().global.controls).toEqual({});

    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(stored().global.controls["0"]?.["8"]).toEqual({ keyCode: 0 });

    changeSelect("Show the pad", "on");
    expect(stored().global.pad.mode).toBe("on");
    changeSelect("Button size", "large");
    expect(stored().global.pad.size).toBe("large");
    changeSelect("Opacity", "70");
    expect(stored().global.pad.opacity).toBe("70");
    fireEvent.click(screen.getByRole("checkbox", { name: "Show keys on the pad" }));
    expect(stored().global.pad.keyLabels).toBe(false);
    fireEvent.click(screen.getByRole("checkbox", { name: "Left-handed layout" }));
    expect(stored().global.pad.leftHanded).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "Double-tap a stick to press it in" }));
    expect(stored().global.pad.doubleTapClick).toBe(false);

    changeSelect("Saves to keep", "20");
    expect(stored().global.player.savesKept).toBe(20);
    changeSelect("Picture size", "medium");
    expect(stored().global.player.slotSize).toBe("medium");

    chooseScope("System");
    changeSelect("Direction control", "stick");
    expect(stored().systems.nes?.padDirection).toBe("stick");
  });

  it("renders discovered core options and lets migrated options be cleared", () => {
    const core = EMULATOR_SYSTEMS.find((entry) => entry.system === "segaSaturn")?.core ?? "";
    saveCoreOptionsCatalog(core, {
      locale: "en",
      options: [
        {
          choices: [
            { label: "Auto", value: "auto" },
            { label: "NTSC", value: "ntsc" },
          ],
          defaultValue: "auto",
          key: "yabause_region",
          label: "Region",
          restart: false,
        },
      ],
    });
    setEmulatorOption({ kind: "system", system: "segaSaturn" }, { name: "yabause_addon_cartridge", value: "4M_ram" });
    renderSection();

    chooseScope("System");
    fireEvent.change(screen.getByLabelText("System"), { target: { value: "segaSaturn" } });

    const region = screen.getByLabelText("Region") as HTMLSelectElement;
    expect(region.value).toBe("");
    expect(region.options[0]?.textContent).toBe("Inherited (Auto)");
    fireEvent.change(region, { target: { value: "ntsc" } });
    expect(stored().systems.segaSaturn?.options?.yabause_region).toBe("ntsc");

    expect(screen.getByText("yabause_addon_cartridge")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear override: yabause_addon_cartridge" }));
    expect(stored().systems.segaSaturn?.options?.yabause_addon_cartridge).toBeUndefined();
    expect(stored().systems.segaSaturn?.options?.yabause_region).toBe("ntsc");
  });

  it("shows saved global core options in global scope", () => {
    setEmulatorOption({ kind: "global" }, { name: "yabause_addon_cartridge", value: "4M_ram" });
    renderSection();
    expect(screen.getByText("Saved core options")).toBeTruthy();
    expect(screen.getByText("yabause_addon_cartridge")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear override: yabause_addon_cartridge" }));
    expect(stored().global.options.yabause_addon_cartridge).toBeUndefined();
    expect(screen.getByText(/System \/ Game/)).toBeTruthy();
  });

  it("asks for confirmation before resetting a scope", () => {
    const sha1 = "b".repeat(40);
    const meta = { core: "nes", label: "Zelda", system: "nes" as const };
    setEmulatorOption({ kind: "global" }, { name: "shader", value: "crt-geom.glslp" });
    setEmulatorGameCheats(sha1, [{ checked: true, code: "AAAA", desc: "Cheat" }], meta);
    setEmulatorAspectRatio({ kind: "game", sha1 }, "16:9", meta);
    renderSection();

    fireEvent.click(screen.getByRole("button", { name: "Reset All games" }));
    const globalDialog = screen.getByRole("dialog", { name: "Reset emulator settings?" });
    expect(within(globalDialog).getByText(/All games/)).toBeTruthy();
    fireEvent.click(within(globalDialog).getByRole("button", { name: "Cancel" }));
    expect(stored().global.options.shader).toBe("crt-geom.glslp");

    fireEvent.click(screen.getByRole("button", { name: "Reset All games" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Reset emulator settings?" })).getByRole("button", { name: "Reset" }),
    );
    expect(stored().global.options.shader).toBeUndefined();
    expect(screen.queryByRole("dialog", { name: "Reset emulator settings?" })).toBeNull();

    chooseScope("Game");
    fireEvent.click(screen.getByRole("button", { name: "Reset Zelda" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Reset emulator settings?" })).getByRole("button", { name: "Reset" }),
    );
    expect(stored().games[sha1]).toBeUndefined();
    expect(screen.getByText("Play a game and save a per-game setting to manage it here.")).toBeTruthy();
  });

  it("indexes emulator settings in Find with DOM anchors that resolve", () => {
    const index = createFindIndex({ localizer: createLocalizer("en"), tabs: [] });
    const entries = index.entries.filter(
      (entry) => entry.id === "setting:emulator" || entry.id.startsWith("setting:emulator-"),
    );
    expect(entries).toHaveLength(4);
    expect(entries.map((entry) => entry.label)).toEqual([
      "Emulator settings",
      "Emulator · Video & speed",
      "Emulator · Controls & on-screen pad",
      "Emulator · Core options",
    ]);

    renderSection();
    for (const entry of entries) {
      expect(entry.action.type).toBe("settings");
      const fieldId = entry.action.type === "settings" ? entry.action.fieldId : undefined;
      expect(fieldId).toBeTruthy();
      expect(document.getElementById(fieldId ?? "")).not.toBeNull();
    }

    expect(
      searchFind(index, "shader").some(
        (result) =>
          result.entry.action.type === "settings" && result.entry.action.fieldId === "settings-emulator-video",
      ),
    ).toBe(true);
    expect(
      searchFind(index, "core options").some(
        (result) =>
          result.entry.action.type === "settings" && result.entry.action.fieldId === "settings-emulator-core-options",
      ),
    ).toBe(true);
  });
});
