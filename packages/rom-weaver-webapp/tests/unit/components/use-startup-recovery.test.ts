// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useStartupRecovery } from "../../../src/public/react/use-startup-recovery.ts";
import { repairEmulatorJsCache } from "../../../src/webapp/pwa/offline-warmup-client.ts";

vi.mock("../../../src/webapp/pwa/offline-warmup-client.ts", () => ({
  repairEmulatorJsCache: vi.fn(async () => null),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const frameWindow = {} as Window;
const startRecovery = () => {
  const showToast = vi.fn();
  const iframeRef = { current: { contentWindow: frameWindow } as HTMLIFrameElement };
  const hook = renderHook(
    (playerKey: string) => useStartupRecovery({ details: {}, iframeRef, playerKey, saveId: "game", showToast }),
    {
      initialProps: "first game",
    },
  );
  const send = (kind: string, source: Window = frameWindow, details: Record<string, unknown> = {}) => {
    const data = { ...details, gameId: "game", kind, source: "rom-weaver-emulator" };
    const event = new MessageEvent("message", { data });
    Object.defineProperty(event, "source", { value: source });
    act(() => {
      window.dispatchEvent(event);
    });
  };
  return { ...hook, send, showToast };
};

describe("useStartupRecovery", () => {
  it("repairs the emulator files, then leaves out the settings, then gives up", async () => {
    const { result, send, showToast } = startRecovery();
    send("startup-failed");
    await waitFor(() => expect(result.current).toBe(1));
    expect(repairEmulatorJsCache).toHaveBeenCalledTimes(1);
    send("startup-failed");
    await waitFor(() => expect(result.current).toBe(2));
    send("game-started");
    expect(showToast).toHaveBeenLastCalledWith(expect.stringContaining("may stop this game"));
    send("startup-failed");
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith(expect.stringContaining("app log")));
    expect(result.current).toBe(2);
    expect(repairEmulatorJsCache).toHaveBeenCalledTimes(1);
  });

  it("retries a player that could not load, unless the game starts while the files are checked", async () => {
    const { result, send } = startRecovery();
    send("player-load-failed");
    await waitFor(() => expect(result.current).toBe(1));
    send("startup-failed");
    send("game-started");
    // Lets the repair of the second report settle.
    await act(() => Promise.resolve());
    expect(result.current).toBe(1);
  });

  it("counts a failure once when two scripts report it", async () => {
    const { result, send } = startRecovery();
    send("player-failed");
    send("startup-failed");
    await waitFor(() => expect(result.current).toBe(1));
    expect(repairEmulatorJsCache).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["player-failed", { refused: true }],
    ["core-error", {}],
    ["player-crashed", {}],
  ])("does not retry after %s %j, whatever the dead player says next", async (kind, details) => {
    const { result, send } = startRecovery();
    send(kind, frameWindow, details);
    send("startup-failed");
    await act(() => Promise.resolve());
    expect(result.current).toBe(0);
    expect(repairEmulatorJsCache).not.toHaveBeenCalled();
  });

  it("starts over for another game and ignores other frames", async () => {
    const { result, rerender, send } = startRecovery();
    send("startup-failed", {} as Window);
    expect(repairEmulatorJsCache).not.toHaveBeenCalled();
    send("startup-failed");
    await waitFor(() => expect(result.current).toBe(1));
    rerender("second game");
    expect(result.current).toBe(0);
  });
});
