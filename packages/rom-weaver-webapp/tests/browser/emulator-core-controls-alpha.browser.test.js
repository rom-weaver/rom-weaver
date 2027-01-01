import { server } from "vitest/browser";
import { PS2_CORE } from "../../src/public/react/components/emulatorjs.ts";
import teapotUrl from "../fixtures/ps2/teapot.chd?url";
import { build3dsxTestProgram } from "./emulator-3ds-fixture.js";
import { testCoreControls } from "./emulator-core-controls.js";
import { DRAWN_SHARE } from "./emulator-picture.js";

const teapot = async () => (await fetch(teapotUrl)).blob();
const gameCubeDol = async () => {
  const base64 = await server.commands.readFile("vendor/test-roms/gxtest.dol", "base64");
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
};

testCoreControls(
  [
    ["dolphin", "gxtest.dol", gameCubeDol],
    ["3ds", "loop.3dsx", build3dsxTestProgram, DRAWN_SHARE],
    [PS2_CORE, "teapot.chd", teapot],
  ],
  90_000,
);
