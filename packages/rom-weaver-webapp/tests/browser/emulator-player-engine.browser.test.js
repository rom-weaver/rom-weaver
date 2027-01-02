import { afterEach, beforeEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import {
  createEmulatorDocument,
  createEmulatorGameIdentity,
} from "../../src/public/react/components/emulator-document.ts";
import { createEmulatorGameUrl, revokeEmulatorGameUrl } from "../../src/public/react/emulator-game-urls.ts";

let frame;
let gameUrl;
let emulator;

beforeEach(async () => {
  const rom = await (await fetch("/hello-world.nes")).blob();
  const identity = createEmulatorGameIdentity({ checksum: "b".repeat(40), core: "nes", fileName: "hello-world.nes" });
  gameUrl = createEmulatorGameUrl(rom);
  frame = document.createElement("iframe");
  frame.style.cssText = "width:640px;height:480px;border:0";
  frame.title = "Player engine test";
  const unlock = document.createElement("button");
  unlock.textContent = "Unlock audio";
  document.body.append(unlock);
  await userEvent.click(unlock);
  unlock.remove();
  frame.srcdoc = createEmulatorDocument("/emulatorjs/data/", gameUrl, identity.gameName, "nes", {
    gameId: identity.gameId,
    gameLabel: "hello-world.nes",
    saveId: identity.saveId,
  });
  document.body.append(frame);
  await expect.poll(() => frame.contentWindow?.__romWeaverGameStarted === true, { timeout: 60_000 }).toBe(true);
  emulator = frame.contentWindow.EJS_emulator;
  await expect.poll(() => emulator.gameManager.getFrameNum(), { timeout: 20_000 }).toBeGreaterThan(30);
});

afterEach(() => {
  frame.remove();
  revokeEmulatorGameUrl(gameUrl);
});

/** The picture's pixels, read in a frame because the canvas is blank between them. */
const readPicture = () =>
  new Promise((resolve) => {
    frame.contentWindow.requestAnimationFrame(() => {
      const { canvas } = emulator.frontend;
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      const context = copy.getContext("2d", { alpha: false, willReadFrequently: true });
      context.drawImage(canvas, 0, 0);
      resolve(context.getImageData(0, 0, copy.width, copy.height).data);
    });
  });

test("a shader changes the picture until it is turned off", { timeout: 90_000 }, async () => {
  const plain = await readPicture();
  const changedPart = async () => {
    const now = await readPicture();
    return now.filter((value, index) => Math.abs(value - plain[index]) > 16).length / plain.length;
  };
  expect(await changedPart()).toBeLessThan(0.001);
  emulator.frontend.changeSettingOption("shader", "crt-lottes");
  await expect.poll(changedPart, { timeout: 20_000 }).toBeGreaterThan(0.003);
  emulator.frontend.changeSettingOption("shader", "disabled");
  await expect.poll(changedPart, { timeout: 20_000 }).toBeLessThan(0.001);
});

test("the core's picture and a recording hold the game", { timeout: 90_000 }, async () => {
  const { format, screenshot } = await emulator.takeScreenshot();
  const picture = await createImageBitmap(new Blob([screenshot], { type: `image/${format}` }));
  expect([format, picture.width, picture.height]).toEqual(["png", 256, 224]);

  const downloads = [];
  const { HTMLAnchorElement } = frame.contentWindow;
  HTMLAnchorElement.prototype.click = function () {
    downloads.push({ name: this.download, url: this.href });
  };
  const recorder = emulator.screenRecord();
  await new Promise((resolve) => setTimeout(resolve, 1500));
  recorder.stop();
  await expect.poll(() => downloads.length).toBe(1);
  expect(downloads[0].name).toMatch(/^b{40}-\d{8}T\d{6}Z\.(mp4|webm)$/);
  const video = document.createElement("video");
  video.src = downloads[0].url;
  await expect.poll(() => video.videoWidth).toBeGreaterThan(300);
  expect(video.videoHeight).toBeGreaterThan(200);
});

test("keys go to the text that a game asks for, and then to the game again", { timeout: 90_000 }, async () => {
  const sent = [];
  const { simulateInput } = emulator.gameManager.functions;
  emulator.gameManager.functions.simulateInput = (...args) => {
    sent.push(args);
    return simulateInput(...args);
  };
  const answer = emulator.frontend.showInputPrompt({ hint: "Your name", maxLength: 4 });
  const input = frame.contentDocument.querySelector("input[aria-label='Your name']");
  expect(frame.contentDocument.activeElement).toBe(input);
  await userEvent.keyboard("xxzzaa{Enter}");
  expect(await answer).toBe("xxzz");
  // The release of Enter arrives after the question is gone.
  expect(sent.filter(([, , value]) => value)).toEqual([]);
  sent.length = 0;
  await userEvent.keyboard("x");
  expect(sent).toEqual([
    [0, 0, 1],
    [0, 0, 0],
  ]);
});
