#!/usr/bin/env node

// Exercises each published install path end to end.
//
// `install.sh` is piped through stdin rather than passed as a file argument,
// because that is the documented command (`curl ... | sh`) and it is the only
// form that catches an installer whose entrypoint depends on knowing its own
// path.

import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";

const installDir = process.env.ROM_WEAVER_INSTALL_DIR;

function pipeToShell(shell, script) {
  const result = spawnSync(shell, [], { input: readFileSync(script), stdio: ["pipe", "inherit", "inherit"] });
  if (result.status !== 0) throw new Error(`${script} piped to ${shell} exited with status ${result.status}`);
}

// `needsInstallDir` is per method: the npm path installs globally and never
// reads ROM_WEAVER_INSTALL_DIR, so requiring it there would fail a leg that
// would otherwise work.
const METHODS = {
  "install.sh": {
    needsInstallDir: true,
    run: () => {
      pipeToShell("sh", "install.sh");
      execFileSync(`${installDir}/rom-weaver`, ["--version"], { stdio: "inherit" });
    },
  },
  "install.ps1": {
    needsInstallDir: true,
    run: () => {
      execFileSync("pwsh", ["-NoProfile", "-File", "install.ps1"], { stdio: "inherit" });
      execFileSync(`${installDir}/rom-weaver.exe`, ["--version"], { stdio: "inherit" });
    },
  },
  npm: {
    needsInstallDir: false,
    run: () => {
      // A writable prefix: the man-page links a global install creates fail
      // with EACCES when the default prefix's share/man is not user-writable
      // (for example /usr/local on a CI runner), before the binary is linked.
      const prefix = mkdtempSync(join(tmpdir(), "rom-weaver-npm-"));
      const npmArgs = ["install", "--global", "--prefix", prefix, "rom-weaver"];
      // npm is a .cmd shim on Windows, which spawn needs a shell to run.
      execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", npmArgs, {
        stdio: "inherit",
        shell: process.platform === "win32",
      });
      // npm links global executables into the prefix itself on Windows,
      // and into <prefix>/bin everywhere else.
      const bin =
        process.platform === "win32"
          ? join(prefix, "rom-weaver.cmd")
          : join(prefix, "bin", "rom-weaver");
      execFileSync(bin, ["--version"], { stdio: "inherit", shell: process.platform === "win32" });
    },
  },
};

try {
  const method = process.argv[2];
  const selected = METHODS[method];
  if (!selected) throw new Error(`unknown install method: ${method} (expected one of ${Object.keys(METHODS).join(", ")})`);
  if (selected.needsInstallDir && !installDir) throw new Error(`ROM_WEAVER_INSTALL_DIR is required by ${method}`);
  selected.run();
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
