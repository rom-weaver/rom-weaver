import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "gen-third-party-licenses.mjs");

test("notices attribute the C code that -sys crates compile in", (t) => {
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), "rom-weaver-notices-"));
  t.after(() => fs.rmSync(outputDir, { recursive: true, force: true }));
  execFileSync(process.execPath, [SCRIPT, outputDir, "--target", "cli"], { stdio: "pipe" });

  const licensesDir = path.join(outputDir, "third_party", "licenses");
  const notices = (crate) => {
    const dir = fs.readdirSync(licensesDir).find((name) => name.startsWith(`${crate}-`));
    const files = fs.readdirSync(path.join(licensesDir, dir));
    return files.map((file) => fs.readFileSync(path.join(licensesDir, dir, file), "utf8")).join("");
  };
  assert.match(notices("libsais-sys"), /Copyright \(c\) .* Ilya Grebnov/);
  assert.match(notices("libmimalloc-sys"), /Copyright \(c\) .* Microsoft/);
});
