/** The cores for each system, the default one first. A system that is not listed is its own core's name. */
const SYSTEM_CORES: Readonly<Record<string, readonly string[]>> = {
  "3ds": ["azahar"],
  atari2600: ["stella2014"],
  atari7800: ["prosystem"],
  gb: ["gambatte"],
  gba: ["mgba"],
  lynx: ["handy"],
  n64: ["mupen64plus_next"],
  nds: ["melonds"],
  nes: ["fceumm"],
  ngp: ["mednafen_ngp"],
  pce: ["mednafen_pce"],
  psp: ["ppsspp"],
  psx: ["pcsx_rearmed"],
  sega32x: ["picodrive"],
  segaCD: ["genesis_plus_gx", "picodrive"],
  segaGG: ["genesis_plus_gx"],
  segaMD: ["genesis_plus_gx", "picodrive"],
  segaMS: ["smsplus", "genesis_plus_gx", "picodrive"],
  segaSaturn: ["yabause"],
  snes: ["snes9x"],
  vb: ["beetle_vb"],
  ws: ["mednafen_wswan"],
};

const CORES_THAT_NEED_THREADS: ReadonlySet<string> = new Set(["ppsspp", "azahar"]);

type ControlRow = readonly [input: number, label: string];

const DIRECTIONS: readonly ControlRow[] = [
  [4, "UP"],
  [5, "DOWN"],
  [6, "LEFT"],
  [7, "RIGHT"],
];
const SELECT_START: readonly ControlRow[] = [
  [2, "SELECT"],
  [3, "START"],
];
const AB: readonly ControlRow[] = [
  [8, "A"],
  [0, "B"],
];
const ABXY: readonly ControlRow[] = [...AB, [9, "X"], [1, "Y"]];
const SHOULDERS: readonly ControlRow[] = [
  [10, "L"],
  [11, "R"],
];
const PLAYSTATION_BUTTONS: readonly ControlRow[] = [
  [9, "\u25B3"],
  [1, "\u25A1"],
  [0, "\uFF58"],
  [8, "\u25CB"],
  ...SELECT_START,
  ...DIRECTIONS,
];
const TWO_STICKS: readonly ControlRow[] = [
  [19, "L STICK UP"],
  [18, "L STICK DOWN"],
  [17, "L STICK LEFT"],
  [16, "L STICK RIGHT"],
  [23, "R STICK UP"],
  [22, "R STICK DOWN"],
  [21, "R STICK LEFT"],
  [20, "R STICK RIGHT"],
];
const MEGA_DRIVE: readonly ControlRow[] = [
  [1, "A"],
  [0, "B"],
  [8, "C"],
  [10, "X"],
  [9, "Y"],
  [11, "Z"],
  [3, "START"],
  [2, "MODE"],
  ...DIRECTIONS,
];

const RETROPAD: readonly ControlRow[] = [
  [0, "B"],
  [1, "Y"],
  ...SELECT_START,
  ...DIRECTIONS,
  [8, "A"],
  [9, "X"],
  ...SHOULDERS,
  [12, "L2"],
  [13, "R2"],
  [14, "L3"],
  [15, "R3"],
  ...TWO_STICKS,
];

/** What each system calls the RetroPad inputs that its core reads, in menu order. */
const CONTROL_SCHEMES: Readonly<Record<string, readonly ControlRow[]>> = {
  atari2600: [
    [0, "FIRE"],
    [2, "SELECT"],
    [3, "RESET"],
    ...DIRECTIONS,
    [10, "LEFT DIFFICULTY A"],
    [12, "LEFT DIFFICULTY B"],
    [11, "RIGHT DIFFICULTY A"],
    [13, "RIGHT DIFFICULTY B"],
    [14, "COLOR"],
    [15, "B/W"],
  ],
  atari7800: [
    [0, "BUTTON 1"],
    [8, "BUTTON 2"],
    [2, "SELECT"],
    [3, "PAUSE"],
    [9, "RESET"],
    ...DIRECTIONS,
    [10, "LEFT DIFFICULTY"],
    [11, "RIGHT DIFFICULTY"],
  ],
  gb: [...AB, ...SELECT_START, ...DIRECTIONS],
  gba: [...AB, ...SHOULDERS, ...SELECT_START, ...DIRECTIONS],
  lynx: [...AB, [10, "OPTION 1"], [11, "OPTION 2"], [3, "START"], ...DIRECTIONS],
  n64: [
    [0, "A"],
    [1, "B"],
    [3, "START"],
    [4, "D-PAD UP"],
    [5, "D-PAD DOWN"],
    [6, "D-PAD LEFT"],
    [7, "D-PAD RIGHT"],
    ...SHOULDERS,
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
  nds: [...ABXY, ...SELECT_START, ...DIRECTIONS, ...SHOULDERS, [14, "Microphone"]],
  nes: [...AB, ...SELECT_START, ...DIRECTIONS, [10, "SWAP DISKS"], [11, "EJECT/INSERT DISK"]],
  ngp: [[0, "A"], [8, "B"], [3, "OPTION"], ...DIRECTIONS],
  pce: [[8, "I"], [0, "II"], [2, "SELECT"], [3, "RUN"], ...DIRECTIONS],
  psp: [
    ...PLAYSTATION_BUTTONS,
    ...SHOULDERS,
    [19, "STICK UP"],
    [18, "STICK DOWN"],
    [17, "STICK LEFT"],
    [16, "STICK RIGHT"],
  ],
  psx: [...PLAYSTATION_BUTTONS, [10, "L1"], [11, "R1"], [12, "L2"], [13, "R2"], [14, "L3"], [15, "R3"], ...TWO_STICKS],
  sega32x: MEGA_DRIVE,
  segaCD: MEGA_DRIVE,
  segaGG: [[0, "BUTTON 1"], [8, "BUTTON 2"], [3, "START"], ...DIRECTIONS],
  segaMD: MEGA_DRIVE,
  segaMS: [[0, "BUTTON 1 / START"], [8, "BUTTON 2"], [2, "PAUSE"], ...DIRECTIONS],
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
    ...DIRECTIONS,
  ],
  snes: [...ABXY, ...SELECT_START, ...DIRECTIONS, ...SHOULDERS],
  vb: [
    ...AB,
    ...SHOULDERS,
    ...SELECT_START,
    [4, "LEFT D-PAD UP"],
    [5, "LEFT D-PAD DOWN"],
    [6, "LEFT D-PAD LEFT"],
    [7, "LEFT D-PAD RIGHT"],
    [19, "RIGHT D-PAD UP"],
    [18, "RIGHT D-PAD DOWN"],
    [17, "RIGHT D-PAD LEFT"],
    [16, "RIGHT D-PAD RIGHT"],
  ],
  ws: [
    ...AB,
    [3, "START"],
    [4, "X UP"],
    [5, "X DOWN"],
    [6, "X LEFT"],
    [7, "X RIGHT"],
    [13, "Y UP"],
    [12, "Y DOWN"],
    [10, "Y LEFT"],
    [11, "Y RIGHT"],
  ],
};

/** Inputs that the player answers itself. The core never gets them. */
const PLAYER_INPUTS = {
  quickSave: 24,
  quickLoad: 25,
  nextSlot: 26,
  fastForward: 27,
  rewind: 28,
  slowMotion: 29,
} as const;

const PLAYER_INPUT_ROWS: readonly ControlRow[] = [
  [PLAYER_INPUTS.quickSave, "QUICK SAVE STATE"],
  [PLAYER_INPUTS.quickLoad, "QUICK LOAD STATE"],
  [PLAYER_INPUTS.nextSlot, "CHANGE STATE SLOT"],
  [PLAYER_INPUTS.fastForward, "FAST FORWARD"],
  [PLAYER_INPUTS.slowMotion, "SLOW MOTION"],
  [PLAYER_INPUTS.rewind, "REWIND"],
];

/** The rows of the controls menu for a scheme. */
const controlRows = (scheme: string): readonly ControlRow[] => [
  ...(CONTROL_SCHEMES[scheme] ?? RETROPAD),
  ...PLAYER_INPUT_ROWS,
];

export { controlRows, CORES_THAT_NEED_THREADS, PLAYER_INPUTS, SYSTEM_CORES };
