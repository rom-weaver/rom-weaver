import { useSyncExternalStore } from "react";
import { subscribeWorkbenchRunStart } from "../../lib/activity-store.ts";
import type { BrowserMsu1Plan } from "../../platform/browser/browser-msu1-api.ts";
import type { RetainedRuntimeOutput } from "../../storage/vfs/types.ts";
import { clearEmulatorSavePreview, PS2_MEMORY_CARD_ID } from "../../storage/browser/emulator-saves.ts";
import { createStore } from "../../webapp/vanilla-store.ts";
import { PS2_CORE } from "./components/emulatorjs.ts";

type EmulatorSessionSource = "apply" | "local";

type EmulatorSessionEntry = {
  /** Names the game's save. Usually the ROM's SHA-1; see `saveIds`. */
  checksum?: string;
  /** Set for a disc whose formats share a save. Lists every ID of this file's saves, its own first. */
  saveIds?: () => Promise<string[]>;
  id: string;
  fileName: string;
  platform?: string;
  core?: string;
  artifact?: Pick<RetainedRuntimeOutput, "dispose" | "getBlob" | "getFile">;
  source: EmulatorSessionSource;
  /** A finished Apply result that nobody has opened in Test. The next one replaces it, played or not. */
  offered?: true;
  originalFile?: File;
  sizeBytes: number;
  expandedSizeBytes?: number;
  savePreviewRevision?: number;
  /** See `LoadedEmulatorRom.gameCode`. */
  gameCode?: string;
  /** SHA-1 of the ROM that Apply patched to make this one. */
  sourceSha1?: string;
  pendingMsu1Files?: File[];
  /** The pack files that Apply last gave this entry. */
  applyMsu1Files?: File[];
  msu1Pack?: BrowserMsu1Plan;
  /**
   * The playable bytes. The player mints a fresh object URL per mount from
   * this blob: EmulatorJS revokes the game URL it is given once it has read
   * it, so a stored URL would die after the first run (stop → play failed
   * with a network error).
   */
  blob?: Blob;
  /** Frees the browser-storage file behind `blob`, when `blob` reads from one. Called once, with the entry. */
  releaseRom?: () => Promise<void>;
};

type EmulatorSessionState = {
  entries: EmulatorSessionEntry[];
  currentGameId: string | null;
};

const store = createStore<EmulatorSessionState>(() => ({
  currentGameId: null,
  entries: [],
}));

// The disc-sized game another action closed, so the Test view can say why it is gone.
const closedGameStore = createStore<{ fileName: string | null }>(() => ({ fileName: null }));

const setClosedGameName = (fileName: string | null) => {
  if (closedGameStore.getState().fileName !== fileName) closedGameStore.setState({ fileName });
};

const disposeMsu1Pack = (pack: BrowserMsu1Plan | undefined) => {
  void pack?.dispose().catch((error: unknown) => console.warn("Could not release the MSU-1 pack", error));
};

const disposeEntryResources = (entry: EmulatorSessionEntry, { currentGameId }: EmulatorSessionState) => {
  // An entry waiting beside the current game MUST leave that game's preview alone.
  // Otherwise the preview's saves would be stored over the real one.
  if (entry.id === currentGameId) {
    if (entry.core === PS2_CORE) clearEmulatorSavePreview(PS2_MEMORY_CARD_ID);
    else if (entry.checksum) clearEmulatorSavePreview(entry.checksum);
  }
  void Promise.resolve(entry.releaseRom?.()).catch(() => undefined);
  void Promise.resolve(entry.artifact?.dispose()).catch(() => undefined);
  disposeMsu1Pack(entry.msu1Pack);
};

const setMsu1Files = (id: string, files: File[]) => {
  store.setState((state) => ({
    entries: state.entries.map((entry) =>
      entry.id === id && entry.core === "snes" ? { ...entry, pendingMsu1Files: files } : entry,
    ),
  }));
};

const isSameFiles = (held: File[] | undefined, files: File[] | undefined) =>
  held?.length === files?.length && (files ?? []).every((file, index) => file === held?.[index]);

const finishMsu1Pack = (id: string, files: File[], pack?: BrowserMsu1Plan) => {
  let accepted = false;
  store.setState((state) => ({
    entries: state.entries.map((entry) => {
      if (entry.id !== id || entry.pendingMsu1Files !== files) return entry;
      accepted = true;
      if (pack) disposeMsu1Pack(entry.msu1Pack);
      // A pack that could not be read is read again the next time Apply gives the same files.
      const isFailedApplyPack = !pack && isSameFiles(entry.applyMsu1Files, files);
      return {
        ...entry,
        applyMsu1Files: isFailedApplyPack ? undefined : entry.applyMsu1Files,
        pendingMsu1Files: undefined,
        msu1Pack: pack ?? entry.msu1Pack,
      };
    }),
  }));
  return accepted;
};

const removeMsu1Pack = (id: string) => {
  store.setState((state) => ({
    entries: state.entries.map((entry) => {
      if (entry.id !== id) return entry;
      disposeMsu1Pack(entry.msu1Pack);
      return { ...entry, pendingMsu1Files: undefined, msu1Pack: undefined };
    }),
  }));
};

/** Gives the entry the pack that Apply has now. The same files leave a running game as it is. */
const applyMsu1Pack = (id: string, files: File[] | undefined) => {
  const previous = store.getState().entries.find((entry) => entry.id === id)?.applyMsu1Files;
  if (isSameFiles(previous, files)) return;
  if (files) setMsu1Files(id, files);
  else removeMsu1Pack(id);
  store.setState((state) => ({
    entries: state.entries.map((entry) => (entry.id === id ? { ...entry, applyMsu1Files: files } : entry)),
  }));
};

const restartCurrentGameWithSave = (id: string) => {
  store.setState((state) => ({
    entries: state.entries.map((entry) =>
      entry.id === id ? { ...entry, savePreviewRevision: (entry.savePreviewRevision ?? 0) + 1 } : entry,
    ),
  }));
};

/** Calls `listener` when another game takes over, or the same one starts again with another save. */
const subscribeGameRestart = (listener: () => void) => {
  const currentRun = ({ currentGameId, entries }: EmulatorSessionState) => {
    const entry = entries.find(({ id }) => id === currentGameId);
    return entry && `${entry.savePreviewRevision ?? 0}:${entry.id}`;
  };
  return store.subscribe((state, previous) => {
    if (currentRun(state) !== currentRun(previous)) listener();
  });
};

const addEntry = (entry: EmulatorSessionEntry) => {
  store.setState((state) => {
    for (const existing of state.entries) {
      if (existing !== entry) disposeEntryResources(existing, state);
    }
    return { currentGameId: entry.id, entries: [entry] };
  });
  setClosedGameName(null);
};

let offerCounter = 0;

/**
 * Keep a finished Apply result ready for Test. It becomes the current game only if none is open.
 * So a finished run never closes the game being played.
 */
const offerApplyEntry = (entry: Omit<EmulatorSessionEntry, "id" | "offered" | "source">) => {
  offerCounter += 1;
  const offer: EmulatorSessionEntry = {
    ...entry,
    id: `apply-${offerCounter}-${entry.fileName}`,
    offered: true,
    source: "apply",
  };
  store.setState((state) => {
    const kept = state.entries.filter((existing) => !existing.offered);
    for (const existing of state.entries) {
      if (existing.offered) disposeEntryResources(existing, state);
    }
    const playing = kept.some((existing) => existing.id === state.currentGameId);
    return { currentGameId: playing ? state.currentGameId : offer.id, entries: [...kept, offer] };
  });
  if (store.getState().currentGameId === offer.id) setClosedGameName(null);
};

const prepareEntry = async (id: string): Promise<Blob | null> => {
  const entry = store.getState().entries.find((candidate) => candidate.id === id);
  if (!entry) return null;
  if (entry.blob) return entry.blob;
  if (!entry.artifact) return null;
  // The retained output lives until the entry is disposed. The player reads it from storage, not a copy.
  const blob = entry.artifact.getFile ? await entry.artifact.getFile() : await entry.artifact.getBlob();
  // The app shell reads this store, so this file MUST NOT statically import the ROM loader.
  const { loadEmulatorRom, releaseLoadedEmulatorRom } = await import("./components/emulator-load-rom.ts");
  const loaded = await loadEmulatorRom(blob, entry.fileName);
  // A prepared disc bundle MUST replace its source so EmulatorJS can load the generated playlist.
  const usesLoaded = loaded.expandedSizeBytes !== undefined;
  const preparedBlob = usesLoaded ? loaded.blob : blob;
  if (!usesLoaded) releaseLoadedEmulatorRom(loaded);
  let accepted = false;
  store.setState((state) => {
    const current = state.entries.find((candidate) => candidate.id === id);
    // A prepare that finished first keeps its blob; this one's stored copy is released below.
    if (!current || current.artifact !== entry.artifact || current.blob) return {};
    accepted = true;
    return {
      entries: state.entries.map((candidate) =>
        candidate.id === id
          ? {
              ...candidate,
              blob: preparedBlob,
              checksum: loaded.checksum,
              saveIds: loaded.saveIds,
              gameCode: loaded.gameCode,
              ...(usesLoaded && loaded.release ? { releaseRom: loaded.release } : {}),
              ...(loaded.expandedSizeBytes === undefined
                ? {}
                : {
                    expandedSizeBytes: loaded.expandedSizeBytes,
                    fileName: loaded.fileName,
                    sizeBytes: loaded.blob.size,
                  }),
            }
          : candidate,
      ),
    };
  });
  if (accepted) return preparedBlob;
  if (usesLoaded) releaseLoadedEmulatorRom(loaded);
  const current = store.getState().entries.find((candidate) => candidate.id === id);
  return current?.artifact === entry.artifact ? (current.blob ?? null) : null;
};

// A game this large is a disc; smaller ones cost little to keep.
const LARGE_GAME_BYTES = 128 * 1024 * 1024;

const isLargeEntry = (entry: EmulatorSessionEntry) =>
  Math.max(entry.sizeBytes, entry.expandedSizeBytes ?? 0) +
    (entry.msu1Pack?.sources.reduce((bytes, file) => bytes + file.size, 0) ?? 0) >
  LARGE_GAME_BYTES;

/**
 * Release a disc-sized game before the page reads another disc or another action runs. A hidden Test view only
 * pauses its game, which keeps the disc's file-system copy and the core's heap in the page. Together with the next
 * disc or the action's memory, that can exceed an iOS tab's memory limit. `announce` tells the Test view that the
 * game was closed; callers that load a replacement leave it unset.
 */
const releaseLargeEntries = ({ announce = false }: { announce?: boolean } = {}) => {
  let closedName: string | undefined;
  store.setState((state) => {
    const large = state.entries.filter(isLargeEntry);
    if (!large.length) return {};
    for (const entry of large) disposeEntryResources(entry, state);
    closedName = large[0]?.fileName;
    return {
      currentGameId: large.some((entry) => entry.id === state.currentGameId) ? null : state.currentGameId,
      entries: state.entries.filter((entry) => !large.includes(entry)),
    };
  });
  if (announce && closedName) setClosedGameName(closedName);
};

/** Release a disc-sized game each time a workflow starts a run. Returns the unsubscribe function. */
const releaseLargeEntriesOnRunStart = () => subscribeWorkbenchRunStart(() => releaseLargeEntries({ announce: true }));

const dismissClosedGameNotice = () => setClosedGameName(null);

const getClosedGameName = () => closedGameStore.getState().fileName;

const useClosedGameName = () => useSyncExternalStore(closedGameStore.subscribe, getClosedGameName, getClosedGameName);

/** The newest Apply result, which can wait beside an older one that is being played. */
const getApplyEntry = (fileName?: string) =>
  store.getState().entries.findLast((entry) => entry.source === "apply" && (!fileName || entry.fileName === fileName));

/** Open one of the entries in Test. Only one game is kept, so this closes the others. */
const setCurrentGame = (id: string) => {
  store.setState((state) => {
    const entry = state.entries.find((candidate) => candidate.id === id);
    if (!entry) return {};
    for (const existing of state.entries) {
      if (existing !== entry) disposeEntryResources(existing, state);
    }
    return { currentGameId: id, entries: [entry.offered ? { ...entry, offered: undefined } : entry] };
  });
  if (store.getState().currentGameId === id) setClosedGameName(null);
};

const disposeEntry = (id: string) => {
  store.setState((state) => {
    const entry = state.entries.find((candidate) => candidate.id === id);
    if (!entry) return {};
    disposeEntryResources(entry, state);
    return {
      currentGameId: state.currentGameId === id ? null : state.currentGameId,
      entries: state.entries.filter((candidate) => candidate.id !== id),
    };
  });
};

/** Close every game, as Reset page does before it removes the stored files the games read. */
const disposeAllEntries = () => {
  store.setState((state) => {
    if (!state.entries.length) return {};
    for (const entry of state.entries) disposeEntryResources(entry, state);
    return { currentGameId: null, entries: [] };
  });
  setClosedGameName(null);
};

const clearApplyEntries = () => {
  store.setState((state) => {
    const applyEntries = new Set(state.entries.filter((entry) => entry.source === "apply").map((entry) => entry.id));
    for (const entry of state.entries) {
      if (entry.source === "apply") disposeEntryResources(entry, state);
    }
    return {
      currentGameId: state.currentGameId && applyEntries.has(state.currentGameId) ? null : state.currentGameId,
      entries: state.entries.filter((entry) => entry.source !== "apply"),
    };
  });
};

const subscribe = (listener: () => void) => store.subscribe(() => listener());
const getSnapshot = () => store.getState();

const useEmulatorSession = () => useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

const getEmulatorSessionState = () => store.getState();

export type { EmulatorSessionEntry };
export {
  addEntry,
  applyMsu1Pack,
  clearApplyEntries,
  dismissClosedGameNotice,
  disposeAllEntries,
  disposeEntry,
  finishMsu1Pack,
  getApplyEntry,
  getClosedGameName,
  getEmulatorSessionState,
  isLargeEntry,
  offerApplyEntry,
  prepareEntry,
  releaseLargeEntries,
  releaseLargeEntriesOnRunStart,
  removeMsu1Pack,
  restartCurrentGameWithSave,
  setCurrentGame,
  setMsu1Files,
  subscribeGameRestart,
  useClosedGameName,
  useEmulatorSession,
};
