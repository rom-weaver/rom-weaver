// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { usePlayerStateActions } from "../../src/public/react/emulator-player-actions.ts";
import { deleteEmulatorSave, saveEmulatorStateSlot } from "../../src/storage/browser/emulator-saves.ts";
import { createFakeIndexedDb } from "./local-folder-fixture.ts";
import { FakeZstdWorker, largeState, resetCodec } from "./zstd-worker-fixture.ts";

const exportSaveBytes = vi.hoisted(() => vi.fn(async (_data: Uint8Array, _name: string) => true));
vi.mock("../../src/public/react/emulator-download.ts", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  exportSaveBytes,
}));

const ID = "d".repeat(40);

afterEach(async () => {
  await deleteEmulatorSave(ID);
  vi.unstubAllGlobals();
});

it("downloads a packed slot as the core gave it", async () => {
  resetCodec();
  vi.stubGlobal("indexedDB", createFakeIndexedDb().factory);
  vi.stubGlobal("Worker", FakeZstdWorker);
  await saveEmulatorStateSlot({ data: largeState(7), gameId: ID, gameName: ID, label: "Game", slot: 2 });
  const context = { fileName: "game.z64", onFailed: vi.fn(), saveId: ID };
  const { result } = renderHook(() =>
    usePlayerStateActions(context as unknown as Parameters<typeof usePlayerStateActions>[0]),
  );
  result.current.downloadSlot(2);
  await vi.waitFor(() => expect(exportSaveBytes).toHaveBeenCalledWith(largeState(7), "game.slot2.state"));
});
