// @vitest-environment happy-dom
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PLAYER_MENU_SCRIPT,
  TAG_PLAYER_SETTINGS,
  type PlayerMenuData,
} from "../../src/public/react/components/emulator-player-menu-script.ts";

type Commands = Record<string, (value?: unknown) => void>;

const row = (title: string, current?: string) =>
  `<div class="ejs_settings_main_bar"><span>${title}${
    current === undefined ? "" : `<div class="ejs_settings_main_bar_selected">${current}</div>`
  }</span></div>`;
const page = (title: string, rows: string) =>
  `<div hidden><div class="ejs_parent_option_div"><button class="ejs_back_button"><span class="ejs_menu_text_a">${title}</span></button><div class="ejs_setting_menu">${rows}</div></div></div>`;
const option = (value: string, label: string, selected = false) =>
  `<button class="ejs_option_row${selected ? " ejs_option_row_selected" : ""}" ejs_value="${value}">${label}</button>`;

/** The parts of EmulatorJS's menus the script reads, shaped as EmulatorJS builds them. */
const startMenu = ({
  showSaveInterval = false,
  settingName = "",
  onControlsChanged = undefined as ((action?: string) => void) | undefined,
  onCheatsChanged = undefined as (() => void) | undefined,
  window = {} as Record<string, unknown>,
} = {}) => {
  const settingsMenu = document.createElement("div");
  settingsMenu.innerHTML = `<div class="ejs_settings_transition"><div class="ejs_setting_menu">${row("Virtual Gamepad")}</div>${page(
    "Virtual Gamepad",
    row("Virtual Gamepad", "Enabled"),
  )}${page("Virtual Gamepad", option("enabled", "Enabled", true) + option("disabled", "Disabled"))}</div>`;
  if (settingName) {
    const named = settingsMenu.querySelector<HTMLElement>("[hidden] .ejs_settings_main_bar");
    if (named) named.dataset.ejsSetting = settingName;
  }
  const controlMenu = document.createElement("div");
  controlMenu.innerHTML = `<div class="ejs_control_bar" data-index="0" data-id="8" data-label="A"></div>`;
  let target: { player: string; num: string } | null = null;
  controlMenu.querySelector(".ejs_control_bar")?.addEventListener("mousedown", () => {
    target = { num: "8", player: "0" };
  });
  const emulator = {
    analogAxes: [16],
    cheatChanged: vi.fn(),
    cheats: [{ checked: false, code: "AAAA", desc: "Built in", is_permanent: true }] as Record<string, unknown>[],
    controls: { 0: {} } as Record<number, Record<number, Record<string, unknown>>>,
    defaultControllers: {
      0: {
        8: { value: 90, value2: "BUTTON_1" },
        9: { value: 67, value2: "BUTTON_3" },
      },
    } as Record<number, Record<number, Record<string, unknown>>>,
    frontend: {
      checkGamepadInputs: vi.fn(),
      clearRemapTarget: () => {
        target = null;
      },
      controlMenu,
      gamepadSelection: ["", "", "", ""],
      getRemapTarget: () => target,
      isRemapping: () => target !== null,
      settingsMenu,
      updateCheatUI: vi.fn(),
    },
    keyMap: { 65: "a" },
    saveSettings: vi.fn(),
    setupKeys: vi.fn(),
  };
  emulator.setupKeys.mockImplementation(() => {
    for (const player of [0, 1, 2, 3]) {
      expect(emulator.controls[player]).toBeTypeOf("object");
      expect(emulator.controls[player]).not.toBeNull();
    }
  });
  const menu = runInNewContext(
    `${PLAYER_MENU_SCRIPT}; createPlayerMenu(() => emulator, {
      showSaveInterval: ${showSaveInterval},
      onControlsChanged: onControlsChanged,
      onCheatsChanged: onCheatsChanged,
    });`,
    {
      emulator,
      Event,
      MouseEvent,
      TextEncoder,
      onCheatsChanged,
      onControlsChanged,
      window,
    },
  ) as { read: () => PlayerMenuData; commands: Commands };
  return { emulator, menu, settingsMenu, window };
};

afterEach(() => vi.restoreAllMocks());

describe("player menu frame script", () => {
  it("sends a setting's EmulatorJS name, and the save interval only where the core depends on it", () => {
    const settingName = "save-save-interval";
    const names = (options: { showSaveInterval: boolean }) =>
      startMenu({ ...options, settingName })
        .menu.read()
        .sections.flatMap((section) => section.settings.map((setting) => setting.name));
    expect(names({ showSaveInterval: true })).toEqual([settingName]);
    expect(names({ showSaveInterval: false })).toEqual([]);
  });

  it("leaves out the rewind key of a core that hides the rewind setting", () => {
    const { menu, emulator } = startMenu();
    emulator.frontend.controlMenu.insertAdjacentHTML(
      "beforeend",
      '<div class="ejs_control_bar" data-index="0" data-id="28" data-label="REWIND"></div>',
    );
    const ids = () => menu.read().controls.map((control) => control.id);
    expect(ids()).toEqual([8, 28]);
    Object.assign(emulator, { config: { hideSettings: ["rewindEnabled"] } });
    expect(ids()).toEqual([8]);
  });

  it("names each settings row that EmulatorJS builds, but not a hidden setting's neighbour", () => {
    const player = {
      config: { hideSettings: ["webgl2Enabled"] },
      createElement: (type: string) => document.createElement(type),
    };
    const frame: { EJS_emulator?: typeof player } = {};
    runInNewContext(TAG_PLAYER_SETTINGS, { window: frame });
    frame.EJS_emulator = player;
    // EmulatorJS asks about the name, then builds the row unless it is hidden.
    const build = (name: string) => (player.config.hideSettings.includes(name) ? null : player.createElement("div"));
    expect(build("shader")?.dataset.ejsSetting).toBe("shader");
    expect(build("webgl2Enabled")).toBeNull();
    expect(player.createElement("div").dataset.ejsSetting).toBeUndefined();
  });

  it("keeps naming rows after a core replaces the list of hidden settings", () => {
    const player = {
      config: { hideSettings: ["webgl2Enabled"] },
      createElement: (type: string) => document.createElement(type),
    };
    const frame: { EJS_emulator?: typeof player } = {};
    runInNewContext(TAG_PLAYER_SETTINGS, { window: frame });
    frame.EJS_emulator = player;
    // The PS2 core does this as it starts.
    player.config.hideSettings = [...player.config.hideSettings, "vsync"];
    const build = (name: string) => (player.config.hideSettings.includes(name) ? null : player.createElement("div"));
    expect(build("fps")?.dataset.ejsSetting).toBe("fps");
    expect(build("vsync")).toBeNull();
  });

  it("reads a setting whose category has the same name, and picks an option by pressing it", () => {
    const { menu, settingsMenu } = startMenu();
    expect(menu.read().sections).toEqual([
      {
        settings: [
          {
            choices: [
              { label: "Enabled", value: "enabled" },
              { label: "Disabled", value: "disabled" },
            ],
            id: "Virtual Gamepad/Virtual Gamepad",
            // The fake rows carry no EmulatorJS name, and the setting is still sent.
            name: "",
            info: "",
            label: "Virtual Gamepad",
            restart: false,
            value: "enabled",
          },
        ],
        title: "Virtual Gamepad",
      },
    ]);
    const disabled = settingsMenu.querySelector<HTMLButtonElement>('[ejs_value="disabled"]');
    const press = vi.fn();
    disabled?.addEventListener("click", press);
    menu.commands.setting?.({ id: "Virtual Gamepad/Virtual Gamepad", value: "disabled" });
    expect(press).toHaveBeenCalledTimes(1);
  });

  it("binds a key to the control that is waiting", () => {
    const { emulator, menu } = startMenu();
    menu.commands["bind-start"]?.({ id: 8, player: 0 });
    expect(menu.read().binding).toEqual({ id: 8, player: 0 });
    menu.commands["bind-key"]?.(999);
    expect(menu.read().binding).not.toBeNull();
    menu.commands["bind-key"]?.(65);
    expect(menu.read().binding).toBeNull();
    expect(menu.read().controls[0]?.players[0]).toEqual({ autofire: false, key: "a", pad: "" });
    menu.commands["bind-clear"]?.({ id: 8, player: 0 });
    expect(menu.read().controls[0]?.players[0]?.key).toBe("");
    expect(emulator.saveSettings).toHaveBeenCalledTimes(2);
  });

  it("adds and removes cheats, and keeps the built-in ones", () => {
    const { emulator, menu } = startMenu();
    menu.commands["cheat-add"]?.({ code: "BBBB", name: "Lives" });
    menu.commands["cheat-remove"]?.(0);
    expect(menu.read().cheats.map((cheat) => cheat.name)).toEqual(["Built in", "Lives"]);
    menu.commands["cheat-remove"]?.(1);
    expect(menu.read().cheats.map((cheat) => cheat.name)).toEqual(["Built in"]);
    expect(emulator.cheatChanged).toHaveBeenCalledWith(false, "BBBB", 1);
  });

  it("gives the core only the enabled cheats after a change", () => {
    const { emulator, menu } = startMenu();
    const resetCheat = vi.fn();
    Object.assign(emulator, { gameManager: { resetCheat } });
    menu.commands["cheat-add"]?.({ code: "BBBB", name: "Lives" });
    menu.commands["cheat-add"]?.({ code: "CCCC", name: "Speed" });
    emulator.cheatChanged.mockClear();
    menu.commands["cheat-toggle"]?.({ index: 1, value: false });
    expect(resetCheat).toHaveBeenCalled();
    expect(emulator.cheatChanged.mock.calls.at(-1)).toEqual([true, "CCCC", 0]);
    expect(emulator.cheatChanged).not.toHaveBeenCalledWith(true, "AAAA", 0);
  });

  it.each(["8000000000FF", "8000000 00FF", "80000000  00FF", "800B1234\u00a000FF"])(
    "gives the core the code %j, which it cannot read, after the ones it can",
    (unread) => {
      const { emulator, menu } = startMenu();
      Object.assign(emulator, { gameManager: { resetCheat: vi.fn() } });
      menu.commands["cheat-add"]?.({ code: unread, name: "Unread" });
      emulator.cheatChanged.mockClear();
      menu.commands["cheat-add"]?.({ code: "80000000+00FF", name: "Lives" });
      const order = emulator.cheatChanged.mock.calls.filter(([enabled]) => enabled).map(([, code]) => code);
      expect(order.slice(-2)).toEqual(["80000000+00FF", unread]);
    },
  );

  it("edits a cheat, but not a built-in one", () => {
    const { emulator, menu } = startMenu();
    menu.commands["cheat-add"]?.({ code: "BBBB", name: "Lives" });
    menu.commands["cheat-update"]?.({ code: "ZZZZ", index: 0, name: "Changed" });
    menu.commands["cheat-update"]?.({ code: "CCCC", index: 1, name: "More lives" });
    expect(menu.read().cheats.map((cheat) => [cheat.name, cheat.code])).toEqual([
      ["Built in", "AAAA"],
      ["More lives", "CCCC"],
    ]);
    expect(emulator.saveSettings).toHaveBeenCalled();
  });

  it("reads core option defaults for the settings catalog", () => {
    const callbacks = startMenu({ settingName: "fps" });
    callbacks.emulator.gameManager = {
      getCoreOptionsJSON: () => ({ options: [{ default: "hide", key: "fps" }] }),
    };
    expect(callbacks.menu.read().sections[0]?.settings[0]?.defaultValue).toBe("hide");
  });

  it("marks EmulatorJS's own restart settings by name, in any language", () => {
    const restarts = (settingName: string, retroarchOpts?: { name: string }[]) => {
      const { emulator, menu } = startMenu({ settingName });
      Object.assign(emulator, { retroarchOpts });
      return menu.read().sections[0]?.settings[0]?.restart;
    };
    expect(restarts("rewindEnabled")).toBe(true);
    expect(restarts("webgl2Enabled")).toBe(true);
    expect(restarts("retroarch_core")).toBe(true);
    expect(restarts("video_driver", [{ name: "video_driver" }])).toBe(true);
    expect(restarts("shader")).toBe(false);
  });

  it("reports control and cheat edits, and applies explicit reset targets silently", () => {
    const onControlsChanged = vi.fn();
    const onCheatsChanged = vi.fn();
    const { emulator, menu } = startMenu({ onCheatsChanged, onControlsChanged });
    menu.commands["bind-start"]?.({ id: 8, player: 0 });
    menu.commands["bind-key"]?.(65);
    expect(onControlsChanged).toHaveBeenLastCalledWith();
    menu.commands["bind-clear"]?.({ id: 8, player: 0 });
    expect(onControlsChanged).toHaveBeenCalledTimes(2);
    menu.commands["bind-clear-all"]?.();
    expect(onControlsChanged).toHaveBeenLastCalledWith("clear-all");
    menu.commands["cheat-add"]?.({ code: "BBBB", name: "Lives" });
    expect(onCheatsChanged).toHaveBeenCalledOnce();

    onControlsChanged.mockClear();
    menu.commands["bind-reset-to"]?.({ 0: { 8: { gamepad: "BUTTON_2", keyCode: 65 } } });
    expect(emulator.controls).toMatchObject({ 0: { 8: { value: 65, value2: "BUTTON_2" } } });
    expect(onControlsChanged).not.toHaveBeenCalled();
  });

  it("resets controls from inherited or built-in defaults and marks the reset", () => {
    const onControlsChanged = vi.fn();
    const window = {
      __romWeaverInheritedControls: { 0: { 8: { value: 65, value2: "BUTTON_2" } } },
    };
    const { emulator, menu } = startMenu({ onControlsChanged, window });
    Object.assign(emulator, {
      __romWeaverBuiltinControls: { 0: { 8: { value: 90, value2: "BUTTON_1" } } },
    });
    menu.commands["bind-reset"]?.();
    expect(emulator.controls).toMatchObject({ 0: { 8: { value: 65, value2: "BUTTON_2" } } });
    expect(onControlsChanged).toHaveBeenLastCalledWith("reset");
    delete window.__romWeaverInheritedControls;
    menu.commands["bind-reset"]?.();
    expect(emulator.controls).toMatchObject({ 0: { 8: { value: 90, value2: "BUTTON_1" } } });
  });

  it("resets sparse inherited controls onto four-player built-in defaults", () => {
    const onControlsChanged = vi.fn();
    const window = {
      __romWeaverInheritedControls: { 0: { 8: { value: 90, value2: "BUTTON_1" } } },
    };
    const { emulator, menu } = startMenu({ onControlsChanged, window });
    Object.assign(emulator, {
      __romWeaverBuiltinControls: {
        0: {
          8: { value: 90, value2: "BUTTON_1" },
          9: { value: 67, value2: "BUTTON_3" },
        },
      },
    });
    expect(() => menu.commands["bind-reset"]?.()).not.toThrow();
    expect(emulator.setupKeys).toHaveBeenCalled();
    expect(emulator.controls[0]?.[8]).toEqual({ value: 90, value2: "BUTTON_1" });
    expect(emulator.controls[0]?.[9]).toEqual({ value: 67, value2: "BUTTON_3" });
    expect(emulator.controls[1]).toEqual({});
    expect(emulator.controls[2]).toEqual({});
    expect(emulator.controls[3]).toEqual({});
    expect(onControlsChanged).toHaveBeenLastCalledWith("reset");
  });

  it("clears a player override that the launch-time built-in snapshot does not hold", () => {
    const { emulator, menu } = startMenu();
    Object.assign(emulator, {
      __romWeaverBuiltinControls: {
        0: { 8: { value: 90, value2: "BUTTON_1" } },
        1: {},
        2: {},
        3: {},
      },
      defaultControllers: {
        1: { 8: { value: 88, value2: "BUTTON_2" } },
      },
    });
    menu.commands["bind-reset-to"]?.({ 0: { 8: { keyCode: 81 } } });
    expect(emulator.controls[1]?.[8]).toBeUndefined();
    for (const player of [0, 1, 2, 3]) expect(emulator.controls[player]).toBeTypeOf("object");
  });

  it("merges sparse reset-to and clear-all maps into four players", () => {
    const onControlsChanged = vi.fn();
    const { emulator, menu } = startMenu({ onControlsChanged });
    expect(() => menu.commands["bind-reset-to"]?.({ 0: { 8: { keyCode: 81 } } })).not.toThrow();
    expect(emulator.controls[0]?.[8]).toEqual({ value: 81, value2: "" });
    expect(emulator.controls[0]?.[9]).toEqual({ value: 67, value2: "BUTTON_3" });
    expect(emulator.controls[1]).toEqual({});
    expect(emulator.controls[2]).toEqual({});
    expect(emulator.controls[3]).toEqual({});
    expect(onControlsChanged).not.toHaveBeenCalled();
    expect(() => menu.commands["bind-clear-all"]?.()).not.toThrow();
    expect(emulator.controls[0]?.[8]).toEqual({ value: 0, value2: "" });
    for (const player of [0, 1, 2, 3]) expect(emulator.controls[player]).toBeTypeOf("object");
  });
});
