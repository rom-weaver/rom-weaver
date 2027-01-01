import { captureConsoleTail, openWorkflow } from "./production-workflow-journeys.mjs";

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

/** When the newest auto save was made, and the frames it holds. A closing page leaves its own beside the game's record. */
const newestAutoSave = (page) =>
  page.evaluate(
    (mark) =>
      new Promise((resolve, reject) => {
        const opening = indexedDB.open("rom-weaver-emulator-saves");
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const database = opening.result;
          const transaction = database.transaction(["games", "state-slots"]);
          const states = transaction.objectStore("state-slots");
          const requests = [transaction.objectStore("games").getAll(), states.getAll(), states.getAllKeys()];
          transaction.onabort = () => reject(transaction.error);
          transaction.oncomplete = () => {
            database.close();
            const [games, values, keys] = requests.map(({ result }) => result);
            const places = [...games, ...values].flatMap(({ stop }) => stop ?? []);
            const newest = places.sort((one, other) => other.savedAt - one.savedAt)[0];
            const state = newest && values[keys.indexOf(newest.key)]?.data;
            if (!state) return resolve({ frames: -1, savedAt: 0 });
            const wanted = [...mark].map((character) => character.charCodeAt(0));
            const start = state.findIndex((_, index) => wanted.every((byte, offset) => state[index + offset] === byte));
            const at = start + wanted.length;
            return resolve({
              bytes: [...state].join(","),
              frames: state[at] + state[at + 1] * 256,
              savedAt: newest.savedAt,
            });
          };
        };
      }),
    RAM_MARK,
  );

/** Closes the tab of a running game, then opens the game again in a new one. */
export const runLeftGameJourney = async (createContext, baseUrl) => {
  const context = await createContext({ ignoreHTTPSErrors: true });
  const game = { buffer: makeFrameCounterRom(), mimeType: "application/octet-stream", name: "Frame counter.nes" };
  const openGame = async () => {
    const page = await context.newPage();
    captureConsoleTail(page);
    page.setDefaultTimeout(60_000);
    page.on("dialog", (dialog) => dialog.accept());
    const picker = await openWorkflow(page, baseUrl, "rom-emulator", "emulator-test-file-input");
    await picker.setInputFiles(game);
    return page;
  };
  try {
    // A static file, so nothing on this page reads the auto saves. It opens first, because a new tab can hide the game.
    const watcher = await context.newPage();
    await watcher.goto(new URL("manifest.json", baseUrl).href);
    const first = await openGame();
    // Twenty seconds: more than a game must run to have an auto save, and more than it takes to start over below.
    await waitUntil(
      () => countedFrames(first),
      (count) => count >= 1200,
      "frames counted before the close",
      120_000,
    );
    await first.evaluate(() => {
      for (const kind of ["pagehide", "visibilitychange", "beforeunload"]) {
        addEventListener(kind, () => localStorage.setItem(`probe-${kind}`, String(Date.now())), true);
      }
    });
    const closedAt = Date.now();
    const closed = first.waitForEvent("close");
    await first.close({ runBeforeUnload: true });
    await closed;
    // The running page also makes auto saves, but those are older.
    const kept = await waitUntil(
      () => newestAutoSave(watcher),
      ({ savedAt }) => savedAt >= closedAt,
      `the auto save of a tab closed at ${closedAt}`,
      10_000,
    ).catch(async (error) => {
      const probes = await watcher.evaluate(() => JSON.stringify(localStorage));
      process.stdout.write(`DIAGNOSTIC ${error.message} ${probes}\n`);
      return newestAutoSave(watcher);
    });
    await watcher.close();
    process.stdout.write(
      `DIAGNOSTIC kept ${kept.frames} ${Buffer.from(kept.bytes.split(",").map(Number)).toString("base64")}\n`,
    );

    const second = await openGame();
    const lines = [];
    second.on("console", (message) => lines.push(message.text().slice(0, 300)));
    await second.getByRole("heading", { exact: true, name: "Auto save" }).waitFor({ state: "visible" });
    await second.locator(".emulator-stopped .btn.primary").click();
    await second
      .getByText("Back where you stopped")
      .first()
      .waitFor({ state: "attached" })
      .catch(async (error) => {
        const iframe = await second.locator("iframe[title^='EmulatorJS test for']").elementHandle();
        const frame = await iframe.contentFrame();
        const report = await frame.evaluate(async (text) => {
          const manager = window.EJS_emulator.gameManager;
          const read = () => [...new Uint8Array(manager.getState())].join(",");
          const own = new Uint8Array(manager.getState());
          const kept = new Uint8Array(text.split(",").map(Number));
          const wait = () => new Promise((resolve) => setTimeout(resolve, 3000));
          await wait();
          const before = read();
          manager.loadState(own);
          await wait();
          const afterOwn = read();
          manager.loadState(kept);
          await wait();
          return { afterKept: read(), afterOwn, before, own: [...own].join(",") };
        }, kept.bytes);
        for (const [name, bytes] of Object.entries(report)) {
          process.stdout.write(`DIAGNOSTIC ${name} ${Buffer.from(bytes.split(",").map(Number)).toString("base64")}\n`);
        }
        process.stdout.write(`DIAGNOSTIC page ${(await second.locator("body").innerText()).slice(0, 1500)}\n`);
        throw error;
      })
      .finally(() => {
        for (const line of lines.filter((text) => /DIAGNOSTIC|rror|\[emulator/.test(text))) {
          process.stdout.write(`DIAGNOSTIC console ${line}\n`);
        }
      });
    const after = await countedFrames(second);
    if (after < kept.frames) throw new Error(`the game went back to frame ${after}, but it was left at ${kept.frames}`);
    process.stdout.write(`PASS a closed tab keeps the place of its game (frame ${kept.frames}, then ${after})\n`);
  } finally {
    await context.close();
  }
};
