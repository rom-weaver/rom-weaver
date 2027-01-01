import assert from "node:assert/strict";
import test from "node:test";

import { parseCallGraph, selectSaveFunctions } from "./split-save-part.mjs";

const RUN_SAVE = "_RNvMNtCsab_14rom_weaver_app12save_commandNtB4_6CliApp8run_save";
const PARSE_SAVE = "_RNvMs_Csab_15rom_weaver_saveNtB4_16SaveGameRegistry5parse";
const SAVE_CALLBACK = "_RNvXCsab_15rom_weaver_save6schemaNtB2_7Handler4read";
const DROP_SAVE = "_RINvNtCscd_4core3ptr9drop_glueNtCsab_15rom_weaver_save9SaveValueECsef_14rom_weaver_app";
// The save engine instantiated this vector, and app code shares it.
const GROW_VEC = "_RNvMs3_NtCscd_5alloc7raw_vecINtB5_6RawVecmE8grow_oneCsab_15rom_weaver_save";

/** Writes the DOT text that `wasm-opt --print-call-graph` prints. */
const dot = ({ functions, exported = [], calls, inTable = [] }) =>
  [
    "digraph call {",
    '    "Export" [style="filled", fillcolor="gray"];',
    ...functions.map((name) => `  "${name}" [style="filled", fillcolor="white"];`),
    '  "fd_write" [style="filled", fillcolor="turquoise"];',
    ...exported.map((name) => `  "${name}" [style="filled", fillcolor="gray"];`),
    ...calls.map(([from, to]) => `  "${from}" -> "${to}"; // call`),
    ...inTable.map((name) => `  "${name}" [style="filled, rounded"];`),
    "}",
  ].join("\n");

const select = (graph) => [...selectSaveFunctions(parseCallGraph(dot(graph)))].sort();

test("moves the save commands, the save engine, and the helpers that only they call", () => {
  const graph = {
    functions: ["_start", "dispatch", RUN_SAVE, PARSE_SAVE, SAVE_CALLBACK, "crc16", "crc16_table", "memcpy", "unused_callback"],
    exported: ["_start"],
    calls: [["_start", "dispatch"], ["dispatch", RUN_SAVE], ["dispatch", "memcpy"], [RUN_SAVE, PARSE_SAVE], [PARSE_SAVE, "crc16"], [PARSE_SAVE, "memcpy"], ["crc16", "crc16_table"], ["crc16_table", "crc16_table"], ["crc16", "fd_write"]],
    inTable: [SAVE_CALLBACK, "unused_callback"],
  };
  assert.deepEqual(select(graph), [RUN_SAVE, PARSE_SAVE, SAVE_CALLBACK, "crc16", "crc16_table"].sort());
});

test("keeps what app code calls, even when it is named after the save engine", () => {
  const graph = {
    functions: ["_start", "extract", RUN_SAVE, PARSE_SAVE, DROP_SAVE, GROW_VEC, "drop_part"],
    exported: ["_start"],
    calls: [["_start", "extract"], ["_start", RUN_SAVE], ["extract", DROP_SAVE], [DROP_SAVE, "drop_part"], [RUN_SAVE, PARSE_SAVE], [RUN_SAVE, DROP_SAVE], [PARSE_SAVE, GROW_VEC]],
    inTable: [GROW_VEC],
  };
  assert.deepEqual(select(graph), [RUN_SAVE, PARSE_SAVE].sort());
});
