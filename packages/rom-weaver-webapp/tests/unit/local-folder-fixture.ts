import { vi } from "vitest";

type FakeRequest<T = unknown> = {
  error: unknown;
  onblocked: (() => void) | null;
  onerror: (() => void) | null;
  onsuccess: (() => void) | null;
  onupgradeneeded: (() => void) | null;
  result: T | undefined;
};

type StoredValues = Map<string, unknown>;

type FakeTransaction = {
  aborted: boolean;
  abortedError: unknown;
  completed: boolean;
  error: unknown;
  onabort: (() => void) | null;
  oncomplete: (() => void) | null;
  onerror: (() => void) | null;
  objectStore: (name: string) => FakeObjectStore;
  pending: number;
  snapshot: Map<string, Map<string, unknown>>;
  abort: () => void;
};

type FakeObjectStore = {
  add: (value: unknown, key: string) => FakeRequest;
  clear: () => FakeRequest;
  delete: (key: string) => FakeRequest;
  getAll: () => FakeRequest<unknown[]>;
  getAllKeys: () => FakeRequest<string[]>;
  get: (key: string) => FakeRequest;
  getKey: (key: string) => FakeRequest<string | undefined>;
  put: (value: unknown, key: string) => FakeRequest;
};

type FakeDatabaseState = {
  version: number;
  stores: Map<string, StoredValues>;
};

const newRequest = <T>(): FakeRequest<T> => ({
  error: null,
  onblocked: null,
  onerror: null,
  onsuccess: null,
  onupgradeneeded: null,
  result: undefined,
});

const createFakeIndexedDb = () => {
  const databases = new Map<string, FakeDatabaseState>();
  const openDelays: { databaseName?: string; ms: number }[] = [];
  const nextOpenDelay = (databaseName: string) => {
    const index = openDelays.findIndex((entry) => !entry.databaseName || entry.databaseName === databaseName);
    return index >= 0 ? (openDelays.splice(index, 1)[0]?.ms ?? 0) : 0;
  };

  const scheduleRequest = <T>(request: FakeRequest<T>, transaction: FakeTransaction, run: () => T) => {
    transaction.pending += 1;
    queueMicrotask(() => {
      if (transaction.aborted) return;
      try {
        request.result = run();
        request.onsuccess?.();
      } catch (error) {
        request.error = error;
        request.onerror?.();
        transaction.error = error;
        transaction.onerror?.();
        transaction.aborted = true;
        queueMicrotask(() => transaction.onabort?.());
        return;
      }
      transaction.pending -= 1;
      if (!transaction.aborted && transaction.pending === 0 && !transaction.completed) {
        transaction.completed = true;
        transaction.oncomplete?.();
      }
    });
    return request;
  };

  const restoreStores = (database: FakeDatabaseState, snapshot: Map<string, StoredValues>) => {
    for (const [name, values] of database.stores) {
      const prior = snapshot.get(name) ?? new Map<string, unknown>();
      values.clear();
      for (const [key, value] of prior) values.set(key, value);
    }
  };

  const buildTransaction = (database: FakeDatabaseState, names: readonly string[]): FakeTransaction => {
    const snapshot = new Map([...database.stores].map(([name, values]) => [name, new Map(values)]));
    const transaction = {
      aborted: false,
      abortedError: null as unknown,
      completed: false,
      error: null as unknown,
      onabort: null as (() => void) | null,
      oncomplete: null as (() => void) | null,
      onerror: null as (() => void) | null,
      pending: 0,
      snapshot,
    } as unknown as FakeTransaction;
    transaction.abort = () => {
      if (transaction.aborted || transaction.completed) return;
      transaction.aborted = true;
      transaction.error = transaction.abortedError ?? new DOMException("Transaction aborted.", "AbortError");
      restoreStores(database, snapshot);
      queueMicrotask(() => transaction.onabort?.());
    };
    transaction.objectStore = (storeName: string) => {
      if (!names.includes(storeName)) throw new Error(`Store "${storeName}" is not part of this transaction.`);
      const values = database.stores.get(storeName);
      if (!values) throw new Error(`Missing object store "${storeName}".`);
      return {
        add: (value, key) =>
          scheduleRequest(newRequest(), transaction, () => {
            values.set(key, value);
            return key;
          }),
        clear: () => scheduleRequest(newRequest(), transaction, () => values.clear()),
        delete: (key) =>
          scheduleRequest(newRequest(), transaction, () => {
            values.delete(key);
          }),
        getAll: () => scheduleRequest(newRequest(), transaction, () => [...values.values()]),
        getAllKeys: () => scheduleRequest(newRequest(), transaction, () => [...values.keys()]),
        get: (key) => scheduleRequest(newRequest(), transaction, () => values.get(key)),
        getKey: (key) => scheduleRequest(newRequest(), transaction, () => (values.has(key) ? key : undefined)),
        put: (value, key) =>
          scheduleRequest(newRequest(), transaction, () => {
            values.set(key, value);
            return key;
          }),
      };
    };
    return transaction;
  };

  const factory = {
    open: (name: string, requestedVersion = 1) => {
      const request = newRequest<FakeDatabase>();
      const state = databases.get(name);
      if (state && requestedVersion < state.version) {
        queueMicrotask(() => {
          request.error = new DOMException("The requested version is lower than the database version.", "VersionError");
          request.onerror?.();
        });
        return request;
      }
      let target = state;
      if (!target) {
        target = { version: requestedVersion, stores: new Map() };
        databases.set(name, target);
      }
      const upgraded = requestedVersion > (state?.version ?? 0);
      if (upgraded) target.version = requestedVersion;
      const databaseState = target;
      const database = {
        close: () => undefined,
        createObjectStore: (storeName: string) => {
          databaseState.stores.set(storeName, new Map());
        },
        name,
        objectStoreNames: { contains: (storeName: string) => databaseState.stores.has(storeName) },
        onversionchange: null as (() => void) | null,
        transaction: (storeNames: string | readonly string[]) => {
          const names = typeof storeNames === "string" ? [storeNames] : [...storeNames];
          return buildTransaction(databaseState, names);
        },
        version: databaseState.version,
      };
      request.result = database as unknown as FakeDatabase;
      const settle = () => {
        if (upgraded) request.onupgradeneeded?.();
        request.onsuccess?.();
      };
      const delay = nextOpenDelay(name);
      if (delay > 0) setTimeout(settle, delay);
      else queueMicrotask(settle);
      return request;
    },
  };

  return {
    delayNextOpen: (ms: number, databaseName?: string) => {
      openDelays.push({ databaseName, ms });
    },
    factory: factory as unknown as IDBFactory,
    records: (databaseName: string, storeName: string): StoredValues | undefined =>
      databases.get(databaseName)?.stores.get(storeName),
    seed(databaseName: string, storeName: string, entry: { key: string; value: unknown; version?: number }) {
      let state = databases.get(databaseName);
      if (!state) {
        state = { version: entry.version ?? 1, stores: new Map() };
        databases.set(databaseName, state);
      }
      let values = state.stores.get(storeName);
      if (!values) {
        values = new Map();
        state.stores.set(storeName, values);
      }
      values.set(entry.key, entry.value);
    },
  };
};

/**
 * A GameCube memory card: the directory twice, each with its write count and Dolphin's two checksums. `save` puts an
 * entry in it.
 */
const gameCubeCard = ({ writes, save }: { writes: number; save?: string }) => {
  const bytes = new Uint8Array(0x8000);
  for (const offset of [0x2000, 0x4000]) {
    const directory = new DataView(bytes.buffer, offset, 0x2000);
    bytes.fill(0xff, offset, offset + 127 * 0x40);
    if (save) bytes.set(new TextEncoder().encode(save), offset);
    directory.setInt16(0x1ffa, writes);
    let sum = 0;
    let inverseSum = 0;
    for (let word = 0; word < 0x1ffc; word += 2) {
      sum = (sum + directory.getUint16(word)) & 0xffff;
      inverseSum = (inverseSum + (directory.getUint16(word) ^ 0xffff)) & 0xffff;
    }
    directory.setUint16(0x1ffc, sum === 0xffff ? 0 : sum);
    directory.setUint16(0x1ffe, inverseSum === 0xffff ? 0 : inverseSum);
  }
  return bytes;
};

class DirectoryNode {
  readonly children = new Map<string, DirectoryNode | FileNode>();
  readonly handle: FileSystemDirectoryHandle;
  readonly name: string;
  parent: DirectoryNode | null = null;
  queryPermission = vi.fn(async (_descriptor?: { mode?: string }) => "granted" as PermissionState);
  requestPermission = vi.fn(async (_descriptor?: { mode?: string }) => "granted" as PermissionState);

  constructor(name: string) {
    this.name = name;
    this.handle = this.createHandle();
  }

  private childDirectory(name: string): DirectoryNode | undefined {
    const child = this.children.get(name);
    return child instanceof DirectoryNode ? child : undefined;
  }

  private childFile(name: string): FileNode | undefined {
    const child = this.children.get(name);
    return child instanceof FileNode ? child : undefined;
  }

  resolve(target: DirectoryNode): string | null {
    if (target === this) return "";
    const parts: string[] = [];
    let current: DirectoryNode | null = target;
    while (current) {
      if (current === this) return parts.reverse().join("/");
      parts.push(current.name);
      current = current.parent;
    }
    return null;
  }

  addDirectory(path: string): DirectoryNode {
    const parts = path.split("/").filter(Boolean);
    let current: DirectoryNode | undefined;
    for (const part of parts) {
      const parent = current ?? this;
      let next = parent.childDirectory(part);
      if (!next) {
        next = new DirectoryNode(part);
        next.parent = parent;
        parent.children.set(part, next);
      }
      current = next;
    }
    return current ?? this;
  }

  addFile(path: string, content: string | Uint8Array = new Uint8Array(), lastModified = 1000): FileNode {
    const parts = path.split("/").filter(Boolean);
    const name = parts.pop() ?? "";
    const directory = this.addDirectory(parts.join("/"));
    const bytes = typeof content === "string" ? new TextEncoder().encode(content) : new Uint8Array(content);
    const node = new FileNode(name, bytes, lastModified, directory);
    directory.children.set(name, node);
    return node;
  }

  readFile(path: string): Uint8Array | undefined {
    return this.getFileNode(path)?.bytes;
  }

  getFileNode(path: string): FileNode | undefined {
    const parts = path.split("/").filter(Boolean);
    const name = parts.pop();
    if (!name) return undefined;
    let directory: DirectoryNode | undefined;
    for (const part of parts) directory = (directory ?? this).childDirectory(part);
    return (directory ?? this).childFile(name);
  }

  getDirectoryNode(path: string): DirectoryNode | undefined {
    const parts = path.split("/").filter(Boolean);
    if (!parts.length) return this;
    let directory: DirectoryNode | undefined;
    for (const part of parts) directory = (directory ?? this).childDirectory(part);
    return directory;
  }

  entryNames(): string[] {
    return [...this.children.keys()];
  }

  markRemoved() {
    for (const child of this.children.values()) child.markRemoved();
  }

  private createHandle(): FileSystemDirectoryHandle {
    return {
      __node: this,
      getDirectoryHandle: async (name: string, options?: { create?: boolean }) => {
        const existing = this.childDirectory(name);
        if (existing) return existing.handle;
        if (!options?.create) throw new DOMException(`Missing directory ${name}`, "NotFoundError");
        return this.addDirectory(name).handle;
      },
      getFileHandle: async (name: string, options?: { create?: boolean }) => {
        const existing = this.childFile(name);
        if (existing) return existing.handle;
        if (!options?.create) throw new DOMException(`Missing file ${name}`, "NotFoundError");
        return this.addFile(name).handle;
      },
      isSameEntry: async (other: FileSystemHandle) => getNode(other) === this,
      kind: "directory",
      name: this.name,
      queryPermission: (descriptor?: { mode?: string }) => this.queryPermission(descriptor),
      removeEntry: async (name: string, options?: { recursive?: boolean }) => {
        const child = this.children.get(name);
        if (!child) throw new DOMException(`Missing entry ${name}`, "NotFoundError");
        if (child instanceof DirectoryNode && !options?.recursive) {
          throw new DOMException("Directory is not empty.", "InvalidModificationError");
        }
        if (child instanceof FileNode && child.locked) {
          throw new DOMException("File can't be removed.", "NoModificationAllowedError");
        }
        child.markRemoved();
        this.children.delete(name);
      },
      requestPermission: (descriptor?: { mode?: string }) => this.requestPermission(descriptor),
      resolve: async (possibleDescendant: FileSystemHandle) => {
        const node = getNode(possibleDescendant);
        return node instanceof DirectoryNode ? this.resolve(node) : null;
      },
      values: () => this.values(),
    } as unknown as FileSystemDirectoryHandle;
  }

  private async *values(): AsyncIterable<FileSystemHandle> {
    for (const child of this.children.values()) yield child.handle;
  }
}

class FileNode {
  bytes: Uint8Array;
  readonly handle: FileSystemFileHandle;
  lastModified: number;
  locked = false;
  readonly name: string;
  present = true;

  constructor(name: string, bytes: Uint8Array, lastModified: number) {
    this.name = name;
    this.bytes = bytes;
    this.lastModified = lastModified;
    this.handle = this.createHandle();
  }

  markRemoved() {
    this.present = false;
  }

  private createHandle(): FileSystemFileHandle {
    return {
      __node: this,
      createWritable: async () => {
        const parts: Uint8Array[] = [];
        let closed = false;
        return {
          abort: vi.fn(async () => {
            parts.length = 0;
          }),
          close: vi.fn(async () => {
            if (closed) return;
            closed = true;
            if (this.locked) throw new DOMException("Write not allowed.", "NoModificationAllowedError");
            const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
            const bytes = new Uint8Array(total);
            let offset = 0;
            for (const part of parts) {
              bytes.set(part, offset);
              offset += part.byteLength;
            }
            this.bytes = bytes;
            this.lastModified = Date.now();
            this.present = true;
          }),
          write: vi.fn(async (data: Uint8Array | Blob | string) => {
            if (closed) return;
            if (data instanceof Uint8Array) parts.push(new Uint8Array(data));
            else if (data instanceof Blob) parts.push(new Uint8Array(await data.arrayBuffer()));
            else parts.push(new TextEncoder().encode(String(data)));
          }),
        };
      },
      getFile: async () => {
        if (!this.present) throw new DOMException(`Missing file ${this.name}`, "NotFoundError");
        return new File([new Uint8Array(this.bytes)], this.name, { lastModified: this.lastModified });
      },
      kind: "file",
      name: this.name,
    } as unknown as FileSystemFileHandle;
  }
}

const getNode = (handle: FileSystemHandle): unknown => (handle as unknown as { __node?: unknown }).__node;

const createFakeDirectory = (name: string) => new DirectoryNode(name);

type LocalFolderGlobals = {
  directories?: Record<string, DirectoryNode>;
  indexedDb?: ReturnType<typeof createFakeIndexedDb>;
  locks?: boolean;
  userActivationActive?: boolean;
};

const installLocalFolderGlobals = ({
  directories = {},
  indexedDb = createFakeIndexedDb(),
  locks = true,
  userActivationActive = true,
}: LocalFolderGlobals = {}) => {
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  const windowStub = {
    addEventListener: vi.fn((type: string, listener: (event: unknown) => void) => {
      const set = listeners.get(type) ?? new Set();
      set.add(listener);
      listeners.set(type, set);
    }),
    dispatchEvent: vi.fn((event: Event) => {
      for (const listener of listeners.get(event.type) ?? []) listener(event);
      return true;
    }),
    origin: "https://example.test",
    removeEventListener: vi.fn((type: string, listener: (event: unknown) => void) => {
      listeners.get(type)?.delete(listener);
    }),
    showDirectoryPicker: vi.fn(async (options?: { id?: string }) => {
      const directory = directories[options?.id === "rom-weaver-local-saves" ? "saves" : "roms"];
      if (!directory) throw new DOMException("No folder selected.", "AbortError");
      return directory.handle;
    }),
  };
  vi.stubGlobal("window", windowStub);
  vi.stubGlobal("indexedDB", indexedDb.factory);
  vi.stubGlobal("navigator", {
    locks: locks
      ? {
          query: async () => ({ held: [] }),
          request: async (
            _name: string,
            optionsOrCallback: unknown,
            maybeCallback?: (lock: unknown) => Promise<unknown>,
          ) => {
            const callback =
              typeof optionsOrCallback === "function"
                ? (optionsOrCallback as (lock: unknown) => Promise<unknown>)
                : (maybeCallback as (lock: unknown) => Promise<unknown>);
            const signal =
              typeof optionsOrCallback === "object" && optionsOrCallback
                ? (optionsOrCallback as { signal?: AbortSignal }).signal
                : undefined;
            signal?.throwIfAborted();
            return callback({});
          },
        }
      : undefined,
    userActivation: { isActive: userActivationActive },
  });
  return { indexedDb, window: windowStub };
};

export type { DirectoryNode };
export { gameCubeCard, createFakeDirectory, createFakeIndexedDb, installLocalFolderGlobals };
