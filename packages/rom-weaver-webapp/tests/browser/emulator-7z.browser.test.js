import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import emulatorJsLock from "../../vendor/emulatorjs.lock.json";
import { runEmulatorBootCheck } from "../../src/public/react/components/emulator-boot-check.ts";
import { EMULATOR_7Z_WORKER_SOURCE } from "../../src/wasm/generated/emulator-7z-worker.ts";

// The vendored EmulatorJS files MUST be present.

const DATA_PATH = "/emulatorjs/data/";
// The PS2 core fetches its system files itself. They are an Emscripten data package, not an archive.
const PS2_SYSTEM_FILES = "cores/tabstationtoo-system.data";
const cores = Object.keys(emulatorJsLock.files).filter(
  (path) => /^cores\/.*\.data$/.test(path) && path !== PS2_SYSTEM_FILES,
);

const unpack = async (source, archive) => {
  const url = URL.createObjectURL(new Blob([source], { type: "application/javascript" }));
  const worker = new Worker(url);
  try {
    return await new Promise((resolve, reject) => {
      const files = {};
      worker.onerror = (event) => reject(new Error(event.message));
      worker.onmessage = ({ data }) => {
        if (data?.t === 0) reject(new Error(data.error));
        else if (data?.t === 1) resolve(files);
        else if (data?.t === 2) files[data.file] = data.data;
      };
      worker.postMessage(archive);
    });
  } finally {
    worker.terminate();
    URL.revokeObjectURL(url);
  }
};

const digests = async (files) =>
  Object.fromEntries(
    await Promise.all(
      Object.entries(files).map(async ([name, data]) => [
        name,
        [...new Uint8Array(await crypto.subtle.digest("SHA-256", data))].join(),
      ]),
    ),
  );

const fetchOk = async (path) => {
  const response = await fetch(DATA_PATH + path);
  if (!response.ok) throw new Error(`Could not fetch ${path}: HTTP ${response.status}`);
  return response;
};

test.each(cores)("unpacks %s to the same bytes as EmulatorJS", { timeout: 60_000 }, async (core) => {
  const archive = new Uint8Array(await (await fetchOk(core)).arrayBuffer());
  const stockSource = await (await fetchOk("compression/extract7z.js")).text();
  const fast = await digests(await unpack(EMULATOR_7Z_WORKER_SOURCE, archive));
  expect(Object.keys(fast).some((name) => name.endsWith(".wasm"))).toBe(true);
  expect(fast).toEqual(await digests(await unpack(stockSource, archive)));
});

// EmulatorJS keeps unpacked cores here, so a later boot would skip both extractors.
const clearEmulatorCache = () =>
  new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase("EmulatorJS-Cache");
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("EmulatorJS-Cache is still open"));
  });

/** Boot the NES sample and report whether the player downloaded the stock extractor. */
const bootSample = async (editDocument = (html) => html) => {
  await clearEmulatorCache();
  const rom = await (await fetch("/hello-world.nes")).blob();
  // The core waits for audio, which a browser starts only after a user gesture.
  const start = document.createElement("button");
  start.textContent = "Check boot";
  document.body.append(start);
  await userEvent.click(start);
  start.remove();
  let usedStock = false;
  let timer;
  try {
    const outcome = await runEmulatorBootCheck({
      checksum: "a".repeat(40),
      core: "nes",
      dataUrl: DATA_PATH,
      fileName: "hello-world.nes",
      host: {
        append: (frame) => {
          frame.srcdoc = editDocument(frame.srcdoc);
          document.body.append(frame);
          timer = setInterval(() => {
            const entries = frame.contentWindow?.performance.getEntriesByType("resource") ?? [];
            usedStock ||= entries.some(({ name }) => name.includes("compression/extract7z.js"));
          }, 20);
        },
      },
      rom,
      timeoutMs: 60_000,
    });
    return { status: outcome.status, usedStock };
  } finally {
    clearInterval(timer);
  }
};

test("boots a game without the stock extractor", { timeout: 90_000 }, async () => {
  expect(await bootSample()).toEqual({ status: "boots", usedStock: false });
});

test("boots a game with the stock extractor when the worker fails", { timeout: 90_000 }, async () => {
  const breakWorker = (html) => {
    const broken = html.replace("new Blob([source]", "new Blob(['throw new Error(1)']");
    expect(broken).not.toBe(html);
    return broken;
  };
  expect(await bootSample(breakWorker)).toEqual({ status: "boots", usedStock: true });
});
