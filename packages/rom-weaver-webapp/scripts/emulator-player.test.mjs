import assert from "node:assert/strict";
import { test } from "node:test";
import { buildEmulatorPlayer, sha256 } from "./vite-config/emulator-player.mjs";
import { emulatorJsLock, readEmulatorJsHashes } from "./vite-config/emulatorjs.mjs";

test("the offline list holds the pinned files and the player built from this source", async () => {
  const [files, hashes] = await Promise.all([buildEmulatorPlayer(), readEmulatorJsHashes()]);
  for (const [file, bytes] of Object.entries(files)) {
    assert.ok(!(file in emulatorJsLock.files), `${file} is both built and pinned`);
    assert.equal(hashes[file], sha256(bytes), `${file} builds the same twice`);
  }
  assert.equal(Object.keys(hashes).length, Object.keys(files).length + Object.keys(emulatorJsLock.files).length);
});

test("the page can load the player's two scripts", async () => {
  const files = await buildEmulatorPlayer();
  // The page's wrapper imports the player's class as the module's default.
  assert.match(files["emulator.min.js"].toString(), /export\s*\{\s*\w+ as default\s*\}/);
  // A plain script tag loads this one.
  assert.doesNotMatch(files["loader.js"].toString(), /^\s*(import|export)\b/m);
});
