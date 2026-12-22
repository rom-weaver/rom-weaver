import assert from "node:assert/strict";
import { test } from "node:test";
import { changedUrls, parseSitemap, submitChanges } from "./indexnow.mjs";

const sitemap = (...entries) =>
  `<urlset>${entries.map(([url, date]) => `<url><loc>${url}</loc>${date ? `<lastmod>${date}</lastmod>` : ""}</url>`).join("")}</urlset>`;
const before = sitemap(["https://rom-weaver.com/", "2026-01-01"], ["https://rom-weaver.com/same"], ["https://rom-weaver.com/gone"]);
const after = sitemap(["https://rom-weaver.com/", "2026-01-02"], ["https://rom-weaver.com/same"], ["https://rom-weaver.com/new"]);

const fakeFetch = (keyBody, status = 202) => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ init, url });
    return url.endsWith(".txt") ? new Response(keyBody) : new Response("", { status });
  };
  return { calls, fetchImpl };
};

test("lists re-dated, new and removed pages only", () => {
  assert.deepEqual(changedUrls(parseSitemap(before), parseSitemap(after)), [
    "https://rom-weaver.com/",
    "https://rom-weaver.com/new",
    "https://rom-weaver.com/gone",
  ]);
});

test("rejects a response that is not a sitemap", () => {
  assert.throws(() => parseSitemap("<html></html>"), /lists no pages/);
});

test("submits the changed pages with the live key", async () => {
  const { calls, fetchImpl } = fakeFetch("abc\n");
  assert.match(await submitChanges({ after, before, fetchImpl, key: "abc" }), /submitted 3 pages/);
  const body = JSON.parse(calls[1].init.body);
  assert.equal(body.host, "rom-weaver.com");
  assert.equal(body.keyLocation, "https://rom-weaver.com/abc.txt");
  assert.equal(body.urlList.length, 3);
});

test("sends nothing when no page changed", async () => {
  const { calls, fetchImpl } = fakeFetch("abc");
  assert.equal(await submitChanges({ after, before: after, fetchImpl, key: "abc" }), "no pages changed");
  assert.equal(calls.length, 0);
});

test("fails before submitting when the key is not live, and on a refusal", async () => {
  const missing = fakeFetch("<html>");
  await assert.rejects(submitChanges({ after, before, fetchImpl: missing.fetchImpl, key: "abc" }), /key is not live/);
  assert.equal(missing.calls.length, 1);
  await assert.rejects(submitChanges({ after, before, fetchImpl: fakeFetch("abc", 403).fetchImpl, key: "abc" }), /HTTP 403/);
});
