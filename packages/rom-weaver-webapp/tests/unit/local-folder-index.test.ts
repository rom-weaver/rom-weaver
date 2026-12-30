import { describe, expect, it } from "vitest";
import {
  indexLocalFolderRoms,
  MAX_LOCAL_FOLDER_DEPTH,
  MAX_LOCAL_FOLDER_FILES,
  searchLocalFolderEntries,
} from "../../src/storage/browser/local-folder-index.ts";
import { createFakeDirectory } from "./local-folder-fixture.ts";

const names = (entries: readonly { name: string; folder: string }[]) =>
  entries.map((entry) => `${entry.folder}${entry.name}`);

describe("indexLocalFolderRoms", () => {
  it("walks nested folders, filters to playable files, and skips hidden entries and the saves folder", async () => {
    const roms = createFakeDirectory("roms");
    roms.addFile("Game.gb");
    roms.addFile("Readme.txt");
    roms.addFile("Archive.rar");
    roms.addFile("Disc.cue");
    roms.addFile("Multi.m3u");
    roms.addFile(".hidden.gb");
    roms.addFile("._AppleDouble.gb");
    roms.addFile(".git/config.gb");
    roms.addFile("nested/Other.sfc");
    const saves = roms.addDirectory("saves");
    saves.addFile("Synced.gb");

    const result = await indexLocalFolderRoms(roms.handle, { savesHandle: saves.handle });
    expect(names(result.entries)).toEqual(["Game.gb", "nested/Other.sfc"]);
    expect(result.entries[0]).toMatchObject({
      folder: "",
      name: "Game.gb",
      relativePath: "Game.gb",
      stemCollision: false,
    });
    expect(result).toMatchObject({ truncatedByDepth: false, truncatedByFiles: false });
  });

  it("caps folder depth and reports depth truncation", async () => {
    const roms = createFakeDirectory("roms");
    const atLimit = `${Array.from({ length: MAX_LOCAL_FOLDER_DEPTH }, (_, index) => `d${index + 1}`).join("/")}/deep.gb`;
    const pastLimit = `${Array.from({ length: MAX_LOCAL_FOLDER_DEPTH + 1 }, (_, index) => `e${index + 1}`).join("/")}/too-deep.gb`;
    roms.addFile(atLimit);
    roms.addFile(pastLimit);
    const result = await indexLocalFolderRoms(roms.handle);
    expect(names(result.entries)).toEqual([atLimit]);
    expect(result.truncatedByDepth).toBe(true);
    expect(result.truncatedByFiles).toBe(false);
  });

  it("caps the number of playable files and reports file truncation", async () => {
    const roms = createFakeDirectory("roms");
    for (let index = 0; index < MAX_LOCAL_FOLDER_FILES; index += 1) {
      roms.addFile(`game-${index}.gb`);
    }
    roms.addFile("one-too-many.gb");
    const result = await indexLocalFolderRoms(roms.handle);
    expect(result.entries).toHaveLength(MAX_LOCAL_FOLDER_FILES);
    expect(result.truncatedByFiles).toBe(true);
    expect(result.entries.some((entry) => entry.name === "one-too-many.gb")).toBe(false);
  });

  it("marks NFC case-folded stem collisions across files and folders", async () => {
    const roms = createFakeDirectory("roms");
    roms.addFile("Game.gb");
    roms.addFile("game.gbc");
    roms.addFile("Caf\u00e9.gb");
    roms.addFile("Cafe\u0301.gb");
    roms.addFile("A/Same.gb");
    roms.addFile("a/Same.gb");
    roms.addFile("A/unique.gb");
    roms.addFile("B/unique.gb");

    const result = await indexLocalFolderRoms(roms.handle);
    const byPath = new Map(result.entries.map((entry) => [entry.relativePath, entry]));
    expect(byPath.get("Game.gb")?.stemCollision).toBe(true);
    expect(byPath.get("game.gbc")?.stemCollision).toBe(true);
    expect(byPath.get("Caf\u00e9.gb")?.stemCollision).toBe(true);
    expect(byPath.get("Cafe\u0301.gb")?.stemCollision).toBe(true);
    expect(byPath.get("A/Same.gb")?.stemCollision).toBe(true);
    expect(byPath.get("a/Same.gb")?.stemCollision).toBe(true);
    expect(byPath.get("A/unique.gb")?.stemCollision).toBe(false);
    expect(byPath.get("B/unique.gb")?.stemCollision).toBe(false);
  });

  it("stops when its AbortSignal is aborted", async () => {
    const roms = createFakeDirectory("roms");
    roms.addFile("one.gb");
    roms.addFile("two.gb");
    const aborted = new AbortController();
    aborted.abort();
    await expect(indexLocalFolderRoms(roms.handle, { signal: aborted.signal })).rejects.toMatchObject({
      name: "AbortError",
    });

    const controller = new AbortController();
    const originalValues = roms.handle.values.bind(roms.handle);
    const slowHandle = {
      values: () =>
        (async function* () {
          for await (const entry of originalValues()) {
            controller.abort();
            yield entry;
          }
        })(),
    } as unknown as FileSystemDirectoryHandle;
    await expect(indexLocalFolderRoms(slowHandle, { signal: controller.signal })).rejects.toMatchObject({
      name: "AbortError",
    });
  });

  it("indexes and searches a few thousand entries promptly", async () => {
    const roms = createFakeDirectory("roms");
    for (let folder = 0; folder < 21; folder += 1) {
      for (let file = 0; file < 100; file += 1) {
        roms.addFile(`folder-${folder}/game-${folder}-${file}.gb`);
      }
    }
    const started = performance.now();
    const result = await indexLocalFolderRoms(roms.handle);
    const found = searchLocalFolderEntries(result.entries, "game-20-99");
    const elapsedMs = performance.now() - started;
    expect(result.entries).toHaveLength(2100);
    expect(found.map((entry) => entry.relativePath)).toEqual(["folder-20/game-20-99.gb"]);
    expect(elapsedMs).toBeLessThan(1500);
  });
});

describe("searchLocalFolderEntries", () => {
  const entries = [
    {
      folder: "SNES/",
      handle: {} as FileSystemFileHandle,
      name: "Zelda.gb",
      relativePath: "SNES/Zelda.gb",
      stemCollision: false,
    },
    {
      folder: "Ports/Mario/",
      handle: {} as FileSystemFileHandle,
      name: "Kart.gb",
      relativePath: "Ports/Mario/Kart.gb",
      stemCollision: false,
    },
    {
      folder: "SNES/",
      handle: {} as FileSystemFileHandle,
      name: "Super Mario World.gb",
      relativePath: "SNES/Super Mario World.gb",
      stemCollision: false,
    },
  ];

  it("returns every entry for an empty query and ranks name matches ahead of folder matches", () => {
    expect(searchLocalFolderEntries(entries, "")).toEqual(entries);
    expect(names(searchLocalFolderEntries(entries, "mario"))).toEqual([
      "SNES/Super Mario World.gb",
      "Ports/Mario/Kart.gb",
    ]);
  });

  it("requires every word to match", () => {
    expect(names(searchLocalFolderEntries(entries, "mario world"))).toEqual(["SNES/Super Mario World.gb"]);
    expect(names(searchLocalFolderEntries(entries, "mario zelda"))).toEqual([]);
  });
});
