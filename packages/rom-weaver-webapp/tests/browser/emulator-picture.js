import { expect } from "vitest";
import { isBootFrame, summarizeFrameColors } from "../../src/public/react/components/emulator-boot-check.ts";

/** The made-up programs fill about half of the picture with a second colour, which a core's own messages do not. */
export const DRAWN_SHARE = 0.2;

const SCREENSHOT_TIMEOUT_MS = 10_000;

const readPicture = async (emulator) => {
  // EmulatorJS waits forever for a screenshot that the core never writes.
  const late = new Promise((_, reject) => {
    setTimeout(() => reject(new Error("the core gave no screenshot")), SCREENSHOT_TIMEOUT_MS);
  });
  const png = await Promise.race([emulator.gameManager.screenshot(), late]);
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(png)], { type: "image/png" }));
  const { height, width } = bitmap;
  const context = new OffscreenCanvas(width, height).getContext("2d");
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return summarizeFrameColors(context.getImageData(0, 0, width, height));
};

/**
 * Wait until the running game shows a picture by the app's own boot check rule. A core that only runs, and leaves
 * the screen one flat colour, fails. `share` is the least part of the picture that differs from its main colour.
 */
export const expectPicture = async (emulator, { share = 0, timeout = 30_000 } = {}) => {
  let summary;
  const showsPicture = async () => {
    summary = await readPicture(emulator);
    return isBootFrame(summary) && summary.minorityRatio >= share;
  };
  const deadline = Date.now() + timeout;
  let shown = await showsPicture();
  while (!shown && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    shown = await showsPicture();
  }
  expect(shown, `no picture: ${JSON.stringify(summary)}`).toBe(true);
};
