import assert from "node:assert/strict";
import test from "node:test";
import { collectScores, compareScores, formatBaseline } from "./check-complexity.mjs";

const diagnostic = (file, score) => ({
  category: "lint/complexity/noExcessiveCognitiveComplexity",
  location: { path: file },
  message: `Excessive complexity of ${score} detected (max: 15).`,
});

const report = (diagnostics, summary = {}) => ({
  diagnostics,
  summary: { changed: 0, unchanged: 3, diagnosticsNotPrinted: 0, ...summary },
});

test("collectScores: groups scores by file, highest first", () => {
  const scores = collectScores(
    report([diagnostic("src/a.ts", 16), diagnostic("src\\b.ts", 20), diagnostic("src/a.ts", 40)]),
  );

  assert.deepEqual(scores, { "src/a.ts": [40, 16], "src/b.ts": [20] });
});

test("collectScores: a report that could hide a function is an error", () => {
  assert.throws(() => collectScores(report([], { unchanged: 0 })), /checked no files/u);
  assert.throws(() => collectScores(report([], { diagnosticsNotPrinted: 2 })), /left out 2/u);
  assert.throws(
    () => collectScores(report([{ ...diagnostic("src/a.ts", 16), message: "Something else." }])),
    /Unexpected Biome diagnostic/u,
  );
});

test("compareScores: a new function, a new file, or a higher score fails", () => {
  const baseline = { "src/a.ts": [40, 16] };

  assert.equal(compareScores({ "src/a.ts": [40, 16, 16] }, baseline).failures.length, 1);
  assert.equal(compareScores({ "src/a.ts": [40, 17] }, baseline).failures.length, 1);
  assert.equal(compareScores({ "src/a.ts": [40, 16], "src/b.ts": [16] }, baseline).failures.length, 1);
});

test("compareScores: unchanged passes; lower or removed scores are reported as improved", () => {
  const baseline = { "src/a.ts": [40, 16] };

  assert.deepEqual(compareScores({ "src/a.ts": [40, 16] }, baseline), { failures: [], improved: [] });
  assert.deepEqual(compareScores({ "src/a.ts": [30, 16] }, baseline), { failures: [], improved: ["src/a.ts"] });
  assert.deepEqual(compareScores({}, baseline), { failures: [], improved: ["src/a.ts"] });
});

test("formatBaseline: sorted files, one per line, valid JSON", () => {
  const text = formatBaseline({ "src/b.ts": [20], "src/a.ts": [40, 16] });

  assert.equal(text, '{\n  "src/a.ts": [40, 16],\n  "src/b.ts": [20]\n}\n');
  assert.deepEqual(JSON.parse(text), { "src/a.ts": [40, 16], "src/b.ts": [20] });
});
