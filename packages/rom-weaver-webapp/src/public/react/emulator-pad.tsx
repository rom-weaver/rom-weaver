/** The on-screen pad, drawn over the player. A touch, a pen and the mouse all play it. */

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import { placePad, type PadArea, type PadMode as PadPlace } from "./emulator-pad-geometry.ts";
import { createPadInput, type PadInput } from "./emulator-pad-input.ts";
import {
  DPAD_INPUTS,
  padSpec,
  type PadButton,
  type PadControl,
  type PadDpad,
  type PadShape,
  type PadStick,
  type PadSystem,
} from "./emulator-pad-layouts.ts";
import { PAD_SIZE_FACTORS, type PadPreferences } from "./emulator-pad-preferences.ts";
import { useUiLocalizer } from "./settings-context.tsx";

/** A player narrower than this puts the pad under the picture, not beside it. */
const SIDES_MIN_WIDTH = 560;

const SHAPES: Record<PadShape, string> = {
  circle: "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 0 0 0-17Z",
  cross: "m5 5 14 14M19 5 5 19",
  square: "M4.5 4.5h15v15h-15Z",
  triangle: "M12 4 21 19.5H3Z",
};

/** What EmulatorJS calls a key, shortened to fit under a button. */
const KEY_NAMES: Readonly<Record<string, string>> = {
  "down arrow": "↓",
  "left arrow": "←",
  "right arrow": "→",
  "up arrow": "↑",
};
const keyName = (key: string) => KEY_NAMES[key] ?? (key.length === 1 ? key.toUpperCase() : key);

/** The keys of some inputs, or nothing when any of them has none. */
const keysOf = (inputs: readonly number[], keys: ReadonlyMap<number, string>) => {
  const names = inputs.map((input) => keys.get(input));
  return names.every(Boolean) ? names.map((name) => keyName(name as string)).join(" ") : undefined;
};

/** The screen's shape and the player's size, which decide where the pad goes. */
const useArea = (host: HTMLElement, touch: boolean) => {
  const [area, setArea] = useState<Pick<PadArea, "mode" | "width" | "height">>();
  useLayoutEffect(() => {
    const stage = host.closest<HTMLElement>(".emulator-player-stage") ?? host;
    const portrait = typeof matchMedia === "function" ? matchMedia("(orientation: portrait)") : undefined;
    const measure = () => {
      const narrow = stage.clientWidth < SIDES_MIN_WIDTH;
      const mode: PadPlace = narrow || (touch && portrait?.matches) ? "below" : "sides";
      const next = { height: host.clientHeight, mode, width: host.clientWidth || stage.clientWidth };
      setArea((current) =>
        current && current.mode === next.mode && current.width === next.width && current.height === next.height
          ? current
          : next,
      );
    };
    measure();
    const size = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : undefined;
    size?.observe(host);
    size?.observe(stage);
    portrait?.addEventListener?.("change", measure);
    return () => {
      size?.disconnect();
      portrait?.removeEventListener?.("change", measure);
    };
  }, [host, touch]);
  return area;
};

/** Tells the player's frame how much room the pad takes, so the picture stays clear of it. */
const useReservedRoom = (host: HTMLElement, mode: PadPlace | "off" | undefined, band: number, gutter: number) => {
  useLayoutEffect(() => {
    const frame = host.parentElement;
    // Without a mode the stylesheet's own room stays.
    if (!(frame && mode)) return undefined;
    frame.setAttribute("data-pad", mode);
    frame.style.setProperty("--emulator-pad-band", `${band}px`);
    frame.style.setProperty("--emulator-pad-gutter", `${gutter}px`);
    return () => {
      frame.removeAttribute("data-pad");
      frame.style.removeProperty("--emulator-pad-band");
      frame.style.removeProperty("--emulator-pad-gutter");
    };
  }, [host, mode, band, gutter]);
};

type ControlProps<Control extends PadControl> = {
  control: Control;
  lit: ReadonlySet<number>;
  keys: ReadonlyMap<number, string>;
};

const at = ({ x, y }: PadControl, width: number, height: number): CSSProperties => ({
  height,
  left: x - width / 2,
  top: y - height / 2,
  width,
});

const KeyLabel = ({ text }: { text: string | undefined }) =>
  text ? <small className="emulator-pad-key">{text}</small> : null;

const ButtonControl = ({ control, lit, keys }: ControlProps<PadButton>) => (
  <button
    aria-label={control.name}
    className={control.width === control.height ? "emulator-pad-button is-round" : "emulator-pad-button"}
    data-lit={lit.has(control.input) || undefined}
    style={{
      ...at(control, control.width, control.height),
      fontSize: Math.min(control.width, control.height) * (control.text.length > 2 ? 0.36 : 0.42),
    }}
    tabIndex={-1}
    type="button"
  >
    {control.shape ? (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d={SHAPES[control.shape]} />
      </svg>
    ) : (
      control.text
    )}
    <KeyLabel text={keysOf([control.input], keys)} />
  </button>
);

/** Up, down, left and right arrows, in the order of the D-pad's inputs. */
const ARROWS = ["M50 6 59 18H41Z", "M50 94 41 82H59Z", "M6 50 18 41V59Z", "M94 50 82 59V41Z"];

const DpadControl = ({ control, lit, keys }: ControlProps<PadDpad>) => {
  const inputs = control.inputs ?? DPAD_INPUTS;
  const names = keysOf(inputs, keys);
  return (
    <div className="emulator-pad-dpad" style={at(control, control.size, control.size)}>
      <svg aria-hidden="true" viewBox="0 0 100 100">
        <path d="M33 4q0-4 4-4h26q4 0 4 4v29h29q4 0 4 4v26q0 4-4 4H67v29q0 4-4 4H37q-4 0-4-4V67H4q-4 0-4-4V37q0-4 4-4h29Z" />
        {ARROWS.map((path, index) => (
          <path data-lit={lit.has(inputs[index] as number) || undefined} d={path} key={path} />
        ))}
      </svg>
      <KeyLabel text={names === "↑ ↓ ← →" ? "↑↓←→" : names} />
    </div>
  );
};

const StickControl = ({
  control,
  lit,
  keys,
  offset,
}: ControlProps<PadStick> & { offset: { dx: number; dy: number } }) => (
  <div
    className="emulator-pad-stick"
    data-lit={control.inputs.some((input) => lit.has(input)) || undefined}
    style={at(control, control.radius * 2, control.radius * 2)}
  >
    <span style={{ translate: `${offset.dx * 0.5}px ${offset.dy * 0.5}px` }}>{control.text}</span>
    <KeyLabel text={keysOf(control.inputs, keys)} />
  </div>
);

/** Follows the pointers on the pad. Each change draws it again, for the held buttons and the sticks. */
const usePointers = (input: PadInput) => {
  const [, draw] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    const release = () => {
      input.releaseAll();
      draw();
    };
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("blur", release);
      input.releaseAll();
    };
  }, [input]);
  const point = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top] as const;
  };
  const up = (event: PointerEvent<HTMLElement>) => {
    input.up(event.pointerId, event.timeStamp);
    draw();
  };
  return {
    onContextMenu: (event: { preventDefault: () => void }) => event.preventDefault(),
    onLostPointerCapture: up,
    onPointerCancel: up,
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || !input.down(event.pointerId, ...point(event), event.timeStamp)) return;
      // Keeps the keyboard on the game.
      event.preventDefault();
      (event.target as Element).setPointerCapture?.(event.pointerId);
      draw();
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      input.move(event.pointerId, ...point(event));
      draw();
    },
    onPointerUp: up,
  };
};

type EmulatorPadProps = {
  /** Covers the player, over the picture's frame. */
  host: HTMLElement;
  system: PadSystem;
  /** Port 1 holds a controller with sticks. */
  analog: boolean;
  preferences: PadPreferences;
  shown: boolean;
  /** The pad shows once the game starts, so the frame keeps the room it has until then. */
  pending?: boolean;
  touch: boolean;
  /** The key bound to each input, for the labels. */
  keys: ReadonlyMap<number, string>;
  /** Inputs that the keyboard or a gamepad holds. */
  lit: ReadonlySet<number>;
  send: (input: number, value: number) => void;
};

const NO_KEYS: ReadonlyMap<number, string> = new Map();

const EmulatorPad = ({
  host,
  system,
  analog,
  preferences,
  shown,
  pending,
  touch,
  keys,
  lit,
  send,
}: EmulatorPadProps) => {
  const localizer = useUiLocalizer();
  const area = useArea(host, touch);
  const direction = preferences.directions[system];
  const { leftHanded, doubleTapClick } = preferences;
  const size = PAD_SIZE_FACTORS[preferences.size];
  const mode = shown ? area?.mode : undefined;
  const width = area?.width ?? 0;
  // Only a pad beside the picture depends on the height, which the band under a picture changes.
  const height = mode === "sides" ? (area?.height ?? 0) : 0;
  const placed = useMemo(() => {
    if (!mode) return { band: 0, controls: [], gutter: 0 };
    const spec = padSpec(system, { analog, ...(direction ? { direction } : {}) });
    return placePad(spec, { height, leftHanded, mode, size, width });
  }, [mode, width, height, system, analog, direction, leftHanded, size]);
  useReservedRoom(host, mode ?? (pending ? undefined : "off"), placed.band, placed.gutter);
  const input = useMemo(
    () => createPadInput(placed.controls, { doubleTapClick, send }),
    [placed.controls, doubleTapClick, send],
  );
  const handlers = usePointers(input);
  if (!mode) return null;

  const held = input.held();
  const allLit = new Set([...held, ...lit]);
  const labels = preferences.keyLabels && !touch ? keys : NO_KEYS;
  return (
    <fieldset
      aria-label={localizer.message("ui.player.pad")}
      className="emulator-pad"
      data-place={mode}
      style={{ opacity: Number(preferences.opacity) / 100, ...(mode === "below" ? { height: placed.band } : {}) }}
      {...handlers}
    >
      {placed.controls.map((control, index) => {
        const id = `${control.kind}-${index}`;
        if (control.kind === "button") return <ButtonControl control={control} key={id} keys={labels} lit={allLit} />;
        if (control.kind === "dpad") return <DpadControl control={control} key={id} keys={labels} lit={allLit} />;
        return <StickControl control={control} key={id} keys={labels} lit={allLit} offset={input.knob(index)} />;
      })}
    </fieldset>
  );
};

export { EmulatorPad };
