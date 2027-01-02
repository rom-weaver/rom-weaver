import assert from "node:assert/strict";
import test from "node:test";

import { getRequiredArtifactFiles } from "./verify-wasm-artifact.mjs";

test("development artifacts do not require the production Brotli sibling", () => {
  assert.deepEqual(getRequiredArtifactFiles({ dev: true }), [
    "rom-weaver-app.wasm",
    "rom-weaver-save.wasm",
    "rom-weaver-zstd.wasm",
    "NOTICE",
    "WEBAPP_NOTICE",
    "notices.md",
  ]);
  for (const sidecar of ["rom-weaver-app.wasm.br", "rom-weaver-save.wasm.br", "rom-weaver-zstd.wasm.br"])
    assert.ok(getRequiredArtifactFiles().includes(sidecar), sidecar);
});
