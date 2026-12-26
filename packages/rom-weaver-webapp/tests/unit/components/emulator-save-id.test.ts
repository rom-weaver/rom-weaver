// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";
import { createEmulatorGameIdentity } from "../../../src/public/react/components/emulator-document.ts";
import { resolveEmulatorSaveId } from "../../../src/public/react/components/emulator-save-id.ts";

const saves = vi.hoisted(() => ({ adopt: vi.fn(), list: vi.fn() }));

vi.mock("../../../src/storage/browser/emulator-saves.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/storage/browser/emulator-saves.ts")>()),
  adoptEmulatorSave: saves.adopt,
  listEmulatorSaveSha1s: saves.list,
}));

const shared = "a".repeat(40);
const own = "b".repeat(40);
const other = "c".repeat(40);

const settingsKey = (checksum: string, core: string, fileName: string) => {
  const { gameId, gameName } = createEmulatorGameIdentity({ checksum, core, fileName });
  return `ejs-${gameId}-${core}-${gameName}-settings`;
};

beforeEach(() => {
  localStorage.clear();
  saves.adopt.mockReset().mockImplementation(async (sharedId: string) => sharedId);
  saves.list.mockReset().mockResolvedValue([]);
});

it("does not read the file's own IDs while no other game has a save or settings", async () => {
  const readSaveIds = vi.fn(async () => [own, shared]);
  saves.list.mockResolvedValue([shared]);
  localStorage.setItem(settingsKey(shared, "psx", "game.chd"), "shared");
  await expect(resolveEmulatorSaveId(shared, readSaveIds)).resolves.toBe(shared);
  expect(readSaveIds).not.toHaveBeenCalled();
  expect(saves.adopt).not.toHaveBeenCalled();
});

it("hands over only the file's own IDs that have a save", async () => {
  saves.list.mockResolvedValue([own, shared]);
  saves.adopt.mockResolvedValue(own);
  await expect(resolveEmulatorSaveId(shared, async () => [other, own, shared])).resolves.toBe(own);
  expect(saves.adopt).toHaveBeenCalledExactlyOnceWith(shared, [own]);
});

it("copies the controls that EmulatorJS stored under the file's own ID, and never replaces newer ones", async () => {
  localStorage.setItem(settingsKey(own, "psx", "game.chd"), "chd controls");
  localStorage.setItem(settingsKey(own, "psx", "game.bin"), "old bin controls");
  localStorage.setItem(settingsKey(shared, "psx", "game.bin"), "new bin controls");
  localStorage.setItem(settingsKey(other, "psx", "other.chd"), "another game");
  await expect(resolveEmulatorSaveId(shared, async () => [own, shared])).resolves.toBe(shared);
  expect(localStorage.getItem(settingsKey(shared, "psx", "game.chd"))).toBe("chd controls");
  expect(localStorage.getItem(settingsKey(shared, "psx", "game.bin"))).toBe("new bin controls");
  expect(localStorage.length).toBe(5);
});

it("leaves the settings alone when the file keeps its own save", async () => {
  saves.list.mockResolvedValue([own, shared]);
  saves.adopt.mockResolvedValue(own);
  localStorage.setItem(settingsKey(own, "psx", "game.chd"), "chd controls");
  await resolveEmulatorSaveId(shared, async () => [own, shared]);
  expect(localStorage.length).toBe(1);
});

it("plays under the shared ID when save storage is unavailable", async () => {
  saves.list.mockRejectedValue(new Error("blocked"));
  await expect(resolveEmulatorSaveId(shared, async () => [own, shared])).resolves.toBe(shared);
});

it("goes on using a save that could not be moved", async () => {
  saves.list.mockResolvedValue([own]);
  saves.adopt.mockRejectedValue(new Error("quota"));
  await expect(resolveEmulatorSaveId(shared, async () => [own, shared])).resolves.toBe(own);
});
