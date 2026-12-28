import assert from "node:assert/strict";
import { test } from "node:test";
import { changedUrls, parseSitemap, submitChanges } from "./indexnow.mjs";

const sitemap = (...entries) =>
  `<urlset>${entries.map(([url, date]) => `<url><loc>${url}</loc>${date ? `<lastmod>${date}</lastmod>` : ""}</url>`).join("")}</urlset>`;
const before = sitemap(
  ["https://rom-weaver.com/", "2026-01-01"],
  ["https://rom-weaver.com/same"],
  ["https://rom-weaver.com/gone"],
);
const after = sitemap(
  ["https://rom-weaver.com/", "2026-01-02"],
  ["https://rom-weaver.com/same"],
  ["https://rom-weaver.com/new"],
);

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

test("reads URLs and lastmods from sitemaps with xhtml hreflang alternates", () => {
  const translated = `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml"><url><loc>https://rom-weaver.com/docs/extract-chd</loc><lastmod>2026-01-02</lastmod><xhtml:link rel="alternate" hreflang="en" href="https://rom-weaver.com/docs/extract-chd" /><xhtml:link rel="alternate" hreflang="es" href="https://rom-weaver.com/docs/es/extract-chd" /><xhtml:link rel="alternate" hreflang="x-default" href="https://rom-weaver.com/docs/extract-chd" /></url></urlset>`;
  assert.deepEqual(
    [...parseSitemap(translated)],
    [["https://rom-weaver.com/docs/extract-chd", "2026-01-02"]],
  );
  assert.deepEqual(
    changedUrls(
      parseSitemap(translated.replace("2026-01-02", "2026-01-01")),
      parseSitemap(translated),
    ),
    ["https://rom-weaver.com/docs/extract-chd"],
  );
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
  assert.equal(
    await submitChanges({ after, before: after, fetchImpl, key: "abc" }),
    "no pages changed",
  );
  assert.equal(calls.length, 0);
});

test("fails before submitting when the key never goes live, and at once on a refusal", async () => {
  const sleep = async () => undefined;
  const missing = fakeFetch("<html>");
  await assert.rejects(
    submitChanges({ after, before, fetchImpl: missing.fetchImpl, key: "abc", sleep }),
    /key is not live/,
  );
  assert.deepEqual(
    [...new Set(missing.calls.map(({ url }) => url))],
    ["https://rom-weaver.com/abc.txt"],
  );
  const refused = fakeFetch("abc", 403);
  await assert.rejects(
    submitChanges({ after, before, fetchImpl: refused.fetchImpl, key: "abc", sleep }),
    /HTTP 403/,
  );
  assert.equal(refused.calls.length, 2);
});

test("waits for a late key and retries a busy endpoint", async () => {
  const answers = [
    new Response("", { status: 404 }),
    new Response("abc"),
    new Response("", { status: 503 }),
    new Response("", { status: 202 }),
  ];
  const waits = [];
  const result = await submitChanges({
    after,
    before,
    fetchImpl: async () => answers.shift(),
    key: "abc",
    sleep: async (delay) => waits.push(delay),
  });
  assert.match(result, /submitted 3 pages/);
  assert.equal(answers.length, 0);
  assert.equal(waits.length, 2);
});
