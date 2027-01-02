import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { makeTempDir } from "../../../scripts/test-temp-dirs.mjs";
import { expectedTransferBytes } from "./vite-config/transfer-size.mjs";

const text = Buffer.from('{"key":"rom-weaver offline install"}\n'.repeat(500));

test("expectedTransferBytes: a .br sidecar does not replace the on-the-fly estimate", () => {
  const dir = makeTempDir("transfer-size-sidecar-");
  writeFileSync(path.join(dir, "app.js"), text);
  const withoutSidecar = expectedTransferBytes(path.join(dir, "app.js"));
  writeFileSync(path.join(dir, "app.js.br"), Buffer.alloc(1));
  assert.equal(expectedTransferBytes(path.join(dir, "app.js")), withoutSidecar);
  assert.ok(withoutSidecar > 1);
});

test("expectedTransferBytes: a wasm module's .br sidecar size wins, capped at the raw size", () => {
  const dir = makeTempDir("transfer-size-wasm-");
  for (const name of ["rom-weaver-app-Ab_1-2.wasm", "rom-weaver-save-Ab_1-2.wasm"]) {
    writeFileSync(path.join(dir, name), text);
    writeFileSync(path.join(dir, `${name}.br`), Buffer.alloc(123));
    assert.equal(expectedTransferBytes(path.join(dir, name)), 123, name);
  }
  writeFileSync(path.join(dir, "rom-weaver-app-big.wasm"), "x");
  writeFileSync(path.join(dir, "rom-weaver-app-big.wasm.br"), Buffer.alloc(5000));
  assert.equal(expectedTransferBytes(path.join(dir, "rom-weaver-app-big.wasm")), 1);
});

test("expectedTransferBytes: compressible types are estimated with brotli", () => {
  const dir = makeTempDir("transfer-size-text-");
  for (const name of ["data.json", "NOTICE", "core.wasm", "page.html"]) {
    writeFileSync(path.join(dir, name), text);
    const bytes = expectedTransferBytes(path.join(dir, name));
    assert.ok(bytes > 0 && bytes < text.length / 10, `${name}: ${bytes}`);
  }
});

test("expectedTransferBytes: uncompressed binary types stay raw", () => {
  const dir = makeTempDir("transfer-size-binary-");
  // Compressible content, so only the extension keeps it raw.
  for (const name of ["bios.rom", "core.data", "pack.bin", "sample.zip", "icon.png"]) {
    writeFileSync(path.join(dir, name), text);
    assert.equal(expectedTransferBytes(path.join(dir, name)), text.length, name);
  }
});

test("expectedTransferBytes: never above the raw size", () => {
  const dir = makeTempDir("transfer-size-cap-");
  const noise = randomBytes(2048);
  writeFileSync(path.join(dir, "noise.json"), noise);
  assert.ok(expectedTransferBytes(path.join(dir, "noise.json")) <= noise.length);
  writeFileSync(path.join(dir, "tiny.js"), "x");
  assert.equal(expectedTransferBytes(path.join(dir, "tiny.js")), 1);
  writeFileSync(path.join(dir, "empty.json"), "");
  assert.equal(expectedTransferBytes(path.join(dir, "empty.json")), 0);
});

test("expectedTransferBytes: nested output folders resolve like flat ones", () => {
  const dir = makeTempDir("transfer-size-nested-");
  mkdirSync(path.join(dir, "a", "b"), { recursive: true });
  writeFileSync(path.join(dir, "a", "b", "x.css"), text);
  assert.ok(expectedTransferBytes(path.join(dir, "a", "b", "x.css")) < text.length);
});
