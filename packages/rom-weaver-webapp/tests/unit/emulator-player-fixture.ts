import { runInNewContext } from "node:vm";

/**
 * Gives the player's messages and the fake database's requests, all 0 ms timers, this many turns of the event loop.
 * Unlike a fixed time, a busy computer cannot use them up before those timers run.
 */
export const settle = async (turns = 100) => {
  for (let turn = 0; turn < turns; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

/**
 * A minimal IndexedDB whose requests settle in later tasks. `version` and `storeNames` make a database that an earlier
 * build left behind. Its upgrade runs only for a newer version.
 */
export const createMemoryIndexedDb = ({ version = 0, storeNames = [] as string[] } = {}) => {
  const stores = new Map<string, Map<string, unknown>>(storeNames.map((name) => [name, new Map()]));
  let current = version;
  const delays: number[] = [];
  let failures = 0;
  let writes = 0;
  let refused: string | undefined;
  const reads: { store: string; key: string }[] = [];
  const write = (operation: () => unknown) => {
    writes += 1;
    return operation();
  };
  const transaction = (names: string | string[]) => {
    let pending = 0;
    let aborted = false;
    const events = {
      abort: () => {
        aborted = true;
        setTimeout(() => events.onabort?.());
      },
      error: null,
      objectStore: (name: string = [names].flat()[0] ?? "") => {
        const values = stores.get(name) ?? new Map<string, unknown>();
        return {
          delete: (key: string) => request(() => write(() => values.delete(key))),
          getAll: () =>
            request(() => {
              reads.push(...[...values.keys()].map((key) => ({ key, store: name })));
              return [...values.values()].map((value) => structuredClone(value));
            }),
          getAllKeys: () => request(() => [...values.keys()]),
          getKey: (key: string) => request(() => (values.has(key) ? key : undefined)),
          get: (key: string) =>
            request(() => {
              reads.push({ key, store: name });
              return structuredClone(values.get(key));
            }),
          put: (value: unknown, key: string) =>
            request(() => (refused === name ? events.abort() : write(() => values.set(key, structuredClone(value))))),
        };
      },
      onabort: undefined as (() => void) | undefined,
      oncomplete: undefined as (() => void) | undefined,
    };
    const request = (operation: () => unknown) => {
      const result = { onsuccess: undefined as (() => void) | undefined, result: undefined as unknown };
      pending += 1;
      setTimeout(() => {
        if (aborted) return;
        result.result = operation();
        result.onsuccess?.();
        pending -= 1;
        if (!(pending || aborted)) events.oncomplete?.();
      });
      return result;
    };
    return events;
  };
  const database = {
    close: () => undefined,
    createObjectStore: (name: string) => stores.set(name, new Map()),
    objectStoreNames: { contains: (name: string) => stores.has(name) },
    transaction,
  };
  const open = (_name: string, requested = 1) => {
    const request = {
      error: null as Error | null,
      onerror: undefined as (() => void) | undefined,
      onsuccess: undefined as (() => void) | undefined,
      onupgradeneeded: undefined as (() => void) | undefined,
      result: database,
    };
    setTimeout(() => {
      if (failures > 0) {
        failures -= 1;
        request.error = new Error("Connection to Indexed Database server lost.");
        request.onerror?.();
        return;
      }
      if (requested > current) {
        current = requested;
        request.onupgradeneeded?.();
      }
      request.onsuccess?.();
    }, delays.shift());
    return request;
  };
  return {
    /** Makes the next request to open the database take this long. */
    delayNextOpen: (ms: number) => delays.push(ms),
    /** How many of those delays no request has taken yet. */
    pendingDelays: () => delays.length,
    factory: { open } as unknown as IDBFactory,
    /** The records whose values were read, by store and key. */
    reads,
    /** How many records have been written or deleted. */
    writes: () => writes,
    /** Makes every later write to this store fail, as a full disk does. */
    refuseWrites: (store: string) => {
      refused = store;
    },
    /** Makes this many of the next requests to open the database fail. */
    failOpens: (count: number) => {
      failures = count;
    },
  };
};

const SAVE_PATH = "/data/saves/game.srm";

/**
 * Runs the bridge script of a mounted player frame against a fake EmulatorJS. Its `saveSaveFiles` writes the core's
 * memory to a file. It hands that file to its listeners at once, as the vendored GameManager does. Its save state is
 * the save memory of its time. Timers run only when the test says so.
 */
/** `browserStorage` stands for the frame's `localStorage`, which outlasts one player. */
export const attachPlayer = (frame: HTMLIFrameElement, blank: number[], browserStorage = new Map<string, string>()) => {
  const frameWindow = frame.contentWindow;
  if (!frameWindow) throw new Error("The player frame has no window");
  const html = frame.srcdoc;
  const marker = html.indexOf('const source = "rom-weaver-emulator"');
  const script = html.slice(html.lastIndexOf("(() => {", marker), html.indexOf("})();", marker) + 5);
  const files = new Map<string, Uint8Array>();
  const saveListeners: ((data: Uint8Array | null) => void)[] = [];
  const posted: Record<string, unknown>[] = [];
  let memory = new Uint8Array(blank);
  let onMessage: ((event: { data: unknown; source: unknown }) => void) | undefined;
  let onLeave: ((event: { stopImmediatePropagation: () => void }) => void) | undefined;
  let nextTimeout: (() => void) | undefined;
  let interval: (() => void) | undefined;
  let frameNumber = 0;
  let browserCopies = 0;
  // EmulatorJS's own copy of the save in the browser's storage. Each write of the file queues it.
  const idbfs = {
    queuePersist: () => {
      browserCopies += 1;
    },
  };
  const gameManager = {
    FS: {
      analyzePath: (path: string) => ({ exists: !path.endsWith(".srm") || files.has(path) }),
      filesystems: { IDBFS: idbfs },
      unlink: (path: string) => files.delete(path),
      writeFile: (path: string, data: Uint8Array) => files.set(path, new Uint8Array(data)),
    },
    functions: {
      saveSaveFiles: () => {
        files.set(SAVE_PATH, new Uint8Array(memory));
        idbfs.queuePersist();
      },
    },
    getFrameNum: () => frameNumber,
    getSaveFile: () => files.get(SAVE_PATH) ?? null,
    getSaveFilePath: () => SAVE_PATH,
    loadSaveFiles: () => {
      memory = new Uint8Array(files.get(SAVE_PATH) ?? blank);
    },
    loadState: (state: Uint8Array) => {
      memory = new Uint8Array(state);
    },
    restart: () => undefined,
    saveSaveFiles: () => {
      gameManager.functions.saveSaveFiles();
      for (const listener of saveListeners) listener(gameManager.getSaveFile());
    },
  };
  const emulator = {
    gameManager,
    on: (_name: string, listener: (data: Uint8Array | null) => void) => saveListeners.push(listener),
    pause: () => undefined,
    paused: false,
    started: false,
  };
  const parent = {
    postMessage: (message: unknown) => {
      const data = structuredClone(message) as Record<string, unknown>;
      posted.push(data);
      setTimeout(() =>
        window.dispatchEvent(
          new MessageEvent("message", { data, origin: window.location.origin, source: frameWindow }),
        ),
      );
    },
  };
  const scope: Record<string, unknown> & { window: Record<string, unknown> } = {
    clearInterval: () => {
      interval = undefined;
    },
    console,
    performance: { now: () => 0 },
    setInterval: (callback: () => void) => {
      interval = callback;
    },
    setTimeout: (callback: () => void) => {
      nextTimeout = callback;
    },
    window: {
      EJS_emulator: emulator,
      addEventListener: (kind: string, listener: (event: never) => void) => {
        if (kind === "beforeunload") onLeave = listener as typeof onLeave;
        else onMessage = listener as typeof onMessage;
      },
      localStorage: {
        getItem: (key: string) => browserStorage.get(key) ?? null,
        removeItem: (key: string) => browserStorage.delete(key),
        setItem: (key: string, value: string) => browserStorage.set(key, value),
      },
      parent,
    },
  };
  runInNewContext(script, scope);
  Object.assign(frameWindow, {
    __romWeaverTakeSave: scope.window.__romWeaverTakeSave,
    postMessage: (data: unknown) => setTimeout(() => onMessage?.({ data, source: parent })),
  });
  return {
    /** How often EmulatorJS's own copy of the save was rewritten. */
    browserCopies: () => browserCopies,
    canStop: () => (scope.window.__romWeaverCanStop as () => boolean)(),
    /** Runs the save check that is due. */
    check: () => {
      const callback = nextTimeout;
      if (!callback) throw new Error("No save check is due");
      nextTimeout = undefined;
      callback();
    },
    emulator,
    gameManager,
    /** The visitor leaves the page. It gives whether EmulatorJS, which would reset the game, hears of it. */
    leavePage: () => {
      let isHeard = true;
      onLeave?.({
        stopImmediatePropagation: () => {
          isHeard = false;
        },
      });
      return isHeard;
    },
    /** The `window` that the script runs in. */
    frameWindow: scope.window,
    /** EmulatorJS's "Save File" button: it writes the save file, then hands it to the page's handler. */
    pressSaveFile: () => {
      gameManager.functions.saveSaveFiles();
      (scope.EJS_onSaveSave as (payload: { save: Uint8Array | null }) => void)({ save: gameManager.getSaveFile() });
    },
    /** The save the running game sees. */
    memory: () => memory,
    /** The messages of one kind that the frame has posted. */
    posted: (kind: string) => posted.filter((message) => message.kind === kind),
    /** The core runs one frame, then the frame's repeating timer fires. */
    runFrame: () => {
      frameNumber += 1;
      interval?.();
    },
    /** The visitor saves inside the game. Only the core's memory changes. */
    saveInGame: (bytes: ArrayLike<number>) => {
      memory = new Uint8Array(bytes);
    },
    /** EmulatorJS's `start` event, which makes the player ask for its stored save. */
    start: () => {
      emulator.started = true;
      (scope.EJS_onGameStart as () => void)();
    },
  };
};
