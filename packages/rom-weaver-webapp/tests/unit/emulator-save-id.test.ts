// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveEmulatorSaveId } from "../../src/public/react/components/emulator-save-id.ts";

const saves = vi.hoisted(() => ({ adoptEmulatorSave: vi.fn(), listEmulatorSaveSha1s: vi.fn() }));
vi.mock("../../src/storage/browser/emulator-saves.ts", () => saves);

const SHA1 = "a".repeat(40);
const SAMPLED = "b".repeat(40);

describe("resolveEmulatorSaveId with keepShared", () => {
  beforeEach(() => {
    localStorage.clear();
    saves.adoptEmulatorSave.mockReset().mockImplementation(async (sharedId: string) => sharedId);
  });

  it.each([
    ["moves a lone save under the other ID", [SAMPLED], [SAMPLED]],
    ["keeps the save that the shared ID already has", [SHA1, SAMPLED], []],
  ])("%s", async (_case, stored, moved) => {
    saves.listEmulatorSaveSha1s.mockResolvedValue(stored);
    await expect(resolveEmulatorSaveId(SHA1, async () => [SAMPLED], { keepShared: true })).resolves.toBe(SHA1);
    expect(saves.adoptEmulatorSave).toHaveBeenCalledWith(SHA1, moved);
  });
});
