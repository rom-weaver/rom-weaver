import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, test } from "vitest";
import { browserRuntime } from "../../src/platform/browser/workflow-runtime.ts";
import { disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { buildMsu1TestRom, buildMsu1TestTrack, msu1TestData } from "./emulator-msu1-fixture.js";
import { selectFileInputs } from "./patcher-test-shared.js";

afterEach(() => {
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
});

const currentPlayer = () => document.querySelector("#emulator-test-player iframe")?.contentWindow;

// A player that is replaced while it takes a screenshot never answers, so the poll MUST move on to the next player.
const SCREENSHOT_TIMEOUT_MS = 2000;

/** The color that the ROM shows, or how far the player got, which a failed test then reports. */
const backdrop = async () => {
  const player = currentPlayer();
  if (!player?.__romWeaverGameStarted) {
    const page = player ? player.document.body?.innerText : document.querySelector("#emulator-test-player")?.innerText;
    return `${player ? "not started" : "no player"}: ${page?.trim().slice(0, 400)}`;
  }
  const png = await Promise.race([
    player.EJS_emulator.gameManager.screenshot(),
    new Promise((resolve) => setTimeout(resolve, SCREENSHOT_TIMEOUT_MS)),
  ]);
  if (!png) return "no screenshot";
  const bitmap = await createImageBitmap(new Blob([png], { type: "image/png" }));
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d");
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const [red, green] = context.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data;
  if (green > 200 && red < 20) return "green";
  if (red > 200 && green < 20) return "red";
  return `red ${red}, green ${green}`;
};

test("Test ROM plays loose and archived MSU-1 files in Snes9x and drops them on removal", async () => {
  render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
  const rom = new File([buildMsu1TestRom()], "# Game v1.2.sfc");
  const data = new File([msu1TestData], "Soundtrack é.msu");
  const track = new File([buildMsu1TestTrack()], "Soundtrack é-01.pcm");
  const mainInput = document.getElementById("emulator-test-file-input");
  expect(mainInput?.multiple).toBe(true);
  selectFileInputs(mainInput, [rom, data, track]);

  await expect.poll(() => currentPlayer()?.__romWeaverGameStarted).toBe(true);
  expect(screen.queryByRole("alert")?.textContent).toBeUndefined();
  const firstPlayer = currentPlayer();
  const stem = firstPlayer.EJS_gameName;
  expect(Object.keys(firstPlayer.EJS_externalFiles)).toEqual([`/${stem}.msu`, `/${stem}-1.pcm`]);
  expect([...firstPlayer.EJS_emulator.gameManager.FS.readFile(`/${stem}.msu`)]).toEqual([...msu1TestData]);
  // Green means the ROM read the MSU data byte and started track 1.
  await expect.poll(backdrop).toBe("green");

  fireEvent.click(screen.getByRole("button", { name: "Remove MSU-1 pack" }));
  await expect.poll(backdrop).toBe("red");
  expect(currentPlayer().EJS_gameName).toBe(stem);
  expect(currentPlayer().EJS_externalFiles).toBeUndefined();

  // Dropping a battery save together with MSU-1 sidecars still attaches the pack.
  const save = new File([new Uint8Array(2048)], "Game.srm");
  selectFileInputs(mainInput, [save, data, track]);
  await expect.poll(backdrop).toBe("green");
  expect(currentPlayer().EJS_gameName).toBe(stem);

  fireEvent.click(screen.getByRole("button", { name: "Remove MSU-1 pack" }));
  await expect.poll(backdrop).toBe("red");

  const archive = await browserRuntime.compression.create({
    // The last entry is what Finder adds to a ZIP.
    entries: [
      ...[data, track].map((file) => ({ file, fileName: file.name })),
      { file: data, fileName: `__MACOSX/._${data.name}` },
    ],
    format: "zip",
    options: { outputName: "Soundtrack.zip", threads: 1 },
  });
  try {
    const pack = new File([await browserRuntime.publicOutput.getBlob(archive.output)], "Soundtrack.msu1");
    const picker = document.querySelector('#emulator-test-player input[type="file"]');
    selectFileInputs(picker, [pack]);
    await expect.poll(backdrop).toBe("green");
    expect(currentPlayer().EJS_gameName).toBe(stem);

    // A pack that cannot be read leaves the running game as it is.
    const running = currentPlayer();
    selectFileInputs(picker, [new File(["not a ZIP"], "Broken.zip")]);
    await expect.poll(() => screen.queryByRole("alert")?.textContent, { timeout: 30_000 }).toBeTruthy();
    expect(currentPlayer()).toBe(running);
    await expect.poll(backdrop).toBe("green");
  } finally {
    await archive.output.dispose();
  }
}, 120_000);

test("Test ROM keeps its MSU-1 pack when a save is dropped before the pack is on", async () => {
  render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
  const mainInput = document.getElementById("emulator-test-file-input");
  selectFileInputs(mainInput, [new File([buildMsu1TestRom()], "Game.sfc")]);
  await expect.poll(backdrop).toBe("red");

  selectFileInputs(mainInput, [
    new File([msu1TestData], "Soundtrack.msu"),
    new File([buildMsu1TestTrack()], "Soundtrack-1.pcm"),
  ]);
  selectFileInputs(mainInput, [new File([new Uint8Array(2048)], "Game.srm")]);
  await expect.poll(backdrop).toBe("green");
}, 120_000);
