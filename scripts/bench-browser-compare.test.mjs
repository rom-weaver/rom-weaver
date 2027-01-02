import assert from "node:assert/strict";
import { test } from "node:test";

import { compareTimings, formatTable } from "./bench-browser-compare.mjs";

const rounds = (...values) => values.map((ms) => ({ extract: ms }));

test("a case regresses when its median and its fastest run are both slower", () => {
  const [row] = compareTimings({ base: rounds([100], [110]), candidate: rounds([130], [140]) }, 1.15);
  assert.equal(row.regressed, true);
  assert.equal(row.baseMedian, 105);
  assert.equal(row.minRatio, 1.3);
  assert.match(formatTable([row], 1.15), /\| extract \| 105 \| 135 \| 1\.29 \| 1\.30 \| \*\*REGRESSION\*\* \(> 1\.15\) \|/u);
});

test("slow runs beside a fast one are no regression", () => {
  const [row] = compareTimings({ base: rounds([100, 100, 100]), candidate: rounds([101, 180, 190]) }, 1.15);
  assert.equal(row.medianRatio, 1.8);
  assert.equal(row.regressed, false);
  assert.match(formatTable([row], 1.15), /\| ok \|$/u);
});

test("a case that only one checkout timed stops the comparison", () => {
  assert.throws(() => compareTimings({ base: [{}], candidate: rounds([1]) }, 1.15), /extract was timed for one checkout only/u);
  assert.throws(() => compareTimings({ base: [], candidate: [] }, 1.15), /no case was timed/u);
});
