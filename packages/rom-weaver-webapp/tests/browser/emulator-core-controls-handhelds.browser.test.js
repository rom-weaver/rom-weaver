import * as roms from "./emulator-core-fixtures.js";
import { testCoreControls } from "./emulator-core-controls.js";

testCoreControls(
  [
    ["gb", "loop.gb", roms.buildGameBoyRom],
    ["gba", "loop.gba", roms.buildGbaRom],
    ["segaGG", "loop.gg", roms.buildMasterSystemRom],
    ["lynx", "loop.lnx", roms.buildLynxRom],
    ["nds", "loop.nds", roms.buildNdsRom],
  ],
  45_000,
);
