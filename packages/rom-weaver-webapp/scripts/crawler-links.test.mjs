import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { findCrawlerBrokenLinks, internalHrefs, pageUrlPath } from "./crawler-links.mjs";

const withDist = (files, run) => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), "crawler-links-"));
  try {
    for (const [name, body] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dist, name)), { recursive: true });
      fs.writeFileSync(path.join(dist, name), body);
    }
    run(dist);
  } finally {
    fs.rmSync(dist, { force: true, recursive: true });
  }
};

const page = (links, head = "") =>
  `<!doctype html><head>${head}</head><body>${links.map((href) => `<a href="${href}">x</a>`).join("")}</body>`;

test("maps built files to the clean URL they are served at", () => {
  assert.equal(pageUrlPath("/d", "/d/index.html"), "/");
  assert.equal(pageUrlPath("/d", "/d/apply-rom-patches.html"), "/apply-rom-patches");
  assert.equal(pageUrlPath("/d", "/d/docs/guide/index.html"), "/docs/guide/");
  assert.equal(pageUrlPath("/d", "/d/apply-rom-patches/index.html"), "/apply-rom-patches/");
});

test("skips external, hash-only, and scheme links", () => {
  assert.deepEqual(internalHrefs(page(["https://a.test/x", "//a.test/x", "#top", "mailto:a@b.test", "/ok", "bare"])), [
    "/ok",
    "bare",
  ]);
});

test("flags a bare slug on a nested page even when <base href> would fix it", () => {
  withDist(
    {
      "apply-rom-patches.html": page([]),
      "docs/guide.html": page(["apply-rom-patches", "/apply-rom-patches"], '<base href="/" />'),
      "index.html": page([]),
    },
    (dist) => {
      assert.deepEqual(findCrawlerBrokenLinks(dist), [
        { href: "apply-rom-patches", page: "/docs/guide", pathname: "/docs/apply-rom-patches" },
      ]);
    },
  );
});

test("accepts root links, directory indexes, and bare slugs on root pages", () => {
  withDist(
    {
      "apply-rom-patches.html": page(["docs/guide", "/docs/guide#a", "/"]),
      "docs/guide/index.html": page(["/apply-rom-patches"]),
      "index.html": page(["apply-rom-patches"]),
    },
    (dist) => assert.deepEqual(findCrawlerBrokenLinks(dist), []),
  );
});

test("accepts localized workflow pages and flags their missing localized targets", () => {
  withDist(
    {
      "es.html": page(["/es/apply-rom-patches", "/docs/faq"]),
      "es/index.html": page(["/es/apply-cheats"]),
      "es/apply-cheats/index.html": page(["/es/apply-rom-patches"]),
      "es/apply-rom-patches.html": page(["/es/apply-cheats"]),
      "docs/faq/index.html": page(["/es"]),
    },
    (dist) => assert.deepEqual(findCrawlerBrokenLinks(dist), []),
  );
  withDist(
    {
      "es/apply-rom-patches/index.html": page(["/es/missing", "/es/apply-cheats"]),
      "es/apply-cheats.html": page([]),
    },
    (dist) =>
      assert.deepEqual(
        findCrawlerBrokenLinks(dist).map((link) => link.pathname),
        ["/es/missing"],
      ),
  );
});

test("accepts localized guide links to localized tool routes and flags missing ones", () => {
  withDist(
    {
      "docs/es/apply-rom-patches/index.html": page(["/es/apply-rom-patches", "/docs/faq"]),
      "docs/faq/index.html": page([]),
      "es/apply-rom-patches.html": page([]),
    },
    (dist) => assert.deepEqual(findCrawlerBrokenLinks(dist), []),
  );
  withDist(
    {
      "docs/pt-br/extract-z3ds/index.html": page(["/pt-br/extract-files"]),
    },
    (dist) =>
      assert.deepEqual(
        findCrawlerBrokenLinks(dist).map((link) => link.pathname),
        ["/pt-br/extract-files"],
      ),
  );
});

test("allowed paths are served by functions, not files", () => {
  withDist({ "index.html": page(["/docs/x.md"]) }, (dist) => {
    assert.equal(findCrawlerBrokenLinks(dist).length, 1);
    assert.deepEqual(findCrawlerBrokenLinks(dist, { allowed: ["/docs/x.md"] }), []);
  });
});

test("a malformed percent escape is a broken link, not a crash", () => {
  withDist({ "index.html": page(["/apply-rom-patches%E0%A4%A"]) }, (dist) => {
    assert.equal(findCrawlerBrokenLinks(dist).length, 1);
  });
});

test("paths the host redirects are not broken", () => {
  withDist(
    {
      _redirects: "# legacy\n/docs/formats /docs/work-with-archives 301\n",
      "index.html": page(["/docs/formats", "/gone"]),
    },
    (dist) =>
      assert.deepEqual(
        findCrawlerBrokenLinks(dist).map((link) => link.pathname),
        ["/gone"],
      ),
  );
});

test("flags a bare slug on a directory-index copy that only its <base> would fix", () => {
  withDist(
    {
      "apply-rom-patches/index.html": page(["compress"], '<base href="../" />'),
      "compress.html": page([]),
      "index.html": page([]),
    },
    (dist) => {
      assert.deepEqual(findCrawlerBrokenLinks(dist), [
        { href: "compress", page: "/apply-rom-patches/", pathname: "/apply-rom-patches/compress" },
      ]);
    },
  );
});
