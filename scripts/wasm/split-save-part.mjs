// Cuts the code that only save commands use out of the optimized module, into a second file.
// Code that both sides use stays in the app module, so the two files together are no bigger than one.

import { execFileSync } from "node:child_process";
import { closeSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";

// The save part imports the app module's exports from `app`. The app module imports its placeholders,
// one for each function that it can call in the save part, from `placeholder.deferred`.
// browser-wasm-save-part.ts provides both.
const SPLIT_NAMESPACES = ["--import-namespace=app", "--placeholder-namespace-prefix=placeholder"];

// A mangled generic ends with the crate that instantiated it, which says nothing about who calls it.
const INSTANTIATED_BY_SAVE_ENGINE = /Cs[0-9A-Za-z]+_15rom_weaver_save(?:\.llvm\.\d+|_\d+)?$/u;
const SAVE_ENGINE = "15rom_weaver_save";
// The command code that calls the save engine. The app module enters the save part here.
const SAVE_COMMANDS = /14rom_weaver_app.*(?:12save_command|12save_convert|plan_save_convert_dry_run)/u;

// The save part is about 3.2 MB before compression. A much smaller part means that code outside the
// save commands started to call the engine, which moves it back into every visitor's download.
const MIN_SAVE_PART_BYTES = 2_000_000;

/** Reads the DOT text of `wasm-opt --print-call-graph`. */
export function parseCallGraph(dot) {
  const functions = new Set();
  const callers = new Map();
  // Functions that something outside the call graph can reach: exports, and entries of the function table.
  const exported = new Set();
  const inTable = new Set();
  for (const line of dot.split("\n")) {
    const call = /^ {2}"([^"]+)" -> "([^"]+)"/u.exec(line);
    if (call) {
      const [, caller, callee] = call;
      if (!callers.has(callee)) callers.set(callee, new Set());
      if (caller !== callee) callers.get(callee).add(caller);
      continue;
    }
    const node = /^ {2}"([^"]+)" \[style="filled(, rounded)?"(?:, fillcolor="(\w+)")?/u.exec(line);
    if (!node) continue;
    const [, name, rounded, color] = node;
    if (rounded) inTable.add(name);
    else if (color === "gray") exported.add(name);
    else if (color === "white") functions.add(name);
  }
  return { callers, exported, functions, inTable };
}

/** Names the functions that only save commands reach. */
export function selectSaveFunctions({ callers, exported, functions, inTable }) {
  const callersOf = (name) => callers.get(name) ?? new Set();
  const isEntry = (name) => SAVE_COMMANDS.test(name);
  const aboutSaves = (name) => isEntry(name) || name.replace(INSTANTIATED_BY_SAVE_ENGINE, "").includes(SAVE_ENGINE);
  // The call graph does not say who calls a function through the table, so its name decides.
  const canMove = (name) => !exported.has(name) && (aboutSaves(name) || (!inTable.has(name) && callersOf(name).size > 0));
  const selected = new Set([...functions].filter(canMove));
  // Keep out what the app module calls, then what those functions call, until nothing changes.
  // The compiler merges identical functions, so app code can call one that is named after a save type.
  for (let before = 0; before !== selected.size; ) {
    before = selected.size;
    for (const name of selected) if (!isEntry(name) && [...callersOf(name)].some((caller) => !selected.has(caller))) selected.delete(name);
  }
  return selected;
}

function printCallGraph({ module, featureArgs }) {
  const file = `${module}.dot`;
  const output = openSync(file, "w");
  try {
    execFileSync("wasm-opt", [...featureArgs, "--print-call-graph", module, "-o", "/dev/null"], { stdio: ["ignore", output, "inherit"] });
    return readFileSync(file, "utf8");
  } finally {
    closeSync(output);
    rmSync(file, { force: true });
  }
}

/** Splits `module`, which MUST still have its function names, into `appModule` and `savePart`. */
export function splitSavePart({ module, appModule, savePart, featureArgs }) {
  const names = selectSaveFunctions(parseCallGraph(printCallGraph({ module, featureArgs })));
  const list = `${module}.save-functions`;
  writeFileSync(list, `${[...names].join("\n")}\n`);
  try {
    execFileSync("wasm-split", [...featureArgs, module, `--split-funcs=@${list}`, ...SPLIT_NAMESPACES, "--strip-debug", "-o1", appModule, "-o2", savePart], { stdio: "inherit" });
  } finally {
    rmSync(list, { force: true });
  }
  const { size } = statSync(savePart);
  if (size < MIN_SAVE_PART_BYTES)
    throw new Error(
      `the save part has only ${size} bytes, expected at least ${MIN_SAVE_PART_BYTES}. Code outside the save commands now reaches the save engine, which puts it back in the app module.`,
    );
  process.stdout.write(`moved ${names.size} functions into ${savePart} (${size} bytes)\n`);
}
