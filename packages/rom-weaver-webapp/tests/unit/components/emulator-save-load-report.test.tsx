// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useEmulatorSaveReport } from "../../../src/public/react/use-emulator-save-report.ts";

const GAME_ID = "a".repeat(40);

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

/** The report for a game that starts with its stored save, with no dropped save to preview. */
const openReport = () => {
  const frame = document.createElement("iframe");
  document.body.append(frame);
  const hook = renderHook(() =>
    useEmulatorSaveReport({
      currentGame: { core: "snes", id: "game" } as never,
      currentGameId: "game",
      currentIdentity: { gameName: "game.sfc", saveId: GAME_ID } as never,
      heldCardSaveRef: { current: undefined },
      iframeRef: { current: frame },
      localizer: { message: vi.fn() } as never,
      savePreviewRevision: 0,
      setPendingSave: vi.fn(),
    }),
  );
  const post = (kind: string) =>
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { gameId: GAME_ID, kind, source: "rom-weaver-emulator" },
          origin: window.location.origin,
          source: frame.contentWindow,
        }),
      );
    });
  return { hook, post };
};

describe("the report of a stored save's load", () => {
  it("says that the save could not load", () => {
    const { hook, post } = openReport();
    post("sram-load-failed");
    expect(hook.result.current.saveMessage?.status).toBe("failed");
  });

  it("drops the failure when a restarted player loads the save", () => {
    const { hook, post } = openReport();
    post("sram-load-failed");
    post("sram-loaded");
    expect(hook.result.current.saveMessage).toBeUndefined();
  });

  it("says nothing when the save loads", () => {
    const { hook, post } = openReport();
    post("sram-loaded");
    expect(hook.result.current.saveMessage).toBeUndefined();
  });
});
