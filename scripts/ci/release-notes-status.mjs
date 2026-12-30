#!/usr/bin/env node

import process from "node:process";
import { createGitHubApi, createStatusPoster } from "./github-api.mjs";
import { isReleasePullRequest } from "./release-pr.mjs";

const STATUS_CONTEXT = "Release Notes Current";

// release.yml adds a commit with this subject when main moved while Release Please ran.
const STALE_NOTES_SUBJECT = "chore(release): mark stale release notes";

/**
 * The first commit's parent MUST be the tip of main. Release Please takes that parent when it pushes,
 * so release.yml marks notes it collected earlier. A plain "behind main" test would pass after
 * "Update branch" merges main without new notes.
 */
const releaseNotesVerdict = (comparison) => {
  const notesBase = comparison.commits[0]?.parents[0]?.sha;
  const isMarkedStale = comparison.commits.some(({ commit }) => commit.message.startsWith(STALE_NOTES_SUBJECT));
  return notesBase === comparison.base_commit.sha && !isMarkedStale
    ? { state: "success", description: "The notes cover every change on main" }
    : { state: "failure", description: "main has changes the notes lack; run the Release workflow" };
};

/**
 * Maps each open head commit to whether a release pull request has it. Statuses belong to commits,
 * so a second pull request at a release head MUST NOT get its own verdict.
 */
const releaseHeads = (pulls, repo) => {
  const heads = new Map();
  for (const { head } of pulls) {
    const isRelease = head.repo?.full_name === repo && isReleasePullRequest("pull_request", head.ref);
    heads.set(head.sha, isRelease || heads.get(head.sha) === true);
  }
  return heads;
};

const checkHead = async ({ api, repo, sha, isRelease, targetUrl }) => {
  const { state, description } = isRelease
    ? releaseNotesVerdict(await api(`/repos/${repo}/compare/main...${sha}`))
    : { state: "success", description: "Not a release pull request" };
  // GitHub accepts at most 1000 statuses per commit and context, so repeats are skipped.
  const { statuses } = await api(`/repos/${repo}/commits/${sha}/status?per_page=100`);
  if (statuses.find(({ context }) => context === STATUS_CONTEXT)?.state === state) return;
  const post = createStatusPoster({ api, repo, sha, context: STATUS_CONTEXT });
  await post(state, description, targetUrl);
  console.log(`${sha}: ${state} (${description})`);
};

const main = async (env) => {
  const repo = env.GITHUB_REPOSITORY;
  const { api, paginate } = createGitHubApi({
    token: env.GH_TOKEN,
    apiUrl: env.GITHUB_API_URL,
    name: "release-notes-status",
  });
  const pulls = await paginate(`/repos/${repo}/pulls?state=open&base=main`);
  for (const [sha, isRelease] of releaseHeads(pulls, repo)) {
    try {
      await checkHead({ api, repo, sha, isRelease, targetUrl: env.STATUS_TARGET_URL });
    } catch (error) {
      console.error(`${sha}: ${error.message}`);
      process.exitCode = 1;
    }
  }
};

await main(process.env);
