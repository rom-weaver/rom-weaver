// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EmulatorPad } from "../../../src/public/react/emulator-pad.tsx";
import {
  changePadPreferences,
  PAD_PREFERENCES_KEY,
  readPadPreferences,
} from "../../../src/public/react/emulator-pad-preferences.ts";

const frames: HTMLElement[] = [];

/** A frame 390 wide with the pad's host in it, as the player lays them out. */
const createHost = () => {
  const frame = document.createElement("div");
  const host = document.createElement("div");
  frame.append(host);
  document.body.append(frame);
  frames.push(frame);
  Object.defineProperty(host, "clientWidth", { value: 390 });
  Object.defineProperty(host, "clientHeight", { value: 600 });
  return { frame, host };
};

const renderPad = (props: Partial<Parameters<typeof EmulatorPad>[0]> = {}) => {
  const { frame, host } = createHost();
  const send = vi.fn();
  const view = render(
    <EmulatorPad
      analog={true}
      host={host}
      keys={new Map()}
      lit={new Set()}
      preferences={readPadPreferences()}
      send={send}
      shown={true}
      system="psx"
      touch={true}
      {...props}
    />,
    { container: host },
  );
  return { frame, send, view };
};

/** The middle of a control, in the pad's own pixels. */
const middleOf = (element: HTMLElement) => ({
  clientX: Number.parseFloat(element.style.left) + Number.parseFloat(element.style.width) / 2,
  clientY: Number.parseFloat(element.style.top) + Number.parseFloat(element.style.height) / 2,
});

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  for (const frame of frames.splice(0)) frame.remove();
});

describe("on-screen pad", () => {
  it("presses the button under a finger and releases it", () => {
    const { send } = renderPad();
    const l1 = screen.getByRole("button", { name: "L1" });
    const point = { button: 0, pointerId: 1, ...middleOf(l1) };
    fireEvent.pointerDown(l1, point);
    expect(send).toHaveBeenLastCalledWith(10, 1);
    expect(screen.getByRole("button", { name: "L1" }).dataset.lit).toBe("true");
    fireEvent.pointerUp(l1, point);
    expect(send).toHaveBeenLastCalledWith(10, 0);
  });

  it("releases what it holds when the window loses focus", () => {
    const { send } = renderPad();
    const cross = screen.getByRole("button", { name: "Cross" });
    fireEvent.pointerDown(cross, { button: 0, pointerId: 1, ...middleOf(cross) });
    act(() => void window.dispatchEvent(new Event("blur")));
    expect(send).toHaveBeenLastCalledWith(0, 0);
  });

  it("tells the frame how much room it takes, and gives it back when hidden", () => {
    const { frame, view } = renderPad();
    expect(frame.dataset.pad).toBe("below");
    expect(Number.parseFloat(frame.style.getPropertyValue("--emulator-pad-band"))).toBeGreaterThan(200);
    view.unmount();
    expect(frame.dataset.pad).toBeUndefined();
    const hidden = renderPad({ shown: false });
    expect(hidden.frame.dataset.pad).toBe("off");
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("shows the bound keys beside the buttons with a mouse, not on a touch screen", () => {
    const keys = new Map([[0, "x"]]);
    renderPad({ keys, touch: false });
    expect(screen.getByRole("button", { name: "Cross" }).textContent).toBe("X");
    cleanup();
    renderPad({ keys, touch: true });
    expect(screen.getByRole("button", { name: "Cross" }).textContent).toBe("");
  });

  it("keeps the player's choices, and reads damaged ones as the defaults", () => {
    changePadPreferences({ directions: { snes: "stick" }, size: "large" });
    expect(readPadPreferences()).toMatchObject({ directions: { snes: "stick" }, mode: "auto", size: "large" });
    localStorage.setItem(PAD_PREFERENCES_KEY, "not json");
    expect(readPadPreferences()).toMatchObject({ directions: {}, size: "medium" });
  });
});
