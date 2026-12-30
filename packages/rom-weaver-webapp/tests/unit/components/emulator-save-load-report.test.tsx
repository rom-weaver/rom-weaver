// @vitest-environment happy-dom
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SaveLoadMessage } from "../../../src/public/react/emulator-test-view-parts.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { useEmulatorSaveReport } from "../../../src/public/react/use-emulator-save-report.ts";

const GAME_ID = "a".repeat(40);

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The report for a game that starts with its stored save, unless `savePreviewRevision` counts a save that was loaded. */
const openReport = (savePreviewRevision = 0) => {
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
      savePreviewRevision,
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

  it("lets only the confirmation of a stored save close by itself", () => {
    const { hook, post } = openReport(1);
    const closesItself = () => hook.result.current.saveMessage?.closesItself;
    expect(closesItself()).toBe(false);
    post("sram-loaded");
    expect(closesItself()).toBe(true);
    act(() => hook.result.current.setPreviewOnlyGameId("game"));
    expect(closesItself()).toBe(false);
    act(() => hook.result.current.setPreviewOnlyGameId(undefined));
    post("sram-load-failed");
    expect(closesItself()).toBe(false);
  });
});

it.each([
  ["closes a confirmation", true, 1],
  ["keeps any other message", false, 0],
])("%s after 10 seconds", (_, closesItself, dismissals) => {
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", undefined);
  const dismiss = vi.fn();
  render(
    <RomWeaverSettingsProvider settings={{}}>
      <SaveLoadMessage message={{ closesItself, dismiss, status: "loaded", text: "Save loaded" }} />
    </RomWeaverSettingsProvider>,
  );
  vi.advanceTimersByTime(9999);
  expect(dismiss).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(dismiss).toHaveBeenCalledTimes(dismissals);
});
