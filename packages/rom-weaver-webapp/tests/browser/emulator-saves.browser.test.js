import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { page } from "vitest/browser";
import { afterEach, expect, it, vi } from "vitest";
import { triggerBrowserDownload } from "../../src/platform/browser/browser-download.ts";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { exportAllEmulatorSaves, extractEmulatorSaveExports } from "../../src/storage/browser/emulator-save-export.ts";
import {
  createEmulatorSaveExport,
  importEmulatorSave,
  loadEmulatorSaveSlots,
  readEmulatorStateSlotData,
  saveEmulatorStateSlot,
  deleteEmulatorSave,
  clearEmulatorSavePreview,
  setEmulatorSavePreview,
  registerEmulatorSaveBridge,
  importEmulatorSavePart,
  listEmulatorSaves,
  saveEmulatorSram,
  writeEmulatorSave,
} from "../../src/storage/browser/emulator-saves.ts";
import { EmulatorSavesPanel } from "../../src/webapp/components/emulator-saves-panel.tsx";

vi.mock("../../src/platform/browser/browser-download.ts", () => ({ triggerBrowserDownload: vi.fn() }));

const sha1 = "0123456789abcdef0123456789abcdef01234567";
const original = {
  gameId: sha1,
  gameName: sha1,
  label: "Known ROM.nes",
  state: new Uint8Array([1]),
  sram: new Uint8Array([2]),
};
const readSave = async () => (await listEmulatorSaves()).find((record) => record.gameId === sha1);
const readSaveById = async (gameId) => (await listEmulatorSaves()).find((record) => record.gameId === gameId);

afterEach(async () => {
  vi.restoreAllMocks();
  await deleteEmulatorSave(sha1);
  for (const record of await listEmulatorSaves()) {
    if (record.gameId.startsWith(sha1)) await deleteEmulatorSave(record.gameId);
  }
});

it("keeps the in-game save in IndexedDB when a backup contains only a state", async () => {
  const sram = new Uint8Array([2, 0]);
  await writeEmulatorSave({ ...original, sram });
  const { updatedAt } = await readSave();
  const state = new Uint8Array([3, 4]);
  await importEmulatorSave(createEmulatorSaveExport({ ...original, state, sram: undefined }).blob);
  expect(await readSave()).toMatchObject({ state, sram, updatedAt });
  expect((await readSave()).recent).toBeUndefined();
});

it("restores a conflict slot only over an older state and leaves omitted slots intact", async () => {
  const gameId = sha1 + "-conflict";
  await writeEmulatorSave({ ...original, gameId });
  await saveEmulatorStateSlot({ ...original, gameId, slot: 1, savedAt: 20, data: original.state });
  const { blob } = createEmulatorSaveExport(await loadEmulatorSaveSlots(await readSaveById(gameId)));
  const data = new Uint8Array([7]);
  const thumbnail = new Uint8Array([8]);
  await saveEmulatorStateSlot({ ...original, slot: 1, savedAt: 10, data });
  await importEmulatorSave(blob);
  expect(await readEmulatorStateSlotData(sha1, 1)).toMatchObject({ data: original.state, savedAt: 20 });
  for (const slot of [1, 3]) await saveEmulatorStateSlot({ ...original, slot, savedAt: 30, data, thumbnail });
  await importEmulatorSave(blob);
  for (const slot of [1, 3]) {
    expect(await readEmulatorStateSlotData(sha1, slot)).toEqual({ data, savedAt: 30, thumbnail });
  }
});

it("migrates CHD aliases atomically while concurrent imports retain both new save parts", async () => {
  await writeEmulatorSave({ ...original, gameId: `${sha1}.chd`, gameName: `${sha1}.chd`, updatedAt: 1 });
  await Promise.all([
    importEmulatorSavePart({ data: new Uint8Array([10, 11]), part: "state", sha1 }),
    importEmulatorSavePart({ data: new Uint8Array([20, 21]), part: "sram", sha1 }),
  ]);
  expect(await readSave()).toMatchObject({
    gameId: sha1,
    gameName: sha1,
    label: original.label,
    state: new Uint8Array([10, 11]),
    sram: new Uint8Array([20, 21]),
  });
  expect(await readSaveById(`${sha1}.chd`)).toBeUndefined();
});

it("preserves conflicting legacy CHD bytes without resurrecting a deleted canonical save", async () => {
  await writeEmulatorSave({ ...original, gameId: `${sha1}.chd`, gameName: `${sha1}.chd`, updatedAt: 1 });
  await writeEmulatorSave({ ...original, state: new Uint8Array([3]), updatedAt: 2 });
  expect(await readSave()).toMatchObject({ state: new Uint8Array([3]) });
  expect(await readSaveById(`${sha1}.chd-conflict`)).toMatchObject({
    gameName: `${sha1}.chd`,
    state: original.state,
    sram: original.sram,
  });
  await deleteEmulatorSave(sha1);
  expect(await readSave()).toBeUndefined();
});

it("atomically merges concurrent state and SRAM imports in real IndexedDB", async () => {
  await writeEmulatorSave({ ...original, updatedAt: 1 });
  await Promise.all([
    importEmulatorSavePart({ data: new Uint8Array([10, 11]), part: "state", sha1 }),
    importEmulatorSavePart({ data: new Uint8Array([20, 21]), part: "sram", sha1 }),
  ]);
  expect(await readSave()).toMatchObject({
    gameName: original.gameName,
    label: original.label,
    state: new Uint8Array([10, 11]),
    sram: new Uint8Array([20, 21]),
  });
});

it("rejects an aborted save transaction and retains both previously saved parts", async () => {
  await writeEmulatorSave({ ...original, updatedAt: 1 });
  const put = Reflect.get(IDBObjectStore.prototype, "put");
  vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(function (value, key) {
    const request = put.call(this, value, key);
    this.transaction.abort();
    return request;
  });
  await expect(importEmulatorSavePart({ data: new Uint8Array([10, 11]), part: "state", sha1 })).rejects.toThrow();
  expect(await readSave()).toMatchObject(original);
});

const players = [];
const createPlayer = async ({ opaque = false, gameId = sha1 } = {}) => {
  const frame = document.createElement("iframe");
  if (opaque) frame.setAttribute("sandbox", "allow-scripts");
  frame.srcdoc = `<script>
    window.addEventListener("message", (event) => {
      if (event.source !== parent) return;
      if (event.data.command === "send") parent.postMessage(event.data.message, "*");
      if (event.data.source === "rom-weaver-emulator") parent.postMessage({ reply: event.data }, "*");
    });
  </script>`;
  const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
  document.body.append(frame);
  await loaded;
  const replies = [];
  const onReply = (event) => {
    if (event.source === frame.contentWindow && event.data?.reply) replies.push(event.data.reply);
  };
  window.addEventListener("message", onReply);
  const unregister = registerEmulatorSaveBridge(frame, gameId);
  const player = {
    frame,
    replies,
    unregister,
    send: (kind, extra = {}) =>
      frame.contentWindow.postMessage(
        {
          command: "send",
          message: { source: "rom-weaver-emulator", gameId, gameName: gameId, kind, ...extra },
        },
        "*",
      ),
    dispose: () => {
      unregister();
      window.removeEventListener("message", onReply);
      frame.remove();
    },
  };
  players.push(player);
  return player;
};

afterEach(() => {
  for (const player of players.splice(0)) player.dispose();
  clearEmulatorSavePreview(sha1);
});

it("retains concurrent emulator bridge saves and their display metadata", async () => {
  await writeEmulatorSave({ ...original, updatedAt: 1 });
  const player = await createPlayer();
  player.send("save-state", { data: new Uint8Array([30, 31]), gameLabel: "Playing ROM.nes" });
  player.send("save-sram", { data: new Uint8Array([40, 41]), gameLabel: "Playing ROM.nes" });
  await expect.poll(readSave).toMatchObject({
    gameName: sha1,
    label: "Playing ROM.nes",
    state: new Uint8Array([30, 31]),
    sram: new Uint8Array([40, 41]),
  });
  player.send("request-load-state");
  player.send("request-load-sram");
  await expect.poll(() => player.replies.length).toBe(2);
  expect(player.replies).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: "load-state", data: new Uint8Array([30, 31]) }),
      expect.objectContaining({ kind: "load-sram", data: new Uint8Array([40, 41]) }),
    ]),
  );
});

it("keeps both saves when two players of one game save at the same moment", async () => {
  await writeEmulatorSave({ ...original, updatedAt: 1 });
  const pair = [await createPlayer(), await createPlayer()];
  for (const player of pair) player.send("request-load-sram");
  await expect.poll(() => pair.map(({ replies }) => replies.length)).toEqual([1, 1]);
  pair[0].send("save-sram", { data: new Uint8Array([40, 41]) });
  pair[1].send("save-sram", { data: new Uint8Array([50, 51]) });
  await expect.poll(() => readSaveById(`${sha1}-conflict`)).toBeDefined();
  // Either player can be first. The other one's save MUST be in the copy.
  const saves = [await readSave(), await readSaveById(`${sha1}-conflict`)];
  expect(new Set(saves.map(({ sram }) => sram[0]))).toEqual(new Set([40, 50]));
  expect(saves[0].state).toEqual(original.state);
  expect(await readSaveById(`${sha1}-conflict-1`)).toBeUndefined();
});

it("rejects other frames and games and revokes a stopped player's preview access", async () => {
  await writeEmulatorSave({ ...original, updatedAt: 1 });
  setEmulatorSavePreview(sha1, new Uint8Array([17, 42, 99]));
  const player = await createPlayer();
  const foreign = await createPlayer({ gameId: "b".repeat(40) });
  foreign.send("request-load-sram", { gameId: sha1 });
  foreign.send("save-state", { gameId: sha1, data: new Uint8Array([99]) });
  player.send("request-load-state", { gameId: "b".repeat(40) });
  player.send("request-load-sram");
  await expect.poll(() => player.replies.length).toBe(1);
  expect(player.replies[0].data).toEqual(new Uint8Array([17, 42, 99]));
  expect(foreign.replies).toEqual([]);
  expect(await readSave()).toMatchObject(original);
  player.unregister();
  player.send("request-load-sram");
  player.send("save-state", { data: new Uint8Array([99]) });
  const replacement = await createPlayer();
  replacement.send("request-load-sram");
  await expect.poll(() => replacement.replies.length).toBe(1);
  expect(player.replies).toHaveLength(1);
  expect(await readSave()).toMatchObject(original);
});

it("loads and saves through a registered opaque sandbox without trusting another opaque frame", async () => {
  await writeEmulatorSave({ ...original, updatedAt: 1 });
  const player = await createPlayer({ opaque: true });
  const foreign = await createPlayer({ opaque: true, gameId: "b".repeat(40) });
  foreign.send("request-load-sram", { gameId: sha1 });
  foreign.send("save-sram", { gameId: sha1, data: new Uint8Array([99]) });
  player.send("save-sram", { data: new Uint8Array([4, 5]) });
  await expect.poll(readSave).toMatchObject({ sram: new Uint8Array([4, 5]) });
  player.send("request-load-sram");
  await expect.poll(() => player.replies.length).toBe(1);
  expect(player.replies[0].data).toEqual(new Uint8Array([4, 5]));
  expect(foreign.replies).toEqual([]);
});

it.each(["row", "delete question"])("exports the newest stored save from the %s of an open panel", async (from) => {
  await writeEmulatorSave({ ...original, updatedAt: 1 });
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  try {
    root.render(createElement(RomWeaverSettingsProvider, null, createElement(EmulatorSavesPanel)));
    await expect.element(page.getByText(original.label)).toBeVisible();
    await saveEmulatorSram({ data: new Uint8Array([7, 8]), gameId: sha1, gameName: sha1, label: original.label });
    vi.mocked(triggerBrowserDownload).mockClear();

    if (from === "delete question") await page.getByRole("button", { name: "Delete" }).click();
    const scope = from === "row" ? page : page.getByRole("dialog");
    await scope.getByRole("button", { exact: true, name: "Export" }).click();

    await expect.poll(() => vi.mocked(triggerBrowserDownload).mock.calls.length).toBe(1);
    const [blob, name] = vi.mocked(triggerBrowserDownload).mock.calls[0];
    const [backup] = await extractEmulatorSaveExports(new File([blob], name));
    expect(JSON.parse(await backup.blob.text()).sram).toBe(btoa("\u0007\u0008"));
  } finally {
    root.unmount();
    container.remove();
  }
});

it("exports every game into one ZIP that can be read back", async () => {
  const ids = [sha1, `${sha1.slice(0, -1)}8`];
  try {
    for (const [index, gameId] of ids.entries()) {
      await writeEmulatorSave({
        ...original,
        gameId,
        gameName: gameId,
        sram: new Uint8Array([index + 20]),
        updatedAt: 1,
      });
    }
    const backups = await extractEmulatorSaveExports((await exportAllEmulatorSaves()).blob);
    const saves = await Promise.all(backups.map(async ({ blob }) => JSON.parse(await blob.text())));
    expect(new Set(saves.map(({ gameId }) => gameId))).toEqual(new Set(ids));
    expect(new Set(saves.map(({ sram }) => JSON.stringify(sram))).size).toBe(2);
  } finally {
    await deleteEmulatorSave(ids[1]);
  }
});
