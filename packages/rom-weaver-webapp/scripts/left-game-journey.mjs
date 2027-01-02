import { captureConsoleTail, openWorkflow, readConsoleTail } from "./production-workflow-journeys.mjs";

const RAM_MARK = "RWPLACE!";

/** An NES cartridge without a battery. It writes a mark to RAM at $0010, then counts frames behind it, from zero on each boot. */
const makeFrameCounterRom = () => {
  const header = [0x4e, 0x45, 0x53, 0x1a, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const program = [
    [0x78, 0xd8, 0xa2, 0xff, 0x9a, 0xe8], // SEI; CLD; LDX #$FF; TXS; INX
    [0x8e, 0x00, 0x20, 0x8e, 0x01, 0x20], // Turn off the frame interrupt and the picture.
    [0xbd, 0x2a, 0xc0, 0x95, 0x10, 0xe8, 0xe0, RAM_MARK.length, 0xd0, 0xf6], // Copy the mark to RAM.
    [0xa9, 0x00, 0x85, 0x18, 0x85, 0x19], // A count of zero.
    [0x2c, 0x02, 0x20, 0x10, 0xfb], // Wait for the next frame.
    [0xe6, 0x18, 0xd0, 0xf7, 0xe6, 0x19, 0x4c, 0x1c, 0xc0], // Count it; loop forever.
    [...Buffer.from(RAM_MARK)],
  ].flat();
  const rom = Buffer.alloc(header.length + 0x4000 + 0x2000);
  rom.set(header);
  rom.set(program, header.length);
  rom.set([0x1c, 0xc0, 0x00, 0xc0, 0x1c, 0xc0], header.length + 0x3ffa);
  return rom;
};

/** The frames the game counted, read from the RAM in the core's state. */
const countedFrames = async (page) => {
  const iframe = await page.locator("iframe[title^='EmulatorJS test for']").elementHandle();
  const frame = await iframe.contentFrame();
  return frame.evaluate((mark) => {
    if (!window.__romWeaverGameStarted) return -1;
    const state = new Uint8Array(window.EJS_emulator.gameManager.getState());
    const wanted = [...mark].map((character) => character.charCodeAt(0));
    const start = state.findIndex((_, index) => wanted.every((byte, offset) => state[index + offset] === byte));
    if (start < 0) return -1;
    return state[start + wanted.length] + state[start + wanted.length + 1] * 256;
  }, RAM_MARK);
};

const waitUntil = async (read, isDone, label, timeoutMs = 60_000) => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (isDone(value)) return value;
    if (Date.now() >= deadline) throw new Error(`${label}: still ${JSON.stringify(value)} after ${timeoutMs} ms`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
};

/** Closes the tab of a running game, then opens the game again in a new one and goes back to it. */
export const runLeftGameJourney = async (createContext, baseUrl) => {
  const context = await createContext({ ignoreHTTPSErrors: true });
  const game = { buffer: makeFrameCounterRom(), mimeType: "application/octet-stream", name: "Frame counter.nes" };
  let page;
  const openGame = async () => {
    page = await context.newPage();
    captureConsoleTail(page);
    page.setDefaultTimeout(60_000);
    page.on("dialog", (dialog) => dialog.accept());
    const picker = await openWorkflow(page, baseUrl, "rom-emulator", "emulator-test-file-input");
    await picker.setInputFiles(game);
    return page;
  };
  try {
    const first = await openGame();
    // The first auto save of a running game comes by frame 900, and the next one a minute later. So only the one made by
    // the close holds this many frames.
    const before = await waitUntil(
      () => countedFrames(first),
      (count) => count >= 1200,
      "frames counted before the close",
      120_000,
    );
    const closed = first.waitForEvent("close");
    await first.close({ runBeforeUnload: true });
    await closed;

    const second = await openGame();
    await second.getByRole("heading", { exact: true, name: "Auto save" }).waitFor({ state: "visible" });
    await second.locator(".emulator-stopped .btn.primary").click();
    await second.getByText("Back where you stopped").first().waitFor({ state: "attached" });
    const after = await countedFrames(second);
    if (after < before) throw new Error(`the game went back to frame ${after}, but it was left after ${before}`);
    process.stdout.write(`PASS a closed tab keeps the place of its game (frame ${before}, then ${after})\n`);
  } catch (cause) {
    const text = await page
      ?.locator("main")
      .innerText({ timeout: 5000 })
      .catch((error) => `(no text: ${error.message})`);
    throw new Error(`${cause.message}\nThe page shows:\n${text}\nConsole tail:\n${page ? readConsoleTail(page) : ""}`, {
      cause,
    });
  } finally {
    await context.close();
  }
};
