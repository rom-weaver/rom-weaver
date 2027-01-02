// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createEmulatorSettingsExport,
  importEmulatorSettings,
  migrateLegacyEmulatorStorage,
  parseEmulatorSettingsBlob,
  readCoreOptionsCatalog,
  readEmulatorSettings,
  replaceEmulatorControls,
  resetEmulatorScope,
  resetEmulatorSettingsCacheForTests,
  saveCoreOptionsCatalog,
  setEmulatorAspectRatio,
  setEmulatorAudio,
  setEmulatorControlBinding,
  setEmulatorGameCheats,
  setEmulatorOption,
  setEmulatorPadDirection,
  setEmulatorPadGlobal,
  setEmulatorPlayerPreferences,
  subscribeEmulatorSettings,
} from "../../src/storage/browser/emulator-settings.ts";
import type { EmulatorControlsMap } from "../../src/storage/browser/emulator-settings-schema.ts";
import {
  createDefaultEmulatorSettingsStore,
  diffControlsFromBase,
  EMULATOR_DEFAULT_CONTROLS,
  EMULATOR_KEY_MAP,
  EMULATOR_SETTINGS_EXPORT_FORMAT,
  EMULATOR_SETTINGS_STORAGE_KEY,
  EMULATOR_SHADERS,
  EMULATOR_SYSTEMS,
  hasCustomEmulatorSettings,
  isAllowedEmulatorOption,
  isEmulatorUiOptionKey,
  lookupEmulatorKeyCode,
  MAX_EMULATOR_SETTINGS_IMPORT_BYTES,
  mergeControlsMaps,
  mergeImportedEmulatorSettings,
  normalizeEmulatorSettingsStore,
  parseEmulatorSettingsExport,
  resolveEmulatorSettings,
  resolveInheritedControls,
  serializeEmulatorSettingsExport,
} from "../../src/storage/browser/emulator-settings-schema.ts";
import {
  changePadPreferences,
  PAD_PREFERENCES_KEY,
  readPadPreferences,
} from "../../src/public/react/emulator-pad-preferences.ts";
import { readPlayerPreferences, writePlayerPreferences } from "../../src/storage/browser/emulator-state-slots.ts";

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);
const SHA_C = "c".repeat(40);

beforeEach(() => {
  resetEmulatorSettingsCacheForTests();
  localStorage.clear();
});

describe("emulator settings schema", () => {
  it("lists the built-in shaders and 24 real systems with their cores and schemes", () => {
    expect(EMULATOR_SHADERS.map((shader) => shader.value)).toEqual([
      "disabled",
      "2xScaleHQ.glslp",
      "4xScaleHQ.glslp",
      "sabr",
      "crt-aperture.glslp",
      "crt-easymode.glslp",
      "crt-geom.glslp",
      "crt-caligari",
      "crt-lottes",
      "crt-zfast",
      "bicubic",
      "mix-frames",
    ]);
    expect(EMULATOR_SYSTEMS).toHaveLength(24);
    const bySystem = Object.fromEntries(EMULATOR_SYSTEMS.map((entry) => [entry.system, entry]));
    expect(bySystem.gc?.core).toBe("dolphin");
    expect(bySystem.wii?.core).toBe("dolphin");
    expect(bySystem.ps2?.core).toBe("tabstationtoo");
    expect(
      EMULATOR_SYSTEMS.filter((entry) => !entry.controlScheme)
        .map((entry) => entry.system)
        .sort(),
    ).toEqual(["3ds", "gc", "ps2", "wii"]);
    expect(bySystem.nes?.controlScheme).toBe("nes");
  });

  it("maps EmulatorJS key names to key codes and exposes the player 0 defaults", () => {
    expect(EMULATOR_KEY_MAP[0]).toBe("");
    expect(EMULATOR_KEY_MAP[65]).toBe("a");
    expect(EMULATOR_KEY_MAP[222]).toBe("single quote");
    expect(lookupEmulatorKeyCode("A")).toBe(65);
    expect(lookupEmulatorKeyCode("up arrow")).toBe(38);
    expect(lookupEmulatorKeyCode(123)).toBe(123);
    expect(lookupEmulatorKeyCode("")).toBe(0);
    expect(lookupEmulatorKeyCode("not a key")).toBeUndefined();
    expect(EMULATOR_DEFAULT_CONTROLS[0]?.[0]).toEqual({ gamepad: "BUTTON_2", keyCode: 88 });
    expect(EMULATOR_DEFAULT_CONTROLS[0]?.[14]).toEqual({ gamepad: "LEFT_STICK", keyCode: 0 });
  });

  it("only allows user-settable options that are safe to store and apply", () => {
    expect(isAllowedEmulatorOption("", "x")).toBe(false);
    expect(isAllowedEmulatorOption("ejs_threads", "enabled")).toBe(false);
    expect(isAllowedEmulatorOption("webgl2Enabled", "enabled")).toBe(false);
    expect(isAllowedEmulatorOption("disk", "1")).toBe(false);
    expect(isAllowedEmulatorOption("fastForward", "enabled")).toBe(false);
    expect(isAllowedEmulatorOption("retroarch_core", "nestopia")).toBe(false);
    expect(isAllowedEmulatorOption("retroarch_core", "picodrive")).toBe(true);
    expect(isAllowedEmulatorOption("retroarch_core", "genesis_plus_gx")).toBe(true);
    expect(isAllowedEmulatorOption("save-save-interval", "300", "ps2")).toBe(true);
    expect(isAllowedEmulatorOption("save-save-interval", "300", "nes")).toBe(false);
    expect(isAllowedEmulatorOption("save-save-interval", "300")).toBe(false);
    expect(isAllowedEmulatorOption("yabause_addon_cartridge", "4M_ram", "segaSaturn")).toBe(true);
    expect(isEmulatorUiOptionKey("shader")).toBe(true);
    expect(isEmulatorUiOptionKey("controller-port-device-p2")).toBe(true);
    expect(isEmulatorUiOptionKey("yabause_addon_cartridge")).toBe(false);
  });

  it("turns a saved shader that no longer ships off in every scope", () => {
    const normalized = normalizeEmulatorSettingsStore({
      games: { [SHA_A]: { options: { shader: "crt-beam" }, system: "nes", updatedAt: 1 } },
      global: { options: { shader: "crt-yeetron" } },
      systems: { nes: { options: { shader: "crt-mattias.glslp" } } },
    });
    expect(normalized.global.options).toEqual({ shader: "disabled" });
    expect(normalized.systems.nes?.options).toEqual({ shader: "disabled" });
    expect(normalized.games[SHA_A]?.options).toEqual({ shader: "disabled" });
  });

  it("normalizes valid fields and drops invalid or hidden option entries", () => {
    const normalized = normalizeEmulatorSettingsStore({
      games: {
        [SHA_A.toUpperCase()]: {
          options: { retroarch_core: "pcsx_rearmed", shader: "crt-geom.glslp", ejs_threads: "enabled" },
          system: "psx",
          updatedAt: 5,
        },
      },
      global: {
        aspectRatio: "16:9",
        muted: "yes",
        options: { ejs_threads: "enabled", retroarch_core: "nestopia", shader: "crt-geom.glslp" },
        volume: 4,
      },
      migratedLegacyKeys: { "ejs-settings": "12:abc", bad: 3 },
      systems: {
        nes: { aspectRatio: "4:3", options: { "save-save-interval": "300", fps: "show" } },
        unknown: { aspectRatio: "1:1" },
        ps2: { options: { "save-save-interval": "300" } },
      },
    });
    expect(normalized.global).toMatchObject({ aspectRatio: "16:9", muted: false, volume: 1 });
    expect(normalized.global.options).toEqual({ shader: "crt-geom.glslp" });
    expect(normalized.games[SHA_A]?.options).toEqual({ retroarch_core: "pcsx_rearmed", shader: "crt-geom.glslp" });
    expect(normalized.systems.nes?.options).toEqual({ fps: "show" });
    expect(normalized.systems.ps2?.options).toEqual({ "save-save-interval": "300" });
    expect(normalized.systems).not.toHaveProperty("unknown");
    expect(normalized.migratedLegacyKeys).toEqual({ "ejs-settings": "12:abc" });
  });

  it("resolves global, per-system and per-game inheritance while filtering options", () => {
    const store = createDefaultEmulatorSettingsStore();
    store.global.options = { shader: "crt-geom.glslp" };
    store.global.aspectRatio = "4:3";
    store.global.controls = { 0: { 0: { keyCode: 65 } } };
    store.systems.snes = {
      aspectRatio: "16:9",
      controls: { 0: { 1: { keyCode: 66 } } },
      options: { fps: "show", "save-save-interval": "300" },
    };
    store.games[SHA_A] = {
      aspectRatio: "1:1",
      cheats: [{ checked: true, code: "CODE", desc: "One" }],
      controls: { 0: { 0: { keyCode: 67 } } },
      core: "snes",
      options: { "save-state-location": "browser" },
      system: "snes",
      updatedAt: 10,
    };
    const resolved = resolveEmulatorSettings(store, { sha1: SHA_A });
    expect(resolved.options).toEqual({ fps: "show", "save-state-location": "browser", shader: "crt-geom.glslp" });
    expect(resolved.aspectRatio).toBe("1:1");
    expect(resolved.controls[0]?.[0]?.keyCode).toBe(67);
    expect(resolved.controls[0]?.[1]?.keyCode).toBe(66);
    expect(resolved.controls[0]?.[8]?.keyCode).toBe(90);
    expect(resolved.cheats).toEqual([{ checked: true, code: "CODE", desc: "One" }]);
    expect(resolveInheritedControls(store, { kind: "system", system: "snes" })[0]?.[0]?.keyCode).toBe(65);
    expect(resolveInheritedControls(store, { kind: "system", system: "snes" })[0]?.[1]?.keyCode).toBe(83);
    expect(resolveInheritedControls(store, { kind: "global" })[0]?.[0]?.keyCode).toBe(88);
  });

  it("diffs normalized controls against defaults and deep-merges sparse maps", () => {
    const legacyDefaults = {
      0: {
        0: { value: "x", value2: "BUTTON_2" },
        8: { value: "z", value2: "BUTTON_1" },
      },
      1: {},
    } as unknown as EmulatorControlsMap;
    expect(diffControlsFromBase(legacyDefaults, EMULATOR_DEFAULT_CONTROLS)).toEqual({});
    const changed = {
      0: {
        0: { value: "a", value2: "BUTTON_2" },
        8: { value: "z", value2: "BUTTON_1" },
      },
    } as unknown as EmulatorControlsMap;
    expect(diffControlsFromBase(changed, EMULATOR_DEFAULT_CONTROLS)).toEqual({
      0: { 0: { gamepad: "BUTTON_2", keyCode: 65 } },
    });
    expect(
      mergeControlsMaps(
        { 0: { 0: { keyCode: 65 } } },
        { 0: { 0: { gamepad: "BUTTON_1", keyCode: 66 } }, 1: { 0: { keyCode: 67 } } },
      ),
    ).toEqual({ 0: { 0: { gamepad: "BUTTON_1", keyCode: 66 } }, 1: { 0: { keyCode: 67 } } });
    expect(hasCustomEmulatorSettings(createDefaultEmulatorSettingsStore())).toBe(false);
  });

  it("exports without migration metadata and parses merges and validation errors", () => {
    const store = createDefaultEmulatorSettingsStore();
    store.global.options = { shader: "crt-geom.glslp" };
    store.games[SHA_A] = { options: { fps: "show" }, updatedAt: 7 };
    store.migratedLegacyKeys = { "ejs-settings": "1:a" };
    const serialized = serializeEmulatorSettingsExport(store);
    const document = JSON.parse(serialized) as {
      exportedAt: string;
      format: string;
      settings: { migratedLegacyKeys?: unknown };
      version: number;
    };
    expect(document.format).toBe(EMULATOR_SETTINGS_EXPORT_FORMAT);
    expect(document.version).toBe(1);
    expect(document.exportedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(document.settings.migratedLegacyKeys).toBeUndefined();
    const parsed = parseEmulatorSettingsExport(serialized);
    expect(parsed.global.options).toEqual({ shader: "crt-geom.glslp" });
    expect(parsed.games[SHA_A]?.options).toEqual({ fps: "show" });
    expect(parsed.migratedLegacyKeys).toEqual({});

    expect(() => parseEmulatorSettingsExport("{")).toThrow(/Invalid emulator settings JSON/);
    expect(() => parseEmulatorSettingsExport(JSON.stringify({ format: "other", settings: {}, version: 1 }))).toThrow(
      /not a ROM Weaver emulator settings export/,
    );
    expect(() =>
      parseEmulatorSettingsExport(
        JSON.stringify({ format: EMULATOR_SETTINGS_EXPORT_FORMAT, settings: {}, version: 2 }),
      ),
    ).toThrow(/Unsupported emulator settings version/);
    expect(() =>
      parseEmulatorSettingsExport(
        JSON.stringify({
          format: EMULATOR_SETTINGS_EXPORT_FORMAT,
          settings: { global: { volume: "loud" } },
          version: 1,
        }),
      ),
    ).toThrow(/global\.volume must be a number/);
  });

  it("merges imported settings by global overwrite, system field and SHA-1 entry merge", () => {
    const current = createDefaultEmulatorSettingsStore();
    current.global.volume = 0.2;
    current.systems.snes = { options: { fps: "show" } };
    current.systems.gb = { aspectRatio: "4:3" };
    current.games[SHA_A] = { options: { shader: "crt-geom.glslp" }, updatedAt: 1 };
    current.games[SHA_B] = { cheats: [{ checked: true, code: "B", desc: "Keep" }], updatedAt: 2 };
    current.migratedLegacyKeys = { "ejs-settings": "keep" };
    const incoming = createDefaultEmulatorSettingsStore();
    incoming.global.volume = 0.8;
    incoming.systems.snes = { aspectRatio: "16:9" };
    incoming.games[SHA_A] = { options: { fps: "hide" }, updatedAt: 3 };
    incoming.games[SHA_C] = { options: { shader: "bicubic" }, updatedAt: 4 };
    const merged = mergeImportedEmulatorSettings(current, incoming);
    expect(merged.global.volume).toBe(0.8);
    expect(merged.systems.snes).toEqual({ aspectRatio: "16:9", options: { fps: "show" } });
    expect(merged.systems.gb).toEqual({ aspectRatio: "4:3" });
    expect(merged.games[SHA_A]).toEqual({ options: { fps: "hide" }, updatedAt: 3 });
    expect(merged.games[SHA_B]).toEqual({ cheats: [{ checked: true, code: "B", desc: "Keep" }], updatedAt: 2 });
    expect(merged.games[SHA_C]).toEqual({ options: { shader: "bicubic" }, updatedAt: 4 });
    expect(merged.migratedLegacyKeys).toEqual({ "ejs-settings": "keep" });
  });
});

describe("emulator settings storage", () => {
  it("migrates audio, pad and player settings without deleting legacy keys", () => {
    const audio = JSON.stringify({ muted: true, volume: 0.75 });
    const pad = JSON.stringify({
      directions: { gb: "dpad", snes: "stick" },
      doubleTapClick: false,
      keyLabels: false,
      leftHanded: true,
      mode: "on",
      opacity: "70",
      size: "large",
    });
    const player = JSON.stringify({ savesKept: 20, slotSize: "large" });
    localStorage.setItem("ejs-settings", audio);
    localStorage.setItem(PAD_PREFERENCES_KEY, pad);
    localStorage.setItem("rom-weaver-emulator-player", player);

    const migrated = migrateLegacyEmulatorStorage();
    expect(migrated.global.volume).toBe(0.75);
    expect(migrated.global.muted).toBe(true);
    expect(migrated.global.pad).toEqual({
      doubleTapClick: false,
      keyLabels: false,
      leftHanded: true,
      mode: "on",
      opacity: "70",
      size: "large",
    });
    expect(migrated.systems.snes?.padDirection).toBe("stick");
    expect(migrated.systems.gb?.padDirection).toBe("dpad");
    expect(migrated.global.player).toEqual({ savesKept: 20, slotSize: "large" });
    expect(localStorage.getItem("ejs-settings")).toBe(audio);
    expect(localStorage.getItem(PAD_PREFERENCES_KEY)).toBe(pad);
    expect(localStorage.getItem("rom-weaver-emulator-player")).toBe(player);
    expect(localStorage.getItem(EMULATOR_SETTINGS_STORAGE_KEY)).not.toBeNull();

    setEmulatorAudio({ volume: 0.9 });
    expect(readEmulatorSettings().global.volume).toBe(0.9);
  });

  it("orders SHA-1 legacy keys predictably, filters hidden options, diffs controls and keeps cheats", () => {
    const bareKey = `ejs-1-psx-${SHA_A}-settings`;
    const binKey = `ejs-1-psx-${SHA_A}.bin-settings`;
    const zipKey = `ejs-1-psx-${SHA_A}.zip-settings`;
    localStorage.setItem(
      bareKey,
      JSON.stringify({
        cheats: [{ checked: true, code: "ONE", desc: "One", is_permanent: true }],
        controlSettings: {
          0: {
            0: { value: "x", value2: "BUTTON_2" },
            8: { value: "z", value2: "BUTTON_1" },
          },
        },
        settings: {
          ejs_threads: "enabled",
          fps: "hide",
          pcsx_rearmed_cd_turbo: "enabled",
          retroarch_core: "mednafen_psx_hw",
          shader: "crt-geom.glslp",
          webgl2Enabled: "disabled",
        },
      }),
    );
    localStorage.setItem(
      binKey,
      JSON.stringify({
        cheats: [],
        controlSettings: {
          0: {
            0: { value: 65, value2: "BUTTON_2" },
            8: { value: "z", value2: "BUTTON_1" },
          },
        },
        settings: { fps: "show", shader: "crt-easymode.glslp" },
      }),
    );
    localStorage.setItem(
      zipKey,
      JSON.stringify({
        cheats: [{ checked: false, code: "TWO", desc: "Two" }],
        controlSettings: {
          0: {
            0: { value: "x", value2: "BUTTON_2" },
            8: { value: "z", value2: "BUTTON_1" },
          },
        },
        settings: { retroarch_core: "pcsx_rearmed", shader: "crt-zfast" },
      }),
    );

    const store = readEmulatorSettings();
    const game = store.games[SHA_A];
    expect(game).toMatchObject({ core: "psx", system: "psx" });
    expect(game?.options).toEqual({
      fps: "show",
      pcsx_rearmed_cd_turbo: "enabled",
      retroarch_core: "pcsx_rearmed",
      shader: "crt-zfast",
    });
    expect(game?.controls).toEqual({ 0: { 0: { gamepad: "BUTTON_2", keyCode: 65 } } });
    expect(game?.cheats).toEqual([{ checked: false, code: "TWO", desc: "Two" }]);
    expect(localStorage.getItem(bareKey)).not.toBeNull();

    const legacyBare = localStorage.getItem(bareKey) ?? "";
    setEmulatorOption({ kind: "game", sha1: SHA_A }, { name: "fps", value: "hide" });
    expect(readEmulatorSettings().games[SHA_A]?.options?.fps).toBe("hide");
    expect(readEmulatorSettings().games[SHA_A]?.options?.fps).toBe("hide");
    localStorage.setItem(
      bareKey,
      JSON.stringify({
        cheats: [],
        controlSettings: {},
        settings: { fps: "hide", shader: "mix-frames" },
      }),
    );
    const changed = migrateLegacyEmulatorStorage();
    expect(changed.games[SHA_A]?.options?.shader).toBe("mix-frames");
    expect(changed.games[SHA_A]?.options?.fps).toBe("hide");
    localStorage.setItem(bareKey, legacyBare);
  });

  it("migrates legacy storage once and skips legacy keys on matching cache reads", () => {
    const data = new Map<string, string>([
      ["ejs-settings", JSON.stringify({ muted: true, volume: 0.25 })],
      ["rom-weaver-emulator-player", JSON.stringify({ savesKept: 20, slotSize: "large" })],
    ]);
    const storage = {
      getItem: vi.fn((key: string) => data.get(key) ?? null),
      key: vi.fn((index: number) => [...data.keys()][index] ?? null),
      get length() {
        return data.size;
      },
      setItem: vi.fn((key: string, value: string) => {
        data.set(key, value);
      }),
    };
    const first = readEmulatorSettings(storage);
    expect(first.global).toMatchObject({ muted: true, volume: 0.25 });
    expect(first.global.player).toEqual({ savesKept: 20, slotSize: "large" });
    storage.getItem.mockClear();
    const second = readEmulatorSettings(storage);
    expect(second.global).toMatchObject({ muted: true, volume: 0.25 });
    expect(storage.getItem.mock.calls.map(([key]) => key)).toEqual([EMULATOR_SETTINGS_STORAGE_KEY]);
  });

  it("re-reads in-place legacy changes after a storage event clears the cache", () => {
    localStorage.setItem("ejs-settings", JSON.stringify({ volume: 0.25 }));
    expect(readEmulatorSettings().global.volume).toBe(0.25);
    const listener = vi.fn();
    const unsubscribe = subscribeEmulatorSettings(listener);
    localStorage.setItem("ejs-settings", JSON.stringify({ volume: 0.6 }));
    window.dispatchEvent(new StorageEvent("storage", { key: "ejs-settings" }));
    expect(readEmulatorSettings().global.volume).toBe(0.6);
    expect(listener).toHaveBeenCalled();
    unsubscribe();
  });

  it("writes options, aspect ratio, controls, cheats, pad and player deltas per scope", () => {
    const notifications = vi.fn();
    const unsubscribe = subscribeEmulatorSettings(notifications);
    setEmulatorOption({ kind: "global" }, { name: "shader", value: "crt-geom.glslp" });
    setEmulatorOption({ kind: "global" }, { name: "ejs_threads", value: "enabled" });
    setEmulatorOption({ kind: "system", system: "nes" }, { name: "fps", value: "show" });
    setEmulatorOption({ kind: "system", system: "nes" }, { name: "save-save-interval", value: "300" });
    setEmulatorOption({ kind: "game", sha1: SHA_A }, { name: "shader", value: "bicubic" });
    expect(notifications).toHaveBeenCalledTimes(3);
    expect(readEmulatorSettings().global.options).toEqual({ shader: "crt-geom.glslp" });
    expect(readEmulatorSettings().systems.nes?.options).toEqual({ fps: "show" });
    expect(readEmulatorSettings().games[SHA_A]?.options).toEqual({ shader: "bicubic" });

    setEmulatorAspectRatio({ kind: "system", system: "nes" }, "16:9");
    expect(resolveEmulatorSettings(readEmulatorSettings(), { system: "nes" }).aspectRatio).toBe("16:9");

    setEmulatorControlBinding({ kind: "global" }, { binding: { keyCode: 65 }, buttonId: 0, player: 0 });
    setEmulatorControlBinding(
      { kind: "system", system: "nes" },
      { binding: { gamepad: "BUTTON_1", keyCode: 66 }, buttonId: 1, player: 0 },
    );
    setEmulatorControlBinding({ kind: "game", sha1: SHA_A }, { binding: { keyCode: 67 }, buttonId: 8, player: 0 });
    setEmulatorGameCheats(SHA_A, [], { core: "nes", label: "Game", system: "nes" });
    const resolved = resolveEmulatorSettings(readEmulatorSettings(), { sha1: SHA_A, system: "nes" });
    expect(resolved.controls[0]?.[0]?.keyCode).toBe(65);
    expect(resolved.controls[0]?.[1]?.keyCode).toBe(66);
    expect(resolved.controls[0]?.[8]?.keyCode).toBe(67);
    expect(resolved.controls[0]?.[2]?.keyCode).toBe(86);
    expect(readEmulatorSettings().games[SHA_A]).toMatchObject({ core: "nes", label: "Game", system: "nes" });

    const inheritedSystem = resolveInheritedControls(readEmulatorSettings(), { kind: "system", system: "nes" });
    replaceEmulatorControls({ kind: "system", system: "nes" }, inheritedSystem);
    expect(readEmulatorSettings().systems.nes?.controls).toBeUndefined();
    replaceEmulatorControls({ kind: "global" }, EMULATOR_DEFAULT_CONTROLS);
    expect(readEmulatorSettings().global.controls).toEqual({});
    replaceEmulatorControls({ kind: "global" }, { 0: { 0: { keyCode: 66 } } });
    expect(readEmulatorSettings().global.controls).toEqual({ 0: { 0: { keyCode: 66 } } });

    setEmulatorPadDirection("snes", "stick");
    setEmulatorPadGlobal({ leftHanded: true, opacity: "40" });
    expect(readEmulatorSettings().systems.snes?.padDirection).toBe("stick");
    expect(readEmulatorSettings().global.pad).toMatchObject({ leftHanded: true, opacity: "40" });
    setEmulatorPadDirection("snes", undefined);
    expect(readEmulatorSettings().systems.snes?.padDirection).toBeUndefined();

    setEmulatorPlayerPreferences({ savesKept: 5, slotSize: "large" });
    expect(readEmulatorSettings().global.player).toEqual({ savesKept: 5, slotSize: "large" });
    setEmulatorPlayerPreferences({ autoSave: false, autoSaveMinutes: 5, stopSave: "ask" });
    expect(readEmulatorSettings().global.player).toEqual({
      autoSave: false,
      autoSaveMinutes: 5,
      savesKept: 5,
      slotSize: "large",
      stopSave: "ask",
    });
    setEmulatorPlayerPreferences({ autoSaveMinutes: 7 });
    expect(readEmulatorSettings().global.player.autoSaveMinutes).toBeUndefined();
    setEmulatorPlayerPreferences({ autoSave: true, stopSave: "yes" });
    expect(readEmulatorSettings().global.player).toEqual({ savesKept: 5, slotSize: "large" });

    setEmulatorGameCheats(SHA_B, [{ checked: true, code: "CODE", desc: "One" }]);
    expect(readEmulatorSettings().games[SHA_B]?.cheats).toHaveLength(1);
    setEmulatorGameCheats(SHA_B, []);
    expect(readEmulatorSettings().games[SHA_B]).toBeUndefined();

    resetEmulatorScope({ kind: "global" });
    expect(readEmulatorSettings().global).toEqual(createDefaultEmulatorSettingsStore().global);
    expectationsPreserved();
    unsubscribe();
  });

  it("keeps unmuted volume while muting and restores 0.5 only when unmuting from zero", () => {
    setEmulatorAudio({ muted: true });
    expect(readEmulatorSettings().global).toMatchObject({ muted: true, volume: 0.5 });
    setEmulatorAudio({ muted: false });
    expect(readEmulatorSettings().global).toMatchObject({ muted: false, volume: 0.5 });
    setEmulatorAudio({ volume: 0 });
    expect(readEmulatorSettings().global).toMatchObject({ muted: true, volume: 0.5 });
    setEmulatorAudio({ muted: false });
    expect(readEmulatorSettings().global).toMatchObject({ muted: false, volume: 0.5 });
    setEmulatorAudio({ volume: 0.8 });
    setEmulatorAudio({ volume: 0 });
    expect(readEmulatorSettings().global).toMatchObject({ muted: true, volume: 0.8 });
    setEmulatorAudio({ muted: false });
    expect(readEmulatorSettings().global).toMatchObject({ muted: false, volume: 0.8 });

    const zero = createDefaultEmulatorSettingsStore();
    zero.global.volume = 0;
    zero.global.muted = true;
    importEmulatorSettings(zero);
    setEmulatorAudio({ muted: false });
    expect(readEmulatorSettings().global).toMatchObject({ muted: false, volume: 0.5 });
  });

  it("notifies subscribers for local mutations and cross-tab storage events", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeEmulatorSettings(listener);
    setEmulatorOption({ kind: "global" }, { name: "fps", value: "show" });
    expect(listener).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new StorageEvent("storage", { key: EMULATOR_SETTINGS_STORAGE_KEY }));
    expect(listener).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new StorageEvent("storage", { key: "unrelated-key" }));
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("uses the supplied system when removing inherited game controls", () => {
    const game = { kind: "game", sha1: SHA_A } as const;
    setEmulatorAspectRatio(game, "16:9", { system: "nes" });
    setEmulatorControlBinding({ kind: "system", system: "snes" }, { binding: { keyCode: 66 }, buttonId: 0, player: 0 });

    replaceEmulatorControls(game, { 0: { 0: { keyCode: 66 } } }, { system: "snes" });

    expect(readEmulatorSettings().games[SHA_A]).toMatchObject({ aspectRatio: "16:9" });
    expect(readEmulatorSettings().games[SHA_A]?.controls).toBeUndefined();
  });

  it("rejects importing settings when browser storage cannot write", () => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    const incoming = createDefaultEmulatorSettingsStore();
    incoming.global.volume = 0.2;
    try {
      expect(() => importEmulatorSettings(incoming)).toThrow("Browser storage is unavailable");
      expect(readEmulatorSettings().global.volume).toBe(createDefaultEmulatorSettingsStore().global.volume);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("falls back to memory when localStorage refuses writes", () => {
    const failing = {
      getItem: () => null,
      setItem: () => {
        throw new Error("blocked");
      },
    };
    vi.stubGlobal("localStorage", failing);
    expect(() => setEmulatorOption({ kind: "global" }, { name: "shader", value: "crt-geom.glslp" })).not.toThrow();
    expect(readEmulatorSettings().global.options.shader).toBe("crt-geom.glslp");
    expect(() => setEmulatorAudio({ volume: 0.2 })).not.toThrow();
    expect(readEmulatorSettings().global.volume).toBe(0.2);
    vi.unstubAllGlobals();
  });

  it("exports, parses and imports settings blobs with a 1 MiB size cap", async () => {
    setEmulatorOption({ kind: "global" }, { name: "shader", value: "crt-geom.glslp" });
    setEmulatorGameCheats(SHA_A, [{ checked: true, code: "C", desc: "D" }], { label: "Game", system: "nes" });
    const serialized = createEmulatorSettingsExport();
    const parsed = await parseEmulatorSettingsBlob(new Blob([serialized], { type: "application/json" }));
    expect(parsed.global.options).toEqual({ shader: "crt-geom.glslp" });
    expect(parsed.games[SHA_A]?.cheats).toHaveLength(1);
    localStorage.clear();
    importEmulatorSettings(parsed);
    expect(readEmulatorSettings().global.options).toEqual({ shader: "crt-geom.glslp" });
    expect(readEmulatorSettings().games[SHA_A]?.label).toBe("Game");
    const huge = new Blob([new Uint8Array(MAX_EMULATOR_SETTINGS_IMPORT_BYTES + 1)]);
    await expect(parseEmulatorSettingsBlob(huge)).rejects.toThrow(/too large/);
  });

  it("caches discovered core options per core and locale without touching settings", () => {
    saveCoreOptionsCatalog("nes", {
      locale: "en",
      options: [
        {
          choices: [
            { label: "Enabled", value: "enabled" },
            { label: "Disabled", value: "disabled" },
          ],
          defaultValue: "enabled",
          key: "nestopia_ram_power_state",
          label: "RAM power state",
          restart: true,
        },
      ],
    });
    expect(readCoreOptionsCatalog().nes).toEqual({
      locale: "en",
      options: [
        {
          choices: [
            { label: "Enabled", value: "enabled" },
            { label: "Disabled", value: "disabled" },
          ],
          defaultValue: "enabled",
          key: "nestopia_ram_power_state",
          label: "RAM power state",
          restart: true,
        },
      ],
    });
    saveCoreOptionsCatalog("snes", { locale: "de", options: [] });
    expect(Object.keys(readCoreOptionsCatalog())).toEqual(["nes", "snes"]);
    expect(readCoreOptionsCatalog().nes?.locale).toBe("en");
  });

  it("delegates pad and player preference adapters to the unified store", () => {
    localStorage.setItem(
      PAD_PREFERENCES_KEY,
      JSON.stringify({ directions: { snes: "stick" }, mode: "on", opacity: "70", size: "large" }),
    );
    expect(readPadPreferences()).toMatchObject({
      directions: { snes: "stick" },
      mode: "on",
      opacity: "70",
      size: "large",
    });
    changePadPreferences({ directions: { gb: "dpad" }, leftHanded: true });
    expect(readPadPreferences()).toMatchObject({
      directions: { gb: "dpad" },
      leftHanded: true,
      mode: "on",
      size: "large",
    });
    changePadPreferences({ directions: {} });
    expect(readPadPreferences().directions).toEqual({});

    localStorage.setItem("rom-weaver-emulator-player", JSON.stringify({ savesKept: 20, slotSize: "large" }));
    expect(readPlayerPreferences()).toEqual({ savesKept: 20, slotSize: "large" });
    writePlayerPreferences({ savesKept: 3, slotSize: "medium" });
    expect(readPlayerPreferences()).toEqual({ savesKept: 3, slotSize: "medium" });

    const failing = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    };
    vi.stubGlobal("localStorage", failing);
    expect(() => writePlayerPreferences({ savesKept: 5, slotSize: "small" })).toThrow("quota");
    vi.unstubAllGlobals();
  });
});

const expectationsPreserved = () => {
  const store = readEmulatorSettings();
  expect(store.global.options).toEqual({});
  expect(store.systems.nes?.options).toEqual({ fps: "show" });
  expect(store.games[SHA_A]?.options).toEqual({ shader: "bicubic" });
};
