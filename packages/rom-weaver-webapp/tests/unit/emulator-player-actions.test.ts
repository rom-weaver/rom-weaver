// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePlayerStateActions } from "../../src/public/react/emulator-player-actions.ts";

const exports = vi.hoisted(() => ({ saveExportedFile: vi.fn(), savesToServer: vi.fn() }));
vi.mock("../../src/lib/remote/save-export.ts", () => exports);

const renderActions = () => {
  const showToast = vi.fn();
  const hook = renderHook(() =>
    usePlayerStateActions({
      chosenSlot: undefined,
      downloads: true,
      fileName: "game.sfc",
      frameRef: { current: null },
      onFailed: vi.fn(),
      onSaved: vi.fn(),
      onSlotsChanged: vi.fn(),
      resumeWith: vi.fn(),
      saveId: "game",
      send: vi.fn(),
      showToast,
      stopped: false,
      storageEnabled: true,
    }),
  );
  return { ...hook, showToast };
};

beforeEach(() => vi.resetAllMocks());

describe("downloadTaken", () => {
  it("says Downloaded only once the file has been saved", async () => {
    let finish: (delivered: boolean) => void = () => undefined;
    exports.saveExportedFile.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { result, showToast } = renderActions();
    act(() => result.current.downloadTaken(new Uint8Array([1])));
    expect(showToast).not.toHaveBeenCalled();
    await act(async () => finish(true));
    expect(showToast).toHaveBeenCalledTimes(1);
  });

  it("leaves the outcome to the server dialog, which the visitor can close without saving", async () => {
    exports.savesToServer.mockReturnValue(true);
    exports.saveExportedFile.mockResolvedValue(false);
    const { result, showToast } = renderActions();
    await act(async () => result.current.downloadTaken(new Uint8Array([1])));
    expect(exports.saveExportedFile).toHaveBeenCalledTimes(1);
    expect(showToast).not.toHaveBeenCalled();
  });
});
