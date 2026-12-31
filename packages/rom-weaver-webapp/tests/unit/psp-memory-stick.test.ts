// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  configureEmulatorSaveStorage,
  deleteEmulatorSave,
  PSP_MEMORY_STICK_ID,
  PSP_SAVEDATA_DIR,
  readEmulatorSave,
  saveEmulatorSram,
} from "../../src/storage/browser/emulator-saves.ts";
import {
  capturePspMemoryStick,
  installPspMemoryStickHost,
  type PspSaveFile,
  type PspStickPlayer,
} from "../../src/storage/browser/psp-memory-stick.ts";
import { captureGameCubeCards } from "../../src/storage/browser/player-fs.ts";
import { createStoredZip, readStoredZip } from "../../src/storage/shared/stored-zip.ts";
import { createFakeIndexedDb, gameCubeCard } from "./local-folder-fixture.ts";

const COPY_ID = `${PSP_MEMORY_STICK_ID}-conflict`;
const file = (path: string, value: string): PspSaveFile => ({ bytes: new TextEncoder().encode(value), path });
const contents = (files: readonly PspSaveFile[] | null | undefined) =>
  files?.map(({ path, bytes }) => `${path}=${new TextDecoder().decode(bytes)}`);
const storedFiles = async (gameId = PSP_MEMORY_STICK_ID) => {
  const sram = (await readEmulatorSave(gameId))?.sram;
  return sram ? contents(readStoredZip(sram)) : undefined;
};
/** A stick that another device made, as a sync stores it. */
const storeStick = (files: PspSaveFile[]) =>
  saveEmulatorSram({
    data: createStoredZip(files),
    gameId: PSP_MEMORY_STICK_ID,
    gameName: PSP_MEMORY_STICK_ID,
    label: "Stick",
  });
/** What one mounted player gets from the page. */
const openPlayer = () => {
  installPspMemoryStickHost();
  return (
    globalThis as unknown as { __romWeaverPspMemoryStick: { open: () => PspStickPlayer } }
  ).__romWeaverPspMemoryStick.open();
};
const loadPspMemoryStick = (files: PspSaveFile[]) => openPlayer().load(files);

let playerFs: ReturnType<typeof createFakeIndexedDb>;
const seedPlayerFile = (path: string, value?: string) =>
  playerFs.seed("/data/saves", "FILE_DATA", {
    key: path,
    value: value === undefined ? { mode: 16_877 } : { contents: new TextEncoder().encode(value) },
  });

beforeEach(() => {
  playerFs = createFakeIndexedDb();
  vi.stubGlobal("indexedDB", playerFs.factory);
  vi.stubGlobal("IDBKeyRange", { bound: () => undefined });
  configureEmulatorSaveStorage(true);
});

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("PSP memory stick", () => {
  it("stores the player's save files and leaves matching files as they are", async () => {
    const files = [file("GAME/DATA.BIN", "one")];
    expect(await loadPspMemoryStick([...files, file("loose.txt", "x")])).toBeNull();
    expect(await storedFiles()).toEqual(["GAME/DATA.BIN=one"]);
    expect(await loadPspMemoryStick(files)).toBeNull();
    expect(await readEmulatorSave(COPY_ID)).toBeUndefined();
  });

  it("keeps the player's files as one conflicting copy when the stored stick is from elsewhere", async () => {
    await storeStick([file("OTHER/DATA.BIN", "theirs")]);
    const player = openPlayer();
    const plan = await player.load([file("GAME/DATA.BIN", "mine")]);
    expect(contents(plan?.write)).toEqual(["OTHER/DATA.BIN=theirs"]);
    expect(plan?.remove).toEqual(["GAME/DATA.BIN"]);
    expect(await storedFiles()).toEqual(["OTHER/DATA.BIN=theirs"]);
    expect(await storedFiles(COPY_ID)).toEqual(["GAME/DATA.BIN=mine"]);

    await player.changed([file("GAME/DATA.BIN", "mine again")]);
    expect(await storedFiles()).toEqual(["OTHER/DATA.BIN=theirs"]);
    expect(await storedFiles(COPY_ID)).toEqual(["GAME/DATA.BIN=mine again"]);
    expect(await readEmulatorSave(`${COPY_ID}-1`)).toBeUndefined();
  });

  it("replaces the stored stick when only the player's files changed", async () => {
    const player = openPlayer();
    await player.load([file("GAME/DATA.BIN", "one")]);
    await player.changed([file("GAME/DATA.BIN", "two")]);
    expect(await storedFiles()).toEqual(["GAME/DATA.BIN=two"]);
    expect(await readEmulatorSave(COPY_ID)).toBeUndefined();
  });

  it("keeps the second of two players' saves as a conflicting copy, and ignores its old files", async () => {
    await storeStick([file("GAME/DATA.BIN", "start")]);
    const [first, second] = [openPlayer(), openPlayer()];
    for (const player of [first, second]) {
      const plan = await player.load([]);
      player.applied(plan?.hash ?? "");
    }
    await first.changed([file("GAME/DATA.BIN", "first")]);
    await second.changed([file("GAME/DATA.BIN", "second")]);

    expect(await storedFiles()).toEqual(["GAME/DATA.BIN=first"]);
    expect(await storedFiles(COPY_ID)).toEqual(["GAME/DATA.BIN=second"]);

    // The second tab writes what it started with back to the storage that both share.
    await first.changed([file("GAME/DATA.BIN", "first again")]);
    seedPlayerFile(`${PSP_SAVEDATA_DIR}GAME/DATA.BIN`, "start");
    await capturePspMemoryStick();
    expect(await storedFiles()).toEqual(["GAME/DATA.BIN=first again"]);
  });

  it("never replaces a stored stick with no files", async () => {
    await storeStick([file("GAME/DATA.BIN", "one")]);
    const plan = await loadPspMemoryStick([]);
    expect(contents(plan?.write)).toEqual(["GAME/DATA.BIN=one"]);
    expect(await storedFiles()).toEqual(["GAME/DATA.BIN=one"]);
    expect(await readEmulatorSave(COPY_ID)).toBeUndefined();
  });

  it("picks up the saves already in the player's storage, without a player", async () => {
    seedPlayerFile(`${PSP_SAVEDATA_DIR}GAME`);
    seedPlayerFile(`${PSP_SAVEDATA_DIR}GAME/DATA.BIN`, "old");
    await capturePspMemoryStick();
    expect(await storedFiles()).toEqual(["GAME/DATA.BIN=old"]);
  });

  it("leaves the stored stick alone while a PSP player runs", async () => {
    seedPlayerFile(`${PSP_SAVEDATA_DIR}GAME/DATA.BIN`, "lagging");
    const request = async (_: string, action: () => unknown) => action();
    const query = async () => ({ held: [{ name: "rom-weaver-psp-player" }] });
    vi.stubGlobal("navigator", { locks: { query, request } });
    await capturePspMemoryStick();
    expect(await storedFiles()).toBeUndefined();
  });

  it("warns instead of failing when the player's storage cannot be read", async () => {
    vi.stubGlobal("navigator", {
      locks: {
        query: async () => {
          throw new Error("denied");
        },
      },
    });
    await expect(capturePspMemoryStick()).resolves.toBeUndefined();
  });

  it("deletes the player's save folders with the stick, so a sync cannot bring it back", async () => {
    seedPlayerFile(`${PSP_SAVEDATA_DIR}GAME/DATA.BIN`, "old");
    seedPlayerFile("/data/saves/other.srm", "other");
    await capturePspMemoryStick();
    await deleteEmulatorSave(PSP_MEMORY_STICK_ID);
    expect([...(playerFs.records("/data/saves", "FILE_DATA")?.keys() ?? [])]).toEqual(["/data/saves/other.srm"]);
  });
});

describe("GameCube cards that only the player's storage has", () => {
  const SAVE_ID = "a".repeat(40);
  const CARD_PATH = `/data/saves/dolphin-emu/${SAVE_ID}.srm`;
  const seedCard = (bytes: Uint8Array) =>
    playerFs.seed("/data/saves", "FILE_DATA", { key: CARD_PATH, value: { contents: bytes } });

  it("stores a card with saves", async () => {
    seedCard(gameCubeCard({ save: "RWSE00", writes: 1 }));
    await captureGameCubeCards();
    expect((await readEmulatorSave(SAVE_ID))?.sram).toEqual(gameCubeCard({ save: "RWSE00", writes: 1 }));
  });

  it("leaves a card without saves, and any other file", async () => {
    seedCard(gameCubeCard({ writes: 0 }));
    await captureGameCubeCards();
    seedCard(new Uint8Array(0x8000).fill(1));
    await captureGameCubeCards();
    expect(await readEmulatorSave(SAVE_ID)).toBeUndefined();
  });

  it("never replaces the app's own save", async () => {
    const own = gameCubeCard({ save: "RWSE01", writes: 2 });
    await saveEmulatorSram({ data: own, gameId: SAVE_ID, gameName: "g", label: "Game" });
    seedCard(gameCubeCard({ save: "RWSE00", writes: 1 }));
    await captureGameCubeCards();
    expect((await readEmulatorSave(SAVE_ID))?.sram).toEqual(own);
  });
});

describe("stored zip", () => {
  it("reads back what it wrote", () => {
    const entries = [file("b/2", "two"), file("a/é", "")];
    expect(contents(readStoredZip(createStoredZip(entries)))).toEqual(["a/é=", "b/2=two"]);
  });

  it("rejects damaged bytes", () => {
    const zip = createStoredZip([file("a/1", "one")]);
    expect(readStoredZip(zip.subarray(0, zip.byteLength - 1))).toBeNull();
    const flipped = zip.slice();
    flipped[33] ^= 1;
    expect(readStoredZip(flipped)).toBeNull();
  });

  it("rejects entries that share their bytes to grow past the zip", () => {
    const zip = createStoredZip([file("a/1", "x".repeat(1_000)), file("a/2", "")]);
    const view = new DataView(zip.buffer);
    const first = view.getUint32(zip.byteLength - 6, true);
    const second = first + 46 + 3;
    zip.copyWithin(second + 16, first + 16, first + 28);
    view.setUint32(second + 42, 0, true);
    expect(readStoredZip(zip)).toBeNull();
  });

  it("is not taken as a memory stick with a path that leaves the save folder", async () => {
    await storeStick([file("../evil", "x")]);
    await expect(loadPspMemoryStick([])).rejects.toThrow("cannot be read");
  });
});
