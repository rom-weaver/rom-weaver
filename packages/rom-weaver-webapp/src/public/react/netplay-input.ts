/** What a netplay friend holds, as the RetroPad inputs of the on-screen pad, and how it travels to the host. */

/** Inputs by number, each with how far it is pressed. A released input has no entry. */
type HeldInputs = ReadonlyMap<number, number>;

/** An analog input pushed all the way. */
const FULL = 32767;
/** Inputs from 24 up are EmulatorJS's own, such as save state and rewind. A friend MUST NOT reach those. */
const INPUT_COUNT = 24;
/** A stick rests a little off its middle. */
const STICK_DEAD_ZONE = 0.2;

const LEFT_TRIGGER = 12;
const RIGHT_TRIGGER = 13;

/** EmulatorJS's default keys for player one, without Tab, which has to keep moving the focus. */
const KEY_INPUTS: Readonly<Record<string, number>> = {
  ArrowDown: 5,
  ArrowLeft: 6,
  ArrowRight: 7,
  ArrowUp: 4,
  Enter: 3,
  KeyA: 9,
  KeyC: LEFT_TRIGGER,
  KeyE: 11,
  KeyF: 17,
  KeyG: 18,
  KeyH: 16,
  KeyI: 23,
  KeyJ: 21,
  KeyK: 22,
  KeyL: 20,
  KeyQ: 10,
  KeyR: RIGHT_TRIGGER,
  KeyS: 1,
  KeyT: 19,
  KeyV: 2,
  KeyX: 0,
  KeyZ: 8,
};

/** The RetroPad input of each button of a gamepad with the browser's standard mapping. */
const GAMEPAD_BUTTONS = [0, 8, 1, 9, 10, 11, LEFT_TRIGGER, RIGHT_TRIGGER, 2, 3, 14, 15, 4, 5, 6, 7] as const;
/** The inputs of each stick axis: towards plus, then towards minus. */
const GAMEPAD_AXES = [
  [16, 17],
  [18, 19],
  [20, 21],
  [22, 23],
] as const;

/** The keys of a stick push it all the way. */
const keyInput = (code: string): { input: number; value: number } | undefined => {
  const input = Object.hasOwn(KEY_INPUTS, code) ? KEY_INPUTS[code] : undefined;
  return input === undefined ? undefined : { input, value: input >= 16 ? FULL : 1 };
};

const readGamepad = ({ axes, buttons }: Pick<Gamepad, "axes" | "buttons">): HeldInputs => {
  const held = new Map<number, number>();
  for (const [index, input] of GAMEPAD_BUTTONS.entries()) {
    const button = buttons[index];
    if (button?.pressed) held.set(input, 1);
  }
  for (const [index, [plus, minus]] of GAMEPAD_AXES.entries()) {
    const offset = axes[index] ?? 0;
    if (Math.abs(offset) < STICK_DEAD_ZONE) continue;
    held.set(offset > 0 ? plus : minus, Math.min(FULL, Math.round(Math.abs(offset) * FULL)));
  }
  return held;
};

/** Several ways to press at once: the furthest press of each input counts. */
const mergeInputs = (sources: readonly HeldInputs[]): HeldInputs => {
  const merged = new Map<number, number>();
  for (const source of sources) {
    for (const [input, value] of source) merged.set(input, Math.max(value, merged.get(input) ?? 0));
  }
  return merged;
};

const sameInputs = (one: HeldInputs, other: HeldInputs): boolean =>
  one.size === other.size && [...one].every(([input, value]) => other.get(input) === value);

/** Each input whose value differs, with its new one. An input that is no longer held gets 0. */
const changedInputs = (before: HeldInputs, after: HeldInputs): [input: number, value: number][] => [
  ...[...before.keys()].filter((input) => !after.has(input)).map((input): [number, number] => [input, 0]),
  ...[...after].filter(([input, value]) => before.get(input) !== value),
];

/** `held` after one input changed. A value of 0 releases it. */
const pressInput = (held: HeldInputs, input: number, value: number): HeldInputs => {
  const next = new Map(held);
  if (value) next.set(input, value);
  else next.delete(input);
  return next;
};

const isWholeWithin = (value: unknown, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max;

/** Everything held, not what changed, so one message is enough to put the host right. */
const encodeInputs = (held: HeldInputs): [number, number][] => [...held];

/** Reads a friend's message. It comes from another computer, so anything that is not a plain press is left out. */
const decodeInputs = (message: unknown): HeldInputs => {
  const held = new Map<number, number>();
  if (!Array.isArray(message)) return held;
  for (const entry of message.slice(0, INPUT_COUNT) as unknown[]) {
    if (!Array.isArray(entry)) continue;
    const [input, value] = entry as unknown[];
    if (isWholeWithin(input, INPUT_COUNT - 1) && isWholeWithin(value, FULL) && value > 0) held.set(input, value);
  }
  return held;
};

export type { HeldInputs };
export { changedInputs, decodeInputs, encodeInputs, keyInput, mergeInputs, pressInput, readGamepad, sameInputs };
