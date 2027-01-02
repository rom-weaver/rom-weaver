import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import {
  createEmulatorDocument,
  createEmulatorGameIdentity,
} from "../../src/public/react/components/emulator-document.ts";
import { createEmulatorGameUrl, revokeEmulatorGameUrl } from "../../src/public/react/emulator-game-urls.ts";

const DATA_PATH = "/emulatorjs/data/";
const CHECKSUM = "a".repeat(40);
const SAVE_ID = CHECKSUM;
const GAME_FILE = "hello-world.nes";

const USER_SETTINGS = {
  aspectRatio: "16:9",
  backgroundColor: "#ece9e1",
  backgroundInk: "#1a1d22",
  color: "#747bfa",
  colorInk: "#0b1030",
  controlScheme: "nes",
  defaultControls: { 0: { 0: { gamepad: "BUTTON_X", keyCode: 81 } } },
  defaultOptions: {
    "ff-ratio": "2.0",
    fceumm_ramstate: "fill $00",
    fps: "show",
    shader: "crt-geom.glslp",
    vsync: "enabled",
  },
  language: "de",
  muted: false,
  volume: 0.3,
};

const createFrame = async () => {
  const rom = await (await fetch("/hello-world.nes")).blob();
  const identity = createEmulatorGameIdentity({ checksum: CHECKSUM, core: "nes", fileName: GAME_FILE });
  const gameUrl = createEmulatorGameUrl(rom);
  const frame = document.createElement("iframe");
  frame.style.cssText = "width:640px;height:480px;border:0";
  frame.title = "Emulator settings test";
  const unlock = document.createElement("button");
  unlock.textContent = "Unlock audio";
  document.body.append(unlock);
  await userEvent.click(unlock);
  unlock.remove();
  return { frame, gameUrl, identity };
};

const findCoreOptionsFile = (FS) => {
  const queue = ["/home/web_user"];
  while (queue.length) {
    const directory = queue.shift();
    let entries = [];
    try {
      entries = FS.readdir(directory);
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry === "." || entry === "..") continue;
      const path = `${directory}/${entry}`;
      try {
        const stat = FS.stat(path);
        const directoryEntry =
          typeof FS.isDir === "function" ? FS.isDir(stat.mode) : (stat.mode & 0o170000) === 0o040000;
        if (directoryEntry) queue.push(path);
        else if (entry.includes("core-options") || entry.endsWith(".opt")) return path;
      } catch {
        // A directory can disappear while walking the filesystem.
      }
    }
  }
  return null;
};

test("interactive EmulatorJS receives user settings and reports changes", { timeout: 90_000 }, async () => {
  const { frame, gameUrl, identity } = await createFrame();
  const messages = [];
  const receive = (event) => {
    if (event.source === frame.contentWindow && event.data?.source === "rom-weaver-emulator") {
      messages.push(event.data);
    }
  };
  window.addEventListener("message", receive);
  try {
    frame.srcdoc = createEmulatorDocument(DATA_PATH, gameUrl, identity.gameName, "nes", {
      ...USER_SETTINGS,
      gameId: identity.gameId,
      gameLabel: GAME_FILE,
      saveId: identity.saveId,
    });
    document.body.append(frame);
    await expect.poll(() => frame.contentWindow?.__romWeaverGameStarted === true, { timeout: 60_000 }).toBe(true);
    const player = frame.contentWindow;
    const emulator = player.EJS_emulator;
    expect(player.EJS_disableLocalStorage).toBe(true);
    expect(player.EJS_language).toBe("de");
    expect(player.EJS_color).toBe(USER_SETTINGS.color);
    expect(player.EJS_backgroundColor).toBe(USER_SETTINGS.backgroundColor);
    expect(player.EJS_controlScheme).toBe("nes");
    expect(player.EJS_retroarchOpts).toEqual({ aspect_ratio_index: 1 });
    expect(player.EJS_volume).toBe(USER_SETTINGS.volume);
    expect(emulator.config.language).toBe("de");
    expect(emulator.config.backgroundColor).toBe(USER_SETTINGS.backgroundColor);
    expect(emulator.controls[0]?.[0]).toMatchObject({ value: 81, value2: "BUTTON_X" });
    expect(emulator.defaultControllers[0]?.[0]).toMatchObject({ value: 81, value2: "BUTTON_X" });
    expect(Object.keys(localStorage).filter((key) => key.startsWith("ejs-"))).toEqual([]);

    const FS = emulator.gameManager.FS;
    expect(emulator.gameManager.getRetroArchCfg()).toContain("aspect_ratio_index = 1\n");
    const retroarchCfg = FS.readFile("/home/web_user/.config/retroarch/retroarch.cfg", { encoding: "utf8" });
    expect(String(retroarchCfg)).toMatch(/^aspect_ratio_index = "?1"?$/m);
    const coreOptionsPath = findCoreOptionsFile(FS);
    expect(coreOptionsPath).toBeTruthy();
    const coreOptions = String(FS.readFile(coreOptionsPath, { encoding: "utf8" }));
    expect(coreOptions).toBe('fceumm_ramstate = "fill $00"\n');
    expect(emulator.getCoreSettings()).toBe('fceumm_ramstate = "fill $00"\n');

    const before = messages.length;
    const frontend = emulator.frontend;
    frontend.changeSettingOption("fps", "hide");
    frontend.changeSettingOption("fps", "hide");
    await expect
      .poll(() => messages.slice(before).filter((message) => message.kind === "settings-changed").length, {
        timeout: 10_000,
      })
      .toBe(1);
    expect(messages.at(-1)).toMatchObject({
      change: { kind: "option", name: "fps", value: "hide" },
      gameId: SAVE_ID,
      kind: "settings-changed",
      source: "rom-weaver-emulator",
    });
  } finally {
    window.removeEventListener("message", receive);
    frame.remove();
    revokeEmulatorGameUrl(gameUrl);
  }
});

test("headless boot checks ignore all user settings", { timeout: 60_000 }, async () => {
  const { frame, gameUrl, identity } = await createFrame();
  try {
    frame.srcdoc = createEmulatorDocument(DATA_PATH, gameUrl, identity.gameName, "nes", {
      ...USER_SETTINGS,
      gameId: identity.gameId,
      gameLabel: GAME_FILE,
      headless: true,
      saveId: identity.saveId,
    });
    document.body.append(frame);
    await expect.poll(() => frame.contentWindow?.EJS_emulator, { timeout: 45_000 }).toBeTruthy();
    const player = frame.contentWindow;
    expect(player.EJS_disableLocalStorage).toBe(true);
    expect(player.EJS_noAutoFocus).toBe(true);
    expect(player.EJS_startOnLoaded).toBe(true);
    expect(player.EJS_volume).toBe(0);
    expect(player.EJS_defaultOptions).toEqual({ ejs_threads: "enabled", webgl2Enabled: "enabled" });
    expect(player.EJS_defaultControls).toBeUndefined();
    expect(player.EJS_controlScheme).toBeUndefined();
    expect(player.EJS_language).toBeUndefined();
    expect(player.EJS_color).toBeUndefined();
    expect(player.EJS_backgroundColor).toBeUndefined();
    expect(player.EJS_retroarchOpts).toBeUndefined();
    expect(player.__romWeaverInheritedControls).toBeUndefined();
    expect(player.__romWeaverMuted).toBeUndefined();
    expect(player.EJS_emulator.__romWeaverSettingsHooked).toBeUndefined();
  } finally {
    frame.remove();
    revokeEmulatorGameUrl(gameUrl);
  }
});
