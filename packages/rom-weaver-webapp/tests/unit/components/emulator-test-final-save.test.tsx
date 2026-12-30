// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addEntry,
  disposeEntry,
  getEmulatorSessionState,
  releaseLargeEntries,
  removeMsu1Pack,
  setMsu1Files,
  type EmulatorSessionEntry,
} from "../../../src/public/react/emulator-session-store.ts";
import { saveRemoteServer } from "../../../src/lib/remote/remote-server.ts";
import { setSaveSyncEnabled } from "../../../src/lib/remote/save-sync-state.ts";
import { EmulatorTestView } from "../../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import {
  configureEmulatorSaveStorage,
  importEmulatorSavePart,
  clearEmulatorSavePreview,
  importPs2MemoryCard,
  isEmulatorSaveInPlayer,
  listEmulatorSaves,
  PS2_MEMORY_CARD_ID,
  readCurrentPs2MemoryCard,
  readStoredPs2MemoryCard,
  readEmulatorSave,
  setEmulatorSavePreview,
} from "../../../src/storage/browser/emulator-saves.ts";
import { attachPlayer, createMemoryIndexedDb, settle as settleTurns } from "../emulator-player-fixture.ts";

const planPack = vi.hoisted(() => vi.fn());
const syncOnLaunch = vi.hoisted(() => vi.fn());

vi.mock("../../../src/storage/browser/remote-save-sync.ts", () => ({ syncRemoteSavesOnLaunch: syncOnLaunch }));
vi.mock("../../../src/platform/browser/browser-msu1-api.ts", () => ({ planBrowserMsu1Pack: planPack }));
vi.mock("../../../src/public/react/emulator-game-urls.ts", () => ({
  createEmulatorGameUrl: () => "blob:game",
  revokeEmulatorGameUrl: () => undefined,
}));
vi.mock("../../../src/storage/browser/emulator-saves.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/storage/browser/emulator-saves.ts")>()),
  readPendingTestSaves: async () => [],
}));

const SHA1 = "a".repeat(40);
const BLANK = [0xff, 0xff];
let storage: ReturnType<typeof createMemoryIndexedDb>;

const entry = (overrides: Partial<EmulatorSessionEntry> = {}): EmulatorSessionEntry => ({
  blob: new Blob(["game"]),
  checksum: SHA1,
  core: "snes",
  fileName: "game.sfc",
  id: "game",
  sizeBytes: 4,
  source: "local",
  ...overrides,
});
const msu1Pack = () => ({
  dispose: async () => undefined,
  plan: { bad_tracks: [], files: [], has_data_file: true, pack_name: "game" },
  sources: [],
});
const openView = (saveStorage = true) =>
  render(
    <RomWeaverSettingsProvider settings={{ emulatorSaveStorageEnabled: saveStorage }}>
      <EmulatorTestView />
    </RomWeaverSettingsProvider>,
  );
const store = (bytes: number[]) =>
  importEmulatorSavePart({ data: new Uint8Array(bytes), part: "sram", sha1: SHA1 }).then(() => undefined);
const stored = async (gameId = SHA1) => Array.from((await readEmulatorSave(gameId))?.sram ?? []);
const findFrame = async (fileName = "game.sfc") =>
  (await screen.findByTitle(`EmulatorJS test for ${fileName}`)) as HTMLIFrameElement;
const settle = () => act(() => settleTurns());
const stop = () => fireEvent.click(screen.getByRole("button", { hidden: true, name: "Stop" }));

/** A game that is running with its stored save. */
const play = async () => {
  const frame = await findFrame();
  const player = attachPlayer(frame, BLANK);
  player.start();
  await settle();
  return { frame, player };
};

beforeEach(() => {
  storage = createMemoryIndexedDb();
  vi.stubGlobal("indexedDB", storage.factory);
  // happy-dom has no `window.origin`, which the save bridge checks on each message.
  vi.stubGlobal("origin", window.location.origin);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
  // The fixture runs the player's bridge script, so the EmulatorJS loader stays out.
  Object.assign(Reflect.get(window, "happyDOM").settings, { handleDisabledFileLoadingAsSuccess: true });
});

afterEach(() => {
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
  configureEmulatorSaveStorage(true);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the in-game save of a player that is removed", () => {
  it.each<{
    attached?: boolean;
    leave: (view: ReturnType<typeof openView>) => unknown;
    name: string;
    pack?: boolean;
    sizeBytes?: number;
  }>([
    { leave: stop, name: "Stop" },
    {
      leave: () => act(() => addEntry(entry({ checksum: "b".repeat(40), fileName: "next.sfc", id: "next" }))),
      name: "another ROM",
    },
    {
      leave: () => act(async () => setMsu1Files("game", [new File(["pack"], "game.msu")])),
      name: "an MSU-1 pack",
      pack: true,
    },
    { leave: () => act(() => removeMsu1Pack("game")), name: "removing the MSU-1 pack", attached: true },
    { leave: () => act(() => releaseLargeEntries()), name: "a large run", sizeBytes: 200 * 1024 * 1024 },
    { leave: (view) => view.unmount(), name: "leaving the page" },
  ])("is stored on $name, and the frame goes at once", async ({ attached, leave, pack, sizeBytes = 4 }) => {
    if (pack) planPack.mockResolvedValue(msu1Pack());
    await store([1, 1]);
    addEntry(entry({ sizeBytes, ...(attached ? { msu1Pack: msu1Pack() } : {}) }));
    const view = openView();
    const { frame, player } = await play();
    await waitFor(() => expect(player.memory()).toEqual(new Uint8Array([1, 1])));

    player.saveInGame([2, 3]);
    await leave(view);
    await waitFor(() => expect(frame.isConnected).toBe(false));
    await waitFor(async () => expect(await stored()).toEqual([2, 3]));
  });

  it("stays running while a pack is read, and after a pack that cannot be read", async () => {
    let failRead: (reason: Error) => void = () => undefined;
    planPack.mockReturnValue(new Promise((_, reject) => (failRead = reject)));
    addEntry(entry());
    openView();
    const { frame } = await play();

    act(() => setMsu1Files("game", [new File(["bad"], "game.zip")]));
    await settle();
    expect(frame.isConnected).toBe(true);
    await act(async () => failRead(new Error("not a pack")));
    await settle();

    expect(await findFrame()).toBe(frame);
    expect(screen.getByRole("alert").textContent).toContain("not a pack");
  });

  it("is stored for a game that had no save, and only once it has one", async () => {
    addEntry(entry());
    openView();
    await play();
    stop();
    await settle();
    expect(await readEmulatorSave(SHA1)).toBeUndefined();

    act(() => addEntry(entry({ id: "again" })));
    (await play()).player.saveInGame([2, 3]);
    stop();
    await waitFor(async () => expect(await readEmulatorSave(SHA1)).toMatchObject({ label: "game.sfc" }));
    expect(await stored()).toEqual([2, 3]);
  });

  it("reaches the same game when it opens again before the write has finished", async () => {
    await store([1, 1]);
    addEntry(entry());
    openView();
    (await play()).player.saveInGame([2, 3]);
    storage.delayNextOpen(200);
    act(() => addEntry(entry({ id: "again" })));
    const { player } = await play();
    await waitFor(() => expect(player.memory()).toEqual(new Uint8Array([2, 3])));
  });

  it("keeps a PlayStation 2 card's last write", async () => {
    document.documentElement.dataset.alphaToolsEnabled = "true";
    const card = (first: number) => new Uint8Array(8_650_752).fill(first, 0, 1);
    try {
      await importPs2MemoryCard(card(1));
      addEntry(entry({ core: "tabstationtoo", fileName: "game.iso" }));
      openView();
      const player = attachPlayer(await findFrame("game.iso"), [0]);
      player.start();
      await waitFor(() => expect(player.memory()[0]).toBe(1));
      player.saveInGame(card(2));
      stop();
      await waitFor(async () => expect((await readEmulatorSave(PS2_MEMORY_CARD_ID))?.sram?.[0]).toBe(2));
    } finally {
      delete document.documentElement.dataset.alphaToolsEnabled;
    }
  });

  it("is on the PlayStation 2 card that a dropped save is added to", async () => {
    document.documentElement.dataset.alphaToolsEnabled = "true";
    const card = (last: number) => {
      const bytes = new Uint8Array(8_650_752);
      bytes.set(new TextEncoder().encode("Sony PS2 Memory Card Format "));
      bytes[bytes.length - 1] = last;
      return bytes;
    };
    try {
      await importPs2MemoryCard(card(1));
      addEntry(entry({ core: "tabstationtoo", fileName: "game.iso" }));
      openView();
      const player = attachPlayer(await findFrame("game.iso"), [0]);
      player.start();
      await waitFor(() => expect(player.memory().at(-1)).toBe(1));
      player.saveInGame(card(2));
      storage.delayNextOpen(200);
      stop();
      // The write takes the slow request here. The read comes while it waits, once the player is gone.
      await waitFor(() => expect(storage.pendingDelays()).toBe(0));
      expect(screen.queryByTitle("EmulatorJS test for game.iso")).toBeNull();
      expect((await readCurrentPs2MemoryCard())?.at(-1)).toBe(2);
      setEmulatorSavePreview("ps2-memory-card", card(3));
      expect((await readCurrentPs2MemoryCard())?.at(-1)).toBe(3);
      expect((await readStoredPs2MemoryCard())?.at(-1)).toBe(2);
    } finally {
      clearEmulatorSavePreview("ps2-memory-card");
      delete document.documentElement.dataset.alphaToolsEnabled;
    }
  });
});

describe("a save that could not be stored", () => {
  const notice = "Your last save could not be stored.";
  /** A save state from the emulator's menu, as its bridge script sends it. */
  const saveState = (frame: HTMLIFrameElement) => {
    const data = { data: new Uint8Array([9]), gameId: SHA1, kind: "save-state", source: "rom-weaver-emulator" };
    window.dispatchEvent(new MessageEvent("message", { data, origin: window.origin, source: frame.contentWindow }));
  };

  it.each(["a save state", "an in-game save", "the last save, on Stop"])("is reported: %s", async (kind) => {
    await store([1, 1]);
    addEntry(entry());
    openView();
    const { frame, player } = await play();
    storage.failOpens(Number.POSITIVE_INFINITY);
    player.saveInGame([2, 3]);
    if (kind === "a save state") saveState(frame);
    else if (kind === "an in-game save") player.gameManager.saveSaveFiles();
    else stop();
    expect(await screen.findByText(notice)).toBeTruthy();
    expect(screen.getByText(/Connection to Indexed Database server lost/)).toBeTruthy();
    storage.failOpens(0);
    expect(await stored()).toEqual([1, 1]);
  });

  it.each([
    { kind: "a save state", other: "an in-game save" },
    { kind: "an in-game save", other: "a save state" },
  ])("is reported until a later save is stored: $kind", async ({ kind, other }) => {
    addEntry(entry());
    openView();
    const { frame, player } = await play();
    const save = (what: string) => (what === "a save state" ? saveState(frame) : player.gameManager.saveSaveFiles());
    player.saveInGame([2, 3]);
    storage.failOpens(1);
    save(kind);
    expect(await screen.findByText(notice)).toBeTruthy();
    // The other kind of save does not hold what was lost. Hiding the game stores its in-game save, for example.
    save(other);
    await settle();
    expect(screen.queryByText(notice)).toBeTruthy();
    save(kind);
    await waitFor(() => expect(screen.queryByText(notice)).toBeNull());
    await waitFor(async () =>
      expect(await readEmulatorSave(SHA1)).toMatchObject({ sram: new Uint8Array([2, 3]), state: new Uint8Array([9]) }),
    );
  });

  it("is not reported while saves are stored", async () => {
    addEntry(entry());
    openView();
    const { frame, player } = await play();
    player.saveInGame([2, 3]);
    player.gameManager.saveSaveFiles();
    saveState(frame);
    stop();
    await waitFor(async () =>
      expect(await readEmulatorSave(SHA1)).toMatchObject({ sram: new Uint8Array([2, 3]), state: new Uint8Array([9]) }),
    );
    await settle();
    expect(screen.queryByText(notice)).toBeNull();
  });
});

describe("a stored save when a player is removed", () => {
  const openGame = async (saveStorage = true) => {
    await store([7, 8]);
    addEntry(entry());
    openView(saveStorage);
  };

  it("stays when the game never started", async () => {
    await openGame();
    const frame = await findFrame();
    const player = attachPlayer(frame, BLANK);
    const write = vi.spyOn(player.gameManager, "saveSaveFiles");
    player.saveInGame([1, 2]);
    stop();
    expect(frame.isConnected).toBe(false);
    await settle();
    expect(write).not.toHaveBeenCalled();
    expect(await stored()).toEqual([7, 8]);
  });

  it("stays when the game has not loaded it yet", async () => {
    await openGame();
    const frame = await findFrame();
    const player = attachPlayer(frame, BLANK);
    // The page has answered with the save, but a busy core has not taken it.
    const answer = vi.spyOn(frame.contentWindow as Window, "postMessage").mockImplementation(() => undefined);
    player.start();
    await settle();
    expect(answer).toHaveBeenCalledWith(expect.objectContaining({ kind: "load-sram" }), window.origin);
    player.saveInGame([1, 2]);
    stop();
    await settle();
    expect(await stored()).toEqual([7, 8]);
  });

  it("stays, and Stop does not wait, when the player fails", async () => {
    await openGame();
    const { frame, player } = await play();
    vi.spyOn(player.gameManager, "saveSaveFiles").mockImplementation(() => {
      throw new Error("The core has crashed.");
    });
    stop();
    expect(frame.isConnected).toBe(false);
    await settle();
    expect(await stored()).toEqual([7, 8]);
  });

  it("stays when the game played a preview", async () => {
    await openGame();
    setEmulatorSavePreview(SHA1, new Uint8Array([4, 5]));
    const { player } = await play();
    await waitFor(() => expect(player.memory()).toEqual(new Uint8Array([4, 5])));
    player.saveInGame([2, 3]);
    stop();
    await settle();
    expect(await stored()).toEqual([7, 8]);
  });

  it("stays when save storage is turned on while a game that opened without it runs", async () => {
    await openGame(false);
    const { player } = await play();
    expect(player.memory()).toEqual(new Uint8Array(BLANK));
    configureEmulatorSaveStorage(true);
    player.gameManager.saveSaveFiles();
    await settle();
    expect(await stored()).toEqual([7, 8]);
    player.saveInGame([2, 3]);
    player.gameManager.saveSaveFiles();
    await settle();
    player.saveInGame([3, 4]);
    stop();
    await waitFor(async () =>
      expect([await stored(), await stored(`${SHA1}-conflict`)]).toEqual([
        [7, 8],
        [3, 4],
      ]),
    );
  });

  it("stays when it could not be read, and the visitor is told until the game opens again with it", async () => {
    await openGame();
    const player = attachPlayer(await findFrame(), BLANK);
    storage.failOpens(Number.POSITIVE_INFINITY);
    player.start();
    const notice = "The stored save could not be read, so the game started without it.";
    await screen.findByText(notice, undefined, { timeout: 5000 });
    storage.failOpens(0);
    await settle();
    player.saveInGame([2, 3]);
    stop();
    await waitFor(async () =>
      expect([await stored(), await stored(`${SHA1}-conflict`)]).toEqual([
        [7, 8],
        [2, 3],
      ]),
    );

    act(() => addEntry(entry({ id: "again" })));
    const again = (await play()).player;
    await waitFor(() => expect(again.memory()).toEqual(new Uint8Array([7, 8])));
    expect(screen.queryByText(notice)).toBeNull();
  });

  it.each([true, false])("stays while save storage is off (on when the game opened: %s)", async (saveStorage) => {
    await openGame(saveStorage);
    (await play()).player.saveInGame([2, 3]);
    configureEmulatorSaveStorage(false);
    stop();
    await settle();
    expect(await stored()).toEqual([7, 8]);
  });

  it.each([
    { before: "a stored save", had: true },
    { before: "no stored save", had: false },
  ])("stays when it was imported while a game with $before ran", async ({ had }) => {
    if (had) await store([7, 8]);
    addEntry(entry());
    openView();
    (await play()).player.saveInGame([2, 3]);
    await store([5, 6]);
    stop();
    await settle();
    expect(await stored()).toEqual([5, 6]);
  });
});

describe("a save copied from another version while the game runs", () => {
  const ORIGINAL = "b".repeat(40);
  const copyOriginal = async () => {
    fireEvent.click(await screen.findByLabelText("Copy save from Imported save"));
    await settle();
  };
  const openHack = async () => {
    await importEmulatorSavePart({ data: new Uint8Array([7, 8]), part: "sram", sha1: ORIGINAL });
    addEntry(entry({ sourceSha1: ORIGINAL }));
    openView();
    return play();
  };
  const formattedCard = () => {
    const card = new Uint8Array(128 * 1024);
    card.set([0x4d, 0x43]);
    for (let block = 1; block <= 15; block += 1) card[block * 128] = 0xa0;
    return card;
  };

  it("is not overwritten by the player that the copy replaces, whose own save is kept apart", async () => {
    (await openHack()).player.saveInGame([2, 3]);
    await copyOriginal();
    expect(await stored()).toEqual([7, 8]);
    expect(await stored(ORIGINAL)).toEqual([7, 8]);
    expect(await stored(`${SHA1}-conflict`)).toEqual([2, 3]);
    expect((await play()).player.memory()).toEqual(new Uint8Array([7, 8]));
  });

  it("leaves no conflicting copy of an empty memory card", async () => {
    (await openHack()).player.saveInGame(formattedCard());
    await copyOriginal();
    expect((await listEmulatorSaves()).map(({ gameId }) => gameId).sort()).toEqual([SHA1, ORIGINAL]);
    expect(await stored()).toEqual([7, 8]);
  });

  it("is offered for a game whose first save came from this session", async () => {
    const rom = new Uint8Array(0x200);
    rom.set(new TextEncoder().encode("AXVE"), 0xac);
    addEntry(entry({ blob: new Blob([rom]), core: "gba", fileName: "game.gba" }));
    openView();
    const frame = await findFrame("game.gba");
    const player = attachPlayer(frame, BLANK);
    player.start();
    await settle();
    player.saveInGame([2, 3]);
    rom[0] = 1;
    act(() =>
      addEntry(entry({ blob: new Blob([rom]), checksum: ORIGINAL, core: "gba", fileName: "hack.gba", id: "hack" })),
    );
    await screen.findByLabelText("Copy save from game.gba");
  });
});

it.each([
  { shown: true, saveStorage: false },
  { shown: false, saveStorage: true },
])("warns beside the game that saves are not kept: $shown, with save storage $saveStorage", async (row) => {
  addEntry(entry());
  openView(row.saveStorage);
  await findFrame();
  expect(screen.queryByText("Your saves are not being kept.") !== null).toBe(row.shown);
});

describe("a game started with save sync on", () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    delete document.documentElement.dataset.alphaToolsEnabled;
  });

  it("has no player until the server was checked", async () => {
    document.documentElement.dataset.alphaToolsEnabled = "true";
    saveRemoteServer({ kind: "webdav", rootUrl: "https://host.example/dav/", username: "me" }, "secret");
    setSaveSyncEnabled(true);
    let answer: () => void = () => undefined;
    syncOnLaunch.mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));
    addEntry(entry());
    openView();
    await waitFor(() => expect(syncOnLaunch).toHaveBeenCalled());
    await settle();
    expect(screen.queryByTitle("EmulatorJS test for game.sfc")).toBeNull();
    await act(async () => answer());
    await findFrame();
  });
});

describe("the save a player holds", () => {
  it("is held from the start of the game until the player goes", async () => {
    await store([1, 1]);
    addEntry(entry());
    const view = openView();
    await play();
    expect(isEmulatorSaveInPlayer(SHA1)).toBe(true);
    view.unmount();
    expect(isEmulatorSaveInPlayer(SHA1)).toBe(false);
  });
});
