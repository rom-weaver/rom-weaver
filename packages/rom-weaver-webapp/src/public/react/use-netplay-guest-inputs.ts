import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { type HeldInputs, keyInput, mergeInputs, pressInput, readGamepad } from "./netplay-input.ts";

const NOTHING_HELD: HeldInputs = new Map();

type InputSource = "gamepad" | "keys" | "pad";
type ChangeInputs = (source: InputSource, next: (held: HeldInputs) => HeldInputs) => void;

const findGamepad = () =>
  (navigator.getGamepads?.() ?? []).find((gamepad) => gamepad?.connected && gamepad.mapping === "standard");

/** A page has to ask for gamepad presses, so this asks before each frame. Returns whether a gamepad is there. */
const useGamepadInputs = (change: ChangeInputs) => {
  const [present, setPresent] = useState(false);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      const gamepad = findGamepad();
      setPresent(Boolean(gamepad));
      change("gamepad", () => (gamepad ? readGamepad(gamepad) : NOTHING_HELD));
      frame = requestAnimationFrame(read);
    };
    frame = requestAnimationFrame(read);
    return () => cancelAnimationFrame(frame);
  }, [change]);
  return present;
};

/** Joins what the on-screen pad, the keyboard and a gamepad hold, and gives the whole of it to `hold`. */
const useNetplayGuestInputs = (hold: (held: HeldInputs) => void) => {
  const sources = useRef<Record<InputSource, HeldInputs>>({
    gamepad: NOTHING_HELD,
    keys: NOTHING_HELD,
    pad: NOTHING_HELD,
  });
  const change = useCallback<ChangeInputs>(
    (source, next) => {
      sources.current[source] = next(sources.current[source]);
      hold(mergeInputs(Object.values(sources.current)));
    },
    [hold],
  );
  const pressPad = useCallback(
    (input: number, value: number) => change("pad", (held) => pressInput(held, input, value)),
    [change],
  );
  const gamepad = useGamepadInputs(change);
  const onKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const pressed = keyInput(event.code);
    if (!pressed) return;
    // The arrow keys would scroll the page.
    event.preventDefault();
    if (event.repeat) return;
    change("keys", (held) => pressInput(held, pressed.input, event.type === "keydown" ? pressed.value : 0));
  };
  return {
    gamepad,
    // A key let go in another window is never reported.
    keyHandlers: { onBlur: () => change("keys", () => NOTHING_HELD), onKeyDown: onKey, onKeyUp: onKey },
    pressPad,
  };
};

export { useNetplayGuestInputs };
