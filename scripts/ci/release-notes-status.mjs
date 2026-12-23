#!/usr/bin/env node

import process from "node:process";
import { pathToFileURL } from "node:url";
import { createGitHubApi, createStatusPoster } from "./github-api.mjs";
import { isReleasePullRequest } from "./release-pr.mjs";

const STATUS_CONTEXT = "Release Notes Current";

/**
 * Release Please commits the notes on top of the main commit it read. That parent MUST be the tip
 * of main. A plain "behind main" test would pass after "Update branch" merges main without new notes.
 */
export const releaseNotesVerdict = (comparison) => {
  const notesBase = comparison.commits[0]?.parents[0]?.sha;
  return notesBase === comparison.base_commit.sha
    ? { state: "success", description: "The notes cover every change on main" }
    : { state: "failure", description: "main has changes the notes lack; run the Release workflow" };
};

/** Pull requests to post on: the one the event names, or on a push each open release pull request. */
const pullRequestsToCheck = async ({ paginate, repo, event }) => {
  if (event.headSha) return [{ sha: event.headSha, ref: event.headRef }];
  const open = await paginate(`/repos/${repo}/pulls?state=open&base=main`);
  return open
    .map(({ head }) => ({ sha: head.sha, ref: head.ref }))
    .filter(({ ref }) => isReleasePullRequest("pull_request", ref));
};

const main = async (env) => {
  const repo = env.GITHUB_REPOSITORY;
  const { api, paginate } = createGitHubApi({
    token: env.GH_TOKEN,
    apiUrl: env.GITHUB_API_URL,
    name: "release-notes-status",
  });
  const event = { headSha: env.HEAD_SHA, headRef: env.HEAD_REF };
  for (const { sha, ref } of await pullRequestsToCheck({ paginate, repo, event })) {
    const { state, description } = isReleasePullRequest("pull_request", ref)
      ? releaseNotesVerdict(await api(`/repos/${repo}/compare/main...${sha}`))
      : { state: "success", description: "Not a release pull request" };
    const post = createStatusPoster({ api, repo, sha, context: STATUS_CONTEXT });
    await post(state, description, env.STATUS_TARGET_URL);
    console.log(`${ref}: ${state} (${description})`);
  }
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main(process.env);
