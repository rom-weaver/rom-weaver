import { afterEach, describe, expect, it, vi } from "vitest";
import { readSaveExport, saveExportedFile, subscribeSaveExport } from "../../src/lib/remote/save-export.ts";

vi.mock("../../src/lib/alpha-tools.ts", () => ({ areAlphaToolsEnabled: () => true }));
vi.mock("../../src/lib/remote/remote-server.ts", () => ({
  canSaveToRemoteServer: () => true,
  readRemoteServer: () => null,
}));

const exportSave = (name: string) => saveExportedFile(new Blob([name]), name);

afterEach(() => readSaveExport()?.settle(false));

describe("save export choice", () => {
  it("tells listeners about each export until they leave", () => {
    const listener = vi.fn();
    const leave = subscribeSaveExport(listener);
    void exportSave("a.srm");
    expect(readSaveExport()?.fileName).toBe("a.srm");
    readSaveExport()?.settle(true);
    expect(readSaveExport()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
    leave();
    void exportSave("b.srm");
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("gives up an earlier export for a newer one, which a late answer does not close", async () => {
    const gaveUp = vi.fn();
    void exportSave("a.srm").then(gaveUp);
    const earlier = readSaveExport();
    void exportSave("b.srm");
    await Promise.resolve();
    expect(gaveUp).toHaveBeenCalledWith(false);
    const newer = readSaveExport();
    expect(newer?.id).toBeGreaterThan(earlier?.id ?? Number.POSITIVE_INFINITY);
    earlier?.settle(true);
    expect(readSaveExport()).toBe(newer);
  });
});
