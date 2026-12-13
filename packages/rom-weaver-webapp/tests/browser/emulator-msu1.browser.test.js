import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, test } from "vitest";
import { browserRuntime } from "../../src/platform/browser/workflow-runtime.ts";
import { disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { createEmulatorDocument } from "../../src/public/react/components/emulator-document.ts";
import { createEmulatorGameUrl, revokeEmulatorGameUrl } from "../../src/public/react/emulator-game-urls.ts";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { buildMsu1TestRom, buildMsu1TestTrack, msu1TestData } from "./emulator-msu1-fixture.js";
import { selectFileInputs } from "./patcher-test-shared.js";

afterEach(() => {
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
});

const currentPlayer = () => document.querySelector("#emulator-test-player iframe")?.contentWindow;

const backdrop = async () => {
  const player = currentPlayer();
  if (!player?.__romWeaverGameStarted) return undefined;
  const png = await player.EJS_emulator.gameManager.screenshot();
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
  return undefined;
};

test("runtime proof uses sidecars", async () => {
  const player = document.createElement("iframe");
  player.id = "emulator-test-player";
  const host = document.createElement("div");
  host.id = "emulator-test-player";
  player.removeAttribute("id");
  const stem = "a".repeat(40);
  const game = createEmulatorGameUrl(new Blob([buildMsu1TestRom()]));
  const data = createEmulatorGameUrl(new Blob([msu1TestData]));
  const track = createEmulatorGameUrl(new Blob([buildMsu1TestTrack()]));
  player.srcdoc = createEmulatorDocument("/emulatorjs/data/", game, stem, "snes", {
    headless: true,
    msu1Files: { [`/${stem}.msu`]: data, [`/${stem}-1.pcm`]: track },
  });
  host.append(player);
  document.body.append(host);
  try {
    await expect
      .poll(() => currentPlayer()?.__romWeaverGameStarted || currentPlayer()?.EJS_emulator?.started)
      .toBe(true);
    const emulator = player.contentWindow.EJS_emulator;
    expect(emulator.fileName).toBe(stem);
    expect([...emulator.gameManager.FS.readFile(`/${stem}.msu`)]).toEqual([...msu1TestData]);
    player.contentWindow.__romWeaverGameStarted = true;
    await expect.poll(backdrop).toBe("green");
  } finally {
    host.remove();
    [game, data, track].forEach(revokeEmulatorGameUrl);
  }
});

test("Test ROM plays loose and archived MSU-1 files in Snes9x and drops them on removal", async () => {
  render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
  const rom = new File([buildMsu1TestRom()], "# Game v1.2.sfc");
  const data = new File([msu1TestData], "Soundtrack é.msu");
  const track = new File([buildMsu1TestTrack()], "Soundtrack é-01.pcm");
  selectFileInputs(document.getElementById("emulator-test-file-input"), [rom, data, track]);

  await expect.poll(() => currentPlayer()?.__romWeaverGameStarted).toBe(true);
  expect(screen.queryByRole("alert")?.textContent).toBeUndefined();
  const firstPlayer = currentPlayer();
  const stem = firstPlayer.EJS_gameName;
  expect(Object.keys(firstPlayer.EJS_externalFiles)).toEqual([`/${stem}.msu`, `/${stem}-1.pcm`]);
  expect([...firstPlayer.EJS_emulator.gameManager.FS.readFile(`/${stem}.msu`)]).toEqual([...msu1TestData]);
  // The ROM reaches green only after reading the expected MSU data byte and starting PCM track 1.
  await expect.poll(backdrop).toBe("green");

  fireEvent.click(screen.getByRole("button", { name: "Remove MSU-1 pack" }));
  await expect.poll(backdrop).toBe("red");
  expect(currentPlayer().EJS_gameName).toBe(stem);
  expect(currentPlayer().EJS_externalFiles).toBeUndefined();

  const archive = await browserRuntime.compression.create({
    entries: [data, track].map((file) => ({ file, fileName: file.name })),
    format: "zip",
    options: { outputName: "Soundtrack.zip", threads: 1 },
  });
  try {
    const pack = new File([await browserRuntime.publicOutput.getBlob(archive.output)], "Soundtrack.msu1");
    const picker = document.querySelector('#emulator-test-player input[type="file"]');
    selectFileInputs(picker, [pack]);
    await expect.poll(backdrop).toBe("green");
    expect(currentPlayer().EJS_gameName).toBe(stem);
  } finally {
    await archive.output.dispose();
  }
}, 120_000);
