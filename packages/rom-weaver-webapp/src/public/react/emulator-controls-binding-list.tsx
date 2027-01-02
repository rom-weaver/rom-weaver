import { Gamepad2, Keyboard, RotateCcw, Trash2, X } from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { EMULATOR_KEY_MAP, systemSupportsRewind } from "../../storage/browser/emulator-settings-schema.ts";
import type { PadSystem } from "./emulator-pad-layouts.ts";
import { join } from "./components/ds/cx.ts";
import { useUiLocalizer } from "./settings-context.tsx";

/** EmulatorJS names controls and buttons in capitals or lower case. The menu shows them as sentences. */
const asSentence = (value: string) => {
  const words = value.replaceAll("_", " ");
  if (words.length <= 3) return words.length === 1 ? words.toUpperCase() : words;
  const plain = words === words.toUpperCase() ? words.toLowerCase() : words;
  return plain.charAt(0).toUpperCase() + plain.slice(1);
};

type EmulatorControlBindingView = {
  key?: string;
  pad?: string;
  autofire?: boolean;
};

type EmulatorControlRow = {
  id: number;
  label: string;
  canAutofire: boolean;
  players: readonly EmulatorControlBindingView[];
};

type EmulatorBindingTarget = { player: number; id: number };

type EmulatorControlButton = {
  id: number;
  label: string;
  canAutofire: boolean;
};

type ButtonSeed = readonly [id: number, label: string];

/** EmulatorJS's analog axes cannot be held down, so autofire does not apply to them. */
const ANALOG_CONTROL_IDS: ReadonlySet<number> = new Set([16, 17, 18, 19, 20, 21, 22, 23]);

/** The small set of hotkeys every control scheme appends. */
const HOTKEY_BUTTONS: readonly ButtonSeed[] = [
  [24, "QUICK SAVE STATE"],
  [25, "QUICK LOAD STATE"],
  [26, "CHANGE STATE SLOT"],
  [27, "FAST FORWARD"],
  [29, "SLOW MOTION"],
  [28, "REWIND"],
];

const ANALOG_STICK_BUTTONS: readonly ButtonSeed[] = [
  [19, "L STICK UP"],
  [18, "L STICK DOWN"],
  [17, "L STICK LEFT"],
  [16, "L STICK RIGHT"],
  [23, "R STICK UP"],
  [22, "R STICK DOWN"],
  [21, "R STICK LEFT"],
  [20, "R STICK RIGHT"],
];

const DPAD_SELECT_START: readonly ButtonSeed[] = [
  [2, "SELECT"],
  [3, "START"],
  [4, "UP"],
  [5, "DOWN"],
  [6, "LEFT"],
  [7, "RIGHT"],
];

const TOP_SHOULDER_BUTTONS: readonly ButtonSeed[] = [
  [10, "L"],
  [11, "R"],
];

const TRIGGER_STICK_BUTTONS: readonly ButtonSeed[] = [
  [12, "L2"],
  [13, "R2"],
  [14, "L3"],
  [15, "R3"],
  ...ANALOG_STICK_BUTTONS,
];

const FACE_SHOULDER_BUTTONS: readonly ButtonSeed[] = [
  [8, "A"],
  [0, "B"],
  [9, "X"],
  [1, "Y"],
  ...DPAD_SELECT_START,
  ...TOP_SHOULDER_BUTTONS,
];

/** EmulatorJS's fallback control list for systems without their own scheme. */
const FALLBACK_BUTTONS: readonly ButtonSeed[] = [
  [0, "B"],
  [1, "Y"],
  ...DPAD_SELECT_START,
  [8, "A"],
  [9, "X"],
  ...TOP_SHOULDER_BUTTONS,
  ...TRIGGER_STICK_BUTTONS,
];

const buttonsWithOverrides = (overrides: Readonly<Record<number, string>>): readonly ButtonSeed[] =>
  FALLBACK_BUTTONS.map(([id, label]) => [id, overrides[id] ?? label] as const);

const SYSTEM_BUTTONS: Partial<Record<PadSystem, readonly ButtonSeed[]>> = {
  nes: [
    [8, "A"],
    [0, "B"],
    [2, "SELECT"],
    [3, "START"],
    [4, "UP"],
    [5, "DOWN"],
    [6, "LEFT"],
    [7, "RIGHT"],
    [10, "SWAP DISKS"],
    [11, "EJECT/INSERT DISK"],
  ],
  snes: FACE_SHOULDER_BUTTONS,
  gb: [
    [8, "A"],
    [0, "B"],
    [2, "SELECT"],
    [3, "START"],
    [4, "UP"],
    [5, "DOWN"],
    [6, "LEFT"],
    [7, "RIGHT"],
  ],
  gba: [
    [8, "A"],
    [0, "B"],
    [10, "L"],
    [11, "R"],
    [2, "SELECT"],
    [3, "START"],
    [4, "UP"],
    [5, "DOWN"],
    [6, "LEFT"],
    [7, "RIGHT"],
  ],
  n64: [
    [0, "A"],
    [1, "B"],
    [3, "START"],
    [4, "D-PAD UP"],
    [5, "D-PAD DOWN"],
    [6, "D-PAD LEFT"],
    [7, "D-PAD RIGHT"],
    [10, "L"],
    [11, "R"],
    [12, "Z"],
    [19, "STICK UP"],
    [18, "STICK DOWN"],
    [17, "STICK LEFT"],
    [16, "STICK RIGHT"],
    [23, "C-PAD UP"],
    [22, "C-PAD DOWN"],
    [21, "C-PAD LEFT"],
    [20, "C-PAD RIGHT"],
  ],
  nds: [...FACE_SHOULDER_BUTTONS, [14, "Microphone"]],
  psx: [
    [9, "△"],
    [1, "□"],
    [0, "ｘ"],
    [8, "○"],
    ...DPAD_SELECT_START,
    [10, "L1"],
    [11, "R1"],
    ...TRIGGER_STICK_BUTTONS,
  ],
  psp: [
    [9, "△"],
    [1, "□"],
    [0, "ｘ"],
    [8, "○"],
    [2, "SELECT"],
    [3, "START"],
    [4, "UP"],
    [5, "DOWN"],
    [6, "LEFT"],
    [7, "RIGHT"],
    [10, "L"],
    [11, "R"],
    [19, "STICK UP"],
    [18, "STICK DOWN"],
    [17, "STICK LEFT"],
    [16, "STICK RIGHT"],
  ],
  segaMD: [
    [1, "A"],
    [0, "B"],
    [8, "C"],
    [10, "X"],
    [9, "Y"],
    [11, "Z"],
    [3, "START"],
    [2, "MODE"],
    [4, "UP"],
    [5, "DOWN"],
    [6, "LEFT"],
    [7, "RIGHT"],
  ],
  segaMS: [
    [0, "BUTTON 1 / START"],
    [8, "BUTTON 2"],
    [2, "PAUSE"],
    [4, "UP"],
    [5, "DOWN"],
    [6, "LEFT"],
    [7, "RIGHT"],
  ],
  segaGG: [
    [0, "BUTTON 1"],
    [8, "BUTTON 2"],
    [3, "START"],
    [4, "UP"],
    [5, "DOWN"],
    [6, "LEFT"],
    [7, "RIGHT"],
  ],
  segaSaturn: [
    [1, "A"],
    [0, "B"],
    [8, "C"],
    [9, "X"],
    [10, "Y"],
    [11, "Z"],
    [12, "L"],
    [13, "R"],
    [3, "START"],
    [4, "UP"],
    [5, "DOWN"],
    [6, "LEFT"],
    [7, "RIGHT"],
  ],
  atari7800: [
    [0, "BUTTON 1"],
    [8, "BUTTON 2"],
    [2, "SELECT"],
    [3, "PAUSE"],
    [9, "RESET"],
    [4, "UP"],
    [5, "DOWN"],
    [6, "LEFT"],
    [7, "RIGHT"],
    [10, "LEFT DIFFICULTY"],
    [11, "RIGHT DIFFICULTY"],
  ],
  lynx: [
    [8, "A"],
    [0, "B"],
    [10, "OPTION 1"],
    [11, "OPTION 2"],
    [3, "START"],
    [4, "UP"],
    [5, "DOWN"],
    [6, "LEFT"],
    [7, "RIGHT"],
  ],
  "3ds": buttonsWithOverrides({
    10: "L",
    11: "R",
    12: "ZL",
    13: "ZR",
    14: "HOME AND SWAP SCREENS",
    15: "TOUCH PRESS",
    16: "CIRCLE PAD RIGHT",
    17: "CIRCLE PAD LEFT",
    18: "CIRCLE PAD DOWN",
    19: "CIRCLE PAD UP",
    20: "C-STICK RIGHT",
    21: "C-STICK LEFT",
    22: "C-STICK DOWN",
    23: "C-STICK UP",
  }),
  gc: buttonsWithOverrides({
    2: "TRIFORCE COIN",
    10: "TRIFORCE TEST",
    11: "Z",
    12: "L",
    13: "R",
    14: "L ANALOG",
    15: "R ANALOG",
    16: "STICK RIGHT",
    17: "STICK LEFT",
    18: "STICK DOWN",
    19: "STICK UP",
    20: "C-STICK RIGHT",
    21: "C-STICK LEFT",
    22: "C-STICK DOWN",
    23: "C-STICK UP",
  }),
  ps2: buttonsWithOverrides({ 0: "CROSS", 1: "SQUARE", 8: "CIRCLE", 9: "TRIANGLE", 10: "L1", 11: "R1" }),
  wii: buttonsWithOverrides({
    0: "B",
    1: "2",
    2: "-",
    3: "+",
    8: "A",
    9: "1",
    13: "SHAKE",
    15: "HOME",
    16: "TILT RIGHT",
    17: "TILT LEFT",
    18: "TILT DOWN",
    19: "TILT UP",
  }),
};

const toControlButtons = (seeds: readonly ButtonSeed[]): EmulatorControlButton[] =>
  seeds.map(([id, label]) => ({
    canAutofire: !ANALOG_CONTROL_IDS.has(id),
    id,
    label,
  }));

const REWIND_INPUT = 28;

/** The button rows EmulatorJS's controls menu shows for a system. */
const emulatorControlsForSystem = (system?: PadSystem | null): EmulatorControlButton[] => {
  const hotkeys = systemSupportsRewind(system) ? HOTKEY_BUTTONS : HOTKEY_BUTTONS.filter(([id]) => id !== REWIND_INPUT);
  return toControlButtons([...((system && SYSTEM_BUTTONS[system]) || FALLBACK_BUTTONS), ...hotkeys]);
};

const ControlRow = ({
  active,
  control,
  player,
  waitingText,
  onAutofire,
  onCancel,
  onClear,
  onStart,
}: {
  active: boolean;
  control: EmulatorControlRow;
  player: number;
  waitingText: string;
  onAutofire: (target: EmulatorBindingTarget, value: boolean) => void;
  onCancel: () => void;
  onClear: (target: EmulatorBindingTarget) => void;
  onStart: (target: EmulatorBindingTarget) => void;
}) => {
  const localizer = useUiLocalizer();
  const id = useId();
  const bound = control.players[player];
  const target = { id: control.id, player };
  const label = asSentence(control.label);
  return (
    <li className={join("emulator-bind", active && "is-binding")}>
      <strong>{label}</strong>
      {/* One button for both states, so the keyboard keeps its place in the list. */}
      <button
        aria-describedby={active ? undefined : id}
        aria-label={`${localizer.message(active ? "ui.player.cancel" : "ui.player.set")}: ${label}`}
        className="btn slim emulator-bind-set"
        onClick={() => (active ? onCancel() : onStart(target))}
        type="button"
      >
        {active ? (
          <>
            <span>{waitingText}</span>
            <X aria-hidden="true" />
          </>
        ) : (
          <span className="emulator-bind-keys" id={id}>
            <span>
              <Keyboard aria-hidden="true" />
              <span className="sr-only">{localizer.message("ui.player.keyboard")}</span>
              <span>{bound?.key ? asSentence(bound.key) : "-"}</span>
            </span>
            <span>
              <Gamepad2 aria-hidden="true" />
              <span className="sr-only">{localizer.message("ui.player.gamepad")}</span>
              <span>{bound?.pad ? asSentence(bound.pad) : "-"}</span>
            </span>
          </span>
        )}
      </button>
      {active ? null : (
        <>
          <span className="emulator-bind-autofire">
            {control.canAutofire ? (
              <label className="emulator-switch">
                <input
                  aria-label={`${localizer.message("ui.player.autofire")}: ${label}`}
                  checked={bound?.autofire ?? false}
                  onChange={(event) => onAutofire(target, event.currentTarget.checked)}
                  type="checkbox"
                />
              </label>
            ) : null}
          </span>
          <button
            aria-label={`${localizer.message("ui.player.clear")}: ${label}`}
            className="btn slim ghost emulator-icon-btn"
            onClick={() => onClear(target)}
            title={localizer.message("ui.player.clear")}
            type="button"
          >
            <X aria-hidden="true" />
          </button>
        </>
      )}
    </li>
  );
};

/** Shared player tabs, binding rows, and reset/clear actions for the menu and Settings. */
const ControlsBindingList = ({
  binding,
  controls,
  waitingText,
  renderPlayerExtra,
  onAutofire,
  onCancelBinding,
  onClear,
  onClearAll,
  onKey,
  onReset,
  onStartBinding,
}: {
  binding: EmulatorBindingTarget | null;
  controls: readonly EmulatorControlRow[];
  waitingText?: string;
  renderPlayerExtra?: (player: number) => ReactNode;
  onAutofire: (target: EmulatorBindingTarget, value: boolean) => void;
  onCancelBinding: () => void;
  onClear: (target: EmulatorBindingTarget) => void;
  onClearAll: () => void;
  onKey: (target: EmulatorBindingTarget, keyCode: number) => void;
  onReset: () => void;
  onStartBinding: (target: EmulatorBindingTarget) => void;
}) => {
  const localizer = useUiLocalizer();
  const [player, setPlayer] = useState(0);
  const waiting = binding !== null;
  const waitingLabel = waitingText ?? localizer.message("ui.player.bindWaiting");

  // A key pressed on the app's page never reaches the frame. The page passes it on.
  useEffect(() => {
    if (!binding) return undefined;
    const capture = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.type !== "keydown" || event.repeat) return;
      if (event.key === "Escape") onCancelBinding();
      // EmulatorJS stores keys by key code.
      else if (EMULATOR_KEY_MAP[event.keyCode]) onKey(binding, event.keyCode);
    };
    window.addEventListener("keydown", capture, true);
    window.addEventListener("keyup", capture, true);
    return () => {
      window.removeEventListener("keydown", capture, true);
      window.removeEventListener("keyup", capture, true);
    };
  }, [binding, onCancelBinding, onKey]);

  return (
    <>
      <fieldset className="seg emulator-bind-players">
        <legend className="sr-only">{localizer.message("ui.player.playerLabel")}</legend>
        {[0, 1, 2, 3].map((index) => (
          <button
            aria-pressed={player === index}
            className="seg-btn"
            key={index}
            onClick={() => {
              onCancelBinding();
              setPlayer(index);
            }}
            type="button"
          >
            {localizer.message("ui.player.playerNumber", { player: index + 1 })}
          </button>
        ))}
      </fieldset>
      {renderPlayerExtra?.(player)}
      <p className="sr-only" role="status">
        {waiting ? waitingLabel : ""}
      </p>
      <div className="setgroup emulator-binds">
        <div className="gtitle">
          <span>{localizer.message("ui.player.playerNumber", { player: player + 1 })}</span>
          <span aria-hidden="true">{localizer.message("ui.player.autofire")}</span>
        </div>
        <ul>
          {controls.map((control) => (
            <ControlRow
              active={binding?.player === player && binding.id === control.id}
              control={control}
              key={control.id}
              onAutofire={onAutofire}
              onCancel={onCancelBinding}
              onClear={onClear}
              onStart={onStartBinding}
              player={player}
              waitingText={waitingLabel}
            />
          ))}
        </ul>
      </div>
      <div className="emulator-actions">
        <button className="btn" onClick={onReset} type="button">
          <RotateCcw aria-hidden="true" />
          {localizer.message("ui.player.resetControls")}
        </button>
        <button className="btn danger" onClick={onClearAll} type="button">
          <Trash2 aria-hidden="true" />
          {localizer.message("ui.player.clearControls")}
        </button>
      </div>
    </>
  );
};

export type { EmulatorBindingTarget, EmulatorControlBindingView, EmulatorControlRow };
export { ControlsBindingList, emulatorControlsForSystem };
