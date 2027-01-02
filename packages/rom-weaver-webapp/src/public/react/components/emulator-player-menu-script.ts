import { REWIND_INPUT } from "../../../storage/browser/emulator-settings-schema.ts";

/**
 * The frame half of the app's player menu. EmulatorJS builds its settings, control and cheat menus, and their state, in
 * the frame. This script reads them as plain data for the app to draw. It also applies the app's choices.
 */

type PlayerSetting = {
  id: string;
  /** EmulatorJS's own name for the setting, such as `shader`; empty when it is not known. */
  name: string;
  label: string;
  info: string;
  value: string;
  /** The core option's default value, when EmulatorJS exposes it. */
  defaultValue?: string;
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

/** Declares `hidesSetting` and `createPlayerMenu(getEmulator)` inside the player controls script. */
const PLAYER_MENU_SCRIPT = `
        // TAG_PLAYER_SETTINGS wraps the list's own includes() to name rows, so this MUST NOT call it.
        const hidesSetting = (emulator, name) =>
          Array.prototype.includes.call((emulator.config && emulator.config.hideSettings) || [], name);

        const createPlayerMenu = (getEmulator, { showSaveInterval = false, onControlsChanged, onCheatsChanged } = {}) => {
          const PLAYERS = 4;
          const all = (root, selector) => (root ? [...root.querySelectorAll(selector)] : []);
          const text = (node) => (node && node.textContent ? node.textContent.trim() : "");

          // EmulatorJS translates its own "Requires restart" suffix, so its rows are known by name. The label check
          // is for core options, whose English labels say it themselves.
          const RESTART_SETTINGS = ["rewindEnabled", "webgl2Enabled", "retroarch_core"];
          const needsRestart = (name, label) =>
            RESTART_SETTINGS.includes(name) ||
            (getEmulator().retroarchOpts || []).some((option) => option.name === name) ||
            /restart/i.test(label);

          // The settings menu is pages of rows. A page is found by its title and by what its rows are.
          const readPages = () => {
            const emulator = getEmulator();
            const root = emulator.frontend.settingsMenu;
            const nested = root && root.querySelector(".ejs_settings_transition");
            if (!nested) return [];
            const coreDefaults = new Map();
            try {
              const json = emulator.gameManager && emulator.gameManager.getCoreOptionsJSON
                ? emulator.gameManager.getCoreOptionsJSON()
                : null;
              if (json && Array.isArray(json.options)) {
                for (const option of json.options) coreDefaults.set(option.key, option.default);
              }
            } catch (error) {
              console.warn("Could not read the core option defaults", error);
            }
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
              const name = row.dataset.ejsSetting || "";
              const setting = {
                id: sectionTitle + "/" + label,
                name,
                label,
                info: row.title || "",
                value: selected ? selected.getAttribute("ejs_value") : "",
                restart: needsRestart(name, sectionTitle + " " + label),
                choices: buttons.map((button) => ({ value: button.getAttribute("ejs_value"), label: text(button) })),
                buttons,
              };
              if (coreDefaults.has(name)) setting.defaultValue = coreDefaults.get(name);
              section.settings.push(setting);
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
              // EmulatorJS lists the rewind key also for a core that hides the rewind setting.
              controls: controlRows('[data-index="0"]').filter((row) => !(
                Number(row.getAttribute("data-id")) === ${REWIND_INPUT} &&
                hidesSetting(emulator, "rewindEnabled")
              )).map((row) => {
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
          const applyControls = (controls) => {
            const emulator = getEmulator();
            if (emulator.stopAllAutofire) emulator.stopAllAutofire();
            emulator.controls = controls;
            if (typeof emulator.setupKeys === "function") emulator.setupKeys();
            emulator.frontend.checkGamepadInputs();
            emulator.saveSettings();
          };
          const controlsChanged = () => {
            const emulator = getEmulator();
            emulator.frontend.checkGamepadInputs();
            emulator.saveSettings();
            onControlsChanged?.();
          };
          const runtimeControls = (map) => {
            const controls = {};
            for (const player of Object.keys(map || {})) {
              const buttons = map[player] || {};
              const runtime = {};
              for (const id of Object.keys(buttons)) {
                const binding = buttons[id] || {};
                const rawValue = binding.keyCode !== undefined ? binding.keyCode : binding.value;
                const value = typeof rawValue === "number" ? rawValue : Number(rawValue) || 0;
                const rawGamepad = binding.gamepad !== undefined ? binding.gamepad : binding.value2;
                const runtimeBinding = {
                  value,
                  value2: rawGamepad === undefined || rawGamepad === null ? "" : String(rawGamepad),
                };
                if (binding.autofire === true) runtimeBinding.autofire = true;
                runtime[id] = runtimeBinding;
              }
              controls[player] = runtime;
            }
            return controls;
          };
          const builtinControls = () => {
            const emulator = getEmulator();
            const host = typeof window === "undefined" ? {} : window;
            const source =
              emulator.__romWeaverBuiltinControls || host.__romWeaverBuiltinControls || emulator.defaultControllers || {};
            const controls = JSON.parse(JSON.stringify(source));
            for (let player = 0; player < PLAYERS; player += 1) {
              if (!controls[player] || typeof controls[player] !== "object" || Array.isArray(controls[player])) {
                controls[player] = {};
              }
            }
            return controls;
          };
          const mergeRuntimeControls = (overrides) => {
            const controls = builtinControls();
            const overlay = runtimeControls(overrides);
            for (const player of Object.keys(overlay)) {
              if (!controls[player] || typeof controls[player] !== "object") controls[player] = {};
              for (const id of Object.keys(overlay[player])) controls[player][id] = overlay[player][id];
            }
            return controls;
          };
          // Some cores (FCEUmm, mGBA) turn on a cheat they are told is off.
          // So clear the core's list, then give it only the enabled cheats.
          // PCSX-ReARMed reads bytes. It drops a code with no "address value" line
          // at or above 0x10000000. Send such codes last, so no slot stays empty.
          const hasValuePair = (code) =>
            Array.from(new TextEncoder().encode(String(code)), (byte) => String.fromCharCode(byte))
              .join("")
              .split(/[^0-9a-f]/i)
              .some((part, i, parts) => i % 2 === 0 && parseInt(part, 16) >= 0x10000000 && !!parts[i + 1]);
          const applyCheats = () => {
            const emulator = getEmulator();
            if (!(emulator.gameManager && emulator.gameManager.resetCheat)) return;
            emulator.gameManager.resetCheat();
            // PCSX leaves a cheat off when its index skips a slot.
            (emulator.cheats || [])
              .filter((cheat) => cheat.checked)
              .sort((a, b) => hasValuePair(b.code) - hasValuePair(a.code))
              .forEach((cheat, slot) => emulator.cheatChanged(true, cheat.code, slot));
          };
          const cheatsChanged = () => {
            getEmulator().frontend.updateCheatUI();
            applyCheats();
            getEmulator().saveSettings();
            onCheatsChanged?.();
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
            "bind-reset": () => {
              const host = typeof window === "undefined" ? {} : window;
              applyControls(mergeRuntimeControls(host.__romWeaverInheritedControls || {}));
              onControlsChanged?.("reset");
            },
            "bind-reset-to": (controls) => applyControls(mergeRuntimeControls(controls)),
            "bind-clear-all": () => {
              const emulator = getEmulator();
              const source = emulator.defaultControllers || {};
              const cleared = {};
              for (const player of Object.keys(source)) {
                cleared[player] = {};
                for (const id of Object.keys(source[player] || {})) cleared[player][id] = { value: 0, value2: "" };
              }
              for (let player = 0; player < PLAYERS; player += 1) {
                if (!cleared[player] || typeof cleared[player] !== "object") cleared[player] = {};
              }
              applyControls(cleared);
              onControlsChanged?.("clear-all");
            },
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
              cheatsChanged();
            },
            "cheat-update": ({ index, name, code }) => {
              const cheat = getEmulator().cheats[index];
              if (!cheat || cheat.is_permanent || !(name && code)) return;
              cheat.desc = name;
              cheat.code = code;
              cheatsChanged();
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
          return { read, commands, cancelBinding, applyCheats };
        };`;

export type { PlayerCheat, PlayerMenuData, PlayerSetting };
export { PLAYER_MENU_SCRIPT, TAG_PLAYER_SETTINGS };
