import { cleanup, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { addEntry, disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { buildPbp, buildPbpDiscBytes } from "../wasm/pbp-fixture.mjs";
import { showPlayer } from "./emulator-core-controls.js";

beforeEach(showPlayer);

afterEach(() => {
  cleanup();
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
});

const currentPlayer = () => document.querySelector("#emulator-test-player iframe")?.contentWindow;

/** One directory record of the disc's ISO 9660 file system. */
const directoryRecord = (name, sector) => {
  const record = new Uint8Array(34 + name.length - (name.length % 2 === 0 ? 0 : 1));
  record[0] = record.length;
  record[2] = sector;
  record[11] = 8;
  record[32] = name.length;
  record.set(new TextEncoder().encode(name), 33);
  return record;
};

/** A raw CD image with only what the core reads to accept it: a volume, `SYSTEM.CNF` and the program it names. */
const buildBootableDisc = () => {
  const iso = buildPbpDiscBytes(32, 7);
  const data = (sector) => {
    const bytes = iso.subarray(sector * 2352 + 24, sector * 2352 + 24 + 2048);
    bytes.fill(0);
    return bytes;
  };
  const volume = data(16);
  volume.set([1, ...new TextEncoder().encode("CD001"), 1]);
  volume[80] = 32;
  volume.set(directoryRecord("\0", 18), 156);
  const root = data(18);
  root.set(directoryRecord("SYSTEM.CNF;1", 19));
  root.set(directoryRecord("SLUS_000.01;1", 20), root[0]);
  data(19).set(new TextEncoder().encode("BOOT = cdrom:\\SLUS_000.01;1\r\n"));
  data(20).set(new TextEncoder().encode("PS-X EXE"));
  return iso;
};

// The disc boots no real program. It shows which files reach the core, and that the core loads the playlist.
test("a PlayStation .pbp reaches the core as its playlist, cue sheets and tracks", { timeout: 120_000 }, async () => {
  const disc = { discId: "SLUS00001", iso: buildBootableDisc() };
  const game = new File([buildPbp([disc, disc])], "Game.pbp");
  addEntry({
    id: "pbp",
    artifact: { getBlob: async () => game, dispose: () => Promise.resolve() },
    checksum: "e".repeat(40),
    core: "psx",
    fileName: game.name,
    sizeBytes: game.size,
    source: "apply",
  });
  render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(EmulatorTestView)));
  await expect.poll(() => currentPlayer()?.__romWeaverGameStarted, { timeout: 90_000 }).toBe(true);

  const { FS } = currentPlayer().EJS_emulator.gameManager;
  const walk = (dir) =>
    FS.readdir(dir)
      .filter((name) => ![".", "..", "dev", "proc"].includes(name))
      .flatMap((name) => {
        const path = `${dir === "/" ? "" : dir}/${name}`;
        return FS.isDir(FS.stat(path).mode) ? walk(path) : [path];
      });
  const files = walk("/").filter((path) => /\.(zip|m3u|cue|bin)$/i.test(path));
  const manager = currentPlayer().EJS_emulator.gameManager;
  console.log("core files", JSON.stringify(files), "disks", manager.getDiskCount(), manager.getSaveFilePath());
  for (const [extension, count] of [
    ["zip", 0],
    ["m3u", 1],
    ["cue", 2],
    ["bin", 2],
  ]) {
    expect(files.filter((name) => name.endsWith(`.${extension}`))).toHaveLength(count);
  }
  await expect.poll(() => manager.getDiskCount(), { timeout: 10_000 }).toBe(2);
  // The cache is off, so the player must not hash the game for a key.
  expect(currentPlayer().EJS_emulator.storageCache.generateCacheKey(new Uint8Array(1))).toMatch(/^temp-/);
  const menuBar = currentPlayer().document.querySelector(".ejs_menu_bar");
  expect([...menuBar.classList]).toContain("ejs_menu_bar_hidden");
});
