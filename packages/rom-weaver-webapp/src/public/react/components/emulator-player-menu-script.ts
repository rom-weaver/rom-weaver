/**
 * The frame half of the app's player menu. EmulatorJS builds its settings, control and cheat menus in the frame and
 * keeps their state there, so this reads them into plain data for the app to draw, and applies the app's choices.
 */

type PlayerSetting = {
  id: string;
  /** EmulatorJS's own name for the setting, such as `shader`; empty when it is not known. */
  name: string;
  label: string;
  info: string;
  value: string;
  /** The core reads it only when it starts. */
  restart: boolean;
  choices: { value: string; label: string }[];
};

type PlayerSettingSection = {
  /** Empty for the settings EmulatorJS keeps outside a category. */
  title: string;
  settings: PlayerSetting[];
};

type PlayerControlBinding = { key: string; pad: string; autofire: boolean };

type PlayerControl = {
  id: number;
  label: string;
  canAutofire: boolean;
  /** One entry for each of the four players. */
  players: PlayerControlBinding[];
};

type PlayerCheat = { name: string; code: string; enabled: boolean; removable: boolean };

type PlayerMenuData = {
  sections: PlayerSettingSection[];
  controls: PlayerControl[];
  /** Connected gamepads, then the one each player uses. */
  gamepads: string[];
  selectedGamepads: string[];
  /** The control waiting for a key or a gamepad button. */
  binding: { player: number; id: number } | null;
  cheats: PlayerCheat[];
};

/** EmulatorJS downloads a state by default; the app keeps its states in the browser. */
const PLAYER_DEFAULT_SETTINGS = `
      EJS_defaultOptions = { ...(typeof EJS_defaultOptions === "object" ? EJS_defaultOptions : {}), "save-state-location": "browser" };`;

/**
 * EmulatorJS's rows carry no name. It asks `hideSettings` about each name just before it creates that row. Both calls
 * are wrapped to write the name on the row. The PS2 core replaces the list of hidden names as it starts, so the list
 * that replaces it is wrapped too. The script MUST run before `loader.js`.
 */
const TAG_PLAYER_SETTINGS = `
      (() => {
        const tagRows = (player) => {
          const config = player && player.config;
          if (!config || !Array.isArray(config.hideSettings) || typeof player.createElement !== "function") return;
          let name = null;
          const watch = (list) => {
            if (!Array.isArray(list)) return list;
            list.includes = (candidate) => {
              const found = Array.prototype.includes.call(list, candidate);
              name = found ? null : candidate;
              return found;
            };
            return list;
          };
          let hidden = watch(config.hideSettings);
          Object.defineProperty(config, "hideSettings", {
            configurable: true,
            enumerable: true,
            get: () => hidden,
            set: (list) => {
              hidden = watch(list);
            },
          });
          const createElement = player.createElement;
          player.createElement = function (type) {
            const element = createElement.apply(this, arguments);
            if (name && type === "div") {
              element.dataset.ejsSetting = name;
              name = null;
            }
            return element;
          };
        };
        let emulator;
        const previous = Object.getOwnPropertyDescriptor(window, "EJS_emulator");
        Object.defineProperty(window, "EJS_emulator", {
          configurable: true,
          get: () => emulator,
          set: (value) => {
            emulator = value;
            if (previous && previous.set) previous.set(value);
            tagRows(value);
          },
        });
      })();`;

/** Declares `createPlayerMenu(getEmulator)` inside the player controls script. */
const PLAYER_MENU_SCRIPT = `
        const createPlayerMenu = (getEmulator, { showSaveInterval }) => {
          const PLAYERS = 4;
          const all = (root, selector) => (root ? [...root.querySelectorAll(selector)] : []);
          const text = (node) => (node && node.textContent ? node.textContent.trim() : "");

          // The settings menu is pages of rows. A page is found by its title and by what its rows are.
          const readPages = () => {
            const root = getEmulator().frontend.settingsMenu;
            const nested = root && root.querySelector(".ejs_settings_transition");
            if (!nested) return [];
            const [home, ...pages] = [...nested.children];
            const titled = pages.map((page) => ({
              title: text(page.querySelector(".ejs_back_button .ejs_menu_text_a")),
              list: page.querySelector(".ejs_setting_menu"),
            }));
            const used = new Set();
            const take = (title, rowClass) => {
              const found = titled.find(
                (page) => !used.has(page) && page.title === title && page.list && page.list.querySelector(":scope > " + rowClass),
              );
              if (found) used.add(found);
              return found;
            };
            const sections = [{ title: "", settings: [] }];
            const readRow = (row, section, sectionTitle) => {
              const heading = row.querySelector("span");
              const label = text(heading && heading.firstChild);
              const page = take(label, ".ejs_option_row");
              if (!page) return;
              const buttons = all(page.list, ":scope > .ejs_option_row");
              const selected = buttons.find((button) => button.classList.contains("ejs_option_row_selected"));
              section.settings.push({
                id: sectionTitle + "/" + label,
                name: row.dataset.ejsSetting || "",
                label,
                info: row.title || "",
                value: selected ? selected.getAttribute("ejs_value") : "",
                restart: /restart/i.test(sectionTitle + " " + label),
                choices: buttons.map((button) => ({ value: button.getAttribute("ejs_value"), label: text(button) })),
                buttons,
              });
            };
            for (const row of all(home, ":scope > .ejs_settings_main_bar")) {
              if (row.querySelector(".ejs_settings_main_bar_selected")) {
                readRow(row, sections[0], "");
                continue;
              }
              const title = text(row);
              const page = take(title, ".ejs_settings_main_bar");
              if (!page) continue;
              const section = { title, settings: [] };
              for (const child of all(page.list, ":scope > .ejs_settings_main_bar")) readRow(child, section, title);
              sections.push(section);
            }
            return sections.filter((section) => section.settings.length);
          };

          const controlRows = (selector) => all(getEmulator().frontend.controlMenu, ".ejs_control_bar" + selector);
          const controlRow = (player, id) => controlRows('[data-index="' + player + '"][data-id="' + id + '"]')[0];

          const bindingOf = (player, id) => {
            const emulator = getEmulator();
            const control = (emulator.controls && emulator.controls[player] && emulator.controls[player][id]) || {};
            const key = control.value ? (emulator.keyMap || {})[control.value] : "";
            const pad = control.value2 === undefined || control.value2 === "" ? "" : String(control.value2);
            return { key: key || "", pad, autofire: control.autofire === true };
          };

          const gamepadNames = () => {
            const pads = (getEmulator().gamepad && getEmulator().gamepad.gamepads) || [];
            return pads.filter(Boolean).map((pad) => pad.id + "_" + pad.index);
          };

          const read = () => {
            const emulator = getEmulator();
            const frontend = emulator.frontend;
            const analog = emulator.analogAxes || [];
            const target = frontend.controlMenu && frontend.isRemapping() ? frontend.getRemapTarget() : null;
            return {
              sections: readPages().map((section) => ({
                title: section.title,
                settings: section.settings
                  .filter((setting) => showSaveInterval || setting.name !== "save-save-interval")
                  .map(({ buttons, ...setting }) => setting),
              })),
              controls: controlRows('[data-index="0"]').map((row) => {
                const id = Number(row.getAttribute("data-id"));
                return {
                  id,
                  label: row.getAttribute("data-label") || String(id),
                  canAutofire: !analog.includes(id),
                  players: Array.from({ length: PLAYERS }, (_, player) => bindingOf(player, id)),
                };
              }),
              gamepads: gamepadNames(),
              selectedGamepads: Array.from({ length: PLAYERS }, (_, player) => (frontend.gamepadSelection || [])[player] || ""),
              binding: target ? { player: Number(target.player), id: Number(target.num) } : null,
              cheats: (emulator.cheats || []).map((cheat) => ({
                name: String(cheat.desc),
                code: String(cheat.code),
                enabled: !!cheat.checked,
                removable: !cheat.is_permanent,
              })),
            };
          };

          const controlOf = ({ player, id }) => {
            const controls = getEmulator().controls;
            if (!controls[player]) controls[player] = {};
            if (!controls[player][id]) controls[player][id] = {};
            return controls[player][id];
          };
          const controlsChanged = () => {
            getEmulator().frontend.checkGamepadInputs();
            getEmulator().saveSettings();
          };
          const replaceControls = (controls) => {
            const emulator = getEmulator();
            if (emulator.stopAllAutofire) emulator.stopAllAutofire();
            emulator.controls = controls;
            emulator.setupKeys();
            controlsChanged();
          };
          const cheatsChanged = () => {
            getEmulator().frontend.updateCheatUI();
            getEmulator().saveSettings();
          };
          const cancelBinding = () => {
            const frontend = getEmulator().frontend;
            if (frontend.controlMenu && frontend.isRemapping()) frontend.clearRemapTarget();
          };

          const commands = {
            setting: ({ id, value }) => {
              const setting = readPages()
                .flatMap((section) => section.settings)
                .find((candidate) => candidate.id === id);
              const button = setting && setting.buttons.find((candidate) => candidate.getAttribute("ejs_value") === value);
              if (button) button.click();
            },
            // EmulatorJS's own row press starts the wait, so its gamepad handling ends it as usual.
            "bind-start": ({ player, id }) => {
              cancelBinding();
              const row = controlRow(player, id);
              if (row) row.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
            },
            "bind-key": (key) => {
              const frontend = getEmulator().frontend;
              if (!frontend.isRemapping() || !(getEmulator().keyMap || {})[key]) return;
              const target = frontend.getRemapTarget();
              controlOf({ player: target.player, id: target.num }).value = key;
              frontend.clearRemapTarget();
              controlsChanged();
            },
            "bind-cancel": cancelBinding,
            "bind-clear": (target) => {
              const control = controlOf(target);
              control.value = 0;
              control.value2 = "";
              controlsChanged();
            },
            "bind-reset": () => replaceControls(JSON.parse(JSON.stringify(getEmulator().defaultControllers))),
            "bind-clear-all": () => replaceControls({ 0: {}, 1: {}, 2: {}, 3: {} }),
            autofire: ({ player, id, value }) => {
              controlOf({ player, id }).autofire = !!value;
              if (!value && getEmulator().stopAutofire) getEmulator().stopAutofire(player, id);
              controlsChanged();
            },
            gamepad: ({ player, name }) => {
              const frontend = getEmulator().frontend;
              frontend.updateGamepadLabels();
              const select = frontend.gamepadLabels[player];
              if (!select) return;
              select.value = name || "notconnected";
              select.dispatchEvent(new Event("change"));
            },
            "cheat-add": ({ name, code }) => {
              if (!(name && code)) return;
              getEmulator().cheats.push({ desc: name, code, checked: true });
              cheatsChanged();
            },
            "cheat-toggle": ({ index, value }) => {
              const emulator = getEmulator();
              const cheat = emulator.cheats[index];
              if (!cheat) return;
              cheat.checked = !!value;
              emulator.cheatChanged(cheat.checked, cheat.code, index);
              emulator.saveSettings();
            },
            "cheat-remove": (index) => {
              const emulator = getEmulator();
              const cheat = emulator.cheats[index];
              if (!cheat || cheat.is_permanent) return;
              emulator.cheatChanged(false, cheat.code, index);
              emulator.cheats.splice(index, 1);
              cheatsChanged();
            },
          };
          return { read, commands, cancelBinding };
        };`;

export type { PlayerControl, PlayerMenuData, PlayerSetting };
export { PLAYER_DEFAULT_SETTINGS, PLAYER_MENU_SCRIPT, TAG_PLAYER_SETTINGS };
