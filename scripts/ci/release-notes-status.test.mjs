import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { RELEASE_PR_BRANCH_PREFIX } from "./release-pr.mjs";

const script = fileURLToPath(new URL("release-notes-status.mjs", import.meta.url));
const REPO = "rom-weaver/rom-weaver";
const RELEASE_REF = `${RELEASE_PR_BRANCH_PREFIX}cli`;

const comparison = (parents) => ({
  base_commit: { sha: "main-tip" },
  commits: parents.map((sha) => ({ parents: [{ sha }] })),
});

const postedStatuses = async ({ env = {}, notesBase = "main-tip", open = [] }) => {
  const statuses = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      const path = request.url.split("?")[0];
      const replies = {
        [`/repos/${REPO}/pulls`]: open,
        [`/repos/${REPO}/compare/main...release-head`]: comparison([notesBase, "release-1"]),
      };
      if (request.method === "POST") statuses.push([path.split("/").at(-1), JSON.parse(body).context, JSON.parse(body).state]);
      const reply = request.method === "POST" ? {} : replies[path];
      response.writeHead(reply ? 200 : 404, { "content-type": "application/json" });
      response.end(JSON.stringify(reply ?? {}));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await promisify(execFile)(process.execPath, [script], {
      env: {
        PATH: process.env.PATH,
        GH_TOKEN: "token",
        GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`,
        GITHUB_REPOSITORY: REPO,
        STATUS_TARGET_URL: "https://example.test/run",
        ...env,
      },
    });
  } finally {
    server.close();
  }
  return statuses;
};

const releasePull = { head: { sha: "release-head", ref: RELEASE_REF } };
const ordinaryPull = { head: { sha: "fix-head", ref: "fix/a-bug" } };

test("a push to main fails the open release pull request whose notes predate it", async () => {
  assert.deepEqual(await postedStatuses({ notesBase: "older", open: [ordinaryPull, releasePull] }), [
    ["release-head", "Release Notes Current", "failure"],
  ]);
});

test("a refreshed release pull request passes", async () => {
  const env = { HEAD_SHA: "release-head", HEAD_REF: RELEASE_REF };
  assert.deepEqual(await postedStatuses({ env }), [["release-head", "Release Notes Current", "success"]]);
});

test("an ordinary pull request passes without a comparison", async () => {
  const env = { HEAD_SHA: "fix-head", HEAD_REF: "fix/a-bug" };
  assert.deepEqual(await postedStatuses({ env }), [["fix-head", "Release Notes Current", "success"]]);
});
