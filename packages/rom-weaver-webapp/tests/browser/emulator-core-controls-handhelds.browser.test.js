import * as roms from "./emulator-core-fixtures.js";
import { testCoreControls } from "./emulator-core-controls.js";
import { DRAWN_SHARE } from "./emulator-picture.js";

testCoreControls(
  [
    ["gb", "loop.gb", roms.buildGameBoyRom, DRAWN_SHARE],
    ["gba", "loop.gba", roms.buildGbaRom, DRAWN_SHARE],
    ["segaGG", "loop.gg", roms.buildMasterSystemRom, DRAWN_SHARE],
    ["lynx", "loop.lnx", roms.buildLynxRom, DRAWN_SHARE],
    ["nds", "loop.nds", roms.buildNdsRom, DRAWN_SHARE],
  ],
  45_000,
);
