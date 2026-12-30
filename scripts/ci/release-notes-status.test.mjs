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
const CONTEXT = "Release Notes Current";

const pull = (sha, ref, repo = REPO) => ({ head: { sha, ref, repo: { full_name: repo } } });

// Runs the script against a local GitHub API. `notesBase` maps a head to its first commit's parent;
// a head missing from it makes the comparison fail.
const runCheck = async ({ pulls, notesBase = {}, current = {}, messages = ["chore(main): release 1.0.0"] }) => {
  const posted = {};
  const reply = (path) => {
    if (path === `/repos/${REPO}/pulls`) return pulls;
    const sha = path.match(/\/compare\/main\.\.\.(\w+)$/u)?.[1];
    if (sha) {
      const parents = notesBase[sha] && [notesBase[sha], "release-1"];
      const commits = parents?.map((parent, index) => ({
        parents: [{ sha: parent }],
        commit: { message: messages[index] ?? messages[0] },
      }));
      return commits && { base_commit: { sha: "tip" }, commits };
    }
    const state = current[path.match(/\/commits\/(\w+)\/status$/u)?.[1]];
    return { statuses: state ? [{ context: CONTEXT, state }] : [] };
  };
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      const path = request.url.split("?")[0];
      let answer = {};
      if (request.method === "POST") {
        const status = JSON.parse(body);
        assert.equal(status.context, CONTEXT);
        posted[path.split("/").at(-1)] = status.state;
      } else answer = reply(path);
      response.writeHead(answer ? 200 : 404, { "content-type": "application/json" });
      response.end(JSON.stringify(answer ?? {}));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const env = {
    PATH: process.env.PATH,
    GH_TOKEN: "token",
    GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`,
    GITHUB_REPOSITORY: REPO,
    STATUS_TARGET_URL: "https://example.test/run",
  };
  const failed = await promisify(execFile)(process.execPath, [script], { env }).then(
    () => false,
    () => true,
  );
  server.close();
  return { posted, failed };
};

test("only a release pull request whose notes predate the tip of main fails", async () => {
  const pulls = [pull("release", RELEASE_REF), pull("fix", "fix/a-bug")];
  const stale = await runCheck({ pulls, notesBase: { release: "older" } });
  assert.deepEqual(stale, { posted: { release: "failure", fix: "success" }, failed: false });
  const refreshed = await runCheck({ pulls, notesBase: { release: "tip" }, current: { release: "failure", fix: "success" } });
  assert.deepEqual(refreshed, { posted: { release: "success" }, failed: false });
});

test("a second pull request at the release head cannot pass it", async () => {
  const release = pull("release", RELEASE_REF);
  const copy = pull("release", "ordinary", "someone/fork");
  for (const pulls of [[release, copy], [copy, release]]) {
    const { posted } = await runCheck({ pulls, notesBase: { release: "older" } });
    assert.deepEqual(posted, { release: "failure" });
  }
});

test("a fork branch with the release name is an ordinary pull request", async () => {
  const { posted } = await runCheck({ pulls: [pull("fork", RELEASE_REF, "someone/fork")], notesBase: { fork: "older" } });
  assert.deepEqual(posted, { fork: "success" });
});

test("one failed comparison still checks the other pull requests and fails the run", async () => {
  const result = await runCheck({ pulls: [pull("release", RELEASE_REF), pull("fix", "fix/a-bug")] });
  assert.deepEqual(result, { posted: { fix: "success" }, failed: true });
});

test("notes that release.yml marked stale fail although their parent is the tip of main", async () => {
  const { posted } = await runCheck({
    pulls: [pull("marked", RELEASE_REF)],
    notesBase: { marked: "tip" },
    messages: ["chore(main): release 1.0.0", "chore(release): mark stale release notes"],
  });
  assert.deepEqual(posted, { marked: "failure" });
});
