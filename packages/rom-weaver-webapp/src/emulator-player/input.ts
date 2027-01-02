import { EMULATOR_KEY_MAP } from "../storage/browser/emulator-settings-schema.ts";
import { PLAYERS } from "./frontend.ts";
import { gamepadName, type PadPress } from "./gamepads.ts";
import type { Player } from "./player.ts";
import type { ControlBinding } from "./types.ts";

/** The highest input that a binding can hold, past the RetroPad's own. */
const INPUTS = 30;
/** Both directions of each stick axis. They take an amount and have no autofire. */
const STICK_INPUTS: readonly number[] = [16, 17, 18, 19, 20, 21, 22, 23];
const FULL_TILT = 0x7fff;

const KEY_CODES: ReadonlyMap<string, number> = new Map(
  Object.entries(EMULATOR_KEY_MAP).map(([code, name]) => [name, Number(code)]),
);

/** Turns keys and gamepad presses into the core's inputs, by the player's bindings. */
class PlayerInput {
  readonly #player: Player;
  #autofire = new Map<string, ReturnType<typeof setInterval>>();

  constructor(player: Player) {
    this.#player = player;
  }

  /** Each port's bindings as `[input, binding]`, for the inputs that a player can press. */
  #bindings(port: number): [number, ControlBinding][] {
    return Object.entries(this.#player.controls[port] ?? {})
      .map(([input, binding]): [number, ControlBinding] => [Number(input), binding])
      .filter(([input]) => input < INPUTS);
  }

  /** Bindings can name a key. The browser reports its number. */
  setupKeys() {
    for (let port = 0; port < PLAYERS; port += 1) {
      for (const [, binding] of this.#bindings(port)) binding.value = this.#player.keyLookup(binding.value);
    }
  }

  #endRemap(change: (binding: ControlBinding) => void) {
    const player = this.#player;
    const target = player.frontend.getRemapTarget();
    if (!target) return;
    const port = Number(target.player);
    const input = Number(target.num);
    const binding = { ...player.controls[port]?.[input] };
    change(binding);
    player.controls[port] = { ...player.controls[port], [input]: binding };
    player.frontend.clearRemapTarget();
  }

  pressKey(event: KeyboardEvent) {
    const player = this.#player;
    if (event.repeat || !player.started) return;
    // The core hears the same key numbers.
    const key = event.keyCode;
    if (player.frontend.isRemapping()) {
      this.#endRemap((binding) => {
        binding.value = key;
      });
      return;
    }
    if (player.frontend.isPopupOpen() || player.getSettingValue("keyboardInput") === "enabled") return;
    event.preventDefault();
    for (let port = 0; port < PLAYERS; port += 1) {
      for (const [input, { value }] of this.#bindings(port)) {
        if (value === key) this.#press(port, input, event.type === "keydown");
      }
    }
  }

  #press(port: number, input: number, isPressed: boolean) {
    const player = this.#player;
    const isStick = STICK_INPUTS.includes(input);
    if (!isStick && player.isAutofireEnabled(port, input)) {
      if (isPressed) this.startAutofire(port, input, 1);
      else this.stopAutofire(port, input);
      return;
    }
    player.gameManager?.simulateInput(port, input, isPressed ? (isStick ? FULL_TILT : 1) : 0);
  }

  pressGamepad(press: PadPress) {
    const { frontend, started } = this.#player;
    const port = started ? this.#portOf(press) : -1;
    if (port < 0) return;
    if (frontend.isRemapping()) this.#remapGamepad(port, press);
    else if (!frontend.isPopupOpen()) this.#sendGamepad(port, press);
  }

  /** The player who holds the gamepad, or -1. */
  #portOf({ gamepadIndex }: PadPress): number {
    const { frontend, gamepad } = this.#player;
    const pad = gamepad.gamepads.find(({ index }) => index === gamepadIndex);
    return pad ? frontend.gamepadSelection.indexOf(gamepadName(pad)) : -1;
  }

  #remapGamepad(port: number, { isPressed, label }: PadPress) {
    if (!(isPressed && label) || Number(this.#player.frontend.getRemapTarget()?.player) !== port) return;
    this.#endRemap((binding) => {
      binding.value2 = label;
    });
  }

  #sendGamepad(port: number, press: PadPress) {
    for (const [input, { value2 }] of this.#bindings(port)) {
      if (press.axis) this.#tilt(port, input, String(value2 ?? ""), press);
      else if (value2 === press.label) this.#press(port, input, press.isPressed);
    }
  }

  /** A stick can move the core's stick by an amount, or press a button. */
  #tilt(port: number, input: number, bound: string, { axis, label, value }: PadPress) {
    if (bound.split(":")[0] !== axis) return;
    const manager = this.#player.gameManager;
    if (!STICK_INPUTS.includes(input)) {
      // The label names one direction. At rest, or tilted the other way, the button is up.
      manager?.simulateInput(port, input, Number(bound === label));
      return;
    }
    // The two inputs of an axis stand next to each other, the positive one first.
    const positive = input - (input % 2);
    manager?.simulateInput(port, positive, value > 0 ? FULL_TILT * value : 0);
    manager?.simulateInput(port, positive + 1, value > 0 ? 0 : -FULL_TILT * value);
  }

  startAutofire(port: number, input: number, pressedValue: number) {
    const key = `${port}-${input}`;
    if (this.#autofire.has(key)) return;
    let isPressed = true;
    const interval = Number(this.#player.getSettingValue("autofireInterval") ?? this.#player.defaultAutoFireInterval);
    this.#autofire.set(
      key,
      setInterval(() => {
        if (this.#player.paused) return;
        isPressed = !isPressed;
        this.#player.gameManager?.simulateInput(port, input, isPressed ? pressedValue : 0);
      }, interval),
    );
  }

  stopAutofire(port: number, input: number) {
    const key = `${port}-${input}`;
    const timer = this.#autofire.get(key);
    if (timer === undefined) return;
    clearInterval(timer);
    this.#autofire.delete(key);
    this.#player.gameManager?.simulateInput(port, input, 0);
  }

  stopAllAutofire() {
    for (const key of this.#autofire.keys()) {
      const [port = 0, input = 0] = key.split("-").map(Number);
      this.stopAutofire(port, input);
    }
  }
}

export { KEY_CODES, PlayerInput, STICK_INPUTS };
