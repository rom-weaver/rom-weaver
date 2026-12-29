import { afterEach, expect, test, vi } from "vitest";
import { toRomWeaverError } from "../../src/lib/errors.ts";
import { runWithRomWeaverOutputScope } from "../../src/lib/runtime/run-output-paths.ts";
import wasmUrl from "../../src/wasm/rom-weaver-app.wasm?url";
import { removeManagedOpfsPath } from "../../src/workers/protocol/opfs-path.ts";
import { resetRomWeaverRunner, waitForRomWeaverShutdown } from "../../src/workers/rom-weaver/runner-control.ts";
import { runRomWeaverJson } from "../../src/workers/rom-weaver/rom-weaver-runner.ts";
import { assertRunJsonSucceeded, toTypedRunInput } from "../wasm/test-helpers.mjs";
import { CHD_INPUT, loadFixtureFile } from "./patcher-test-shared.js";
import { trapFunction } from "./wasm-trap.js";

const ownedScopes = new Set();

afterEach(async () => {
  vi.restoreAllMocks();
  await resetRomWeaverRunner({ terminate: true });
  await waitForRomWeaverShutdown();
  for (const scope of ownedScopes) await removeManagedOpfsPath(scope, undefined, { ignoreErrors: false });
  ownedScopes.clear();
});

/** Gives each new runner an engine whose threads trap as they start. A panic in the browser build traps too. */
const useCrashingEngine = async () => {
  const bytes = new Uint8Array(await (await fetch(wasmUrl)).arrayBuffer());
  const module = await WebAssembly.compile(trapFunction(bytes, "wasi_thread_start"));
  const postMessage = Reflect.get(Worker.prototype, "postMessage");
  return vi.spyOn(Worker.prototype, "postMessage").mockImplementation(function post(message, ...rest) {
    const isInit = message?.type === "init" && message.options?.wasmUrl;
    return postMessage.call(this, isInit ? { ...message, options: { ...message.options, module } } : message, ...rest);
  });
};

/** A CHD whose first hunk claims more sector data than it holds. */
const damageFirstHunk = (source) => {
  const bytes = new Uint8Array(source.slice(0));
  const view = new DataView(bytes.buffer);
  const map = Number(view.getBigUint64(40));
  const hunk = view.getUint16(map + 4) * 2 ** 32 + view.getUint32(map + 6);
  view.setUint16(hunk + 1, 0xffff);
  return bytes;
};

const extract = (bytes, handlers) => {
  const path = `/work/engine-crash-${crypto.randomUUID()}.chd`;
  return runWithRomWeaverOutputScope(path, "extracted", [], async (outputPath) => {
    ownedScopes.add(outputPath.slice(0, outputPath.lastIndexOf("/")));
    return runRomWeaverJson(toTypedRunInput(["extract", "--input", path, "--out-dir", outputPath, "--threads", "4"]), {
      ...handlers,
      interactiveSelectionEnabled: false,
      virtualFiles: [{ path, source: new Blob([bytes]) }],
    });
  });
};

// The crash report travels with a run's progress lines, but a run that listens to none MUST get it too.
test.each(["with", "without"])(
  "a crashed engine thread fails a run %s progress handlers instead of hanging, and the next run works",
  async (how) => {
    const source = await (await loadFixtureFile(CHD_INPUT)).arrayBuffer();
    const lines = [];
    const handlers = how === "with" ? { onTraceNonJsonLine: (line) => lines.push(line) } : {};

    let hangTimer;
    const hang = new Promise((resolve) => {
      hangTimer = globalThis.setTimeout(resolve, 30_000, "hung");
    });
    await resetRomWeaverRunner({ terminate: true });
    const crashingEngine = await useCrashingEngine();
    const outcome = await Promise.race([
      extract(new Uint8Array(source), handlers).then(
        () => "finished",
        (error) => error,
      ),
      hang,
    ]);
    globalThis.clearTimeout(hangTimer);
    crashingEngine.mockRestore();
    expect(outcome, lines.slice(-25).join("\n")).toBeInstanceOf(Error);
    expect(outcome.message).toMatch(/^rom-weaver engine crashed/);
    expect(toRomWeaverError(outcome).code).toBe("WORKER_FAILED");

    assertRunJsonSucceeded(await extract(new Uint8Array(source)));
  },
  60_000,
);

test("a damaged CHD fails with its own message, and the next run works", async () => {
  const source = await (await loadFixtureFile(CHD_INPUT)).arrayBuffer();
  const failed = await extract(damageFirstHunk(source));
  expect(failed.ok).toBe(false);
  const messages = failed.events.map((event) => event.label);
  expect(messages.at(-1)).toMatch(/failed to read hunk \d+ of .*decompression error/);
  assertRunJsonSucceeded(await extract(new Uint8Array(source)));
}, 60_000);
