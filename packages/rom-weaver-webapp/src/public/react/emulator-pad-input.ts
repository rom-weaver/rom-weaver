/**
 * Turns the fingers and the mouse on the pad into RetroPad inputs. A finger on a button can slide to the next one. A
 * finger on the D-pad or a stick keeps steering it until it lifts.
 */

import { DPAD_INPUTS, type PadButton, type PadControl, type PadDpad, type PadStick } from "./emulator-pad-layouts.ts";

/** The value of an analog input pushed all the way. */
const FULL = 32767;
/** How far outside a button a press still counts. */
const SLOP = 6;
/** A press within this long of a tap's release, on the same stick, presses the stick in. A tap is no longer itself. */
const DOUBLE_TAP_MS = 300;
/** tan(22.5°), which splits a turn into eight equal directions. */
const DIAGONAL = 0.414;

type Pointer = { control: number; x: number; y: number; click: boolean; since: number };

type PadInputOptions = {
  send: (input: number, value: number) => void;
  /** Double-tap and hold a stick to press it in while steering. */
  doubleTapClick?: boolean;
};

const inside = (control: PadControl, x: number, y: number, slop: number) => {
  const dx = x - control.x;
  const dy = y - control.y;
  if (control.kind === "button") {
    return Math.abs(dx) <= control.width / 2 + slop && Math.abs(dy) <= control.height / 2 + slop;
  }
  if (control.kind === "dpad") return Math.max(Math.abs(dx), Math.abs(dy)) <= control.size / 2 + slop;
  return Math.hypot(dx, dy) <= control.radius + slop;
};

/** The control under a point. One that holds the point wins over one that is only near it. */
const controlAt = (controls: readonly PadControl[], x: number, y: number, buttonsOnly = false) => {
  for (const slop of [0, SLOP]) {
    const index = controls.findIndex(
      (control) => (!buttonsOnly || control.kind === "button") && inside(control, x, y, slop),
    );
    if (index >= 0) return index;
  }
  return -1;
};

/** Up, down, left and right of a point from a middle, of which two at once make a diagonal. */
const directions = (dx: number, dy: number, dead: number) => {
  if (Math.hypot(dx, dy) < dead) return [false, false, false, false] as const;
  const x = Math.abs(dx);
  const y = Math.abs(dy);
  return [
    dy < 0 && y > x * DIAGONAL,
    dy > 0 && y > x * DIAGONAL,
    dx < 0 && x > y * DIAGONAL,
    dx > 0 && x > y * DIAGONAL,
  ];
};

/** A stick's offset from its middle, kept within its circle. */
const stickOffset = ({ x, y, radius }: PadStick, point: { x: number; y: number }) => {
  const dx = point.x - x;
  const dy = point.y - y;
  const length = Math.hypot(dx, dy);
  const limit = length > radius ? radius / length : 1;
  return { dx: dx * limit, dy: dy * limit };
};

type Press = (input: number, value: number) => void;

const pressButton = ({ input, analog }: PadButton, press: Press) => press(input, analog ? FULL : 1);

const pressDpad = (control: PadDpad, { x, y }: Pointer, press: Press) => {
  const inputs = control.inputs ?? DPAD_INPUTS;
  directions(x - control.x, y - control.y, control.size * 0.12).forEach((held, index) => {
    if (held) press(inputs[index] ?? inputs[0], 1);
  });
};

const pressStick = (control: PadStick, pointer: Pointer, press: Press) => {
  if (pointer.click && control.click !== undefined) press(control.click, 1);
  const { dx, dy } = stickOffset(control, pointer);
  const [right, left, down, up] = control.inputs;
  if (control.digital) {
    const held = directions(dx, dy, control.radius * 0.3);
    [up, down, left, right].forEach((input, index) => {
      if (held[index]) press(input, 1);
    });
    return;
  }
  const amount = (value: number) => Math.round((Math.max(0, value) / control.radius) * FULL);
  press(right, amount(dx));
  press(left, amount(-dx));
  press(down, amount(dy));
  press(up, amount(-dy));
};

/** The inputs that the pointers ask for, with how hard each is pressed. */
const inputsOf = (controls: readonly PadControl[], pointers: Iterable<Pointer>) => {
  const wanted = new Map<number, number>();
  const press: Press = (input, value) => {
    if (value > 0) wanted.set(input, Math.max(value, wanted.get(input) ?? 0));
  };
  for (const pointer of pointers) {
    const control = controls[pointer.control];
    if (!control) continue;
    if (control.kind === "button") pressButton(control, press);
    else if (control.kind === "dpad") pressDpad(control, pointer, press);
    else pressStick(control, pointer, press);
  }
  return wanted;
};

const createPadInput = (controls: readonly PadControl[], { send, doubleTapClick = false }: PadInputOptions) => {
  const pointers = new Map<number, Pointer>();
  const released = new Map<number, number>();
  let sent = new Map<number, number>();

  /** Sends what the fingers now ask for and did not before. Releases go first. */
  const update = () => {
    const wanted = inputsOf(controls, pointers.values());
    for (const input of sent.keys()) if (!wanted.has(input)) send(input, 0);
    for (const [input, value] of wanted) if (sent.get(input) !== value) send(input, value);
    sent = wanted;
  };

  return {
    /** Takes a new finger. False leaves it to whatever is under the pad. */
    down: (id: number, x: number, y: number, time: number) => {
      const index = controlAt(controls, x, y);
      const control = controls[index];
      if (!control) return false;
      const last = released.get(index);
      const click = doubleTapClick && control.kind === "stick" && last !== undefined && time - last <= DOUBLE_TAP_MS;
      pointers.set(id, { click, control: index, since: time, x, y });
      update();
      return true;
    },
    move: (id: number, x: number, y: number) => {
      const pointer = pointers.get(id);
      if (!pointer) return;
      const control = controls[pointer.control];
      // A finger off every button holds none, and can still slide back on.
      if (!control || control.kind === "button") pointer.control = controlAt(controls, x, y, true);
      pointer.x = x;
      pointer.y = y;
      update();
    },
    up: (id: number, time: number) => {
      const pointer = pointers.get(id);
      if (!pointer) return;
      if (controls[pointer.control]?.kind === "stick") {
        // A long press was steering, so taking the stick again soon after MUST NOT press it in.
        if (time - pointer.since <= DOUBLE_TAP_MS) released.set(pointer.control, time);
        else released.delete(pointer.control);
      }
      pointers.delete(id);
      update();
    },
    releaseAll: () => {
      pointers.clear();
      update();
    },
    /** The inputs the pad is holding. */
    held: (): ReadonlySet<number> => new Set(sent.keys()),
    /** How far the stick at `index` is pushed. */
    knob: (index: number) => {
      const control = controls[index];
      const pointer = [...pointers.values()].find((entry) => entry.control === index);
      return control?.kind === "stick" && pointer ? stickOffset(control, pointer) : { dx: 0, dy: 0 };
    },
  };
};

type PadInput = ReturnType<typeof createPadInput>;

export type { PadInput };
export { createPadInput };
