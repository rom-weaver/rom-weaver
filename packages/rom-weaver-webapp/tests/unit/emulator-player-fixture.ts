import { runInNewContext } from "node:vm";

/** A minimal IndexedDB whose requests settle in later tasks. */
export const createMemoryIndexedDb = () => {
  const stores = new Map<string, Map<string, unknown>>();
  const delays: number[] = [];
  let failures = 0;
  const transaction = (storeName: string) => {
    const values = stores.get(storeName) ?? new Map<string, unknown>();
    let pending = 0;
    let aborted = false;
    const events = {
      abort: () => {
        aborted = true;
        setTimeout(() => events.onabort?.());
      },
      error: null,
      objectStore: () => ({
        delete: (key: string) => request(() => values.delete(key)),
        getAll: () => request(() => [...values.values()].map((value) => structuredClone(value))),
        getAllKeys: () => request(() => [...values.keys()]),
        get: (key: string) => request(() => structuredClone(values.get(key))),
        put: (value: unknown, key: string) => request(() => values.set(key, structuredClone(value))),
      }),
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
  const open = () => {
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
      request.onupgradeneeded?.();
      request.onsuccess?.();
    }, delays.shift());
    return request;
  };
  return {
    /** Makes the next request to open the database take this long. */
    delayNextOpen: (ms: number) => delays.push(ms),
    factory: { open } as unknown as IDBFactory,
    /** Makes this many of the next requests to open the database fail. */
    failOpens: (count: number) => {
      failures = count;
    },
  };
};

const SAVE_PATH = "/data/saves/game.srm";

/**
 * Runs the bridge script of a mounted player frame against a fake EmulatorJS. Its `saveSaveFiles` writes the core's
 * memory to a file and hands that file to its listeners at once, as the vendored GameManager does.
 */
export const attachPlayer = (frame: HTMLIFrameElement, blank: number[]) => {
  const frameWindow = frame.contentWindow;
  if (!frameWindow) throw new Error("The player frame has no window");
  const html = frame.srcdoc;
  const marker = html.indexOf('const source = "rom-weaver-emulator"');
  const script = html.slice(html.lastIndexOf("(() => {", marker), html.indexOf("})();", marker) + 5);
  const files = new Map<string, Uint8Array>();
  const saveListeners: ((data: Uint8Array | undefined) => void)[] = [];
  let memory = new Uint8Array(blank);
  let onMessage: ((event: { data: unknown; source: unknown }) => void) | undefined;
  const emulator = {
    gameManager: {
      FS: {
        analyzePath: (path: string) => ({ exists: !path.endsWith(".srm") || files.has(path) }),
        unlink: (path: string) => files.delete(path),
        writeFile: (path: string, data: Uint8Array) => files.set(path, new Uint8Array(data)),
      },
      getSaveFilePath: () => SAVE_PATH,
      loadSaveFiles: () => {
        memory = new Uint8Array(files.get(SAVE_PATH) ?? blank);
      },
      restart: () => undefined,
      saveSaveFiles: () => {
        files.set(SAVE_PATH, new Uint8Array(memory));
        for (const listener of saveListeners) listener(files.get(SAVE_PATH));
      },
    },
    on: (_name: string, listener: (data: Uint8Array | undefined) => void) => saveListeners.push(listener),
    pause: () => undefined,
    started: false,
  };
  const parent = {
    postMessage: (message: unknown) => {
      const data = structuredClone(message);
      setTimeout(() =>
        window.dispatchEvent(
          new MessageEvent("message", { data, origin: window.location.origin, source: frameWindow }),
        ),
      );
    },
  };
  const scope: Record<string, unknown> & { window: Record<string, unknown> } = {
    console,
    window: {
      EJS_emulator: emulator,
      addEventListener: (_kind: string, listener: typeof onMessage) => {
        onMessage = listener;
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
    gameManager: emulator.gameManager,
    /** The save the running game sees. */
    memory: () => memory,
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
