import { gamepadName } from "./gamepads.ts";
import type { Player } from "./player.ts";
import { readSettings, type Setting } from "./settings.ts";
import { controlRows } from "./systems.ts";
import type { TextPrompt } from "./types.ts";

/** How many ports the menus and the key bindings cover. */
const PLAYERS = 4;
const NO_GAMEPAD = "notconnected";

const STYLE = `
.ejs_parent{position:relative;width:100%;height:100%;overflow:hidden;outline:none;background:#000;color:#bcbcbc;
font:500 14px/1.7 system-ui,sans-serif;-webkit-user-select:none;user-select:none}
.ejs_game,.ejs_canvas_parent{width:100%;height:100%}
.ejs_game{background-color:var(--ejs-background-color)}
.ejs_canvas{position:absolute;inset:0;z-index:1;width:100%;height:100%;object-fit:contain;object-position:top}
.ejs-canvas-no-pointer{pointer-events:none}
.ejs_loading_text{position:absolute;bottom:20px;left:50%;transform:translateX(-50%);font-size:12px;text-align:center}
.ejs_start_button{position:absolute;bottom:65px;left:50%;transform:translateX(-50%);padding:0 40px;border-radius:35px;
background:rgba(var(--ejs-primary-color),1);font-size:20px;line-height:45px;white-space:nowrap;cursor:pointer}
.ejs_panel{position:absolute;inset:0;z-index:9999;display:grid;align-content:center;justify-items:center;gap:12px;
padding:16px;background:rgba(0,0,0,.8);color:#fff;font-size:18px;text-align:center}
.ejs_panel[hidden]{display:none}
.ejs_panel input,.ejs_panel button{box-sizing:border-box;max-width:100%;padding:10px 16px;border-radius:8px;
font:inherit;-webkit-user-select:text;user-select:text}`;

const DEFAULT_COLOR = "26,175,255";

/** CSS takes the accent color as three numbers, so that each use can add its own opacity. */
const colorChannels = (color: string | undefined): string => {
  const digits = /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color ?? "") ? (color ?? "").slice(1) : "";
  if (!digits) return DEFAULT_COLOR;
  const full = digits.length === 3 ? digits.replaceAll(/./g, "$&$&") : digits;
  return [0, 2, 4].map((start) => Number.parseInt(full.slice(start, start + 2), 16)).join(",");
};

/** For what the page does itself. Its scripts still call or replace these. */
const leftToPage = () => undefined;

const element = <Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className = "", text = "") => {
  const created = document.createElement(tag);
  if (className) created.className = className;
  if (text) created.textContent = text;
  return created;
};

const gamepadOption = (text: string, value: string): HTMLOptionElement => {
  const option = element("option", "", text);
  option.value = value;
  return option;
};

type SettingRow = { select: (value: string) => void };

/**
 * The frame's own elements: the picture, the text shown while a game loads, and the menus. The page draws every menu
 * itself. It reads these from the frame and presses their rows, so they are built but never shown.
 */
class Frontend {
  readonly canvas = element("canvas", "ejs_canvas");
  readonly elements: { bottomBar: Record<string, HTMLElement[]>; main: HTMLElement; parent: HTMLElement };
  /** The settings that the player changed, by name. */
  settings: Record<string, string> = {};
  settingsMenu: HTMLElement | undefined;
  readonly controlMenu = element("div");
  /** Names the control that waits for a press. */
  readonly controlPopup = element("div");
  readonly gamepadLabels: HTMLSelectElement[] = [];
  readonly gamepadSelection: string[] = [];
  /** The page closes the player's own menu bar. There is none. */
  readonly menu = { close: leftToPage, open: leftToPage };
  displayMessage: (text: string, milliseconds?: number, suffix?: string) => void = leftToPage;
  updateCheatUI = leftToPage;
  checkGamepadInputs = leftToPage;
  readonly #player: Player;
  readonly #rows = new Map<string, SettingRow>();
  #remapTarget: { num: string; player: string } | null = null;
  #loadingText: HTMLElement | null = null;
  #hasPrompt = false;

  constructor(player: Player, selector: string) {
    this.#player = player;
    const parent = document.querySelector<HTMLElement>(selector);
    if (!parent) throw new Error(`The page has no ${selector}`);
    document.head.append(element("style", "", STYLE));
    const main = element("div", "ejs_game");
    parent.replaceChildren(main);
    parent.classList.add("ejs_parent");
    parent.tabIndex = -1;
    parent.style.setProperty("--ejs-primary-color", colorChannels(player.config.color));
    main.style.setProperty("--ejs-background-color", player.config.backgroundColor);
    if (navigator.maxTouchPoints > 0) this.canvas.classList.add("ejs-canvas-no-pointer");
    this.elements = { bottomBar: {}, main, parent };
  }

  localization(text: string): string {
    return this.#player.config.translations?.[text] || text;
  }

  /** Builds what the page's scripts read from the finished player. */
  build() {
    this.#buildControlMenu();
    this.#listen();
  }

  #listen() {
    const { elements, canvas } = this;
    const { parent } = elements;
    const player = this.#player;
    for (const type of ["keydown", "keyup"] as const) {
      parent.addEventListener(type, (event) => {
        player.input.pressKey(event);
      });
    }
    for (const type of ["mousedown", "touchstart"] as const) {
      parent.addEventListener(type, () => {
        this.#focus();
      });
    }
    parent.addEventListener("contextmenu", (event) => {
      event.preventDefault();
    });
    canvas.addEventListener("click", (event) => {
      if (event instanceof PointerEvent && event.pointerType === "touch") return;
      // iPadOS has no pointer lock.
      if (player.enableMouseLock && !player.paused) void canvas.requestPointerLock?.();
    });
    // A light gun uses the mouse's back and forward buttons. They must not leave the page.
    for (const type of ["mousedown", "mouseup", "auxclick"] as const) {
      elements.main.addEventListener(type, (event) => {
        if (!player.lightgunActive || event.button < 3) return;
        event.preventDefault();
        event.stopPropagation();
      });
    }
    window.addEventListener("blur", () => {
      player.input.stopAllAutofire();
    });
    window.addEventListener("beforeunload", () => {
      if (player.started) player.callEvent("exit");
    });
    this.#takeDroppedStates();
  }

  /** A save state dropped on the game loads. */
  #takeDroppedStates() {
    const { parent } = this.elements;
    const panel = element("div", "ejs_panel", this.localization("Drop save state here to load"));
    panel.hidden = true;
    parent.append(panel);
    parent.addEventListener("dragover", (event) => {
      event.preventDefault();
      panel.hidden = !this.#player.started;
    });
    parent.addEventListener("dragleave", (event) => {
      if (!(event.relatedTarget instanceof Node && parent.contains(event.relatedTarget))) panel.hidden = true;
    });
    parent.addEventListener("drop", (event) => {
      event.preventDefault();
      panel.hidden = true;
      const file = event.dataTransfer?.files[0];
      if (!(file && this.#player.started)) return;
      file.arrayBuffer().then(
        (state) => {
          this.#player.gameManager?.loadState(new Uint8Array(state));
        },
        (error: unknown) => {
          console.error("Could not read the dropped save state", error);
        },
      );
    });
  }

  #focus() {
    const { parent } = this.elements;
    if (document.activeElement !== parent && !this.#player.config.noAutoFocus) parent.focus();
  }

  showStartButton(onStart: (isTouch: boolean) => void) {
    const button = element("div", "ejs_start_button", this.localization("Start Game"));
    button.addEventListener("click", (event) => {
      button.remove();
      onStart(event instanceof PointerEvent && event.pointerType === "touch");
    });
    this.elements.parent.append(button);
  }

  showLoadingText() {
    this.#loadingText = element("div", "ejs_loading_text", this.localization("Loading..."));
    this.elements.parent.append(this.#loadingText);
  }

  /** `suffix` is a part that no translation has, such as the percentage. */
  setLoadingText(text: string | null, suffix = "") {
    if (this.#loadingText) this.#loadingText.textContent = (text ? this.localization(text) : "") + suffix;
  }

  showGame() {
    const { main } = this.elements;
    this.#focus();
    this.#loadingText?.remove();
    this.#loadingText = null;
    main.className = "ejs_canvas_parent";
    main.append(this.canvas);
  }

  /** Lets the picture take presses on a touch screen too, for a core that has a pointer. */
  takePointer() {
    this.canvas.classList.remove("ejs-canvas-no-pointer");
  }

  setLightgunCursor(isActive: boolean) {
    this.canvas.style.cursor = isActive ? "none" : "";
  }

  isPopupOpen(): boolean {
    return this.#hasPrompt;
  }

  /** Asks for the text that a game's on-screen keyboard wants. */
  showInputPrompt({ hint = "Enter text", maxLength = 0, password = false }: TextPrompt = {}): Promise<string> {
    return new Promise((resolve) => {
      const panel = element("form", "ejs_panel", this.localization(hint));
      const input = element("input");
      input.type = password ? "password" : "text";
      input.setAttribute("aria-label", this.localization(hint));
      if (maxLength > 0) input.maxLength = maxLength;
      panel.append(input, element("button", "", this.localization("Submit")));
      panel.addEventListener("submit", (event) => {
        event.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        panel.remove();
        this.#hasPrompt = false;
        this.#focus();
        resolve(text);
      });
      this.#hasPrompt = true;
      this.elements.parent.append(panel);
      input.focus();
    });
  }

  // Controls

  #buildControlMenu() {
    const rows = controlRows(this.#player.getControlScheme());
    for (let player = 0; player < PLAYERS; player += 1) {
      this.gamepadSelection.push("");
      this.gamepadLabels.push(this.#gamepadSelect(player));
      for (const [input, name] of rows)
        this.controlMenu.append(this.#controlRow(player, input, this.localization(name)));
    }
    this.updateGamepadLabels();
  }

  #controlRow(player: number, input: number, name: string): HTMLElement {
    const row = element("div", "ejs_control_bar");
    row.dataset.id = String(input);
    row.dataset.index = String(player);
    row.dataset.label = name;
    row.append(element("label", "", `${name}:`));
    row.addEventListener("mousedown", () => {
      this.#remapTarget = { num: String(input), player: String(player) };
      this.controlPopup.textContent = `[ ${name} ]\n${this.localization("Press Keyboard")}`;
    });
    return row;
  }

  isRemapping(): boolean {
    return this.#remapTarget !== null;
  }

  getRemapTarget() {
    return this.#remapTarget;
  }

  clearRemapTarget() {
    this.#remapTarget = null;
  }

  #gamepadSelect(player: number): HTMLSelectElement {
    const select = element("select");
    select.addEventListener("change", () => {
      const name = select.value === NO_GAMEPAD ? "" : select.value;
      for (const [index, used] of this.gamepadSelection.entries()) {
        if (name && used === name) this.gamepadSelection[index] = "";
      }
      this.gamepadSelection[player] = name;
      this.updateGamepadLabels();
    });
    return select;
  }

  updateGamepadLabels() {
    const names = this.#player.gamepad.gamepads.map(gamepadName);
    for (const [player, select] of this.gamepadLabels.entries()) {
      select.replaceChildren(
        gamepadOption("Not Connected", NO_GAMEPAD),
        ...names.map((name) => gamepadOption(name, name)),
      );
      select.value = this.gamepadSelection[player] || NO_GAMEPAD;
    }
  }

  // Settings

  /** Takes the running core's settings, and gives the core each starting value. */
  setupSettingsMenu() {
    const pages = element("div", "ejs_settings_transition");
    const home = element("div", "ejs_setting_menu");
    pages.append(home);
    this.settingsMenu = element("div", "ejs_settings_parent");
    this.settingsMenu.append(pages);
    for (const { settings, title } of readSettings(this.#player)) {
      const list = title ? element("div", "ejs_setting_menu") : home;
      const page = title ? this.#settingPage(title, list) : undefined;
      if (page) pages.append(page);
      for (const setting of settings) this.#addSetting(setting, list, pages);
      if (!page) continue;
      if (list.childElementCount === 0) page.remove();
      else home.append(this.#settingBar(title));
    }
    for (const [name, value] of Object.entries(this.#player.config.defaultOptions)) {
      this.changeSettingOption(name, value, true);
    }
  }

  #settingBar(title: string): HTMLElement {
    const bar = element("div", "ejs_settings_main_bar");
    bar.append(element("span", "", title));
    return bar;
  }

  #settingPage(title: string, list: HTMLElement): HTMLElement {
    const page = element("div");
    const back = element("button", "ejs_back_button");
    back.append(element("span", "ejs_menu_text_a", title));
    page.append(back, list);
    return page;
  }

  #addSetting({ choices, id, info, label, value }: Setting, list: HTMLElement, pages: HTMLElement) {
    const player = this.#player;
    if (player.config.hideSettings.includes(id)) return;
    // The page's script names the first element that the player creates after that question.
    const bar = player.createElement("div");
    bar.className = "ejs_settings_main_bar";
    if (info) bar.title = info;
    const heading = element("span", "", label);
    const selected = element("div", "ejs_settings_main_bar_selected");
    heading.append(selected);
    bar.append(heading);
    list.append(bar);

    const options = element("div", "ejs_setting_menu");
    const buttons = Object.entries(choices).map(([choice, text]) => {
      const button = element("button", "ejs_option_row", text);
      button.setAttribute("ejs_value", choice);
      button.addEventListener("click", () => {
        this.changeSettingOption(id, choice);
      });
      return button;
    });
    options.append(...buttons);
    pages.append(this.#settingPage(label, options));

    const select = (choice: string) => {
      for (const button of buttons) {
        button.classList.toggle("ejs_option_row_selected", button.getAttribute("ejs_value") === choice);
      }
      selected.textContent = choices[choice] ?? "";
      player.menuOptionChanged(id, choice);
    };
    this.#rows.set(id, { select });
    if (value in choices) select(value);
  }

  /** `isStart` leaves the value out of the player's own changes. */
  changeSettingOption(name: string, value: string, isStart = false) {
    this.#player.allSettings[name] = value;
    if (!isStart) this.settings[name] = value;
    this.#rows.get(name)?.select(value);
  }
}

export { Frontend, leftToPage, PLAYERS };
