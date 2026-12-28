import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import {
  N3DS_GAMEPAD,
  N3DS_INPUT,
  N3DS_PICTURE_STYLE,
} from "../../src/public/react/components/emulator-3ds-controls.ts";
import { createEmulatorDocument } from "../../src/public/react/components/emulator-document.ts";

type Row = { id: string; input_value?: number; inputValues?: number[] };
type Listener = (event: Record<string, unknown>) => void;

/** Runs the 3DS input script against a fake frame window. */
const startInput = () => {
  const listeners: Record<string, Listener> = {};
  const window: Record<string, unknown> = {
    EJS_hideSettings: ["ejs_threads"],
    addEventListener: (kind: string, listener: Listener) => {
      listeners[kind] = listener;
    },
  };
  class FakeMouseEvent {
    constructor(
      readonly type: string,
      readonly init: Record<string, unknown>,
    ) {}
  }
  runInNewContext(N3DS_INPUT, { MouseEvent: FakeMouseEvent, window });
  const picture = { classList: { contains: (name: string) => name === "ejs_canvas" }, dispatchEvent: vi.fn() };
  const button = { classList: { contains: () => false } };
  return { button, listeners, picture, window };
};

describe("3DS touch controls", () => {
  it("sends each labelled control to the input the Azahar core reads it from", () => {
    const rows: Row[] = runInNewContext(`[${N3DS_GAMEPAD}]`);
    const inputs = Object.fromEntries(rows.map((row) => [row.id, row.input_value ?? row.inputValues]));
    expect(inputs).toEqual({
      a: 8,
      b: 0,
      c_stick: [20, 21, 22, 23],
      circle_pad: [16, 17, 18, 19],
      dpad: [4, 5, 6, 7],
      l: 10,
      r: 11,
      select: 2,
      start: 3,
      x: 9,
      y: 1,
      zl: 12,
      zr: 13,
    });
  });

  it("adds the layout and input fixes to a 3DS player only", () => {
    const page = (core: string, headless = false) =>
      createEmulatorDocument("/data/", "blob:game", "game", core, { headless });
    expect(page("3ds")).toContain(N3DS_INPUT);
    expect(page("3ds")).toContain(N3DS_PICTURE_STYLE);
    expect(page("3ds", true)).not.toContain(N3DS_INPUT);
    expect(page("nds")).not.toContain(N3DS_INPUT);
  });

  it("shows the picture's listeners only the fingers on the picture", () => {
    const { button, listeners, picture } = startInput();
    const held = { identifier: 1 };
    const tap = { identifier: 2 };
    const event = { target: picture, targetTouches: [tap], touches: [held, tap] };
    listeners.touchstart?.(event);
    expect(event.touches).toEqual([tap]);
    const other = { target: button, targetTouches: [held], touches: [held, tap] };
    listeners.touchstart?.(other);
    expect(other.touches).toEqual([held, tap]);
  });

  it("releases the touch screen when a mouse drag ends outside the picture", () => {
    const { button, listeners, picture } = startInput();
    listeners.mousedown?.({ button: 0, target: picture });
    listeners.mouseup?.({ button: 0, clientX: 4, clientY: 5, target: button });
    expect(picture.dispatchEvent).toHaveBeenCalledTimes(1);
    listeners.mouseup?.({ button: 0, target: button });
    expect(picture.dispatchEvent).toHaveBeenCalledTimes(1);
  });

  it("keeps the mouse free and the keys as buttons whatever is stored", () => {
    const { window } = startInput();
    const player = { enableMouseLock: true, getSettingValue: (name: string) => `stored ${name}` };
    window.EJS_emulator = player;
    player.enableMouseLock = true;
    expect(player.enableMouseLock).toBe(false);
    expect(player.getSettingValue("keyboardInput")).toBe("disabled");
    expect(player.getSettingValue("ff-ratio")).toBe("stored ff-ratio");
    expect(window.EJS_hideSettings).toEqual(["ejs_threads", "lockMouse", "keyboardInput"]);
  });
});
