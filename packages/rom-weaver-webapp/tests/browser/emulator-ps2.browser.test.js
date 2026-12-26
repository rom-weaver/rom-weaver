import { cleanup, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { runEmulatorBootCheck } from "../../src/public/react/components/emulator-boot-check.ts";
import { emulatorBiosUrl, PS2_CORE } from "../../src/public/react/components/emulatorjs.ts";
import { disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import teapotUrl from "../fixtures/ps2/teapot.chd?url";
import { selectFileInputs } from "./patcher-test-shared.js";

const BOOT_TIMEOUT_MS = 90_000;

afterEach(() => {
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
});

test(
  "the PS2 core boots a CHD to a picture and reads the disc in pieces",
  async () => {
    const response = await fetch(teapotUrl);
    expect(response.ok).toBe(true);
    const rom = await response.blob();
    const readWhole = vi.spyOn(rom, "arrayBuffer");
    const host = document.createElement("div");
    document.body.append(host);
    try {
      const outcome = await runEmulatorBootCheck({
        biosUrl: emulatorBiosUrl(PS2_CORE, false),
        checksum: "a".repeat(40),
        core: PS2_CORE,
        dataUrl: "/emulatorjs/data/",
        fileName: "teapot.chd",
        host,
        rom,
        signal: new AbortController().signal,
        timeoutMs: BOOT_TIMEOUT_MS,
      });
      expect(outcome).toMatchObject({ status: "boots" });
      expect(readWhole).not.toHaveBeenCalled();
    } finally {
      host.remove();
    }
  },
  BOOT_TIMEOUT_MS + 10_000,
);

test(
  "the player repeats the PS2 core's speed line on the page's console and shows the FPS setting's counter",
  async () => {
    // The app log records this page's console, not the player frame's.
    const perfLines = [];
    const nativeInfo = console.info;
    console.info = (...args) => {
      if (typeof args[0] === "string" && args[0].startsWith("[tabstationtoo-perf]")) perfLines.push(args[0]);
      nativeInfo.apply(console, args);
    };
    // PS2 discs load on Test only while alpha tools are on.
    const { dataset } = document.documentElement;
    const alphaToolsBefore = dataset.alphaToolsEnabled;
    dataset.alphaToolsEnabled = "true";
    onTestFinished(() => {
      console.info = nativeInfo;
      if (alphaToolsBefore === undefined) delete dataset.alphaToolsEnabled;
      else dataset.alphaToolsEnabled = alphaToolsBefore;
    });
    render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
    const rom = await (await fetch(teapotUrl)).blob();
    selectFileInputs(document.getElementById("emulator-test-file-input"), [new File([rom], "teapot.chd")]);
    await expect.poll(() => perfLines.length, { timeout: BOOT_TIMEOUT_MS }).toBeGreaterThan(0);
    expect(perfLines[0]).toMatch(
      /^\[tabstationtoo-perf\] speed \d+% \(\d+\.\d of \d+\.\d fps\), busy ms\/frame EE \d+\.\d .*, renderer (hardware|software)/,
    );
    const { contentDocument, contentWindow } = document.querySelector(".emulator-player-frame iframe");
    const game = contentDocument.getElementById("game");
    contentWindow.EJS_emulator.menuOptionChanged("fps", "show");
    await expect.poll(() => game.textContent, { timeout: 10_000 }).toMatch(/FPS: \d+\.\d/);
    contentWindow.EJS_emulator.menuOptionChanged("fps", "hide");
    expect(game.textContent).not.toMatch(/FPS: \d/);
  },
  BOOT_TIMEOUT_MS + 10_000,
);
