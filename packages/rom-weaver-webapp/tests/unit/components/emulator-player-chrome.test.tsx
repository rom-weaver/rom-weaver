// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fitBarButtons } from "../../../src/public/react/emulator-bar-fit.ts";
import { useFullscreenIdle } from "../../../src/public/react/emulator-fullscreen-idle.ts";
import { nextStateSlot } from "../../../src/public/react/emulator-player-actions.ts";

const frameWindow = {} as Window;
const startIdle = (active = true) => {
  const shell = document.createElement("div");
  shell.innerHTML = '<div class="emulator-deck"><button type="button">Stop</button></div>';
  document.body.append(shell);
  const hook = renderHook(
    (isActive: boolean) =>
      useFullscreenIdle({
        active: isActive,
        frameRef: { current: { contentWindow: frameWindow } as HTMLIFrameElement },
        saveId: "game",
        shellRef: { current: shell },
      }),
    { initialProps: active },
  );
  const activity = (reveals: boolean) => {
    const event = new MessageEvent("message", {
      data: { gameId: "game", kind: "player-activity", reveals, source: "rom-weaver-emulator" },
    });
    Object.defineProperty(event, "source", { value: frameWindow });
    window.dispatchEvent(event);
  };
  const wait = (ms: number) => {
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  };
  return { activity, hidden: () => shell.hasAttribute("data-idle"), hook, shell, wait };
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("fullscreen controls", () => {
  it("hide after 3 seconds without movement and come back on movement or focus", () => {
    const player = startIdle();
    player.wait(2999);
    expect(player.hidden()).toBe(false);
    player.wait(1);
    expect(player.hidden()).toBe(true);
    // Only a movement that reveals brings them back.
    player.activity(false);
    expect(player.hidden()).toBe(true);
    player.activity(true);
    expect(player.hidden()).toBe(false);
    player.wait(2000);
    // Any movement keeps shown controls up.
    player.activity(false);
    player.wait(2000);
    expect(player.hidden()).toBe(false);
    player.wait(1000);
    player.shell.querySelector("button")?.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    expect(player.hidden()).toBe(false);
  });

  it("stay while the menu is open or the game waits", () => {
    const player = startIdle();
    player.wait(3000);
    player.hook.rerender(false);
    expect(player.hidden()).toBe(false);
    player.wait(10_000);
    expect(player.hidden()).toBe(false);
  });
});

describe("bar fit", () => {
  const items = [
    { id: "stop", priority: 2, width: 30 },
    { id: "restart", priority: 3, width: 70 },
    { id: "play", priority: 0, width: 30 },
    { id: "menu", priority: 1, width: 30 },
  ];

  it("gives every shown button the widest width, and drops the least needed ones", () => {
    expect([...fitBarButtons(items, 132)].sort()).toEqual(["menu", "play", "stop"]);
    expect([...fitBarButtons(items, 279)].sort()).toEqual(["menu", "play", "stop"]);
    expect(fitBarButtons(items, 280).size).toBe(4);
    // Each target is at least 44 pixels wide.
    expect(fitBarButtons(items, 131).size).toBe(2);
    expect(fitBarButtons(items, 0).size).toBe(4);
  });
});

describe("the slot Save writes next", () => {
  const slot = (number: number, savedAt = number) => ({ savedAt, size: 1, slot: number });

  it("is the first free one, else the one written last", () => {
    expect(nextStateSlot([])).toBe(1);
    expect(nextStateSlot([slot(1), slot(3)])).toBe(2);
    const full = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((number) => slot(number));
    expect(nextStateSlot(full.map((entry) => (entry.slot === 4 ? slot(4, 100) : entry)))).toBe(4);
  });
});
