// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmulatorDocument } from "../../src/public/react/components/emulator-document.ts";
import {
  adoptEmulatorSave,
  deleteEmulatorSave,
  importEmulatorSavePart,
  importPs2MemoryCard,
  PS2_MEMORY_CARD_ID,
  readEmulatorSave,
  readEmulatorStateSlotData,
} from "../../src/storage/browser/emulator-saves.ts";
import { attachPlayer, createMemoryIndexedDb } from "./emulator-player-fixture.ts";

const SHA1 = "a".repeat(40);
const COPY = `${SHA1}-conflict`;
const BLANK = [0xff, 0xff];

let database: ReturnType<typeof createMemoryIndexedDb>;

const settle = () => new Promise((resolve) => setTimeout(resolve, 60));
const importSave = async (bytes: number[]) => {
  await importEmulatorSavePart({ data: new Uint8Array(bytes), part: "sram", sha1: SHA1 });
};
const stored = async (gameId = SHA1) => {
  const sram = (await readEmulatorSave(gameId))?.sram;
  return sram && Array.from(sram.subarray(0, 2));
};

/** The game running in its own browser tab. A second copy of the storage module over one database stands for it. */
const openTab = async ({
  core = "snes",
  hideAtStart = false,
  onReadFailed = undefined as (() => void) | undefined,
  prepare = undefined as ((player: ReturnType<typeof attachPlayer>) => void) | undefined,
  saveId = SHA1,
} = {}) => {
  vi.resetModules();
  const storage = await import("../../src/storage/browser/emulator-saves.ts");
  const frame = document.createElement("iframe");
  frame.srcdoc = createEmulatorDocument("/emulatorjs/data/", "blob:game", saveId, core, {
    gameLabel: "game.sfc",
    saveId,
  });
  document.body.append(frame);
  const player = attachPlayer(frame, BLANK);
  prepare?.(player);
  const stop = storage.registerEmulatorSaveBridge(frame, saveId, { onReadFailed });
  const sendVisibility = (kind: string) =>
    frame.contentWindow?.postMessage({ gameId: saveId, kind, source: "rom-weaver-emulator" }, "*");
  const loadSave = async () => {
    player.start();
    if (hideAtStart) sendVisibility("visibility-pause");
    await settle();
  };
  await loadSave();
  return {
    ...player,
    /** Leaves the tab and comes back to it. */
    hide: async () => {
      sendVisibility("visibility-pause");
      await settle();
      sendVisibility("visibility-resume");
      await settle();
    },
    loadSave,
    storage,
    stop: async () => {
      stop();
      frame.remove();
      await settle();
    },
  };
};

beforeEach(() => {
  database = createMemoryIndexedDb();
  vi.stubGlobal("indexedDB", database.factory);
  // happy-dom has no `window.origin`, which the save bridge checks on each message.
  vi.stubGlobal("origin", window.location.origin);
  // The fixture runs the player's bridge script, so the EmulatorJS loader stays out.
  Object.assign(Reflect.get(window, "happyDOM").settings, { handleDisabledFileLoadingAsSuccess: true });
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("an undone copy of another version's save", () => {
  const playCopy = async () => {
    const from = "b".repeat(40);
    await importEmulatorSavePart({ data: new Uint8Array([1, 2]), part: "sram", sha1: from });
    const player = await openTab();
    const copied = await player.storage.copyEmulatorSaveSram({ from, label: "game.sfc", to: SHA1 });
    await player.loadSave();
    expect(Array.from(player.memory())).toEqual([1, 2]);
    return { copied, player };
  };

  it("does not come back when the game that played it stops", async () => {
    const { copied, player } = await playCopy();
    player.saveInGame([3, 4]);
    await player.storage.undoEmulatorSaveCopy(copied);
    await player.stop();
    expect([await stored(), await stored(COPY)]).toEqual([undefined, [3, 4]]);
  });

  it("does not keep the restarted game from saving", async () => {
    const { copied, player } = await playCopy();
    await player.storage.undoEmulatorSaveCopy(copied);
    await player.loadSave();
    player.saveInGame([5, 6]);
    await player.hide();
    expect([await stored(), await stored(COPY)]).toEqual([[5, 6], undefined]);
  });
});

describe("a stored save that the emulator could not load", () => {
  it("stays when the visitor presses Save File", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await importSave([1, 2]);
    const player = await openTab({
      prepare: ({ gameManager }) => {
        gameManager.FS.writeFile = () => {
          throw new Error("FS error");
        };
      },
    });
    expect(player.posted("sram-load-failed")).toHaveLength(1);
    // The blank game has run and holds memory that is not the stored save.
    player.saveInGame([9, 8]);
    player.pressSaveFile();
    await settle();
    expect([await stored(), await stored(COPY)]).toEqual([[1, 2], undefined]);
  });
});

describe("a stored save that changed while its game ran", () => {
  it("stays when a tab whose game saved nothing is hidden", async () => {
    await importSave([1, 2]);
    const idle = await openTab();
    const played = await openTab();
    played.saveInGame([3, 4]);
    await played.hide();
    await idle.hide();
    await idle.hide();
    expect(await stored()).toEqual([3, 4]);

    await importSave([5, 6]);
    await played.hide();
    await idle.stop();
    expect(await stored()).toEqual([5, 6]);
    expect(await stored(COPY)).toBeUndefined();
  });

  it("tells the views of the game that its saves now go to a copy", async () => {
    await importSave([1, 2]);
    const played = await openTab();
    await importSave([5, 6]);
    const announced: string[] = [];
    const listen = (event: Event) => announced.push((event as CustomEvent<{ gameId: string }>).detail.gameId);
    window.addEventListener("rom-weaver-emulator-saves-changed", listen);
    played.saveInGame([3, 4]);
    await played.hide();
    window.removeEventListener("rom-weaver-emulator-saves-changed", listen);
    expect(announced).toContain(SHA1);
    expect(played.storage.getRunningSaveId(SHA1)).toBe(COPY);
    await played.stop();
    expect(played.storage.getRunningSaveId(SHA1)).toBe(SHA1);
  });

  it("reads no other game's records once the copy lists only saves of its own", async () => {
    const other = "c".repeat(40);
    await importEmulatorSavePart({ data: new Uint8Array([7, 1]), part: "sram", sha1: other });
    await importSave([1, 2]);
    const played = await openTab();
    played.storage.setEmulatorRecentSaveLimit(3);
    await importSave([5, 6]);
    const saveInGame = async (value: number) => {
      played.saveInGame([value, 0]);
      played.check();
      await settle();
      played.check();
      await settle();
    };
    for (const value of [10, 11, 12, 13]) await saveInGame(value);
    database.reads.length = 0;
    await saveInGame(14);
    const listed = await played.storage.listEmulatorRecentSaves(COPY);
    expect(listed.map((save) => save.data[0])).toEqual([14, 13, 12]);
    expect(database.reads.filter(({ key }) => key === other)).toEqual([]);
  });

  it("keeps the save states of a save that moved to its shared ID when the copy is deleted", async () => {
    const shared = "disc-shared";
    await importSave([1, 2]);
    const played = await openTab();
    await played.storage.saveEmulatorStateSlot({
      data: new Uint8Array([7]),
      gameId: SHA1,
      gameName: SHA1,
      label: "game.sfc",
      slot: 2,
    });
    await importSave([5, 6]);
    played.saveInGame([3, 4]);
    await played.stop();
    expect(await stored(COPY)).toEqual([3, 4]);

    expect(await adoptEmulatorSave(shared, [SHA1])).toBe(shared);
    await deleteEmulatorSave(COPY);
    expect(Array.from((await readEmulatorStateSlotData(shared, 2))?.data ?? [])).toEqual([7]);
  });

  it("stays when the running game saves too, and that save goes to one copy beside it", async () => {
    await importSave([1, 2]);
    await importEmulatorSavePart({ data: new Uint8Array([9]), part: "state", sha1: SHA1 });
    const first = await openTab();
    const second = await openTab();
    first.saveInGame([3, 4]);
    await first.hide();
    second.saveInGame([5, 6]);
    await second.hide();
    expect(await stored()).toEqual([3, 4]);
    expect(await readEmulatorSave(COPY)).toMatchObject({
      label: "game.sfc (conflicting copy)",
      sram: new Uint8Array([5, 6]),
      state: new Uint8Array([9]),
    });

    second.saveInGame([7, 8]);
    await second.hide();
    second.saveInGame([8, 9]);
    await second.stop();
    first.saveInGame([4, 5]);
    await first.hide();
    expect([await stored(), await stored(COPY), await stored(`${COPY}-1`)]).toEqual([[4, 5], [8, 9], undefined]);
  });

  it("stays when a game that saved is stopped, which keeps that save as a copy", async () => {
    await importSave([1, 2]);
    const player = await openTab();
    player.saveInGame([3, 4]);
    await importSave([5, 6]);
    await player.stop();
    expect([await stored(), await stored(COPY)]).toEqual([
      [5, 6],
      [3, 4],
    ]);
  });

  it("stays beside the copies of two other tabs", async () => {
    await importSave([1, 2]);
    const tabs = [await openTab(), await openTab()];
    await importSave([9, 8]);
    for (const [index, tab] of tabs.entries()) {
      tab.saveInGame([index, 7]);
      await tab.hide();
    }
    expect([await stored(), await stored(COPY), await stored(`${COPY}-1`)]).toEqual([
      [9, 8],
      [0, 7],
      [1, 7],
    ]);
  });

  it("is what the player saves to again once the player has loaded it", async () => {
    await importSave([1, 2]);
    const player = await openTab();
    player.saveInGame([3, 4]);
    await importSave([5, 6]);
    await player.hide();
    await player.loadSave();
    expect(Array.from(player.memory())).toEqual([5, 6]);
    player.saveInGame([7, 8]);
    await player.hide();
    expect([await stored(), await stored(COPY)]).toEqual([
      [7, 8],
      [3, 4],
    ]);
  });

  it("stays deleted unless the game saved something new", async () => {
    await importSave([1, 2]);
    const player = await openTab();
    await deleteEmulatorSave(SHA1);
    await player.hide();
    expect(await stored()).toBeUndefined();
    player.saveInGame([3, 4]);
    await player.hide();
    expect(await stored()).toEqual([3, 4]);
  });

  it("keeps both PlayStation 2 cards when two games save to the shared card", async () => {
    const card = (first: number, second: number) => {
      const bytes = new Uint8Array(8_650_752);
      bytes.set([first, second]);
      return bytes;
    };
    await importPs2MemoryCard(card(1, 1));
    const ps2 = { core: "tabstationtoo", saveId: PS2_MEMORY_CARD_ID };
    const first = await openTab(ps2);
    const second = await openTab(ps2);
    const idle = await openTab(ps2);
    first.saveInGame(card(2, 1));
    await first.hide();
    second.saveInGame(card(1, 2));
    await second.hide();
    await idle.hide();
    await vi.waitFor(async () => expect(await stored(`${PS2_MEMORY_CARD_ID}-conflict`)).toEqual([1, 2]));
    expect(await stored(PS2_MEMORY_CARD_ID)).toEqual([2, 1]);
  });
});

describe("a stored save that only its own game changes", () => {
  it("stays when the tab is hidden before the game has loaded it", async () => {
    await importSave([1, 2]);
    const player = await openTab({ hideAtStart: true });
    expect(Array.from(player.memory())).toEqual([1, 2]);
    expect([await stored(), await stored(COPY)]).toEqual([[1, 2], undefined]);
  });

  it("takes each of several quick saves without a copy", async () => {
    await importSave([1, 2]);
    const player = await openTab();
    for (const value of [3, 4, 5]) {
      player.saveInGame([value, 0]);
      player.gameManager.saveSaveFiles();
    }
    await settle();
    await settle();
    expect([await stored(), await stored(COPY)]).toEqual([[5, 0], undefined]);
  });

  it("takes the first real save after another tab stored blank memory", async () => {
    const idle = await openTab();
    const player = await openTab();
    // Only memory that a game changed is stored, so this one erases it to another value.
    idle.saveInGame([0, 0]);
    await idle.hide();
    expect(await stored()).toEqual([0, 0]);
    player.saveInGame([3, 4]);
    await player.hide();
    await idle.hide();
    expect([await stored(), await stored(COPY)]).toEqual([[3, 4], undefined]);
  });
});

describe("a stored save that could not be read as its game started", () => {
  /** Storage fails through every read retry, then works again. */
  const openUnread = async (options: Parameters<typeof openTab>[0] = {}) => {
    const onReadFailed = vi.fn();
    database.failOpens(Number.POSITIVE_INFINITY);
    const player = await openTab({ ...options, onReadFailed });
    await new Promise((resolve) => setTimeout(resolve, 900));
    database.failOpens(0);
    return { ...player, onReadFailed };
  };

  it("is loaded when a later try can read it", async () => {
    await importSave([1, 2]);
    const onReadFailed = vi.fn();
    database.failOpens(1);
    const player = await openTab({ onReadFailed });
    await vi.waitFor(() => expect(Array.from(player.memory())).toEqual([1, 2]));
    player.saveInGame([3, 4]);
    await player.hide();
    expect([await stored(), await stored(COPY)]).toEqual([[3, 4], undefined]);
    expect(onReadFailed).not.toHaveBeenCalled();
  });

  it("stays, and what the game saves goes to a copy beside it", async () => {
    await importSave([1, 2]);
    const player = await openUnread();

    await player.hide();
    expect([await stored(), await stored(COPY)]).toEqual([[1, 2], undefined]);
    player.saveInGame([3, 4]);
    await player.hide();
    player.saveInGame([5, 6]);
    await player.stop();
    expect([await stored(), await stored(COPY), await stored(`${COPY}-1`)]).toEqual([[1, 2], [5, 6], undefined]);
    expect(player.onReadFailed).toHaveBeenCalledOnce();
  });

  it("does not keep the game from storing its first save when there was none", async () => {
    const player = await openUnread();
    player.saveInGame([3, 4]);
    await player.hide();
    expect([await stored(), await stored(COPY)]).toEqual([[3, 4], undefined]);
  });

  it("stays when it is the shared PlayStation 2 card, and the next game stores to it again", async () => {
    const card = (first: number) => new Uint8Array(8_650_752).fill(first, 0, 2);
    await importPs2MemoryCard(card(1));
    const ps2 = { core: "tabstationtoo", saveId: PS2_MEMORY_CARD_ID };
    const player = await openUnread(ps2);
    expect(player.memory()).toHaveLength(8_650_752);
    player.saveInGame(card(2));
    await player.hide();
    await vi.waitFor(async () => expect(await stored(`${PS2_MEMORY_CARD_ID}-conflict`)).toEqual([2, 2]));
    expect(await stored(PS2_MEMORY_CARD_ID)).toEqual([1, 1]);
    await player.stop();

    const next = await openTab(ps2);
    await vi.waitFor(() => expect(Array.from(next.memory().subarray(0, 2))).toEqual([1, 1]));
    next.saveInGame(card(3));
    await next.hide();
    await vi.waitFor(async () => expect(await stored(PS2_MEMORY_CARD_ID)).toEqual([3, 3]));
  });
});
