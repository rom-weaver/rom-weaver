import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

// The platforms the release workflow writes checksums for.
const workflow = readFileSync(".github/workflows/release.yml", "utf8");
const homebrewJob = workflow.slice(workflow.indexOf("\n  publish-homebrew:"));
const workflowPlatforms = homebrewJob.match(/for platform in ([^;]+); do/)[1].split(" ");

test("generates a formula from release checksums", () => {
  const directory = mkdtempSync(join(tmpdir(), "rom-weaver-homebrew-"));
  try {
    const checksums = join(directory, "checksums");
    mkdirSync(checksums);
    const digits = new Map([
      ["darwin-arm64", "a"],
      ["darwin-x64", "b"],
      ["linux-arm64-musl", "c"],
      ["linux-x64-musl", "d"],
    ]);
    assert.deepEqual(workflowPlatforms.toSorted(), [...digits.keys()]);
    for (const platform of workflowPlatforms) {
      writeFileSync(
        join(checksums, `rom-weaver-${platform}.tar.gz.sha256`),
        `${digits.get(platform).repeat(64)}  rom-weaver-${platform}.tar.gz\n`,
      );
    }
    writeFileSync(
      join(checksums, "rom-weaver-cli-assets.tar.gz.sha256"),
      `${"e".repeat(64)}  rom-weaver-cli-assets.tar.gz\n`,
    );

    const output = join(directory, "Formula", "rom-weaver.rb");
    execFileSync(process.execPath, [
      "scripts/generate-homebrew-formula.mjs",
      "1.2.3",
      checksums,
      output,
    ]);
    const formula = readFileSync(output, "utf8");
    const desc = formula.match(/^\s*desc "([^"]+)"$/m)?.[1];
    assert.ok(desc, "formula must declare a desc");
    assert.ok(desc.length <= 80, `Homebrew desc exceeds 80 characters (${desc.length})`);
    assert.doesNotMatch(desc, /^(?:A|An|The)\s/i, "Homebrew desc must not start with an article");
    assert.doesNotMatch(desc, /\.$/, "Homebrew desc must not end with a period");
    assert.match(formula, /version "1\.2\.3"/);
    assert.match(formula, /releases\/download\/v1\.2\.3\/rom-weaver-darwin-arm64\.tar\.gz/);
    assert.match(formula, /releases\/download\/v1\.2\.3\/rom-weaver-darwin-x64\.tar\.gz/);
    assert.match(formula, /releases\/download\/v1\.2\.3\/rom-weaver-linux-arm64-musl\.tar\.gz/);
    assert.match(formula, /releases\/download\/v1\.2\.3\/rom-weaver-linux-x64-musl\.tar\.gz/);
    assert.match(formula, new RegExp(`sha256 "${"a".repeat(64)}"`));
    assert.match(formula, new RegExp(`sha256 "${"b".repeat(64)}"`));
    assert.match(formula, new RegExp(`sha256 "${"c".repeat(64)}"`));
    assert.match(formula, new RegExp(`sha256 "${"d".repeat(64)}"`));
    assert.match(formula, /rom-weaver-cli-assets\.tar\.gz/);
    assert.match(formula, new RegExp(`sha256 "${"e".repeat(64)}"`));
    assert.doesNotMatch(formula, /identify-data|brotli/, "the data is built into the binary");
    assert.match(formula, /doc\.install "libretro-database-LICENSE"/);
    assert.match(formula, /bin\.install "rom-weaver"/);
    assert.match(formula, /bash_completion\.install/);
    assert.match(formula, /zsh_completion\.install/);
    assert.match(formula, /fish_completion\.install/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
