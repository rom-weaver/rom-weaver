// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EmulatorBetaNotice } from "../../../src/public/react/components/emulator-beta-notice.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";

let frame: HTMLElement;
beforeEach(() => {
  frame = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  cleanup();
  frame.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const notice = (core: string | undefined, entryId = "game-1", platform?: string) => (
  <RomWeaverSettingsProvider settings={{}}>
    <EmulatorBetaNotice core={core} entryId={entryId} frame={frame} platform={platform} />
  </RomWeaverSettingsProvider>
);

describe("the beta notice over the player", () => {
  it.each([
    ["tabstationtoo", "PlayStation 2 support is in beta"],
    ["3ds", "Nintendo 3DS support is in beta"],
  ])("says that %s is in beta, over the picture", (core, summary) => {
    render(notice(core));
    expect(frame.contains(screen.getByText(summary))).toBe(true);
  });

  it("says that Wii is in beta, though it runs on the GameCube core", () => {
    render(notice("dolphin", "game-1", "Nintendo Wii"));
    expect(screen.getByText("Wii support is in beta")).toBeTruthy();
  });

  it.each(["psx", "dolphin", undefined])("says nothing for the core %s", (core) => {
    render(notice(core));
    expect(frame.childElementCount).toBe(0);
  });

  it("stays dismissed for the game, and returns for the next one", () => {
    const view = render(notice("3ds"));
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    view.rerender(notice("3ds"));
    expect(frame.childElementCount).toBe(0);
    view.rerender(notice("3ds", "game-2"));
    expect(screen.getByText("Nintendo 3DS support is in beta")).toBeTruthy();
  });

  it("closes by itself for the game, and returns for the next one", () => {
    vi.useFakeTimers();
    vi.stubGlobal("IntersectionObserver", undefined);
    const wait = (ms: number) => {
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    };
    const view = render(notice("3ds"));
    wait(9999);
    expect(screen.getByText("Nintendo 3DS support is in beta")).toBeTruthy();
    wait(1);
    expect(frame.childElementCount).toBe(0);
    view.rerender(notice("3ds"));
    expect(frame.childElementCount).toBe(0);
    view.rerender(notice("3ds", "game-2"));
    expect(screen.getByText("Nintendo 3DS support is in beta")).toBeTruthy();
  });
});
