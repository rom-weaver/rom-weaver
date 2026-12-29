import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { MARKDOWN_ROUTES } from "../functions/markdown-routes.js";
import { DOC_ROUTES } from "../src/webapp/docs-pages.mjs";
import { DOC_SOURCES } from "../src/webapp/docs-routing.mjs";
import {
  ALPHA_WORKFLOW_ROUTES,
  CHANGELOG_DATA_SCRIPT_ID,
  LEGACY_WORKFLOW_ROUTES,
  ORGANIZATION_ID,
  WHATS_NEW_ROUTE,
  WORKFLOW_ENTRY_ROUTES,
  readWorkflowEntryFromPathname,
  WORKFLOW_SEO_ROUTES,
} from "../src/webapp/workflow-seo.mjs";
import { documentNodes, parseDocument } from "./html-document.mjs";
import { applyChannelIdentity } from "./vite-config/channel.mjs";
import { rootDir } from "./vite-config/paths.mjs";
import { redirectSourcePaths } from "./vite-config/root-static-assets.mjs";
import {
  createNotFoundHtml,
  createPageRouteHtml,
  createRobotsSource,
  createSitemapSource,
  createWhatsNewRouteHtml,
  createWorkflowRouteHtml,
  createWorkflowMarkdown,
  injectLdJson,
  makeNoindexRoute,
  WORKFLOW_ROUTE_LASTMOD_SOURCES,
} from "./vite-config/seo-html.mjs";

const routeShell = `<!doctype html><html><head>
<title>old</title>
<meta name="description" content="old">
<meta property="og:title" content="old">
<meta property="og:description" content="old">
<meta property="og:url" content="old">
<meta name="twitter:title" content="old">
<meta name="twitter:description" content="old">
<link rel="canonical" href="old">
</head><body></body></html>`;

test("workflow descriptions propagate to metadata and structured data", () => {
  const expectedNames = {
    home: "rom-weaver",
    identify: "ROM identifier & checksum checker online",
    patcher: "ROM Patcher Online: BPS, IPS, UPS, xdelta & PPF",
    creator: "Create ROM patches online",
    "ppf-undo": "Undo PPF patches online",
    trim: "Trim ROMs online: NDS, GBA, 3DS & Xbox",
    "apply-cheats": "Apply cheat codes to ROMs online",
    "create-rom-cheat-patch": "Create ROM patches from cheat codes online",
    "convert-save": "Convert game saves online: SAV, SRM, DSV",
  };
  const routesByKey = { ...WORKFLOW_SEO_ROUTES, ...WORKFLOW_ENTRY_ROUTES };
  for (const [key, expectedName] of Object.entries(expectedNames)) {
    const route = routesByKey[key];
    const html = injectLdJson(createWorkflowRouteHtml(routeShell, route, "prod", "Production"), route, key === "home");
    const expectedCanonical = `https://rom-weaver.com/${route.slug}`;

    assert.ok(html.includes(`<meta name="description" content="${route.description}">`), `${key} description`);
    assert.ok(html.includes(`<meta property="og:description" content="${route.description}">`), `${key} Open Graph`);
    assert.ok(html.includes(`<meta name="twitter:description" content="${route.description}">`), `${key} Twitter`);
    assert.ok(html.includes(`<link rel="canonical" href="${expectedCanonical}">`), `${key} canonical`);

    const ldJson = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)?.[1];
    assert.ok(ldJson, `${key} JSON-LD`);
    const application = JSON.parse(ldJson)["@graph"].find((entry) => entry["@type"] === "SoftwareApplication");
    assert.equal(application.description, route.description, `${key} JSON-LD description`);
    assert.equal(application.url, expectedCanonical, `${key} JSON-LD URL`);
    assert.equal(application.name, expectedName, `${key} JSON-LD name`);
  }
  for (const route of [...Object.values(WORKFLOW_SEO_ROUTES), ...Object.values(WORKFLOW_ENTRY_ROUTES)]) {
    if (!route.slug) continue;
    const html = injectLdJson(createWorkflowRouteHtml(routeShell, route, "prod", "Production"), route, false);
    const ldJson = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)?.[1];
    const application = JSON.parse(ldJson)["@graph"].find((entry) => entry["@type"] === "SoftwareApplication");
    assert.doesNotMatch(application.name, /rom-weaver|\|/i, route.slug);
    assert.equal(application.alternateName, undefined, route.slug);
  }
});

test("redirectSourcePaths includes trailing-slash canonical routes but not root", () => {
  const paths = new Set(redirectSourcePaths());
  assert.ok(!paths.has("/"));
  for (const expected of [
    "/docs/",
    "/docs/create-bundles/",
    "/apply-rom-patches/",
    "/apply-cheats/",
    "/whats-new/",
    "/tools",
    "/tools.md",
  ]) {
    assert.ok(paths.has(expected), expected);
  }
});

test("shared Organization node links site, app, and documentation structured data", () => {
  const organization = {
    "@id": ORGANIZATION_ID,
    "@type": "Organization",
    logo: "https://rom-weaver.com/icon-512.png",
    name: "rom-weaver",
    sameAs: ["https://github.com/rom-weaver/rom-weaver", "https://www.npmjs.com/package/rom-weaver"],
    url: "https://rom-weaver.com/",
  };
  const graphOf = (html) =>
    JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)?.[1])["@graph"];
  const homeGraph = graphOf(
    injectLdJson(
      createWorkflowRouteHtml(routeShell, WORKFLOW_SEO_ROUTES.home, "prod", ""),
      WORKFLOW_SEO_ROUTES.home,
      true,
    ),
  );
  assert.deepEqual(
    homeGraph.find((entry) => entry["@type"] === "Organization"),
    organization,
  );
  const website = homeGraph.find((entry) => entry["@type"] === "WebSite");
  const application = homeGraph.find((entry) => entry["@type"] === "SoftwareApplication");
  assert.deepEqual(website.publisher, { "@id": ORGANIZATION_ID });
  assert.equal(application.author["@id"], ORGANIZATION_ID);
  assert.equal(application.publisher["@id"], ORGANIZATION_ID);
  assert.equal(application.isAccessibleForFree, true);
  assert.equal(application.image, "https://rom-weaver.com/social-preview.png");
  assert.equal(application.browserRequirements, "Requires JavaScript and WebAssembly.");
  assert.equal(
    homeGraph.some((entry) => entry["@type"] === "BreadcrumbList"),
    false,
  );

  for (const route of [...Object.values(WORKFLOW_SEO_ROUTES), ...Object.values(WORKFLOW_ENTRY_ROUTES)]) {
    if (!route.slug) continue;
    const graph = graphOf(injectLdJson(createWorkflowRouteHtml(routeShell, route, "prod", ""), route));
    assert.ok(graph.some((entry) => entry["@type"] === "Organization" && entry["@id"] === ORGANIZATION_ID));
    const app = graph.find((entry) => entry["@type"] === "SoftwareApplication");
    assert.equal(app.image, `https://rom-weaver.com/social/${route.slug.replaceAll("/", "-")}.png`, route.slug);
    const breadcrumb = graph.find((entry) => entry["@type"] === "BreadcrumbList");
    assert.deepEqual(breadcrumb.itemListElement, [
      { "@type": "ListItem", item: "https://rom-weaver.com/", name: "rom-weaver", position: 1 },
      {
        "@type": "ListItem",
        item: `https://rom-weaver.com/${route.slug}`,
        name: route.title.replace(" | rom-weaver", ""),
        position: 2,
      },
    ]);
  }
});

test("retired /tools links follow the legacy workflow alias handling", () => {
  assert.equal(LEGACY_WORKFLOW_ROUTES.tools, "ppf-undo");
});

test("What's new embeds its data and structured data in the page", () => {
  const changelog = [
    {
      date: "",
      hash: "release",
      release: {
        changelogUrl: "https://github.com/rom-weaver/rom-weaver/blob/main/CHANGELOG.md",
        notes: [
          {
            groups: [
              {
                entries: [{ summary: "A release note </script><script>alert(1)</script> $& $' $` $$" }],
                title: "Fixes",
              },
            ],
            version: "9.9.9",
          },
        ],
        repositoryUrl: "https://github.com/rom-weaver/rom-weaver",
        truncated: false,
        version: "9.9.9",
      },
      subject: "release",
    },
  ];
  const html = createWhatsNewRouteHtml({
    channel: "prod",
    channelLabel: "",
    changelog,
    html: routeShell,
    route: WHATS_NEW_ROUTE,
  });
  assert.ok(!html.includes("<script>alert(1)</script>"));
  const dataScript = new RegExp(
    `<script id="${CHANGELOG_DATA_SCRIPT_ID}" type="application/json">([\\s\\S]*?)</script>`,
  ).exec(html)?.[1];
  assert.deepEqual(JSON.parse(dataScript), changelog);
  const graph = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)?.[1])["@graph"];
  assert.ok(graph.some((entry) => entry["@type"] === "Organization" && entry["@id"] === ORGANIZATION_ID));
  assert.equal(graph.find((entry) => entry["@type"] === "CollectionPage").publisher["@id"], ORGANIZATION_ID);
  assert.deepEqual(graph.find((entry) => entry["@type"] === "BreadcrumbList").itemListElement, [
    { "@type": "ListItem", item: "https://rom-weaver.com/", name: "rom-weaver", position: 1 },
    { "@type": "ListItem", item: "https://rom-weaver.com/whats-new", name: "What's new", position: 2 },
  ]);
});

test("every indexed workflow meta description fits within 155 characters", () => {
  const tooLong = [...Object.values(WORKFLOW_SEO_ROUTES), ...Object.values(WORKFLOW_ENTRY_ROUTES)]
    .filter((route) => route.description.length > 155)
    .map((route) => `${route.slug || "home"} (${route.description.length})`);
  assert.deepEqual(tooLong, []);
});

test("every doc meta description fits within 160 characters", () => {
  const tooLong = DOC_ROUTES.filter((route) => route.description.length > 160).map(
    (route) => `${route.slug} (${route.description.length})`,
  );
  assert.deepEqual(tooLong, []);
});

test("every indexed meta description is at least 100 characters", () => {
  const tooShort = [
    ...Object.values(WORKFLOW_SEO_ROUTES),
    ...Object.values(WORKFLOW_ENTRY_ROUTES),
    WHATS_NEW_ROUTE,
    ...DOC_ROUTES,
  ]
    .filter((route) => route.description.length < 100)
    .map((route) => `${route.slug || "home"} (${route.description.length})`);
  assert.deepEqual(tooShort, []);
});

test("every workflow lastmod source path exists on disk and covers every indexed workflow route", () => {
  const expectedSlugs = [...Object.values(WORKFLOW_SEO_ROUTES), ...Object.values(WORKFLOW_ENTRY_ROUTES)]
    .map((route) => route.slug)
    .sort();
  assert.deepEqual(Object.keys(WORKFLOW_ROUTE_LASTMOD_SOURCES).sort(), expectedSlugs);
  for (const files of Object.values(WORKFLOW_ROUTE_LASTMOD_SOURCES)) {
    for (const file of files) {
      assert.ok(fs.existsSync(path.join(rootDir, file)), `missing lastmod source: ${file}`);
    }
  }
});

test("public workflow descriptions advertise standard cheat capabilities", () => {
  assert.ok(WORKFLOW_SEO_ROUTES.patcher.description.includes("Add supported cheat codes"));
  assert.ok(WORKFLOW_SEO_ROUTES.patcher.description.includes("Try sample files"));
  assert.ok(WORKFLOW_SEO_ROUTES.creator.description.includes("from modified ROMs or supported cheat codes"));
  assert.ok(WORKFLOW_SEO_ROUTES.identify.description.includes("inspect known cheat codes"));
  for (const route of [...Object.values(WORKFLOW_SEO_ROUTES), ...Object.values(WORKFLOW_ENTRY_ROUTES)]) {
    assert.ok(!route.description.toLocaleLowerCase().includes("beta"), route.slug || "home");
  }
});

test("sitemap lastmod values are ISO dates or absent, and never on a Markdown URL", () => {
  const sitemap = createSitemapSource();
  const entries = [...sitemap.matchAll(/<loc>(.*?)<\/loc>(?:<lastmod>(.*?)<\/lastmod>)?/g)];
  assert.ok(entries.length > 0, "the sitemap lists pages");
  for (const [, location, lastmod] of entries) {
    assert.ok(!location.endsWith(".md"), location);
    if (lastmod) assert.match(lastmod, /^\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z)?$/, location);
  }
});

test("workflow pages take their lastmod from their own view sources without shared messages noise", (context) => {
  // A throwaway repository, so the assertion holds in the shallow clones CI uses.
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "seo-sitemap-"));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const git = (date, ...args) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
      cwd: directory,
      env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
      stdio: "ignore",
    });
  const files = [
    "src/webapp/workflow-seo.mjs",
    "src/presentation/localization/messages.ts",
    ...new Set(Object.values(WORKFLOW_ROUTE_LASTMOD_SOURCES).flat()),
  ];
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    fs.writeFileSync(path.join(directory, file), "// text\n");
  }
  assert.doesNotMatch(
    createSitemapSource({ root: directory, repo: directory }),
    /<loc>https:\/\/rom-weaver.com\/compress-files<\/loc><lastmod>/,
  );
  git("2026-01-01T00:00:00Z", "init");
  git("2026-01-01T00:00:00Z", "add", ".");
  git("2026-01-01T00:00:00Z", "commit", "-m", "feat: add sources");
  fs.appendFileSync(path.join(directory, "src/webapp/components/home-loom.tsx"), "// changed\n");
  git("2026-02-01T00:00:00Z", "add", ".");
  git("2026-02-01T00:00:00Z", "commit", "-m", "fix: change landing");
  fs.appendFileSync(path.join(directory, "src/webapp/components/compress-form.tsx"), "// changed\n");
  git("2026-02-15T00:00:00Z", "add", ".");
  git("2026-02-15T00:00:00Z", "commit", "-m", "fix: change compress");
  fs.appendFileSync(path.join(directory, "src/presentation/localization/messages.ts"), "// unrelated UI string\n");
  git("2026-03-01T00:00:00Z", "add", ".");
  git("2026-03-01T00:00:00Z", "commit", "-m", "fix: change messages");
  const sitemap = createSitemapSource({ root: directory, repo: directory });
  const lastmodOf = (slug) =>
    sitemap.match(new RegExp(`<loc>https://rom-weaver.com/${slug}</loc><lastmod>([^<]+)</lastmod>`))?.[1];
  for (const route of [...Object.values(WORKFLOW_SEO_ROUTES), ...Object.values(WORKFLOW_ENTRY_ROUTES)]) {
    assert.match(lastmodOf(route.slug) ?? "", /^\d{4}-\d{2}-\d{2}T/, route.slug || "home");
  }
  // Editing messages.ts MUST NOT bump any workflow's lastmod.
  assert.ok(lastmodOf("file-checksum").startsWith("2026-01-01"), lastmodOf("file-checksum"));
  // Editing one workflow's view bumps only that route, not unrelated tools or the landing page.
  assert.ok(lastmodOf("").startsWith("2026-02-01"), lastmodOf(""));
  assert.ok(lastmodOf("compress-files").startsWith("2026-02-15"), lastmodOf("compress-files"));
  assert.ok(lastmodOf("compress-files") > lastmodOf("file-checksum"));
  assert.ok(lastmodOf("") > lastmodOf("file-checksum"));
  // Editing workflow-guides.ts updates workflow routes that render links from it, without touching home.
  fs.appendFileSync(path.join(directory, "src/public/react/workflow-guides.ts"), "// guide added\n");
  git("2026-03-15T00:00:00Z", "add", ".");
  git("2026-03-15T00:00:00Z", "commit", "-m", "feat: add guide link");
  const afterGuides = createSitemapSource({ root: directory, repo: directory });
  const lastmodAfterGuides = (slug) =>
    afterGuides.match(new RegExp(`<loc>https://rom-weaver.com/${slug}</loc><lastmod>([^<]+)</lastmod>`))?.[1];
  assert.ok(lastmodAfterGuides("extract-files").startsWith("2026-03-15"), lastmodAfterGuides("extract-files"));
  assert.ok(lastmodAfterGuides("file-checksum").startsWith("2026-03-15"), lastmodAfterGuides("file-checksum"));
  assert.ok(lastmodAfterGuides("").startsWith("2026-02-01"), lastmodAfterGuides(""));
});

test("noindex docs are omitted from the sitemap", () => {
  const sitemap = createSitemapSource({ generatedLastmod: "2026-01-02" });
  for (const route of DOC_ROUTES.filter((entry) => entry.noindex)) {
    assert.ok(!sitemap.includes(`<loc>https://rom-weaver.com/${route.slug}</loc>`), route.slug);
  }
  assert.ok(sitemap.includes("<loc>https://rom-weaver.com/docs/faq</loc>"));
});

test("the What's new entry takes the newest dated release, and none when no release has a date", (context) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "whats-new-lastmod-"));
  context.after(() => fs.rmSync(repo, { force: true, recursive: true }));
  const whatsNewWith = (changelog) => {
    fs.writeFileSync(path.join(repo, "CHANGELOG.md"), changelog);
    return createSitemapSource({ docLastmods: new Map(), repo })
      .match(/^.*\/whats-new<.*$/m)?.[0]
      .trim();
  };
  assert.equal(
    whatsNewWith(
      "# Changelog\n\n## [3.0.0](https://example.com/3.0.0)\n\n* c\n\n## [2.0.0](https://example.com/2.0.0) (2026-02-03)\n\n* b\n\n## [1.0.0](https://example.com/1.0.0) (2026-01-02)\n\n* a\n",
    ),
    "<url><loc>https://rom-weaver.com/whats-new</loc><lastmod>2026-02-03</lastmod></url>",
  );
  assert.equal(
    whatsNewWith("# Changelog\n\n## [3.0.0](https://example.com/3.0.0)\n\n* c\n"),
    "<url><loc>https://rom-weaver.com/whats-new</loc></url>",
  );
});

test("the sitemap declares xhtml and links every translation with x-default", () => {
  const sitemap = createSitemapSource();
  assert.ok(
    sitemap.startsWith(
      '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ),
  );
  const translatedEntry =
    /<url><loc>https:\/\/rom-weaver\.com\/docs\/extract-chd<\/loc>[\s\S]*?<\/url>/.exec(sitemap)?.[0] ?? "";
  for (const [hreflang, slug] of [
    ["en", "docs/extract-chd"],
    ["pt-BR", "docs/pt-br/extract-chd"],
    ["es", "docs/es/extract-chd"],
    ["id", "docs/id/extract-chd"],
    ["de", "docs/de/extract-chd"],
    ["x-default", "docs/extract-chd"],
  ]) {
    assert.ok(
      translatedEntry.includes(
        `<xhtml:link rel="alternate" hreflang="${hreflang}" href="https://rom-weaver.com/${slug}" />`,
      ),
      hreflang,
    );
  }
  const expandedEntry =
    /<url><loc>https:\/\/rom-weaver\.com\/docs\/play-roms<\/loc>[\s\S]*?<\/url>/.exec(sitemap)?.[0] ?? "";
  for (const [hreflang, slug] of [
    ["en", "docs/play-roms"],
    ["pt-BR", "docs/pt-br/play-roms"],
    ["es", "docs/es/play-roms"],
    ["id", "docs/id/play-roms"],
    ["de", "docs/de/play-roms"],
    ["x-default", "docs/play-roms"],
  ]) {
    assert.ok(
      expandedEntry.includes(
        `<xhtml:link rel="alternate" hreflang="${hreflang}" href="https://rom-weaver.com/${slug}" />`,
      ),
      `play-roms ${hreflang}`,
    );
  }
  const untranslatedEntry =
    /<url><loc>https:\/\/rom-weaver\.com\/docs\/faq<\/loc>[\s\S]*?<\/url>/.exec(sitemap)?.[0] ?? "";
  assert.ok(!untranslatedEntry.includes("xhtml:link"));
});

test("the sitemap includes the public compression workflow", () => {
  const sitemap = createSitemapSource();
  assert.ok(sitemap.includes("<loc>https://rom-weaver.com/compress-files</loc>"));
});

test("the sitemap contains each indexable workflow once and excludes beta tools", () => {
  const locations = [...createSitemapSource().matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]);
  assert.equal(locations.length, new Set(locations).size);
  for (const slug of [
    "apply-rom-patches",
    "weave-rom-patches",
    "file-checksum",
    "create-rom-patch",
    "convert-files",
    "extract-files",
    "identify-rom",
    "ppf-undo",
    "create-m3u-playlist",
    "rom-emulator",
    "trim-rom",
    "rom-save-editor",
  ]) {
    assert.ok(locations.includes(`https://rom-weaver.com/${slug}`), slug);
  }
  assert.ok(locations.includes("https://rom-weaver.com/whats-new"));
  for (const route of Object.values(ALPHA_WORKFLOW_ROUTES)) {
    assert.ok(!locations.includes(`https://rom-weaver.com/${route.slug}`), route.slug);
  }
});

for (const channel of ["prod", "beta", "nightly", "preview", "dev"]) {
  test(`${channel} robots declares content usage and crawl policy`, () => {
    const robots = createRobotsSource(channel);
    const signal = channel === "prod" ? "yes" : "no";
    assert.ok(
      robots.startsWith(`User-agent: *\nContent-Signal: ai-train=${signal}, search=${signal}, ai-input=${signal}\n`),
    );
    assert.ok(robots.includes(channel === "prod" ? "Allow: /\n" : "Disallow: /\n"));
    assert.equal(robots.includes("Sitemap:"), channel === "prod");
  });
}

test("published Markdown routes match workflow and documentation sources", () => {
  const expected = [
    ...[...Object.values(WORKFLOW_SEO_ROUTES), ...Object.values(WORKFLOW_ENTRY_ROUTES)].map(({ slug }) => `/${slug}`),
    ...DOC_SOURCES.map(({ slug }) => `/${slug}`),
  ];
  assert.deepEqual(MARKDOWN_ROUTES.map(({ path }) => path).sort(), expected.sort());
  assert.equal(new Set(MARKDOWN_ROUTES.map(({ path }) => path)).size, MARKDOWN_ROUTES.length);
  assert.deepEqual(
    MARKDOWN_ROUTES.find(({ path }) => path === "/"),
    { path: "/", markdownPath: "/index.md" },
  );
  for (const { path, markdownPath } of MARKDOWN_ROUTES.filter(({ path }) => path !== "/")) {
    assert.equal(markdownPath, `${path}.md`);
  }
});

test("workflow Markdown and discovery reuse each route's SEO metadata", () => {
  for (const route of [...Object.values(WORKFLOW_SEO_ROUTES), ...Object.values(WORKFLOW_ENTRY_ROUTES)]) {
    const markdown = createWorkflowMarkdown(route);
    const markdownPath = `/${route.slug || "index"}.md`;
    assert.ok(markdown.startsWith(`Canonical: https://rom-weaver.com/${route.slug}\n\n# ${route.title}\n`));
    assert.ok(markdown.includes(route.description));
    assert.ok(markdown.includes("[Documentation](https://rom-weaver.com/docs.md)"));
    for (const channel of ["prod", "preview"]) {
      const html = createWorkflowRouteHtml(routeShell, route, channel, "Preview");
      assert.ok(html.includes(`<link rel="alternate" type="text/markdown" href="${markdownPath}" />`));
      assert.equal(html.split('type="text/markdown"').length - 1, 1);
    }
  }
});

test("workflow Markdown includes task instructions and limits from the published guides", () => {
  const cases = [
    [WORKFLOW_SEO_ROUTES.home, "Change a game", "Codes that need live game memory cannot be baked."],
    [WORKFLOW_SEO_ROUTES.patcher, "Patch a ROM in four steps", "Apply a Dreamcast DCP patch"],
    [WORKFLOW_SEO_ROUTES.creator, "Add Original and Modified", "formats that cannot shrink a file"],
    [WORKFLOW_SEO_ROUTES.weave, "Build the patch recipe", "Choose what to include"],
    [WORKFLOW_SEO_ROUTES.checksum, "Calculate checksums", "If no checksum matches"],
    [WORKFLOW_SEO_ROUTES.compress, "Choose an output", "A supported input is not necessarily a supported output."],
    [WORKFLOW_SEO_ROUTES.convert, "Choose the output", "Convert does not chain steps."],
    [WORKFLOW_SEO_ROUTES.extract, "Extract an archive", "Extract opens one archive per run."],
    [WORKFLOW_SEO_ROUTES.identify, "Identify a file", "It does not prove that your file is corrupt."],
    [WORKFLOW_SEO_ROUTES["ppf-undo"], "Restore the saved bytes", "If the patch lacks undo data"],
    [
      WORKFLOW_SEO_ROUTES.trim,
      "Save a trimmed copy",
      "Restoring is byte-exact only for a ROM trimmed with a revert marker",
    ],
    [WORKFLOW_SEO_ROUTES.test, "Load a ROM", "Converting, patching, or identifying a ROM"],
    [WORKFLOW_ENTRY_ROUTES["apply-cheats"], "Add cheats to a ROM", "Codes that need live game memory"],
    [
      WORKFLOW_ENTRY_ROUTES["create-rom-cheat-patch"],
      "Build from patches and cheats",
      "multi-file ROMs are unsupported",
    ],
    [WORKFLOW_ENTRY_ROUTES["convert-save"], "Convert a save", "A smaller size only removes unused space."],
  ];
  for (const [route, heading, limitation] of cases) {
    const markdown = createWorkflowMarkdown(route);
    assert.ok(markdown.includes(`## ${String(heading)}\n`), `${route.slug} instructions`);
    assert.ok(markdown.includes(limitation), `${route.slug} limits`);
    assert.match(markdown, /\[Full guide\]\(https:\/\/rom-weaver.com\/docs\/[\w-]+\.md\)/);
    assert.doesNotMatch(markdown, /doctoc|## Table of contents|<figure|<picture|src="\.\.\//);
  }
  assert.match(
    createWorkflowMarkdown(WORKFLOW_SEO_ROUTES.compress),
    /\[container table\]\(<https:\/\/rom-weaver.com\/docs\/supported-formats.md#container-and-compression-formats>\)/,
  );
});

test("noindex pages get their own title, social titles, and channel badge", () => {
  const shell = `${routeShell.replace("</head>", '<meta name="robots" content="index, follow" />\n</head>')}`;
  const route = { slug: "alpha-tool", title: "Alpha tool | rom-weaver" };
  const prod = makeNoindexRoute(shell, route, "prod", "Production");
  assert.ok(prod.includes("<title>Alpha tool | rom-weaver</title>"), "title");
  assert.ok(prod.includes('<meta property="og:title" content="Alpha tool | rom-weaver">'), "og:title");
  assert.ok(prod.includes('<meta name="twitter:title" content="Alpha tool | rom-weaver">'), "twitter:title");
  assert.ok(prod.includes('content="noindex, nofollow"'), "noindex");
  assert.ok(prod.includes('href="https://rom-weaver.com/alpha-tool"'), "self canonical");
  const beta = makeNoindexRoute(shell, route, "beta", "Beta");
  assert.ok(beta.includes("<title>Alpha tool | rom-weaver Beta</title>"), "beta title");
});

test("What's new is indexable", () => {
  const shell = routeShell.replace("</head>", '<meta name="robots" content="index, follow" />\n</head>');
  const html = createPageRouteHtml(shell, WHATS_NEW_ROUTE, "prod", "");
  assert.ok(html.includes('<meta name="robots" content="index, follow" />'));
  assert.ok(html.includes("<title>What's new | rom-weaver</title>"));
});

test("channel labels with HTML and replacement characters reach titles literally", () => {
  const label = `QA "<b>" & $& $1`;
  // Same shell the channel stamp builds.
  const buildInfo = { commitHash: "abc1234", version: "1.0.0" };
  const shell = applyChannelIdentity(fs.readFileSync(path.join(rootDir, "index.html"), "utf8"), {
    buildInfo,
    channel: "beta",
    channelLabel: label,
  });
  for (const [page, html, expectedTitle] of [
    [
      "workflow",
      createWorkflowRouteHtml(shell, WORKFLOW_SEO_ROUTES.home, "beta", label),
      `rom-weaver ${label}: Online ROM Patcher & ROM Toolkit`,
    ],
    [
      "noindex",
      makeNoindexRoute(shell, { slug: "alpha-tool", title: "Alpha tool | rom-weaver" }, "beta", label),
      `Alpha tool | rom-weaver ${label}`,
    ],
    ["404", createNotFoundHtml(shell, "beta", label), `Page not found | rom-weaver ${label}`],
  ]) {
    const nodes = [...documentNodes(parseDocument(html))];
    const titleText = nodes.find((node) => node.nodeName === "title")?.childNodes[0]?.value;
    const metaContent = (key) =>
      nodes
        .find((node) => node.nodeName === "meta" && node.attrs.some((attribute) => attribute.value === key))
        ?.attrs.find((attribute) => attribute.name === "content")?.value;
    assert.equal(titleText, expectedTitle, `${page} title`);
    assert.equal(metaContent("og:title"), expectedTitle, `${page} og:title`);
    assert.equal(metaContent("twitter:title"), expectedTitle, `${page} twitter:title`);
    assert.equal(metaContent("apple-mobile-web-app-title"), `rom-weaver ${label}`, `${page} home-screen title`);
    const channelLabelAttribute = nodes
      .find((node) => node.nodeName === "html")
      ?.attrs.find((attribute) => attribute.name === "data-channel-label")?.value;
    assert.equal(channelLabelAttribute, label, `${page} data-channel-label`);
  }
});

test("task entries resolve static-host variants and avoid documentation paths", () => {
  for (const [slug, route] of Object.entries(WORKFLOW_ENTRY_ROUTES)) {
    for (const pathname of [`/${slug}`, `/${slug}/`, `/${slug}.html`, `/${slug}/index.html`]) {
      assert.equal(readWorkflowEntryFromPathname(pathname), slug);
    }
    for (const pathname of [`/roms/${slug}`, `/roms/${slug}.html`, `/roms/${slug}/index.html`]) {
      assert.equal(readWorkflowEntryFromPathname(pathname, "/roms/"), slug);
      assert.equal(readWorkflowEntryFromPathname(pathname), null);
    }
    assert.equal(readWorkflowEntryFromPathname(`/docs/${slug}`), null);
    assert.ok(createSitemapSource().includes(`<loc>https://rom-weaver.com/${slug}</loc>`));
    const html = createWorkflowRouteHtml(routeShell, route, "prod", "");
    assert.ok(html.includes(`<title>${route.title}</title>`));
    assert.ok(html.includes(`href="https://rom-weaver.com/${slug}"`));
  }
  assert.equal(readWorkflowEntryFromPathname("/create-rom-patch"), null);
});

test("renamed workflows emit only descriptive canonical URLs", () => {
  for (const [view, slug, legacy] of [
    ["patcher", "apply-rom-patches", "apply-patches"],
    ["weave", "weave-rom-patches", "weave-patches"],
    ["checksum", "file-checksum", "checksum"],
    ["compress", "compress-files", "compress"],
    ["convert", "convert-files", "convert"],
    ["convert", "convert-files", "convert-rom"],
    ["extract", "extract-files", "extract"],
    ["test", "rom-emulator", "play-rom"],
  ]) {
    const route = WORKFLOW_SEO_ROUTES[view];
    assert.equal(route.slug, slug);
    const html = createWorkflowRouteHtml(routeShell, route, "prod", "Production");
    assert.ok(html.includes(`rel="canonical" href="https://rom-weaver.com/${slug}"`), view);
    assert.ok(!createSitemapSource().includes(`<loc>https://rom-weaver.com/${legacy}</loc>`), legacy);
    assert.ok(createWorkflowMarkdown(route).startsWith(`Canonical: https://rom-weaver.com/${slug}\n`), view);
  }
});
