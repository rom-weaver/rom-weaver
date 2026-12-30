import * as roms from "./emulator-core-fixtures.js";
import { buildMsu1TestRom } from "./emulator-msu1-fixture.js";
import { testCoreControls } from "./emulator-core-controls.js";

const hello = async () => (await fetch("/hello-world.nes")).blob();

testCoreControls(
  [
    ["nes", "loop.nes", hello],
    ["snes", "loop.sfc", buildMsu1TestRom],
    ["segaMD", "loop.md", roms.buildGenesisRom],
    ["segaMS", "loop.sms", roms.buildMasterSystemRom],
    ["atari7800", "loop.a78", roms.buildAtari7800Rom],
    ["n64", "loop.z64", roms.buildN64Rom],
  ],
  45_000,
);
