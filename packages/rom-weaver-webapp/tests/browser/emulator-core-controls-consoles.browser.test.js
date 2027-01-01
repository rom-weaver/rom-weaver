import * as roms from "./emulator-core-fixtures.js";
import { testCoreControls } from "./emulator-core-controls.js";
import { DRAWN_SHARE } from "./emulator-picture.js";

const hello = async () => (await fetch("/hello-world.nes")).blob();

testCoreControls(
  [
    ["nes", "loop.nes", hello],
    ["snes", "loop.sfc", roms.buildSnesRom, DRAWN_SHARE],
    ["segaMD", "loop.md", roms.buildGenesisRom, DRAWN_SHARE],
    ["segaMS", "loop.sms", roms.buildMasterSystemRom, DRAWN_SHARE],
    ["atari7800", "loop.a78", roms.buildAtari7800Rom, DRAWN_SHARE],
    ["n64", "loop.z64", roms.buildN64Rom, DRAWN_SHARE],
  ],
  45_000,
);
