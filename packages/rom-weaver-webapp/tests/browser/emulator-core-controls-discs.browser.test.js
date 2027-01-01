import * as roms from "./emulator-core-fixtures.js";
import { testCoreControls } from "./emulator-core-controls.js";
import { DRAWN_SHARE } from "./emulator-picture.js";

testCoreControls(
  [
    ["psx", "loop.bin", roms.buildPlayStationBin, DRAWN_SHARE],
    ["psp", "loop.elf", roms.buildPspElf, DRAWN_SHARE],
    ["segaSaturn", "loop.bin", roms.buildSaturnBin, DRAWN_SHARE],
  ],
  45_000,
);
