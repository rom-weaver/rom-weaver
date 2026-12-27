import { useCallback, useEffect, useRef, useState } from "react";
import type { WeaveApplySession } from "../../lib/weave/weave-session-model.ts";
import { createLogger } from "../../lib/logging.ts";
import type { RemoteFetchEntry, RemoteFetchErrorKind } from "../../lib/remote/remote-file-fetch.ts";
import type { RemoteFetchError } from "../../lib/remote/remote-file-fetch.ts";
import type { UrlSessionRequest } from "./url-session-request.ts";

const logger = createLogger("url-session");
type WeaveUrlSessionModule = typeof import("./weave-url-session.ts");
let weaveUrlSessionModulePromise: Promise<WeaveUrlSessionModule> | null = null;
const loadWeaveUrlSessionModule = (): Promise<WeaveUrlSessionModule> =>
  (weaveUrlSessionModulePromise ??= import("./weave-url-session.ts"));

type UrlSessionBootState = {
  phase: "idle" | "fetching" | "done" | "error";
  loadedBytes: number;
  totalBytes: number | null;
  /** The weave's display name once parsed (weave sessions only). */
  weaveName: string;
  errorKind: RemoteFetchErrorKind | null;
  errorDetail: string;
  /** The visitor added a ROM of their own meanwhile, so the link's ROM was not used. */
  romLeftOut?: boolean;
};

const IDLE_STATE: UrlSessionBootState = {
  weaveName: "",
  errorDetail: "",
  errorKind: null,
  loadedBytes: 0,
  phase: "idle",
  totalBytes: null,
};

/**
 * Boot-time URL-session loader: fetches the request's sources once per attempt
 * and delivers them as `File`s into the matching workflow's drop pipeline. The direct
 * `rom=`/`patch=` shape fetches verbatim; the `weave=` shape parses the
 * rom-weaver-weave.json through the wasm runtime first, acquires its sources, and surfaces
 * the decorated session via `onWeaveSession` for the apply form to consume.
 */
function useUrlSessionBoot(
  request: UrlSessionRequest | null,
  deliverFiles: (files: File[]) => void,
  onWeaveSession?: (session: WeaveApplySession) => void,
): {
  state: UrlSessionBootState;
  retry: () => void;
  /** Call this when the form kept the visitor's ROM instead of the link's. */
  leaveOutRom: () => void;
  dismissRomLeftOut: () => void;
} {
  const [state, setState] = useState<UrlSessionBootState>(IDLE_STATE);
  const [attempt, setAttempt] = useState(0);
  const deliverRef = useRef(deliverFiles);
  deliverRef.current = deliverFiles;
  const weaveSessionRef = useRef(onWeaveSession);
  weaveSessionRef.current = onWeaveSession;
  const releaseRomRef = useRef<(() => Promise<void>) | undefined>(undefined);

  useEffect(() => {
    if (!request) return undefined;
    let cancelled = false;
    let cleanupSessionFiles: (() => Promise<void>) | undefined;
    const controller = new AbortController();
    const loadedByEntry = new Map<number | string, number>();
    const totalsByEntry = new Map<number | string, number | null>();
    const reportProgress = () => {
      if (cancelled) return;
      let loadedBytes = 0;
      for (const value of loadedByEntry.values()) loadedBytes += value;
      let totalBytes: number | null = 0;
      for (const value of totalsByEntry.values()) {
        if (value === null) {
          totalBytes = null;
          break;
        }
        totalBytes += value;
      }
      setState((previous) => ({ ...previous, loadedBytes, phase: "fetching", totalBytes }));
    };

    setState({ ...IDLE_STATE, phase: "fetching" });
    // Only an address that names files needs the fetcher, so it stays out of the app shell's static imports.
    let remoteFetchError: typeof RemoteFetchError | undefined;
    const loadRemoteFetch = () =>
      import("../../lib/remote/remote-file-fetch.ts").then((module) => {
        remoteFetchError = module.RemoteFetchError;
        return module;
      });
    let run: Promise<void>;
    if (request.kind === "direct") {
      const urls = [...(request.romUrl ? [request.romUrl] : []), ...request.patchUrls];
      const entries: RemoteFetchEntry[] = urls.map((url, index) => ({
        onProgress: (progress) => {
          loadedByEntry.set(index, progress.loadedBytes);
          totalsByEntry.set(index, progress.totalBytes);
          reportProgress();
        },
        url,
      }));
      logger.info(`loading url session (${entries.length} file(s))`);
      run = loadRemoteFetch()
        .then(({ fetchRemoteFiles }) => fetchRemoteFiles(entries, controller.signal))
        .then(async (files) => {
          cleanupSessionFiles = async () => {
            await Promise.all(files.map((entry) => entry.cleanup()));
          };
          if (cancelled) {
            await cleanupSessionFiles();
            return;
          }
          releaseRomRef.current = request.romUrl ? files[0]?.cleanup : undefined;
          // One delivery preserves patch order through the drop router.
          deliverRef.current(files.map((entry) => entry.file));
        });
    } else {
      run = loadRemoteFetch()
        .then(loadWeaveUrlSessionModule)
        .then(({ loadWeaveUrlSession }) =>
          loadWeaveUrlSession(request.weaveUrl, {
            onWeaveName: (name) => {
              if (!cancelled) setState((previous) => ({ ...previous, weaveName: name }));
            },
            onProgress: (id, progress) => {
              loadedByEntry.set(id, progress.loadedBytes);
              totalsByEntry.set(id, progress.totalBytes);
              reportProgress();
            },
            signal: controller.signal,
          }),
        )
        .then(async ({ cleanup, files, session }) => {
          cleanupSessionFiles = cleanup;
          if (cancelled) {
            await cleanup();
            return;
          }
          // A retry after failure must re-seed the form, so the session identity carries the attempt.
          weaveSessionRef.current?.({ ...session, key: `${session.key}#${attempt}` });
          deliverRef.current(files);
        });
    }
    run
      .then(() => {
        if (cancelled) return;
        setState((previous) => ({ ...previous, phase: "done" }));
        logger.info("url session loaded");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const kind = remoteFetchError && error instanceof remoteFetchError ? error.kind : null;
        if (kind === "aborted" || controller.signal.aborted) return;
        logger.error(`url session failed: ${String(error)}`);
        setState((previous) => ({
          ...previous,
          errorDetail: error instanceof Error ? error.message : String(error),
          errorKind: kind,
          phase: "error",
        }));
      });
    return () => {
      cancelled = true;
      controller.abort();
      void cleanupSessionFiles?.();
    };
  }, [attempt, request]);

  const retry = useCallback(() => setAttempt((previous) => previous + 1), []);
  const leaveOutRom = useCallback(() => {
    logger.info("the visitor added a ROM meanwhile, so the link's ROM is left out");
    setState((previous) => ({ ...previous, romLeftOut: true }));
    void releaseRomRef.current?.();
    releaseRomRef.current = undefined;
  }, []);
  const dismissRomLeftOut = useCallback(() => setState((previous) => ({ ...previous, romLeftOut: false })), []);
  return { dismissRomLeftOut, leaveOutRom, retry, state };
}

export type { UrlSessionBootState };
export { useUrlSessionBoot };
