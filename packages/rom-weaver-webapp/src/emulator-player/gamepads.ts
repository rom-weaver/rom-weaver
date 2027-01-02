const BUTTON_LABELS = [
  "BUTTON_1",
  "BUTTON_2",
  "BUTTON_3",
  "BUTTON_4",
  "LEFT_TOP_SHOULDER",
  "RIGHT_TOP_SHOULDER",
  "LEFT_BOTTOM_SHOULDER",
  "RIGHT_BOTTOM_SHOULDER",
  "SELECT",
  "START",
  "LEFT_STICK",
  "RIGHT_STICK",
  "DPAD_UP",
  "DPAD_DOWN",
  "DPAD_LEFT",
  "DPAD_RIGHT",
] as const;
const AXIS_LABELS = ["LEFT_STICK_X", "LEFT_STICK_Y", "RIGHT_STICK_X", "RIGHT_STICK_Y"] as const;
const POLL_MS = 10;
/** A stick at rest reports values this small. */
const REST = 0.01;
/** A stick counts as a press past this point. */
const PRESS = 0.5;

/** A connected gamepad as it was at the last look. */
type PadSnapshot = { axes: number[]; buttons: boolean[]; id: string; index: number };

type PadPress = {
  /** The stick's axis; unset for a button. */
  axis?: string;
  gamepadIndex: number;
  isPressed: boolean;
  /** What a control binding holds, such as `BUTTON_1` or `LEFT_STICK_X:+1`; null for a stick near its rest. */
  label: string | null;
  /** -1 to 1 for a stick. */
  value: number;
};

const buttonLabel = (index: number): string => BUTTON_LABELS[index] ?? `GAMEPAD_${index}`;

const axisDirection = (value: number): -1 | 0 | 1 => {
  if (value > PRESS) return 1;
  return value < -PRESS ? -1 : 0;
};

const axisPress = (index: number, gamepadIndex: number, value: number): PadPress => {
  const axis = AXIS_LABELS[index] ?? `EXTRA_STICK_${index}`;
  const direction = axisDirection(value);
  return {
    axis,
    gamepadIndex,
    isPressed: direction !== 0,
    label: direction === 0 ? null : `${axis}:${direction > 0 ? "+1" : "-1"}`,
    value,
  };
};

const snapshotOf = (pad: Gamepad): PadSnapshot => ({
  axes: pad.axes.map((value) => (Math.abs(value) < REST ? 0 : value)),
  buttons: pad.buttons.map(({ pressed }) => pressed),
  id: pad.id,
  index: pad.index,
});

type GamepadListener = {
  onConnect: (pad: PadSnapshot) => void;
  onDisconnect: (pad: PadSnapshot) => void;
  onPress: (press: PadPress) => void;
};

/** The name that the menus and the saved choice use. Two equal gamepads differ by their number. */
const gamepadName = ({ id, index }: PadSnapshot): string => `${id}_${index}`;

/** Looks at the gamepads often and tells what changed, because browsers report no presses. */
class Gamepads {
  gamepads: PadSnapshot[] = [];
  readonly #listener: GamepadListener;

  constructor(listener: GamepadListener) {
    this.#listener = listener;
    setInterval(() => {
      this.#look();
    }, POLL_MS);
  }

  #look() {
    // A page without HTTPS has no gamepads.
    const pads = (navigator.getGamepads?.() ?? []).filter((pad) => pad !== null);
    for (const pad of pads) {
      const now = snapshotOf(pad);
      const position = this.gamepads.findIndex(({ index }) => index === pad.index);
      const before = this.gamepads[position];
      if (before) {
        this.gamepads[position] = now;
        this.#reportChanges(before, now);
      } else {
        this.gamepads = [...this.gamepads, now].sort((left, right) => left.index - right.index);
        this.#listener.onConnect(now);
      }
    }
    for (const gone of this.gamepads.filter(({ index }) => !pads.some((pad) => pad.index === index))) {
      this.#listener.onDisconnect(gone);
      this.gamepads = this.gamepads.filter((pad) => pad !== gone);
    }
  }

  #reportChanges(before: PadSnapshot, now: PadSnapshot) {
    for (const [index, value] of now.axes.entries()) {
      if (value !== (before.axes[index] ?? 0)) this.#listener.onPress(axisPress(index, now.index, value));
    }
    for (const [index, isPressed] of now.buttons.entries()) {
      if (isPressed === (before.buttons[index] ?? false)) continue;
      this.#listener.onPress({
        gamepadIndex: now.index,
        isPressed,
        label: buttonLabel(index),
        value: Number(isPressed),
      });
    }
  }
}

export type { PadPress };
export { gamepadName, Gamepads };
