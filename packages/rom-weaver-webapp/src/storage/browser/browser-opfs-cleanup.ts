import { cleanupBrowserOpfsRunScratch } from "../../wasm/browser-opfs-run-cleanup.ts";
import { RomWeaverError } from "../../lib/errors.ts";
import { createLogger } from "../../lib/logging.ts";
import { requestBrowserOpfsStorage, type BrowserOpfsEntry } from "../../workers/protocol/browser-opfs-worker-client.ts";

// These are application scratch buckets. Host-ingested files live under rom-weaver-imports and are
// deliberately preserved across reload/reset because they are user-owned input, not transient state.
const TRANSIENT_OPFS_PATHS = [
  "/work/weave-parse",
  "/work/bundle-parse",
  "/work/input",
  "/work/operations",
  "/work/output",
  "/work/patches",
  // Files downloaded for a link. Closing the tab skips the page's own removal of them.
  "/work/remote-fetch",
  "/work/rom-weaver-out",
  "/work/temp",
] as const;
const EMULATOR_RETENTION_OPFS_PATH = "/work/runtime-output/emulator";
const logger = createLogger("browser-opfs-cleanup");
// A reload while work runs leaves the previous page's workers holding sync access handles for a moment, so
// removeEntry fails with NoModificationAllowedError. The proxy worker already retries; what is still locked
// then belongs to a dying page and the next boot sweeps it. Match the DOMException name (every engine);
// the text pattern is a fallback for stacks that carry only the Chromium-style "Name: message" prefix.
const BUSY_REMOVE_PATTERN = /NoModificationAllowedError|modifications are not allowed/i;
// Marks a failed boot sweep, which only leaves stale scratch behind, apart from a failure to take the lifetime lease.
class BootSweepFailure extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = "BootSweepFailure";
  }
}
let bootSweepFailureLogged = false;
let bootCleanupPromise: Promise<void> | null = null;
let bootCleanupSettled = false;
// A sweep takes a second or two. A tab that holds it this long is suspended or stuck.
const OTHER_TAB_SWEEP_LIMIT_MS = 20_000;
const OTHER_TAB_SWEEP_CHECK_MS = 1_000;
let reportOtherTabStall: (error: Error) => void = () => undefined;
// Rejects once another tab has held up this page's boot for the limit above.
const otherTabStall = new Promise<never>((_resolve, reject) => {
  reportOtherTabStall = reject;
});
otherTabStall.catch(() => undefined);
// In-flight user-requested reset sweeps; commands wait for them like they wait for the boot sweep.
const pendingResetSweeps = new Set<Promise<void>>();
const ownedTransientOpfsPaths = new Set<string>();
const ownedRunScratchIds = new Set<string>();

const registerBrowserOpfsRunScratch = (runId: string): (() => void) => {
  ownedRunScratchIds.add(runId);
  return () => {
    ownedRunScratchIds.delete(runId);
  };
};

// Callers MUST register only their own unique scratch directory, before writing into it.
const registerBrowserTransientOpfsPath = (filePath: string): (() => void) => {
  ownedTransientOpfsPaths.add(filePath);
  return () => {
    ownedTransientOpfsPaths.delete(filePath);
  };
};

const removeTransientOpfs = async (paths: readonly string[], options: { skipBusy?: boolean } = {}): Promise<void> => {
  // Every removal MUST settle before this reports a failure, so work that proceeds after a failed sweep cannot
  // race a removal that is still deleting the same directory.
  const results = await Promise.allSettled(
    paths.map(async (filePath) => {
      const response = await requestBrowserOpfsStorage({ action: "remove", filePath });
      if (response.success) {
        ownedTransientOpfsPaths.delete(filePath);
        return;
      }
      const message = response.error?.message || `Unable to remove OPFS path: ${filePath}`;
      const busy = response.error?.name === "NoModificationAllowedError" || BUSY_REMOVE_PATTERN.test(message);
      if (options.skipBusy && busy) {
        logger.debug("Skipped locked OPFS path during cleanup", { filePath });
        return;
      }
      throw new Error(message);
    }),
  );
  const failure = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
  if (failure) throw failure.reason;
};

const resetBrowserTransientOpfs = (options: { skipBusy?: boolean } = {}): Promise<void> => {
  const paths = [...ownedTransientOpfsPaths];
  const runIds = new Set(ownedRunScratchIds);
  const sweep = (async () => {
    const results = await Promise.allSettled([
      removeTransientOpfs(paths, options),
      cleanupBrowserOpfsRunScratch({ runIds, workGuestPath: "/work" }).then(() => {
        for (const runId of runIds) ownedRunScratchIds.delete(runId);
      }),
    ]);
    const failure = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
    if (failure) throw failure.reason;
  })();
  pendingResetSweeps.add(sweep);
  const settled = () => {
    pendingResetSweeps.delete(sweep);
  };
  sweep.then(settled, settled);
  return sweep;
};

// libarchive spools some writers (7z) into `libarchive_XXXXXX` files at the OPFS root. A run that dies
// before removing its temp file (tab closed or worker killed mid-compress) leaves it behind. Only the
// boot sweep, which holds the exclusive lock while no other page is alive, may remove them.
const LIBARCHIVE_TEMP_PREFIX = "libarchive_";
// Per-run TMPDIR directories made for compress runs (see rom-weaver-runner); the same boot-time rule applies.
const RUN_SCRATCH_DIR_PREFIX = "rw-tmp-";

const sweepStaleLibarchiveTemps = async (): Promise<void> => {
  const response = await requestBrowserOpfsStorage({ action: "list-metadata" });
  if (!response.success) return;
  const stale = (response.entries || []).filter(
    (entry) =>
      entry.path.lastIndexOf("/") === 0 &&
      ((entry.kind === "file" && entry.path.startsWith(`/${LIBARCHIVE_TEMP_PREFIX}`)) ||
        (entry.kind === "directory" && entry.path.startsWith(`/${RUN_SCRATCH_DIR_PREFIX}`))),
  );
  await Promise.all(
    stale.map(async (entry) => {
      const removed = await requestBrowserOpfsStorage({ action: "remove", filePath: `/work${entry.path}` });
      if (!removed.success) logger.debug("Skipped stale compress temp", { path: entry.path });
    }),
  );
};

/**
 * Another tab holds the exclusive boot lock. The browser can suspend that tab in the middle of its sweep, which it
 * finishes once it wakes, so this page MUST NOT write scratch before then. It can only tell the visitor what it
 * waits for. The time is counted in short waits, so a device that slept does not use it up.
 */
const watchOtherTabSweep = async (): Promise<void> => {
  for (let waitedMs = 0; waitedMs < OTHER_TAB_SWEEP_LIMIT_MS; waitedMs += OTHER_TAB_SWEEP_CHECK_MS) {
    await new Promise((resolve) => setTimeout(resolve, OTHER_TAB_SWEEP_CHECK_MS));
    if (bootCleanupSettled) return;
  }
  logger.warn("Another tab holds the boot sweep; work waits for it", { waitedMs: OTHER_TAB_SWEEP_LIMIT_MS });
  reportOtherTabStall(
    new RomWeaverError(
      "STORAGE_UNAVAILABLE",
      "Another rom-weaver tab has not finished clearing its old files. Close that tab, then try again.",
    ),
  );
};

const startBrowserOpfsBootCleanup = (): Promise<void> => {
  if (!bootCleanupPromise) {
    const cleanup = async () => {
      await removeTransientOpfs([...TRANSIENT_OPFS_PATHS, EMULATOR_RETENTION_OPFS_PATH], { skipBusy: true });
      await sweepStaleLibarchiveTemps();
    };
    const locks = globalThis.navigator?.locks;
    bootCleanupPromise = locks
      ? new Promise<void>((resolve, reject) => {
          // Pages MUST queue their shared lifetime lease before releasing the exclusive boot
          // lock, so another boot cannot delete outputs owned by any surviving page.
          const name = "rom-weaver-opfs-pages";
          void locks
            .request(name, { ifAvailable: true }, async (lock) => {
              // A failed sweep must still take the shared lease below, or a later tab would win the
              // exclusive lock and delete scratch this page is using. The error still rejects the promise.
              let sweepError: unknown;
              let sweepFailed = false;
              if (lock) {
                await cleanup().catch((error: unknown) => {
                  sweepFailed = true;
                  sweepError = error;
                });
              } else {
                void watchOtherTabSweep();
              }
              void locks
                .request(name, { mode: "shared" }, () => {
                  if (sweepFailed) reject(new BootSweepFailure(sweepError));
                  else resolve();
                  return new Promise<void>(() => {
                    // The lease MUST remain held until the browser destroys this page.
                  });
                })
                .catch(reject);
            })
            .catch(reject);
        })
      : cleanup().catch((error: unknown) => {
          throw new BootSweepFailure(error);
        });
    const settled = () => {
      bootCleanupSettled = true;
    };
    bootCleanupPromise.then(settled, settled);
  }
  return bootCleanupPromise;
};

// Starts the boot sweep when no caller has yet, then waits for it and any in-flight reset sweep. A failed sweep
// only leaves stale scratch behind, so it is logged and work proceeds; a reset sweep's own failure is reported
// to whoever started it. The boot caller of `startBrowserOpfsBootCleanup` still sees the rejection. While another
// tab holds up the boot for too long this rejects too, and a later call works once that tab is out of the way.
const waitForBrowserOpfsBootCleanup = async (): Promise<void> => {
  const resets = [...pendingResetSweeps].map((sweep) => sweep.catch(() => undefined));
  await Promise.all(resets);
  const boot = startBrowserOpfsBootCleanup();
  await (bootCleanupSettled ? boot : Promise.race([boot, otherTabStall])).catch((error: unknown) => {
    // A failed lease request still rejects: without the lifetime lease another tab could sweep live scratch.
    if (!(error instanceof BootSweepFailure)) throw error;
    if (bootSweepFailureLogged) return;
    bootSweepFailureLogged = true;
    logger.warn("Boot OPFS cleanup failed; continuing without it", { message: error.message });
  });
};

const listBrowserOpfs = async (): Promise<BrowserOpfsEntry[]> => {
  const response = await requestBrowserOpfsStorage({ action: "list" });
  if (!response.success) throw new Error(response.error?.message || "Unable to list OPFS paths");
  return response.entries || [];
};

export {
  listBrowserOpfs,
  registerBrowserOpfsRunScratch,
  registerBrowserTransientOpfsPath,
  resetBrowserTransientOpfs,
  startBrowserOpfsBootCleanup,
  waitForBrowserOpfsBootCleanup,
};
