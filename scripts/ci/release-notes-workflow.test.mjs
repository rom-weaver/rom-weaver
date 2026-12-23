import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";

const { load } = createRequire(import.meta.url)("js-yaml");
const { status } = load(
  readFileSync(new URL("../../.github/workflows/release-notes-status.yml", import.meta.url), "utf8"),
).jobs;

// GitHub reads a missing property as null, so each event names the properties the expressions use.
const event = (name, fields = {}) => ({
  event_name: name,
  run_id: 42,
  event: { action: null, changes: { base: null }, workflow_run: { head_branch: "" }, ...fields },
});
const evaluate = (expression, github) =>
  runInNewContext(expression, { github, startsWith: (value, prefix) => value.startsWith(prefix) });

test("each event checks release notes only when it can change the result", () => {
  const groupExpression = status.concurrency.group.match(/\$\{\{(.*)\}\}/)[1];
  for (const [github, runs] of [
    [event("push"), true],
    [event("schedule"), true],
    [event("pull_request_target", { action: "opened" }), true],
    [event("pull_request_target", { action: "edited" }), false],
    [event("pull_request_target", { action: "edited", changes: { base: {} } }), true],
    [event("workflow_run", { action: "completed", workflow_run: { head_branch: "dependabot/cargo/a" } }), true],
    [event("workflow_run", { action: "completed", workflow_run: { head_branch: "main" } }), false],
  ]) {
    const label = JSON.stringify(github);
    assert.equal(evaluate(status.if, github), runs, label);
    assert.equal(evaluate(groupExpression, github), runs ? "check" : 42, `group: ${label}`);
  }
});
