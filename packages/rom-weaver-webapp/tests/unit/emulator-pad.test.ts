import { describe, expect, it, vi } from "vitest";
import { placePad } from "../../src/public/react/emulator-pad-geometry.ts";
import { createPadInput } from "../../src/public/react/emulator-pad-input.ts";
import {
  defaultDirection,
  hasStickClicks,
  padSpec,
  padSystem,
  type PadControl,
  type PadDirection,
  type PadSystem,
} from "../../src/public/react/emulator-pad-layouts.ts";

const SYSTEMS: PadSystem[] = [
  "3ds",
  "atari2600",
  "atari7800",
  "gb",
  "gba",
  "gc",
  "generic",
  "lynx",
  "n64",
  "nds",
  "nes",
  "ngp",
  "pce",
  "ps2",
  "psp",
  "psx",
  "segaGG",
  "segaMD",
  "segaMS",
  "sega32x",
  "segaSaturn",
  "snes",
  "vb",
  "wii",
  "ws",
];

/** A phone held upright, and the three shapes that put the pad beside the picture. */
const AREAS = [
  { height: 0, mode: "below", width: 320 },
  { height: 0, mode: "below", width: 390 },
  { height: 340, mode: "sides", width: 844 },
  { height: 390, mode: "sides", width: 667 },
  { height: 600, mode: "sides", width: 1200 },
] as const;

const sizeOf = (control: PadControl) => {
  if (control.kind === "button") return { height: control.height, round: false, width: control.width };
  const side = control.kind === "dpad" ? control.size : control.radius * 2;
  return { height: side, round: control.kind === "stick", width: side };
};

const isCircle = (control: PadControl) =>
  control.kind === "stick" || (control.kind === "button" && control.width === control.height);

/** How far two controls reach into each other, in pixels. */
const overlap = (first: PadControl, second: PadControl) => {
  const a = sizeOf(first);
  const b = sizeOf(second);
  if (isCircle(first) && isCircle(second)) {
    return (a.width + b.width) / 2 - Math.hypot(first.x - second.x, first.y - second.y);
  }
  const x = (a.width + b.width) / 2 - Math.abs(first.x - second.x);
  const y = (a.height + b.height) / 2 - Math.abs(first.y - second.y);
  return Math.min(x, y);
};

describe("pad layouts", () => {
  const VARIANTS = (["dpad", "stick"] as PadDirection[]).flatMap((direction) =>
    [true, false].map((analog) => ({ analog, direction })),
  );
  const PLACEMENTS = AREAS.flatMap((area) => [false, true].map((leftHanded) => ({ ...area, leftHanded })));

  type Placed = ReturnType<typeof placePad>;

  const expectInside = (control: PadControl, placed: Placed, area: (typeof PLACEMENTS)[number], where: string) => {
    const { width, height } = sizeOf(control);
    expect(control.x - width / 2, where).toBeGreaterThanOrEqual(-0.5);
    expect(control.x + width / 2, where).toBeLessThanOrEqual(area.width + 0.5);
    expect(control.y - height / 2, where).toBeGreaterThanOrEqual(-0.5);
    expect(control.y + height / 2, where).toBeLessThanOrEqual(
      (area.mode === "below" ? placed.band : area.height) + 0.5,
    );
    if (area.mode === "sides") {
      // Beside the picture, never over it.
      const inLeft = control.x + width / 2 <= placed.gutter + 0.5;
      const inRight = control.x - width / 2 >= area.width - placed.gutter - 0.5;
      expect(inLeft || inRight, where).toBe(true);
    }
  };

  const expectApart = (controls: readonly PadControl[], where: string) => {
    controls.forEach((control, index) => {
      for (const other of controls.slice(index + 1)) {
        expect(overlap(control, other), `${where} ${index}`).toBeLessThanOrEqual(1);
      }
    });
  };

  it.each(SYSTEMS)("keeps every control of the %s pad apart and inside its room", (system) => {
    for (const { analog, direction } of VARIANTS) {
      const spec = padSpec(system, { analog, direction });
      for (const area of PLACEMENTS) {
        const placed = placePad(spec, area);
        const where = `${system} ${direction} ${area.mode} ${area.width} left=${area.leftHanded}`;
        placed.controls.forEach((control, index) => {
          expectInside(control, placed, area, `${where} control ${index}`);
        });
        expectApart(placed.controls, where);
      }
    }
  });

  it("gives a PlayStation game its shoulder buttons, and sticks once port 1 has them", () => {
    const inputs = (analog: boolean) => {
      const { left, right, shoulders } = padSpec("psx", { analog });
      return [
        ...shoulders.left.map((key) => key.text),
        ...shoulders.right.map((key) => key.text),
        ...[...left.controls, ...right.controls].map((control) => control.kind),
      ];
    };
    expect(inputs(false)).toEqual(["L2", "L1", "R1", "R2", "dpad", "button", "button", "button", "button"]);
    expect(inputs(true)).toContain("stick");
    expect(hasStickClicks("psx", true)).toBe(true);
    expect(hasStickClicks("psx", false)).toBe(false);
    expect(hasStickClicks("psp", true)).toBe(false);
  });

  it("puts a stick under the thumb where the controller does, or where the player asks", () => {
    expect(defaultDirection("psx")).toBe("dpad");
    expect(defaultDirection("n64")).toBe("stick");
    expect(padSpec("snes", { direction: "stick" }).left.controls).toMatchObject([
      { digital: true, inputs: [7, 6, 5, 4], kind: "stick" },
    ]);
    expect(padSpec("psp", { direction: "stick" }).left.controls[0]).toMatchObject({ digital: false, kind: "stick" });
  });

  it("names the pad of each core", () => {
    expect(padSystem("tabstationtoo")).toBe("ps2");
    expect(padSystem("dolphin")).toBe("gc");
    expect(padSystem("dolphin", true)).toBe("wii");
    expect(padSystem("unknown")).toBe("generic");
    expect(padSystem("atari2600")).toBe("atari2600");
    expect(padSystem("ngp")).toBe("ngp");
    expect(padSystem("pce")).toBe("pce");
    expect(padSystem("sega32x")).toBe("sega32x");
    expect(padSystem("vb")).toBe("vb");
    expect(padSystem("ws")).toBe("ws");
  });

  it("gives each added system its own face buttons and second D-pad", () => {
    const labels = (system: PadSystem) => {
      const { left, right, shoulders, middle } = padSpec(system);
      return [...shoulders.left, ...shoulders.right, ...middle, ...left.controls, ...right.controls].flatMap((item) =>
        "text" in item ? [item.text] : [],
      );
    };
    expect(labels("atari2600")).toEqual(expect.arrayContaining(["Fire", "Select", "Reset"]));
    expect(labels("ngp")).toEqual(expect.arrayContaining(["A", "B", "Option"]));
    expect(labels("pce")).toEqual(expect.arrayContaining(["I", "II", "Select", "Run"]));
    expect(labels("sega32x")).toEqual(expect.arrayContaining(["X", "Y", "Z", "A", "B", "C", "Mode", "Start"]));
    expect(labels("vb")).toEqual(expect.arrayContaining(["A", "B", "L", "R", "Select", "Start"]));
    expect(labels("ws")).toEqual(expect.arrayContaining(["A", "B", "Rotate", "Start"]));
    const dpadInputs = (system: PadSystem) =>
      padSpec(system)
        .right.controls.filter((control) => control.kind === "dpad")
        .map((control) => control.inputs);
    expect(dpadInputs("vb")).toEqual([[12, 14, 13, 15]]);
    expect(dpadInputs("ws")).toEqual([[13, 12, 10, 11]]);
  });
});

const CONTROLS: PadControl[] = [
  { height: 50, input: 0, kind: "button", name: "B", text: "B", width: 50, x: 300, y: 100 },
  { height: 50, input: 8, kind: "button", name: "A", text: "A", width: 50, x: 360, y: 100 },
  { kind: "dpad", size: 120, x: 80, y: 100 },
  { click: 14, digital: false, inputs: [16, 17, 18, 19], kind: "stick", radius: 40, text: "L stick", x: 80, y: 250 },
  { digital: true, inputs: [7, 6, 5, 4], kind: "stick", radius: 40, text: "Move", x: 250, y: 250 },
  { analog: true, height: 30, input: 23, kind: "button", name: "C up", text: "C", width: 30, x: 300, y: 30 },
];

const startInput = (doubleTapClick = false) => {
  const send = vi.fn();
  return { input: createPadInput(CONTROLS, { doubleTapClick, send }), send };
};

describe("pad input", () => {
  it("presses a button, slides to the next and releases as the finger lifts", () => {
    const { input, send } = startInput();
    expect(input.down(1, 300, 100, 0)).toBe(true);
    input.move(1, 360, 100);
    input.move(1, 200, 100);
    input.move(1, 300, 100);
    input.up(1, 10);
    expect(send.mock.calls).toEqual([
      [0, 1],
      [0, 0],
      [8, 1],
      [8, 0],
      [0, 1],
      [0, 0],
    ]);
  });

  it("leaves a press outside every control to what is under the pad", () => {
    const { input, send } = startInput();
    expect(input.down(1, 200, 20, 0)).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it("holds a button while any finger is on it", () => {
    const { input, send } = startInput();
    input.down(1, 300, 100, 0);
    input.down(2, 301, 101, 0);
    input.up(1, 5);
    expect(send.mock.calls).toEqual([[0, 1]]);
    input.releaseAll();
    expect(send).toHaveBeenLastCalledWith(0, 0);
  });

  it("presses a stick in only after a short tap, not after steering", () => {
    const { input } = startInput(true);
    input.down(1, 80, 250, 0);
    input.up(1, 5000);
    input.down(1, 80, 250, 5100);
    expect(input.held().has(14)).toBe(false);
    input.up(1, 5200);
    input.down(1, 80, 250, 5300);
    expect(input.held().has(14)).toBe(true);
  });

  it("steers the D-pad in eight directions, also from outside it", () => {
    const { input } = startInput();
    input.down(1, 80, 50, 0);
    expect([...input.held()]).toEqual([4]);
    input.move(1, 120, 60);
    expect([...input.held()]).toEqual([4, 7]);
    input.move(1, 0, 100);
    expect([...input.held()]).toEqual([6]);
    input.move(1, 80, 100);
    expect([...input.held()]).toEqual([]);
  });

  it("sends how far a stick is pushed, and stops at its rim", () => {
    const { input, send } = startInput();
    input.down(1, 100, 250, 0);
    expect(send).toHaveBeenLastCalledWith(16, 16384);
    input.move(1, 80, 400);
    expect(send).toHaveBeenLastCalledWith(18, 32767);
    expect(input.knob(3)).toEqual({ dx: 0, dy: 40 });
    input.up(1, 10);
    expect(send).toHaveBeenLastCalledWith(18, 0);
  });

  it("sends the D-pad's presses from a stick on a system without one", () => {
    const { input } = startInput();
    input.down(1, 280, 250, 0);
    expect([...input.held()]).toEqual([7]);
  });

  it("presses a stick in on a double tap held, only when the player wants that", () => {
    const tapTwice = (doubleTapClick: boolean, gap: number) => {
      const { input } = startInput(doubleTapClick);
      input.down(1, 100, 250, 0);
      input.up(1, 100);
      input.down(1, 100, 250, 100 + gap);
      return input.held().has(14);
    };
    expect(tapTwice(true, 200)).toBe(true);
    expect(tapTwice(true, 400)).toBe(false);
    expect(tapTwice(false, 200)).toBe(false);
  });

  it("pushes a C button all the way", () => {
    const { input, send } = startInput();
    input.down(1, 300, 30, 0);
    expect(send).toHaveBeenLastCalledWith(23, 32767);
  });

  it.each([
    ["vb", [12, 14, 13, 15]],
    ["ws", [13, 12, 10, 11]],
  ] as const)("presses the %s second D-pad's own inputs", (system, inputs) => {
    const control = padSpec(system).right.controls.find((item) => item.kind === "dpad");
    expect(control?.kind).toBe("dpad");
    if (!control || control.kind !== "dpad") throw new Error("missing second D-pad");
    const send = vi.fn();
    const input = createPadInput([control], { send });
    const halfway = control.size / 2 - 2;
    const points = [
      [control.x, control.y - halfway],
      [control.x, control.y + halfway],
      [control.x - halfway, control.y],
      [control.x + halfway, control.y],
    ] as const;
    for (const [index, [x, y]] of points.entries()) {
      const id = index + 1;
      expect(input.down(id, x, y, 0)).toBe(true);
      expect(send).toHaveBeenLastCalledWith(inputs[index], 1);
      input.up(id, 10);
      expect(send).toHaveBeenLastCalledWith(inputs[index], 0);
    }
  });
});
