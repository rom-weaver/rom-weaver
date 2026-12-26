/**
 * The frame half of the app's player controls. The page sends `player-command` messages and the frame answers with
 * `player-state`, so EmulatorJS's own hotkeys, gamepads and menus keep the app's bar correct.
 */

/** What the frame reports about its running game. */
type EmulatorPlayerState = {
  paused: boolean;
  muted: boolean;
  volume: number;
  fastForward: boolean;
  fastForwardRatio: string;
  canSaveState: boolean;
  disc: number;
  discCount: number;
  rewind: boolean;
  shader: string;
  shaders: string[];
  settingsOpen: boolean;
};

type EmulatorPlayerCommand =
  | "pause"
  | "play"
  | "restart"
  | "volume"
  | "mute"
  | "fast-forward"
  | "fast-forward-ratio"
  | "rewind"
  | "rewind-setting"
  | "disc"
  | "shader"
  | "save-state"
  | "load-state"
  | "controls"
  | "cheats"
  | "settings"
  | "screenshot"
  | "store-save";

/**
 * EmulatorJS's bar stays in the frame for its settings panel, which is part of the bar, and for the recovery menu it
 * shows when a game fails to start. The class is set only once a game runs, so a failed start keeps that menu.
 */
const PLAYER_CONTROLS_STYLE = `
      html.rw-native-controls #game .ejs_menu_bar:not(.rw-panel-open){visibility:hidden}
      html.rw-native-controls #game .ejs_menu_bar.rw-panel-open>.ejs_menu_button{display:none!important}
      html.rw-native-controls #game .ejs_virtualGamepad_open{display:none!important}`;

/**
 * The EmulatorJS buttons the app's bar replaces or has no use for. `settings` stays because its panel is anchored to
 * the button, and `contextMenu` keeps the right-click menu's screenshot and recording.
 */
const HIDDEN_PLAYER_BUTTONS = [
  "playPause",
  "restart",
  "mute",
  "volume",
  "saveState",
  "loadState",
  "quickSave",
  "quickLoad",
  "fullscreen",
  "diskButton",
  "gamepad",
  "cheat",
  "cacheManager",
  "saveSavFiles",
  "loadSavFiles",
  "netplay",
  "exitEmulation",
  "contextMenu",
] as const;

const HIDE_PLAYER_BUTTONS = `
      EJS_Buttons = { ...(typeof EJS_Buttons === "object" ? EJS_Buttons : {}), ${HIDDEN_PLAYER_BUTTONS.map((name) => `${name}: false`).join(", ")} };`;

/**
 * The bridge script calls `__romWeaverStartControls` when the game starts. `toScriptString` values MUST already be
 * quoted script literals.
 */
const createPlayerControlsScript = (gameIdLiteral: string, gameLabelLiteral: string) => `
      (() => {
        const channel = "rom-weaver-emulator";
        const gameId = ${gameIdLiteral};
        const gameLabel = ${gameLabelLiteral};
        const post = (kind, extra) => window.parent.postMessage({ source: channel, kind, gameId, ...extra }, "*");
        let emulator = null;
        let lastState = "";
        let quickLoadFromMemory = null;
        const menuBar = () => emulator.frontend.elements.menu;
        const closePanel = () => {
          if (!menuBar().classList.contains("rw-panel-open")) return;
          menuBar().classList.remove("rw-panel-open");
          emulator.frontend.menu.close();
        };
        const readState = () => {
          const manager = emulator.gameManager;
          const discCount = manager.getDiskCount();
          return {
            paused: !!emulator.paused,
            muted: !!emulator.muted || emulator.volume === 0,
            volume: emulator.muted ? 0 : emulator.volume,
            fastForward: !!emulator.isFastForward,
            fastForwardRatio: String(emulator.getSettingValue("ff-ratio") || "3.0"),
            canSaveState: manager.supportsStates(),
            disc: discCount > 1 ? manager.getCurrentDisk() : 0,
            discCount: discCount > 1 ? discCount : 1,
            rewind: !!emulator.rewindEnabled,
            shader: emulator.getSettingValue("shader") || "disabled",
            shaders: Object.keys(emulator.shaders || {}),
            settingsOpen: !!emulator.frontend.settingsMenuOpen,
          };
        };
        const report = (force) => {
          try {
            const state = readState();
            if (!state.settingsOpen) closePanel();
            const next = JSON.stringify(state);
            if (!force && next === lastState) return;
            lastState = next;
            post("player-state", { state });
          } catch (error) {
            console.warn("Could not read the EmulatorJS player state", error);
          }
        };
        const takeScreenshot = () => {
          const photo = emulator.capture.photo;
          return emulator.takeScreenshot(photo.source, photo.format, photo.upscale);
        };
        const saveState = async (slot) => {
          let data;
          try {
            // A copy, because the core may reuse the memory while the screenshot is taken.
            data = new Uint8Array(emulator.gameManager.getState());
          } catch (error) {
            console.warn("Could not save the state", error);
            post("state-failed", { slot });
            return;
          }
          // A state without its picture is still a state, so a slow or failed screenshot does not stop the save.
          const shot = await Promise.race([
            Promise.resolve().then(takeScreenshot),
            new Promise((resolve) => setTimeout(resolve, 2000)),
          ]).catch(() => undefined);
          post("save-state", { data, slot, thumbnail: shot && shot.screenshot, gameName: gameId, gameLabel });
        };
        const openSettings = () => {
          const button = emulator.frontend.elements.bottomBar.settings[0][0];
          if (!emulator.frontend.settingsMenuOpen) {
            menuBar().classList.add("rw-panel-open");
            emulator.frontend.menu.open(true);
          }
          button.click();
        };
        const commands = {
          pause: () => emulator.pause(),
          play: () => emulator.play(),
          restart: () => emulator.gameManager.restart(),
          volume: (value) => {
            emulator.volume = value;
            emulator.muted = value === 0;
            emulator.setVolume(value);
          },
          mute: (value) => {
            emulator.muted = !!value;
            if (!value && !emulator.volume) emulator.volume = 0.5;
            emulator.setVolume(value ? 0 : emulator.volume);
          },
          "fast-forward": (value) => {
            emulator.isFastForward = !!value;
            emulator.gameManager.toggleFastForward(value ? 1 : 0);
          },
          "fast-forward-ratio": (value) => emulator.frontend.changeSettingOption("ff-ratio", value),
          // Button 28 is EmulatorJS's rewind input, which runs only while held.
          rewind: (value) => emulator.gameManager.simulateInput(0, 28, value ? 1 : 0),
          "rewind-setting": (value) => {
            emulator.frontend.changeSettingOption("rewindEnabled", value ? "enabled" : "disabled");
            emulator.saveSettings();
            post("rewind-saved");
          },
          disc: (value) => {
            if (value !== emulator.gameManager.getCurrentDisk()) emulator.gameManager.setCurrentDisk(value);
          },
          shader: (value) => emulator.frontend.changeSettingOption("shader", value),
          "save-state": (slot) => saveState(slot),
          "load-state": (slot) => post("request-load-state", { slot }),
          controls: () => emulator.frontend.elements.bottomBar.gamepad[0].click(),
          cheats: () => emulator.frontend.elements.bottomBar.cheat[0].click(),
          settings: openSettings,
          screenshot: async () => {
            const shot = await takeScreenshot();
            post("screenshot", { data: shot.screenshot, format: shot.format });
          },
          "store-save": () => emulator.gameManager.saveSaveFiles(),
        };
        const PANEL_COMMANDS = ["controls", "cheats", "settings"];
        window.addEventListener("message", async (event) => {
          if (!emulator || event.source !== window.parent) return;
          const message = event.data;
          if (!message || message.source !== channel || message.gameId !== gameId) return;
          try {
            // The bridge script loads stored bytes. A slot the app does not hold may still be held by the core.
            if (message.kind === "load-state" && !message.data && message.slot) {
              const path = "/" + message.slot + "-quick.state";
              if (quickLoadFromMemory && emulator.gameManager.FS.analyzePath(path).exists) quickLoadFromMemory(message.slot);
              return;
            }
            if (message.kind !== "player-command" || !Object.hasOwn(commands, message.command)) return;
            await commands[message.command](message.value);
            // EmulatorJS hears keys only on its own element, so a press on the app's bar hands focus back.
            if (message.focus && !PANEL_COMMANDS.includes(message.command)) {
              emulator.frontend.elements.parent.focus({ preventScroll: true });
            }
          } catch (error) {
            console.warn("EmulatorJS player command failed: " + message.command, error);
          }
          report();
        });
        window.__romWeaverStartControls = (player) => {
          const manager = player && player.gameManager;
          if (!manager || typeof manager.getDiskCount !== "function") return;
          emulator = player;
          document.documentElement.classList.add("rw-native-controls");
          // The state hotkeys keep their state in memory, which a reload loses. Store it in the app's slot too.
          const quickSave = manager.quickSave;
          const quickLoad = manager.quickLoad;
          if (quickSave && quickLoad) {
            quickLoadFromMemory = (slot) => quickLoad.call(manager, slot);
            manager.quickSave = function (slot) {
              const saved = quickSave.apply(this, arguments);
              if (saved) saveState(Number(slot) || 1);
              return saved;
            };
            manager.quickLoad = (slot) => post("request-load-state", { slot: Number(slot) || 1 });
          }
          setInterval(report, 500);
          report(true);
        };
      })();`;

export type { EmulatorPlayerCommand, EmulatorPlayerState };
export { HIDE_PLAYER_BUTTONS, PLAYER_CONTROLS_STYLE, createPlayerControlsScript };
