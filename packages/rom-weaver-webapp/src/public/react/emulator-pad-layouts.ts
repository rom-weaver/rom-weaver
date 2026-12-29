/**
 * The on-screen pad of each system. Numbers are the RetroPad inputs that the system's core reads each control from.
 * Positions are design units inside a cluster 180 wide, one for each thumb. `emulator-pad-geometry.ts` places them.
 */

/** The systems that have their own pad. `generic` covers a core with none. */
type PadSystem =
  | "3ds"
  | "atari2600"
  | "atari7800"
  | "gb"
  | "gba"
  | "gc"
  | "generic"
  | "lynx"
  | "n64"
  | "nds"
  | "nes"
  | "ngp"
  | "pce"
  | "ps2"
  | "psp"
  | "psx"
  | "sega32x"
  | "segaGG"
  | "segaMD"
  | "segaMS"
  | "segaSaturn"
  | "snes"
  | "vb"
  | "wii"
  | "ws";

/** What moves the game: the D-pad, or a stick where the D-pad would be. */
type PadDirection = "dpad" | "stick";

type PadShape = "circle" | "square" | "triangle" | "cross";

type PadButton = {
  kind: "button";
  input: number;
  /** The words on the button. A button with a `shape` draws that in their place. */
  text: string;
  /** What a screen reader calls it. */
  name: string;
  shape?: PadShape;
  /** The centre. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** The input takes an amount, not a press. */
  analog?: boolean;
};

type PadDpad = {
  kind: "dpad";
  x: number;
  y: number;
  size: number;
  /** Up, down, left, right. Defaults to the main D-pad (`DPAD_INPUTS`). */
  inputs?: readonly [number, number, number, number];
};

type PadStick = {
  kind: "stick";
  x: number;
  y: number;
  radius: number;
  /** Right, left, down, up. */
  inputs: readonly [number, number, number, number];
  /** Sends the four D-pad inputs as presses, for a system without a stick of its own. */
  digital: boolean;
  text: string;
  /** The input of pressing this stick in, on a controller that has it. */
  click?: number;
};

type PadControl = PadButton | PadDpad | PadStick;

/** A button that the geometry places: a shoulder button, or a middle one such as Start. */
type PadKey = { input: number; text: string; name: string; width?: number };

type PadSpec = {
  left: { controls: PadControl[]; height: number };
  right: { controls: PadControl[]; height: number };
  shoulders: { left: PadKey[]; right: PadKey[] };
  middle: PadKey[];
};

const CLUSTER_WIDTH = 180;
const ONE_ROW_HEIGHT = 160;
const TWO_ROW_HEIGHT = 252;

/** The D-pad inputs: up, down, left, right. */
const DPAD_INPUTS = [4, 5, 6, 7] as const;
/** A digital stick's inputs in the order of an analog stick's: right, left, down, up. */
const DPAD_AS_STICK = [7, 6, 5, 4] as const;
const LEFT_STICK = [16, 17, 18, 19] as const;
const RIGHT_STICK = [20, 21, 22, 23] as const;
const L3 = 14;
const R3 = 15;

const key = (input: number, text: string, name = text, width?: number): PadKey => ({
  input,
  name,
  text,
  ...(width === undefined ? {} : { width }),
});

type ButtonOptions = Pick<PadButton, "x" | "y"> & Partial<PadButton> & { size?: number };

const button = (
  input: number,
  text: string,
  { x, y, name = text, size = 56, width = size, height = size, shape, analog }: ButtonOptions,
): PadButton => ({
  height,
  input,
  kind: "button",
  name,
  text,
  width,
  x,
  y,
  ...(shape ? { shape } : {}),
  ...(analog ? { analog } : {}),
});

/** Four buttons around one middle: top, left, right and bottom. */
const diamond = (buttons: readonly [number, string, PadShape?][]): PadButton[] => {
  const places = [
    [100, 30],
    [50, 80],
    [150, 80],
    [100, 130],
  ] as const;
  return buttons.map(([input, text, shape], index) => {
    const [x, y] = places[index] ?? places[0];
    return button(input, text, { x, y, ...(shape ? { shape } : {}) });
  });
};

/** A over and right of B, as a thumb sweeps. */
const pair = (first: [number, string], second: [number, string]): PadButton[] => [
  button(first[0], first[1], { x: 54, y: 108, size: 64 }),
  button(second[0], second[1], { x: 136, y: 64, size: 64 }),
];

/** Two slanted rows of three. */
const six = (inputs: readonly number[]): PadButton[] =>
  ["X", "Y", "Z", "A", "B", "C"].map((text, index) =>
    button(inputs[index] ?? 0, text, {
      size: 52,
      x: 34 + (index % 3) * 58,
      y: (index < 3 ? 58 : 118) - (index % 3) * 12,
    }),
  );

const PLAYSTATION_FACE = () =>
  diamond([
    [9, "Triangle", "triangle"],
    [1, "Square", "square"],
    [8, "Circle", "circle"],
    [0, "Cross", "cross"],
  ]);

/** Nintendo's four: X on top, Y left, A right, B at the bottom. */
const NINTENDO_FACE = () =>
  diamond([
    [9, "X"],
    [1, "Y"],
    [8, "A"],
    [0, "B"],
  ]);

const SELECT_START = () => [key(2, "Select"), key(3, "Start")];
const L_R = () => ({ left: [key(10, "L")], right: [key(11, "R")] });
const NO_SHOULDERS = () => ({ left: [], right: [] });

/** The controls of one system, before the player's choice of direction control. */
type SystemPad = {
  face: PadControl[];
  /** A second D-pad under the face buttons (Virtual Boy Right D-Pad, WonderSwan Y-pad). */
  faceDpad?: PadDpad;
  /** A second stick under the face buttons. */
  faceStick?: PadStick;
  /** The system's left stick. */
  stick?: { text: string; click?: number };
  /** The D-pad is on top unless the system's own controller puts the stick there. */
  stickFirst?: boolean;
  shoulders: PadSpec["shoulders"];
  middle: PadKey[];
};

const rightStick = (text: string, radius: number, click?: number): PadStick => ({
  digital: false,
  inputs: RIGHT_STICK,
  kind: "stick",
  radius,
  text,
  x: 76,
  y: 206,
  ...(click === undefined ? {} : { click }),
});

const playStation = (sticks: boolean): SystemPad => ({
  face: PLAYSTATION_FACE(),
  middle: SELECT_START(),
  shoulders: {
    left: [key(12, "L2"), key(10, "L1")],
    right: [key(11, "R1"), key(13, "R2")],
  },
  ...(sticks ? { faceStick: rightStick("R stick", 42, R3), stick: { click: L3, text: "L stick" } } : {}),
});

const twoButtons = (middle: PadKey[], first: [number, string], second: [number, string]): SystemPad => ({
  face: pair(first, second),
  middle,
  shoulders: NO_SHOULDERS(),
});

const sixButtonSega = (): SystemPad => ({
  face: six([10, 9, 11, 1, 0, 8]),
  middle: [key(2, "Mode"), key(3, "Start")],
  shoulders: NO_SHOULDERS(),
});

/** B and A over a second D-pad, for handhelds with two directional pads. */
const twoButtonsAndDpad = (
  middle: PadKey[],
  inputs: readonly [number, number, number, number],
  shoulders: PadSpec["shoulders"] = NO_SHOULDERS(),
): SystemPad => ({
  face: [button(0, "B", { x: 54, y: 78, size: 58 }), button(8, "A", { x: 136, y: 42, size: 58 })],
  faceDpad: { inputs, kind: "dpad", size: 104, x: 90, y: 192 },
  middle,
  shoulders,
});

const PADS: Record<PadSystem, (analog: boolean) => SystemPad> = {
  "3ds": () => ({
    face: NINTENDO_FACE(),
    faceStick: rightStick("C", 32),
    middle: SELECT_START(),
    shoulders: { left: [key(12, "ZL"), key(10, "L")], right: [key(11, "R"), key(13, "ZR")] },
    stick: { text: "Circle Pad" },
    stickFirst: true,
  }),
  atari2600: () => ({
    face: [button(0, "Fire", { x: 90, y: 80, size: 76 })],
    middle: [key(2, "Select"), key(3, "Reset")],
    shoulders: NO_SHOULDERS(),
  }),
  atari7800: () => twoButtons([key(2, "Select"), key(3, "Pause"), key(9, "Reset")], [0, "1"], [8, "2"]),
  gb: () => twoButtons(SELECT_START(), [0, "B"], [8, "A"]),
  gba: () => ({ ...twoButtons(SELECT_START(), [0, "B"], [8, "A"]), shoulders: L_R() }),
  gc: () => ({
    face: [
      button(8, "A", { x: 100, y: 88, size: 68 }),
      button(0, "B", { x: 44, y: 118, size: 48 }),
      button(9, "X", { x: 156, y: 72, height: 60, width: 40 }),
      button(1, "Y", { x: 88, y: 26, height: 38, width: 60 }),
    ],
    faceStick: rightStick("C", 38),
    middle: [key(3, "Start")],
    shoulders: { left: [key(12, "L")], right: [key(11, "Z", "Z", 60), key(13, "R")] },
    stick: { text: "Stick" },
    stickFirst: true,
  }),
  generic: () => ({ face: NINTENDO_FACE(), middle: SELECT_START(), shoulders: L_R() }),
  lynx: () =>
    twoButtons([key(10, "Opt 1", "Option 1"), key(11, "Opt 2", "Option 2"), key(3, "Start")], [0, "B"], [8, "A"]),
  n64: () => ({
    face: [
      button(23, "C▲", { x: 118, y: 20, analog: true, name: "C up", size: 36 }),
      button(21, "C◀", { x: 88, y: 50, analog: true, name: "C left", size: 36 }),
      button(20, "C▶", { x: 148, y: 50, analog: true, name: "C right", size: 36 }),
      button(22, "C▼", { x: 118, y: 80, analog: true, name: "C down", size: 36 }),
      button(0, "A", { x: 120, y: 134, size: 60 }),
      button(1, "B", { x: 56, y: 108, size: 54 }),
    ],
    middle: [key(3, "Start")],
    shoulders: { left: [key(12, "Z"), key(10, "L")], right: [key(11, "R")] },
    stick: { text: "Stick" },
    stickFirst: true,
  }),
  nds: () => ({ face: NINTENDO_FACE(), middle: SELECT_START(), shoulders: L_R() }),
  nes: () => twoButtons(SELECT_START(), [0, "B"], [8, "A"]),
  ngp: () => twoButtons([key(3, "Option")], [0, "A"], [8, "B"]),
  pce: () => twoButtons([key(2, "Select"), key(3, "Run")], [0, "II"], [8, "I"]),
  ps2: () => playStation(true),
  psp: () => ({
    face: PLAYSTATION_FACE(),
    middle: SELECT_START(),
    shoulders: L_R(),
    stick: { text: "Analog" },
  }),
  psx: playStation,
  sega32x: sixButtonSega,
  segaGG: () => twoButtons([key(3, "Start")], [0, "1"], [8, "2"]),
  segaMD: sixButtonSega,
  segaMS: () => twoButtons([key(3, "Pause")], [0, "1"], [8, "2"]),
  segaSaturn: () => ({
    face: six([9, 10, 11, 1, 0, 8]),
    middle: [key(3, "Start")],
    shoulders: { left: [key(12, "L")], right: [key(13, "R")] },
  }),
  snes: () => ({ face: NINTENDO_FACE(), middle: SELECT_START(), shoulders: L_R() }),
  // beetle_vb maps Right D-Pad Up/Down/Left/Right to L2/L3/R2/R3 (12/14/13/15).
  vb: () => twoButtonsAndDpad(SELECT_START(), [12, 14, 13, 15], L_R()),
  wii: () => ({
    face: [
      button(8, "A", { x: 112, y: 48, size: 64 }),
      button(0, "B", { x: 52, y: 84, size: 56 }),
      button(9, "1", { x: 96, y: 134, size: 48 }),
      button(1, "2", { x: 152, y: 110, size: 48 }),
    ],
    middle: [key(2, "−", "Minus"), key(15, "Home"), key(3, "+", "Plus")],
    shoulders: { left: [], right: [key(13, "Shake")] },
    stick: { text: "Tilt" },
  }),
  // mednafen_wswan maps Y Cursor Up/Down/Left/Right to R2/L2/L/R (13/12/10/11) and Rotate to Select (2).
  ws: () => twoButtonsAndDpad([key(2, "Rotate", "Rotate screen"), key(3, "Start")], [13, 12, 10, 11]),
};

const CORE_SYSTEMS: Readonly<Record<string, PadSystem>> = {
  "3ds": "3ds",
  atari2600: "atari2600",
  atari7800: "atari7800",
  gb: "gb",
  gba: "gba",
  lynx: "lynx",
  n64: "n64",
  nds: "nds",
  nes: "nes",
  ngp: "ngp",
  pce: "pce",
  psp: "psp",
  psx: "psx",
  sega32x: "sega32x",
  segaGG: "segaGG",
  segaMD: "segaMD",
  segaMS: "segaMS",
  segaSaturn: "segaSaturn",
  snes: "snes",
  tabstationtoo: "ps2",
  vb: "vb",
  ws: "ws",
};

/** The pad a core plays with. The dolphin core plays two consoles. */
const padSystem = (core: string, wii = false): PadSystem => {
  if (core === "dolphin") return wii ? "wii" : "gc";
  return CORE_SYSTEMS[core] ?? "generic";
};

/** Whether port 1 holds sticks. Only a PlayStation game can start on a digital pad. */
const hasAnalogPad = (player: { analogPad: boolean } | undefined, core: string) =>
  player?.analogPad === true || core !== "psx";

/** The direction control that a system's own controller puts under the thumb. */
const defaultDirection = (system: PadSystem): PadDirection => (PADS[system](true).stickFirst ? "stick" : "dpad");

/** Whether the system's pad can press both sticks in. `analog` is off for a PlayStation game on a digital pad. */
const hasStickClicks = (system: PadSystem, analog: boolean) => PADS[system](analog).stick?.click !== undefined;

/** The left cluster: the chosen control on top and, on a system with a stick, the other under it. */
const leftCluster = ({ stick }: SystemPad, direction: PadDirection) => {
  if (!stick) {
    const control: PadControl =
      direction === "stick"
        ? { digital: true, inputs: DPAD_AS_STICK, kind: "stick", radius: 58, text: "Move", x: 80, y: 80 }
        : { kind: "dpad", size: 140, x: 80, y: 80 };
    return { controls: [control], height: ONE_ROW_HEIGHT };
  }
  const stickAt = (x: number, y: number, radius: number): PadStick => ({
    digital: false,
    inputs: LEFT_STICK,
    kind: "stick",
    radius,
    text: stick.text,
    x,
    y,
    ...(stick.click === undefined ? {} : { click: stick.click }),
  });
  const controls: PadControl[] =
    direction === "stick"
      ? [stickAt(80, 80, 54), { kind: "dpad", size: 92, x: 104, y: 204 }]
      : [{ kind: "dpad", size: 140, x: 80, y: 80 }, stickAt(104, 206, 42)];
  // The stick-click button sits in the outer corner beside its stick.
  if (stick.click !== undefined) {
    controls.push(button(stick.click, "L3", { x: 22, y: direction === "stick" ? 158 : 230, size: 40 }));
  }
  return { controls, height: TWO_ROW_HEIGHT };
};

const rightCluster = ({ face, faceDpad, faceStick }: SystemPad) => {
  if (faceDpad) return { controls: [...face, faceDpad], height: TWO_ROW_HEIGHT };
  if (!faceStick) return { controls: face, height: ONE_ROW_HEIGHT };
  const controls: PadControl[] = [...face, faceStick];
  if (faceStick.click !== undefined) controls.push(button(faceStick.click, "R3", { x: 156, y: 230, size: 40 }));
  return { controls, height: TWO_ROW_HEIGHT };
};

/** EmulatorJS's `vb` scheme binds Right D-Pad keys to 16..19; `beetle_vb` reads L2/L3/R2/R3 (12/14/13/15). */
const VB_RIGHT_DPAD_REMAP: Readonly<Record<number, number>> = { 16: 15, 17: 13, 18: 14, 19: 12 };

/** Maps EmulatorJS's input numbers to the ones a core reads, for each core where they differ. */
const INPUT_REMAPS: Readonly<Partial<Record<string, Readonly<Record<number, number>>>>> = {
  // EmulatorJS binds Pause to Select, but the Master System cores pause on Start.
  segaMS: { 2: 3 },
  vb: VB_RIGHT_DPAD_REMAP,
};

const padSpec = (
  system: PadSystem,
  { direction = defaultDirection(system), analog = true }: { direction?: PadDirection; analog?: boolean } = {},
): PadSpec => {
  const pad = PADS[system](analog);
  return {
    left: leftCluster(pad, direction),
    middle: pad.middle,
    right: rightCluster(pad),
    shoulders: pad.shoulders,
  };
};

export type { PadButton, PadControl, PadDirection, PadDpad, PadKey, PadShape, PadSpec, PadStick, PadSystem };
export {
  CLUSTER_WIDTH,
  defaultDirection,
  DPAD_INPUTS,
  hasAnalogPad,
  hasStickClicks,
  INPUT_REMAPS,
  L3,
  padSpec,
  padSystem,
  R3,
  VB_RIGHT_DPAD_REMAP,
};
