#!/usr/bin/env node

// Tells IndexNow engines (Bing, Yandex, Seznam, Naver) which production pages a deploy changed.
//   node scripts/ci/indexnow.mjs snapshot <file>   before the deploy: save the live sitemap
//   node scripts/ci/indexnow.mjs submit <file>     after it: submit pages added, removed or re-dated
//
// The key is public by design: engines fetch it from the site to prove the sender owns the host.
// https://www.indexnow.org/documentation

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const SITE_ORIGIN = "https://rom-weaver.com";
const ENDPOINT = "https://api.indexnow.org/indexnow";
const MAX_URLS = 10_000;
const webappDir = path.resolve(import.meta.dirname, "../../packages/rom-weaver-webapp");
const keyPath = path.join(webappDir, "src/assets/app/root/indexnow-key.txt");
const builtSitemapPath = path.join(webappDir, "dist/sitemap.xml");

/** Map each sitemap URL to its `<lastmod>`, or to an empty string when it has none. */
export function parseSitemap(xml) {
  const pages = new Map();
  for (const [, entry] of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const url = /<loc>([^<]+)<\/loc>/.exec(entry)?.[1];
    if (url) pages.set(url, /<lastmod>([^<]+)<\/lastmod>/.exec(entry)?.[1] ?? "");
  }
  if (pages.size === 0) throw new Error("Sitemap lists no pages");
  return pages;
}

/** Pages that are new, gone, or carry a different date. */
export function changedUrls(before, after) {
  const changed = [...after].filter(([url, lastmod]) => before.get(url) !== lastmod).map(([url]) => url);
  const removed = [...before.keys()].filter((url) => !after.has(url));
  return [...changed, ...removed];
}

export async function snapshotSitemap({ file, fetchImpl = globalThis.fetch }) {
  const response = await fetchImpl(`${SITE_ORIGIN}/sitemap.xml`, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Live sitemap returned HTTP ${response.status}`);
  const xml = await response.text();
  const { size } = parseSitemap(xml);
  fs.writeFileSync(file, xml);
  return `saved ${size} live pages`;
}

export async function submitChanges({ before, after, key, fetchImpl = globalThis.fetch }) {
  const urlList = changedUrls(parseSitemap(before), parseSitemap(after));
  if (urlList.length === 0) return "no pages changed";
  if (urlList.length > MAX_URLS) throw new Error(`IndexNow accepts ${MAX_URLS} URLs, got ${urlList.length}`);
  const keyLocation = `${SITE_ORIGIN}/${key}.txt`;
  const keyResponse = await fetchImpl(keyLocation, { signal: AbortSignal.timeout(30_000) });
  if (!keyResponse.ok || (await keyResponse.text()).trim() !== key)
    throw new Error(`IndexNow key is not live (HTTP ${keyResponse.status})`);
  const response = await fetchImpl(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host: new URL(SITE_ORIGIN).host, key, keyLocation, urlList }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`IndexNow returned HTTP ${response.status}: ${await response.text()}`);
  return `submitted ${urlList.length} pages (HTTP ${response.status})\n${urlList.join("\n")}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, file] = process.argv.slice(2);
  if (!file || !["snapshot", "submit"].includes(command)) {
    console.error("Usage: node scripts/ci/indexnow.mjs <snapshot|submit> <file>");
    process.exit(2);
  }
  const result =
    command === "snapshot"
      ? await snapshotSitemap({ file })
      : await submitChanges({
          before: fs.readFileSync(file, "utf8"),
          after: fs.readFileSync(builtSitemapPath, "utf8"),
          key: fs.readFileSync(keyPath, "utf8").trim(),
        });
  console.log(`IndexNow: ${result}`);
}
