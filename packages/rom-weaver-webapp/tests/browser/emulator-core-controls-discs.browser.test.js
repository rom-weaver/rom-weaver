import * as roms from "./emulator-core-fixtures.js";
import { testCoreControls } from "./emulator-core-controls.js";

testCoreControls(
  [
    ["psx", "loop.bin", roms.buildPlayStationBin],
    ["psp", "loop.elf", roms.buildPspElf],
    ["segaSaturn", "loop.bin", roms.buildSaturnBin],
  ],
  45_000,
);
