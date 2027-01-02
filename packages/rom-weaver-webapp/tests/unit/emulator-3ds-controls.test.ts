import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { N3DS_INPUT, N3DS_PICTURE_STYLE } from "../../src/public/react/components/emulator-3ds-controls.ts";
import { createEmulatorDocument } from "../../src/public/react/components/emulator-document.ts";
import { DPAD_INPUTS, padSpec } from "../../src/public/react/emulator-pad-layouts.ts";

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
    const { left, right, shoulders, middle } = padSpec("3ds");
    const inputs = Object.fromEntries(
      [...shoulders.left, ...shoulders.right, ...middle].map((key) => [key.text, key.input]),
    );
    for (const control of [...left.controls, ...right.controls]) {
      if (control.kind === "button") inputs[control.text] = control.input;
      else if (control.kind === "stick") inputs[control.text] = control.inputs;
      else inputs.dpad = DPAD_INPUTS;
    }
    expect(inputs).toEqual({
      A: 8,
      B: 0,
      C: [20, 21, 22, 23],
      "Circle Pad": [16, 17, 18, 19],
      dpad: [4, 5, 6, 7],
      L: 10,
      R: 11,
      Select: 2,
      Start: 3,
      X: 9,
      Y: 1,
      ZL: 12,
      ZR: 13,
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
    expect(window.EJS_hideSettings).toEqual(expect.arrayContaining([
      "ejs_threads",
      "lockMouse",
      "keyboardInput",
      "rewindEnabled",
      "rewind-granularity",
    ]));
  });

  it("keeps rewind off whatever is stored, and offers no setting for it", () => {
    const { window } = startInput();
    const player = { getSettingValue: () => "enabled", rewindEnabled: true };
    window.EJS_emulator = player;
    player.rewindEnabled = true;
    expect(player.rewindEnabled).toBe(false);
    expect(window.EJS_hideSettings).toEqual([
      "ejs_threads",
      "lockMouse",
      "keyboardInput",
      "rewindEnabled",
      "rewind-granularity",
    ]);
  });
});
