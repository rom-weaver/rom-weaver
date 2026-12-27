/**
 * The frame half of the app's player controls. The page sends `player-command` messages and the frame answers with
 * `player-state`, so EmulatorJS's own hotkeys, gamepads and menus keep the app's bar correct.
 */

import { PLAYER_MENU_SCRIPT } from "./emulator-player-menu-script.ts";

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
  recording: boolean;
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
  | "screenshot"
  | "record"
  | "store-save"
  | "menu-open"
  | "menu-close"
  | "menu-data"
  | "setting"
  | "bind-start"
  | "bind-key"
  | "bind-cancel"
  | "bind-clear"
  | "bind-reset"
  | "bind-clear-all"
  | "autofire"
  | "gamepad"
  | "cheat-add"
  | "cheat-toggle"
  | "cheat-remove";

/**
 * The app draws every menu, so EmulatorJS's own are hidden. The class is set only once a game runs, so a failed start
 * keeps EmulatorJS's recovery menu. On a sideways touch screen the picture stays clear of the on-screen buttons.
 */
const PLAYER_CONTROLS_STYLE = `
      html.rw-native-controls #game .ejs_menu_bar,html.rw-native-controls #game .ejs_context_menu{display:none!important}
      html.rw-native-controls #game .ejs_virtualGamepad_open{display:none!important}
      @media (orientation:landscape) and (pointer:coarse){html.rw-touch-pad #game .ejs_canvas{left:min(160px,20%);width:calc(100% - 2 * min(160px,20%))}}`;

/** The EmulatorJS buttons the app's bar and menu replace or have no use for. */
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
  "settings",
  "screenshot",
  "screenRecord",
] as const;

const HIDE_PLAYER_BUTTONS = `
      EJS_Buttons = { ...(typeof EJS_Buttons === "object" ? EJS_Buttons : {}), ${HIDDEN_PLAYER_BUTTONS.map((name) => `${name}: false`).join(", ")} };`;

/**
 * EmulatorJS turns its on-screen gamepad on only for a phone's user agent, and an iPad sends a computer's. A touch
 * screen gets it by default here. A choice made in the settings still wins.
 */
const SHOW_TOUCH_GAMEPAD = `
      if (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) EJS_defaultOptions = { ...(typeof EJS_defaultOptions === "object" ? EJS_defaultOptions : {}), "virtual-gamepad": "enabled" };`;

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
        let recorder = null;
        // Set while the app's menu is open: whether the game was running, and the picture it showed.
        let menuSession = null;
        let lastMenu = "";
${PLAYER_MENU_SCRIPT}
        const menu = createPlayerMenu(() => emulator);
        const reportMenu = (force) => {
          try {
            const data = menu.read();
            const next = JSON.stringify(data);
            if (!force && next === lastMenu) return;
            lastMenu = next;
            post("menu-data", { menu: data });
          } catch (error) {
            console.warn("Could not read the EmulatorJS menus", error);
          }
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
            recording: !!recorder,
          };
        };
        const report = (force) => {
          try {
            const state = readState();
            const touchPad = !!(emulator.touch || emulator.hasTouchScreen) && emulator.getSettingValue("virtual-gamepad") !== "disabled";
            document.documentElement.classList.toggle("rw-touch-pad", touchPad);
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
        // A screenshot that is slow or fails MUST NOT hold up what waits for it.
        const tryScreenshot = () =>
          Promise.race([
            Promise.resolve().then(takeScreenshot),
            new Promise((resolve) => setTimeout(resolve, 2000)),
          ]).catch(() => undefined);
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
          // A state without its picture is still a state. A paused game may draw nothing, so the menu's picture stands.
          const shot = (menuSession && menuSession.shot) || (await tryScreenshot());
          post("save-state", { data, slot, thumbnail: shot && shot.screenshot, gameName: gameId, gameLabel });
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
          screenshot: async () => {
            const shot = (menuSession && menuSession.shot) || (await takeScreenshot());
            post("screenshot", { data: shot.screenshot, format: shot.format });
          },
          record: (value) => {
            if (!value && recorder) {
              recorder.stop();
              recorder = null;
            } else if (value && !recorder) {
              recorder = emulator.screenRecord();
              // A paused game records a still picture, so recording starts the game.
              if (recorder && menuSession) menuSession.resume = true;
            }
          },
          "store-save": () => emulator.gameManager.saveSaveFiles(),
          "menu-open": async () => {
            if (menuSession) return;
            const session = { resume: !emulator.paused, shot: undefined };
            menuSession = session;
            session.shot = await tryScreenshot();
            // The menu can close again while the picture is taken.
            if (menuSession === session && session.resume) emulator.pause();
            reportMenu(true);
          },
          "menu-close": () => {
            menu.cancelBinding();
            if (menuSession && menuSession.resume) emulator.play();
            menuSession = null;
          },
          "menu-data": () => reportMenu(true),
          ...menu.commands,
        };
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
            if (message.focus) emulator.frontend.elements.parent.focus({ preventScroll: true });
          } catch (error) {
            console.warn("EmulatorJS player command failed: " + message.command, error);
          }
          report();
          if (menuSession) reportMenu();
        });
        window.__romWeaverStartControls = (player) => {
          const manager = player && player.gameManager;
          if (!manager || typeof manager.getDiskCount !== "function") return;
          emulator = player;
          document.documentElement.classList.add("rw-native-controls");
          // EmulatorJS has no option that turns its right-click menu off, so the press stops before it gets there.
          window.addEventListener(
            "contextmenu",
            (event) => {
              event.preventDefault();
              event.stopImmediatePropagation();
            },
            true,
          );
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
          // EmulatorJS hides the gamepad on a timer after a resize, which can land after the gamepad was shown.
          setTimeout(() => {
            const touch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
            const frontend = player.frontend;
            if (touch && frontend.toggleVirtualGamepad && player.getSettingValue("virtual-gamepad") !== "disabled") {
              frontend.toggleVirtualGamepad(true);
            }
          }, 400);
          setInterval(() => {
            report();
            // A gamepad press ends a binding in the frame, with no command from the app.
            if (menuSession) reportMenu();
          }, 500);
          report(true);
        };
      })();`;

export type { EmulatorPlayerCommand, EmulatorPlayerState };
export { HIDE_PLAYER_BUTTONS, PLAYER_CONTROLS_STYLE, SHOW_TOUCH_GAMEPAD, createPlayerControlsScript };
