import { countVisibleWords, documentNodes, hasDescriptiveHeading, parseDocument } from "./html-document.mjs";
import { findCrawlerBrokenLinks } from "./crawler-links.mjs";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { MARKDOWN_ROUTES } from "../functions/markdown-routes.js";
import { DOC_ROUTES, docsBreadcrumbLabel, docsOgLocale, docsPageType } from "../src/webapp/docs-pages.mjs";
import {
  API_CATALOG_CONTENT_TYPE,
  API_CATALOG_PATH,
  OPENAPI_PATH,
  WEBAPP_URL_SESSION_DOC_PATH,
} from "../src/webapp/api-catalog.mjs";
import { DOC_SOURCES, docLanguageAlternates, SITE_ORIGIN } from "../src/webapp/docs-routing.mjs";
import { escapeHtml } from "../src/webapp/escape-html.mjs";
import {
  BUILD_INFO_GLOBAL,
  BUILD_INFO_SCRIPT_NAME,
  buildInfoScript,
  channelAttributes,
  resolveAppChannel,
  resolveSiteOrigin,
} from "./vite-config/channel.mjs";
import { matchPagesHeaders, parsePagesHeaders } from "./pages-headers.mjs";
import { WASM_MODULES } from "../../../scripts/wasm/wasm-modules.mjs";
import { isWasmModule } from "./vite-config/transfer-size.mjs";
import {
  ALPHA_WORKFLOW_ROUTES,
  CHANGELOG_DATA_SCRIPT_ID,
  createLocalizedWorkflowRoute,
  LEGACY_WORKFLOW_ROUTES,
  localizedWorkflowSlug,
  ORGANIZATION_ID,
  routeSocialImageUrl,
  SITE_ALTERNATE_NAMES,
  SITE_NAME,
  WHATS_NEW_ROUTE,
  WORKFLOW_ENTRY_ROUTES,
  WORKFLOW_LOCALES,
  WORKFLOW_SEO_ROUTES,
  workflowLanguageAlternates,
  workflowOgLocales,
  withChannelBadge,
} from "../src/webapp/workflow-seo.mjs";
import {
  DOCS_SCREENSHOT_CASES,
  DOCS_SCREENSHOT_FORMATS,
  DOCS_SCREENSHOT_NAMES,
  DOCS_SCREENSHOT_THEMES,
  DOCS_SCREENSHOT_VIEWPORTS,
} from "./docs-screenshot-manifest.mjs";

const packageDir = path.resolve(import.meta.dirname, "..");
const distDir = path.join(packageDir, "dist");
const identifyDataIndex = JSON.parse(
  fs.readFileSync(path.resolve(packageDir, "../../crates/rom-weaver-cli/data/identify/v1/index.json"), "utf8"),
);
const channel = resolveAppChannel(process.env.ROM_WEAVER_CHANNEL);
const channelLabel = process.env.ROM_WEAVER_CHANNEL_LABEL || channel;
const production = channel === "prod";
// Discovery endpoints name the deployment that serves them; canonicals name production (SITE_ORIGIN).
const siteOrigin = resolveSiteOrigin(process.env.ROM_WEAVER_SITE_ORIGIN);
const read = (name) => fs.readFileSync(path.join(distDir, name), "utf8");
const assertIncludes = (source, expected, label) => {
  if (!source.includes(expected)) throw new Error(`${label} is missing ${JSON.stringify(expected)}`);
};
const assertExcludes = (source, unexpected, label) => {
  if (source.includes(unexpected)) throw new Error(`${label} must not be present: ${JSON.stringify(unexpected)}`);
};
// The parser-time resolver in index.html finds its slots by class, so what has
// to hold is that the class is ON the element - not that it is the element's
// whole class attribute. Prerendered markup composes class lists (`sub-chip
// sub-status`), and a literal `class="sub-status"` breaks the moment a token
// gains a sibling. Tokens are compared exactly: a substring test would let
// `sub-status-text` answer for `sub-status`.
const assertHasClass = (source, className, label) => {
  const present = [...source.matchAll(/class="([^"]*)"/g)].some((match) => match[1].split(/\s+/).includes(className));
  if (!present) throw new Error(`${label} is missing the ${JSON.stringify(className)} class`);
};
const metaContent = (html, attribute, name) => {
  const node = [...documentNodes(parseDocument(html))].find(
    (candidate) =>
      candidate.tagName === "meta" && candidate.attrs?.some((attr) => attr.name === attribute && attr.value === name),
  );
  return node?.attrs?.find((attr) => attr.name === "content")?.value;
};
const assertCount = (source, expected, count, label) => {
  const actual = source.split(expected).length - 1;
  if (actual !== count)
    throw new Error(`${label} contains ${actual} copies of ${JSON.stringify(expected)}; expected ${count}`);
};
const homeHtml = read("index.html");
const applyHtml = read("apply-rom-patches.html");
const weaveHtml = read("weave-rom-patches.html");
const notFoundHtml = read("404.html");
const createHtml = read("create-rom-patch.html");
const checksumHtml = read("file-checksum.html");
const compressHtml = read("compress-files.html");
const extractHtml = read("extract-files.html");
const identifyHtml = read("identify-rom.html");
const testHtml = read("rom-emulator.html");
const headers = read("_headers");
const nginxTemplate = fs.readFileSync(path.join(packageDir, "nginx", "rom-weaver.conf.template"), "utf8");
const nginxRedirects = fs.readFileSync(path.join(packageDir, "nginx", "redirects.conf"), "utf8");
const installScript = read("install.sh");
const redirects = read("_redirects");
const llmsTxt = read("llms.txt");
const robots = read("robots.txt");
assertIncludes(
  robots,
  `Content-Signal: ai-train=${production ? "yes" : "no"}, search=${production ? "yes" : "no"}, ai-input=${production ? "yes" : "no"}`,
  "robots.txt content signals",
);

for (const { path: routePath, markdownPath } of MARKDOWN_ROUTES) {
  const htmlPath = routePath === "/" ? "index.html" : `${routePath.slice(1)}.html`;
  const markdown = read(markdownPath);
  assertIncludes(markdown, `Canonical: ${SITE_ORIGIN}${routePath}`, `${markdownPath} canonical`);
  // Docs copies carry a `<base>` at the app root and name their Markdown relative to it.
  const alternateHref = routePath.startsWith("/docs") ? markdownPath.slice(1) : markdownPath;
  assertIncludes(read(htmlPath), `type="text/markdown" href="${alternateHref}"`, `${htmlPath} Markdown discovery`);
  const markdownResponseHeaders = matchPagesHeaders(parsePagesHeaders(headers), markdownPath);
  assertIncludes(
    markdownResponseHeaders["Content-Type"] ?? "",
    "text/markdown; charset=utf-8",
    `${markdownPath} content type`,
  );
  // noindex with a canonical Link to the HTML page could be read as noindex for that page.
  if (markdownResponseHeaders.Link) throw new Error(`${markdownPath} must not carry a canonical Link`);
}
// Every Markdown copy and JSON schema stays fetchable but out of search results; only
// production indexes. robots.txt must not block them or a crawler never sees the noindex.
for (const publicPath of [
  ...MARKDOWN_ROUTES.map(({ markdownPath }) => markdownPath),
  "/auth.md",
  "/NOTICE",
  "/WEBAPP_NOTICE",
  "/emulatorjs/LICENSE",
  "/third_party/licenses/LICENSE-APACHE",
  "/rom-weaver-bundle-v2.schema.json",
  "/rom-weaver-weave-v2.schema.json",
]) {
  const robotsTag = matchPagesHeaders(parsePagesHeaders(headers), publicPath)["X-Robots-Tag"];
  if (production && robotsTag !== "noindex") throw new Error(`${publicPath} must send X-Robots-Tag: noindex`);
  if (!production && robotsTag !== "noindex, nofollow") throw new Error(`${publicPath} must stay noindex off prod`);
}
if (production) {
  for (const htmlPath of ["/", "/apply-rom-patches", "/docs/get-started"]) {
    if (matchPagesHeaders(parsePagesHeaders(headers), htmlPath)["X-Robots-Tag"]) {
      throw new Error(`${htmlPath} must stay indexable`);
    }
  }
  assertExcludes(robots, ".md", "robots.txt");
  assertExcludes(robots, ".json", "robots.txt");
  assertExcludes(read("sitemap.xml"), ".md<", "sitemap Markdown URLs");
  assertExcludes(read("sitemap.xml"), ".json<", "sitemap JSON URLs");
}
// No catch-all slash redirect: a splat rule can resolve a `//host/` path to another origin.
assertExcludes(
  redirects
    .split("\n")
    .filter((line) => !line.startsWith("#"))
    .join("\n"),
  ":splat",
  "_redirects splat rules",
);
const authMarkdownHeaders = matchPagesHeaders(parsePagesHeaders(headers), "/auth.md");
assertIncludes(authMarkdownHeaders["Content-Type"] ?? "", "text/markdown; charset=utf-8", "/auth.md content type");
if (authMarkdownHeaders.Link) throw new Error("/auth.md must not carry a canonical Link");
for (const { slug } of [...Object.values(WORKFLOW_SEO_ROUTES), ...Object.values(WORKFLOW_ENTRY_ROUTES)]) {
  assertIncludes(
    matchPagesHeaders(parsePagesHeaders(headers), `/${slug}`).Link?.join(", ") ?? "",
    `</${slug || "index"}.md>; rel="alternate"; type="text/markdown"`,
    `${slug || "home"} Markdown header discovery`,
  );
}
for (const route of Object.values(WORKFLOW_ENTRY_ROUTES)) {
  if (!hasDescriptiveHeading(read(`${route.slug}.html`), SITE_NAME)) {
    throw new Error(`${route.slug} must have one descriptive workflow heading`);
  }
}
for (const route of Object.values(WORKFLOW_SEO_ROUTES)) {
  const html = read(`${route.slug || "index"}.html`);
  if (!hasDescriptiveHeading(html, SITE_NAME)) {
    throw new Error(`${route.slug || "home"} must have one descriptive workflow heading`);
  }

  assertIncludes(
    read(`${route.slug || "index"}.md`),
    route.description,
    `${route.slug || "home"} Markdown description`,
  );
}
const workflowRoutes = [...Object.values(WORKFLOW_SEO_ROUTES), ...Object.values(WORKFLOW_ENTRY_ROUTES)];
const localizedRoutes = WORKFLOW_LOCALES.flatMap((locale) =>
  workflowRoutes.map((route) => createLocalizedWorkflowRoute(route, locale.code)),
);
const assertLanguageLinks = (html, baseSlug, label) => {
  for (const alternate of workflowLanguageAlternates(baseSlug)) {
    assertIncludes(
      html,
      `<link rel="alternate" hreflang="${alternate.hreflang}" href="https://rom-weaver.com/${alternate.slug}" />`,
      `${label} ${alternate.hreflang} alternate`,
    );
  }
};
for (const route of workflowRoutes) {
  const html = read(`${route.slug || "index"}.html`);
  assertLanguageLinks(html, route.slug, route.slug || "home");
  const ogLocales = workflowOgLocales("en");
  assertIncludes(html, `property="og:locale" content="${ogLocales.current}"`, `${route.slug || "home"} og:locale`);
  for (const locale of ogLocales.alternates) {
    assertIncludes(
      html,
      `<meta property="og:locale:alternate" content="${locale}" />`,
      `${route.slug || "home"} og:locale:alternate ${locale}`,
    );
  }
}
for (const route of localizedRoutes) {
  const locale = route.locale;
  const extFile = `${route.slug}.html`;
  const dirFile = `${route.slug}/index.html`;
  const extHtml = read(extFile);
  const dirHtml = read(dirFile);
  const label = `${locale.code}/${route.baseSlug || "home"}`;
  const segments = route.slug.split("/").length;
  const extensionlessBase = segments === 1 ? "./" : "../".repeat(segments - 1);
  const directoryBase = "../".repeat(segments);
  assertIncludes(extHtml, `<base href="${extensionlessBase}" />`, `${label} extensionless base`);
  assertIncludes(dirHtml, `<base href="${directoryBase}" />`, `${label} directory base`);
  for (const html of [extHtml, dirHtml]) {
    assertIncludes(html, `lang="${locale.htmlLang}" data-shell-language="${locale.code}"`, `${label} page language`);
    if (!hasDescriptiveHeading(html, SITE_NAME)) {
      throw new Error(`${label} must have one descriptive workflow heading`);
    }
    const title = channel === "prod" ? route.title : withChannelBadge(route.title, channelLabel);
    const canonicalUrl = `https://rom-weaver.com/${route.slug}`;
    if (metaContent(html, "name", "description") !== route.description) throw new Error(`${label} description`);
    if (metaContent(html, "property", "og:title") !== title) throw new Error(`${label} og:title`);
    if (metaContent(html, "property", "og:description") !== route.description)
      throw new Error(`${label} og:description`);
    if (metaContent(html, "property", "og:url") !== canonicalUrl) throw new Error(`${label} og:url`);
    if (metaContent(html, "name", "twitter:title") !== title) throw new Error(`${label} twitter:title`);
    if (metaContent(html, "name", "twitter:description") !== route.description)
      throw new Error(`${label} twitter:description`);
    assertIncludes(html, `<title>${escapeHtml(title)}</title>`, `${label} title`);
    assertIncludes(html, `rel="canonical" href="${canonicalUrl}"`, `${label} canonical`);
    assertLanguageLinks(html, route.baseSlug, label);
    const ogLocales = workflowOgLocales(locale.code);
    if (metaContent(html, "property", "og:locale") !== ogLocales.current) throw new Error(`${label} og:locale`);
    for (const alternate of ogLocales.alternates) {
      assertIncludes(
        html,
        `<meta property="og:locale:alternate" content="${alternate}" />`,
        `${label} og:locale:alternate ${alternate}`,
      );
    }
    const socialImage = routeSocialImageUrl(route.slug);
    if (metaContent(html, "property", "og:image") !== socialImage) throw new Error(`${label} og:image`);
    if (metaContent(html, "name", "twitter:image") !== socialImage) throw new Error(`${label} twitter:image`);
    assertExcludes(html, 'type="text/markdown"', `${label} Markdown discovery`);
    const graph = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)?.[1] ?? "null")?.[
      "@graph"
    ];
    if (!Array.isArray(graph)) throw new Error(`${label} is missing its JSON-LD graph`);
    const isHome = route.baseSlug === "";
    if (isHome) {
      assertIncludes(
        html,
        `href="/${locale.prefix}/apply-rom-patches?guide=apply"`,
        `${label} localized guided sample link`,
      );
    }
    const application = graph.find((entry) => entry?.["@type"] === "SoftwareApplication");
    if (!application) throw new Error(`${label} is missing SoftwareApplication JSON-LD`);
    if (application.inLanguage !== locale.hreflang)
      throw new Error(`${label} JSON-LD inLanguage is ${application.inLanguage}`);
    if (application.description !== route.description) throw new Error(`${label} JSON-LD description`);
    if (application.url !== canonicalUrl) throw new Error(`${label} JSON-LD url`);
    if (application.image !== socialImage) throw new Error(`${label} JSON-LD image`);
    if (application.name !== (isHome ? SITE_NAME : route.title.replace(` | ${SITE_NAME}`, "")))
      throw new Error(`${label} JSON-LD name`);
    const breadcrumb = graph.find((entry) => entry?.["@type"] === "BreadcrumbList");
    if (isHome) {
      if (breadcrumb) throw new Error(`${label} home must not carry a BreadcrumbList`);
      if (!graph.some((entry) => entry?.["@type"] === "WebSite")) throw new Error(`${label} home WebSite JSON-LD`);
    } else {
      if (!breadcrumb) throw new Error(`${label} BreadcrumbList JSON-LD`);
      assertIncludes(
        JSON.stringify(breadcrumb),
        `"item":"${canonicalUrl}","name":${JSON.stringify(route.title.replace(` | ${SITE_NAME}`, ""))}`,
        `${label} breadcrumb item`,
      );
    }
  }
}

for (const route of DOC_ROUTES) {
  assertIncludes(read(`${route.slug}.md`), `Canonical: https://rom-weaver.com/${route.slug}`, "Markdown canonical");
  assertIncludes(read(`${route.slug}.html`), `type="text/markdown" href="${route.slug}.md"`, "Markdown discovery");
}

for (const route of [
  "apply-rom-patches",
  "weave-rom-patches",
  "rom-save-editor",
  "file-checksum",
  "compress-files",
  "convert-files",
  "extract-files",
  "rom-emulator",
  "apply-patches",
  "weave-patches",
  "checksum",
  "create-rom-patch",
  "extract",
  "identify-rom",
  "test-rom",
  "trim-rom",
  "create-m3u-playlist",
  "ppf-undo",
  "save-editor",
  "apply",
  "create",
  "identify",
  "test",
  "trim",
  "tools",
  "weave",
  "apply-patch",
  "weave",
]) {
  assertIncludes(read(`${route}/index.html`), '<base href="../" />', `${route} static-host route`);
}
assertIncludes(headers, "\n  Cache-Control: no-cache\n", "document revalidation cache header");
// Cloudflare's _headers parser folds a pattern line that directly follows an
// indented header line into the previous rule, which drops the new rule's
// headers. Rules MUST stay blank-line separated.
const headerLines = headers.split("\n");
for (const [index, line] of headerLines.entries()) {
  if (line.startsWith("/") && headerLines[index - 1]?.startsWith(" ")) {
    throw new Error(`_headers pattern ${JSON.stringify(line)} must be preceded by a blank line`);
  }
}
// Cloudflare Pages ignores every _headers rule after the 100th.
if (parsePagesHeaders(headers).length > 100) throw new Error("_headers exceeds the 100-rule limit");
if (parsePagesHeaders(headers).length > 60)
  throw new Error("_headers exceeds the localized SEO rule budget of 60 rules");
assertIncludes(installScript, "#!/bin/sh", "curl installer");
assertIncludes(headers, "/install.sh\n  Content-Type: text/plain; charset=utf-8", "curl installer content type");
assertIncludes(headers, `${API_CATALOG_PATH}\n  Content-Type: ${API_CATALOG_CONTENT_TYPE}`, "API catalog content type");
assertIncludes(headers, `Link: <${API_CATALOG_PATH}>; rel="api-catalog"`, "API catalog HEAD link relation");
const homepageLinks = matchPagesHeaders(parsePagesHeaders(headers), "/").Link?.join(", ") ?? "";
assertIncludes(nginxTemplate, `/index.html '${homepageLinks}';`, "Docker homepage discovery links");
for (const [target, relation] of [
  [API_CATALOG_PATH, "api-catalog"],
  [OPENAPI_PATH, "service-desc"],
  [WEBAPP_URL_SESSION_DOC_PATH, "service-doc"],
  ["/llms.txt", "describedby"],
]) {
  assertIncludes(homepageLinks, `<${target}>; rel="${relation}"`, "homepage discovery link");
}
assertIncludes(nginxTemplate, `default_type '${API_CATALOG_CONTENT_TYPE}';`, "Docker API catalog content type");
assertIncludes(
  nginxTemplate,
  `${API_CATALOG_PATH} '<${API_CATALOG_PATH}>; rel="api-catalog"';`,
  "Docker API catalog HEAD link relation",
);
const catalog = JSON.parse(read(API_CATALOG_PATH));
if (!Array.isArray(catalog.linkset) || catalog.linkset.length === 0) {
  throw new Error("API catalog must contain a non-empty linkset array");
}
const openapi = JSON.parse(read(OPENAPI_PATH));
if (!/^3\.1\.\d+$/u.test(openapi.openapi)) throw new Error("OpenAPI document MUST declare OpenAPI 3.1");
if (!openapi.paths || Object.keys(openapi.paths).length === 0) throw new Error("OpenAPI document has no paths");
const expectedEndpoints = Object.keys(openapi.paths).map((pathname) => `${siteOrigin}${pathname}`);
const catalogItems = catalog.linkset.find((entry) => entry.anchor === `${siteOrigin}${API_CATALOG_PATH}`)?.item;
if (!Array.isArray(catalogItems)) throw new Error("API catalog must link to its API endpoints with item relations");
const actualEndpoints = catalogItems.map((item) => item.href);
if (
  actualEndpoints.length !== expectedEndpoints.length ||
  expectedEndpoints.some((endpoint) => !actualEndpoints.includes(endpoint))
) {
  throw new Error("API catalog item links MUST match the OpenAPI paths");
}
for (const [index, entry] of catalog.linkset.entries()) {
  if (typeof entry.anchor !== "string" || !entry.anchor.startsWith(siteOrigin)) {
    throw new Error(`API catalog entry ${index} has a missing or off-origin anchor`);
  }
  for (const relation of ["service-desc", "service-doc"]) {
    for (const link of entry[relation] ?? []) {
      if (!link.href?.startsWith(siteOrigin)) throw new Error(`API catalog ${relation} href is off-origin`);
    }
  }
}
for (const endpoint of expectedEndpoints) {
  const entry = catalog.linkset.find((candidate) => candidate.anchor === endpoint);
  if (!entry) throw new Error(`API catalog is missing metadata for endpoint ${endpoint}`);
  if (entry["service-desc"]?.[0]?.href !== `${siteOrigin}${OPENAPI_PATH}`) {
    throw new Error(`API catalog service-desc for ${endpoint} MUST point at the OpenAPI document`);
  }
  if (entry["service-doc"]?.[0]?.href !== `${siteOrigin}${WEBAPP_URL_SESSION_DOC_PATH}`) {
    throw new Error(`API catalog service-doc for ${endpoint} MUST point at the URL session guide section`);
  }
}
assertIncludes(llmsTxt, `](${siteOrigin}/apply-rom-patches)`, "llms.txt web app link");
assertIncludes(llmsTxt, `](${siteOrigin}/trim-rom)`, "llms.txt trim link");
assertIncludes(llmsTxt, `](${siteOrigin}/create-m3u-playlist)`, "llms.txt playlist link");
assertIncludes(llmsTxt, `](${siteOrigin}/convert-files)`, "llms.txt convert link");
assertIncludes(llmsTxt, `](${siteOrigin}/docs/apply-ppf-patch)`, "llms.txt PPF guide link");
assertIncludes(llmsTxt, `](${siteOrigin}/docs/patch-nes-roms)`, "llms.txt NES guide link");
assertIncludes(llmsTxt, `](${siteOrigin}/index.md)`, "llms.txt Markdown link");
assertIncludes(read("index.md"), `](${siteOrigin}/docs.md)`, "home Markdown documentation link");
if (openapi.servers?.[0]?.url !== siteOrigin) throw new Error(`OpenAPI server must be ${siteOrigin}`);
if (siteOrigin !== SITE_ORIGIN) {
  assertExcludes(llmsTxt, SITE_ORIGIN, "llms.txt production origin");
  assertExcludes(read(API_CATALOG_PATH), SITE_ORIGIN, "API catalog production origin");
  assertExcludes(read(OPENAPI_PATH), SITE_ORIGIN, "OpenAPI production origin");
}
assertIncludes(
  headers,
  "/assets/*\n  ! Cache-Control\n  Cache-Control: public, max-age=31536000, immutable",
  "fingerprinted asset cache headers",
);
// The identify manifests are content-addressed, so nothing under /assets/ detaches
// from the immutable rule; a stale bundle reads the manifest it was built against.
assertExcludes(headers, "/assets/identify-index", "identify manifest cache rule");
// The service worker script takes its no-cache from the `/*` block. A rule of its
// own that unset Cache-Control only to restate the same value left the deployed
// response with no Cache-Control at all, so Pages filled in its own browser TTL.
assertExcludes(headers, "/rom-weaver-service-worker.js\n  ! Cache-Control", "service worker cache rule");
// Cloudflare leaves application/octet-stream uncompressed.
for (const pattern of ["/assets/*.pack", "/assets/*.bin"])
  assertIncludes(headers, `${pattern}\n  Content-Type: application/x-protobuf\n`, "compressible identify content type");
const functionRoutes = JSON.parse(read("_routes.json"));
// A routed asset invokes a Pages Function on every request. Only the wasm modules may be listed.
const assetRoutes = functionRoutes.include.filter((route) => route.startsWith("/assets/"));
if (!(assetRoutes.length === WASM_MODULES.length && assetRoutes.every(isWasmModule)))
  throw new Error(
    `_routes.json must route only the wasm modules under /assets/, found: ${JSON.stringify(assetRoutes)}`,
  );
const matchesFunctionRoute = (pathname, patterns) =>
  patterns.some((pattern) =>
    new RegExp(
      `^${pattern
        .split("*")
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join(".*")}$`,
    ).test(pathname),
  );
const routesThroughFunctions = (pathname) =>
  matchesFunctionRoute(pathname, functionRoutes.include) && !matchesFunctionRoute(pathname, functionRoutes.exclude);
if (functionRoutes.include.length + functionRoutes.exclude.length > 100)
  throw new Error("Pages Function routes exceed the 100-rule limit");
// Every page view would otherwise use the metered Function allowance.
for (const { path: routePath, markdownPath } of MARKDOWN_ROUTES) {
  for (const pathname of [routePath, `${routePath}/`, markdownPath, "/docs/screenshots/example.avif"]) {
    if (routesThroughFunctions(pathname)) throw new Error(`Page unnecessarily invokes Functions: ${pathname}`);
  }
  if (routePath !== "/")
    assertIncludes(redirects, `\n${routePath}/ ${routePath} 301\n`, `${routePath}/ trailing-slash redirect`);
}
assertIncludes(
  redirects,
  `\n/${WHATS_NEW_ROUTE.slug}/ /${WHATS_NEW_ROUTE.slug} 301\n`,
  "What's new trailing-slash redirect",
);
for (const route of localizedRoutes) {
  assertIncludes(
    redirects,
    `\n/${route.slug}/ /${route.slug} 301\n`,
    `${route.slug}/ localized trailing-slash redirect`,
  );
}
// Without a Function route these fall through to the static 404 page.
for (const discoveryPath of [
  "/.well-known/ard.json",
  "/.well-known/ai-catalog.json",
  "/.well-known/mcp/server-card.json",
  "/mcp",
  "/mcp/server-card",
]) {
  if (!routesThroughFunctions(discoveryPath))
    throw new Error(`Agent discovery route is not routed through Functions: ${discoveryPath}`);
}

const generatedDownloadFiles = fs
  .readdirSync(distDir)
  .filter((name) => /^offline-downloads-[a-f\d]{64}\.json$/u.test(name));
if (generatedDownloadFiles.length > 0) throw new Error("offline download manifest was generated");
const offlineChunkFiles = fs
  .readdirSync(path.join(distDir, "assets"))
  .filter((name) => name.startsWith("offline-chunk-"));
if (offlineChunkFiles.length > 0) throw new Error("offline download chunk asset was generated");
// Cloudflare caches 103 Early Hints separately from the document. Hashed URLs in a
// wildcard Link header can therefore outlive the deployment that emitted them and preload
// dead assets. The HTML already carries the exact module, stylesheet, and font URLs; keep
// deploy-sensitive Link headers disabled.
assertIncludes(headers, "  ! Link", "disabled deploy-sensitive Link hints");
if (/^\s+Link:.*\brel\s*=\s*"?(?:preload|modulepreload)\b/im.test(headers))
  throw new Error("_headers must not emit deploy-sensitive Link preload hints");
// The 404 body is served at whatever URL missed, so its relative asset URLs
// need an absolute base to resolve at nested paths.
assertIncludes(notFoundHtml, '<base href="/" />', "404 asset base");
// The Docker entrypoint re-roots this page under a sub-path by rewriting href="/..." only;
// any other root-relative URL would keep pointing at the origin root.
const rootRelativeNotFoundUrls = notFoundHtml.match(
  /\s(?:src|srcset|imagesrcset|action|formaction|poster|data)="\/(?!\/)[^"]*"|url\(\s*["']?\/(?!\/)/g,
);
if (rootRelativeNotFoundUrls)
  throw new Error(
    `404.html has root-relative URLs the sub-path re-rooters miss: ${rootRelativeNotFoundUrls.slice(0, 5).join(", ")}`,
  );
assertIncludes(notFoundHtml, '<meta name="robots" content="noindex" />', "404 robots metadata");
assertIncludes(notFoundHtml, 'data-page="not-found"', "404 app state");
assertIncludes(notFoundHtml, 'aria-label="404: Page not found"', "404 heading");
assertIncludes(notFoundHtml, '<header class="shell-banner"', "404 app chrome");
assertIncludes(notFoundHtml, 'class="btn primary not-found-home" href="/apply-rom-patches"', "404 home action");
assertIncludes(notFoundHtml, 'class="btn ghost not-found-docs" href="/docs"', "404 docs action");
assertIncludes(notFoundHtml, "That page is not here.", "404 recovery heading");
assertIncludes(notFoundHtml, 'class="nav-row" href="/apply-rom-patches" id="tab-patcher"', "404 inactive workflow row");
if (notFoundHtml.includes('aria-current="page"')) throw new Error("404 page marks a destination as current");
if (notFoundHtml.includes("\u2014")) throw new Error("404 page contains an em dash");
for (const source of ["/weave", "/weave/", "/weave.html", "/weave/index.html"]) {
  assertIncludes(redirects, `${source} /weave-rom-patches 301`, `${source} compatibility redirect`);
}
for (const source of ["/create-patch", "/create-patch/", "/create-patch.html", "/create-patch/index.html"]) {
  assertIncludes(redirects, `${source} /create-rom-patch 301`, `${source} renamed Create redirect`);
}
assertIncludes(redirects, "/create-patch.md /create-rom-patch.md 301", "renamed Create Markdown redirect");
// Every legacy name with published canonical Markdown redirects its `.md` URL on both hosts.
for (const [legacy, canonical] of Object.entries(LEGACY_WORKFLOW_ROUTES)) {
  if (!fs.existsSync(path.join(distDir, `${canonical}.md`))) continue;
  assertIncludes(redirects, `/${legacy}.md /${canonical}.md 301`, `${legacy}.md Pages redirect`);
  assertIncludes(nginxRedirects, `  /${legacy}.md /${canonical}.md;`, `${legacy}.md Docker redirect`);
}
for (const source of ["/apply-patch", "/apply-patch/", "/apply-patch.html", "/apply-patch/index.html"]) {
  assertIncludes(redirects, `${source} /apply-rom-patches 301`, `${source} renamed Apply Patches redirect`);
}
for (const [legacy, canonical] of [
  ["apply-patches", "apply-rom-patches"],
  ["weave-patches", "weave-rom-patches"],
  ["save-editor", "rom-save-editor"],
  ["checksum", "file-checksum"],
  ["compress", "compress-files"],
  ["convert", "convert-files"],
  ["convert-rom", "convert-files"],
  ["extract", "extract-files"],
  ["test-rom", "rom-emulator"],
  ["play", "rom-emulator"],
  ["play-rom", "rom-emulator"],
  ["emulate", "rom-emulator"],
  ["emulator", "rom-emulator"],
  ["tools", "ppf-undo"],
]) {
  for (const suffix of ["", "/", ".html", "/index.html", ".md"]) {
    const destination = `/${canonical}${suffix === ".md" ? ".md" : ""}`;
    assertIncludes(redirects, `/${legacy}${suffix} ${destination} 301`, `${legacy}${suffix} migration redirect`);
    assertIncludes(
      nginxRedirects,
      `  /${legacy}${suffix} ${destination};`,
      `${legacy}${suffix} Docker migration redirect`,
    );
  }
}
assertIncludes(llmsTxt, `# ${SITE_NAME}`, "llms.txt site heading");
for (const url of [
  `${siteOrigin}/apply-rom-patches`,
  `${siteOrigin}/create-rom-patch`,
  `${siteOrigin}/identify-rom`,
  `${siteOrigin}/docs`,
  `${siteOrigin}/docs/apply-rom-patches`,
  `${siteOrigin}/docs/cli`,
  `${siteOrigin}/docs/install`,
  `${siteOrigin}/docs/cli-get-started`,
  `${siteOrigin}/docs/compression-formats`,
  `${siteOrigin}/docs/supported-formats`,
  `${siteOrigin}/docs/emulator-support`,
  `${siteOrigin}/docs/play-ps2-games`,
  `${siteOrigin}/docs/play-gamecube-wii-games`,
  `${siteOrigin}/docs/play-3ds-roms`,
  `${siteOrigin}/docs/create-bundles`,
  `${siteOrigin}/docs/create-rom-patches`,
  `${siteOrigin}/docs/faq`,
  `${siteOrigin}/docs/self-hosting`,
  `${siteOrigin}/docs/architecture`,
  "https://github.com/rom-weaver/rom-weaver",
  "https://raw.githubusercontent.com/rom-weaver/rom-weaver/main/docs/README.md",
  `${siteOrigin}/docs/cli`,
  `${siteOrigin}/docs/install`,
  `${siteOrigin}/docs/webapp-integration`,
  `${siteOrigin}/docs/environment-variables`,
  `${siteOrigin}/docs/test-roms-cli`,
  `${siteOrigin}/docs/development`,
  "https://raw.githubusercontent.com/rom-weaver/rom-weaver/main/.github/RELEASING.md",
]) {
  assertIncludes(llmsTxt, `](${url})`, "llms.txt links");
}
assertIncludes(
  headers,
  `Content-Signal: ai-train=${production ? "yes" : "no"}, search=${production ? "yes" : "no"}, ai-input=${production ? "yes" : "no"}`,
  `${channel} content signal`,
);
assertIncludes(
  headers,
  "/third_party/licenses/*\n  Content-Type: text/plain; charset=utf-8",
  "attribution text content type",
);
assertIncludes(homeHtml, 'href="https://rom-weaver.com/"', "home canonical");
assertIncludes(homeHtml, WORKFLOW_SEO_ROUTES.home.description, "home description");
assertIncludes(homeHtml, 'property="og:locale" content="en_US"', "home og:locale");
assertIncludes(applyHtml, 'property="og:locale" content="en_US"', "apply og:locale");
assertIncludes(homeHtml, 'id="panel-home"', "home prerendered landing page");
assertIncludes(homeHtml, "Online ROM patcher and toolkit.", "home headline");
// The brand steps down to a span here so the landing headline is the
// document's only h1.
if ((homeHtml.match(/<h1\b/g) || []).length !== 1) throw new Error("the home page must contain exactly one h1");
assertIncludes(homeHtml, 'class="home-tile" href="/apply-rom-patches"', "home Apply action");
assertIncludes(homeHtml, 'id="home-file-input"', "home drop zone picker");
assertIncludes(homeHtml, 'href="/create-rom-patch"', "home Create card");
assertIncludes(homeHtml, 'href="/apply-cheats"', "home Cheats card");
assertIncludes(homeHtml, 'href="/trim-rom"', "home Trim link");
assertIncludes(homeHtml, 'class="home-tile" href="/ppf-undo"', "home PPF undo card");
assertIncludes(homeHtml, 'class="home-tile" href="/create-rom-cheat-patch"', "home Create cheat patch card");
assertIncludes(homeHtml, 'class="home-tile" href="/compress-files"', "home Compress card");
assertIncludes(homeHtml, 'class="home-tile" href="/convert-save"', "home Convert save card");
assertIncludes(homeHtml, 'href="/create-m3u-playlist"', "home Make playlist link");
assertIncludes(homeHtml, 'href="/docs/features"', "home feature reference link");
assertIncludes(homeHtml, 'href="/docs/apply-bps-patch"', "home BPS patch guide link");
assertIncludes(homeHtml, 'href="/docs/fix-checksum-errors"', "home checksum troubleshooting link");
assertIncludes(homeHtml, 'href="/docs/extract-chd"', "home CHD to ISO guide link");
assertIncludes(homeHtml, 'href="/docs/convert-to-chd"', "home ISO to CHD guide link");
assertIncludes(homeHtml, 'href="/docs/convert-rvz-to-iso"', "home RVZ to ISO guide link");
assertIncludes(homeHtml, 'href="/docs/convert-to-rvz"', "home ISO to RVZ guide link");
assertIncludes(homeHtml, 'href="/docs/extract-z3ds"', "home Z3DS extract guide link");
assertIncludes(homeHtml, 'href="/docs/convert-to-z3ds"', "home Z3DS compress guide link");
assertIncludes(homeHtml, 'href="/docs/search-rom-checksums"', "home checksum search guide link");
assertIncludes(homeHtml, 'href="/docs/checksum-roms-browser"', "home checksum guide link");
for (const slug of [
  "docs/apply-ppf-patch",
  "docs/patch-gba-roms",
  "docs/patch-snes-roms",
  "docs/patch-nes-roms",
  "docs/patch-ds-roms",
  "docs/patch-ps1-games",
  "docs/convert-wbfs-to-iso",
  "docs/convert-cso-to-iso",
  "docs/convert-ecm-to-bin",
  "docs/extract-pbp",
  "docs/merge-bin-cue",
  "docs/retroachievements-hash",
  "docs/gamecube-save-editor",
  "docs/ds-save-editor",
  "docs/n64-save-editor",
  "docs/ps2-save-editor",
  "docs/snes-save-editor",
  "docs/emulator-support",
  "docs/play-ps2-games",
  "docs/play-gamecube-wii-games",
  "docs/play-3ds-roms",
]) {
  assertIncludes(homeHtml, `href="/${slug}"`, `home ${slug} guide link`);
}
const hasClass = (node, className) => {
  const attr = node.attrs?.find((item) => item.name === "class")?.value ?? "";
  return attr.split(/\s+/).includes(className);
};

const assertContainerHasNoHeadings = (html, className, label) => {
  const matches = [...documentNodes(parseDocument(html))].filter((node) => hasClass(node, className));
  if (matches.length === 0) throw new Error(`${label} is missing .${className}`);
  for (const container of matches) {
    for (const node of documentNodes(container)) {
      if (/^h[1-6]$/.test(node.tagName ?? "")) {
        throw new Error(`${label} .${className} must not contain heading tag <${node.tagName}>`);
      }
    }
  }
};

for (const [label, html] of [
  ["home", homeHtml],
  ["apply", applyHtml],
  ["docs", read("docs.html")],
]) {
  assertIncludes(html, 'href="/rom-save-editor"', `${label} save editor link`);
  assertContainerHasNoHeadings(html, "side-nav", label);
}
// Home is the only current Project destination on the landing page.
const currentHomeRows = [...homeHtml.matchAll(/aria-current="page"[^>]*class="nav-row"[^>]*id="([^"]+)"/g)].map(
  (match) => match[1],
);
if (currentHomeRows.length !== 1 || currentHomeRows[0] !== "tab-home") {
  throw new Error(`the home page must mark only Home as current; found ${currentHomeRows.join(", ")}`);
}
assertIncludes(applyHtml, `href="https://rom-weaver.com/${WORKFLOW_SEO_ROUTES.patcher.slug}"`, "apply canonical");
assertIncludes(applyHtml, WORKFLOW_SEO_ROUTES.patcher.description, "apply description");
assertIncludes(applyHtml, 'href="/docs/apply-bps-patch"', "apply BPS guide link");
assertIncludes(applyHtml, 'href="/docs/patch-3ds-roms"', "apply 3DS guide link");
assertIncludes(applyHtml, 'href="/docs/fix-checksum-errors"', "apply fix checksum guide link");
assertIncludes(weaveHtml, `href="https://rom-weaver.com/${WORKFLOW_SEO_ROUTES.weave.slug}"`, "weave canonical");
assertIncludes(weaveHtml, WORKFLOW_SEO_ROUTES.weave.description, "weave description");
assertIncludes(read("weave/index.html"), WORKFLOW_SEO_ROUTES.weave.description, "static-host weave description");
assertIncludes(createHtml, `href="https://rom-weaver.com/${WORKFLOW_SEO_ROUTES.creator.slug}"`, "create canonical");
assertIncludes(createHtml, WORKFLOW_SEO_ROUTES.creator.description, "create description");
assertIncludes(
  checksumHtml,
  `href="https://rom-weaver.com/${WORKFLOW_SEO_ROUTES.checksum.slug}"`,
  "checksum canonical",
);
assertIncludes(checksumHtml, WORKFLOW_SEO_ROUTES.checksum.description, "checksum description");
assertIncludes(checksumHtml, 'href="/docs/checksum-roms-browser"', "checksum guide link");
assertIncludes(checksumHtml, 'href="/docs/fix-checksum-errors"', "checksum fix guide link");
assertIncludes(
  read("checksum/index.html"),
  WORKFLOW_SEO_ROUTES.checksum.description,
  "static-host checksum description",
);
assertIncludes(
  compressHtml,
  `href="https://rom-weaver.com/${WORKFLOW_SEO_ROUTES.compress.slug}"`,
  "compress canonical",
);
assertIncludes(compressHtml, WORKFLOW_SEO_ROUTES.compress.description, "compress description");
assertIncludes(compressHtml, 'href="/docs/convert-to-chd"', "compress CHD guide link");
assertIncludes(compressHtml, 'href="/docs/convert-to-rvz"', "compress RVZ guide link");
assertIncludes(compressHtml, 'href="/docs/convert-to-z3ds"', "compress Z3DS guide link");
assertIncludes(
  read("compress/index.html"),
  WORKFLOW_SEO_ROUTES.compress.description,
  "static-host compress description",
);
assertIncludes(read("create/index.html"), WORKFLOW_SEO_ROUTES.creator.description, "static-host create description");
assertIncludes(extractHtml, `href="https://rom-weaver.com/${WORKFLOW_SEO_ROUTES.extract.slug}"`, "extract canonical");
assertIncludes(extractHtml, WORKFLOW_SEO_ROUTES.extract.description, "extract description");
assertIncludes(extractHtml, 'href="/docs/extract-chd"', "extract CHD to ISO guide link");
assertIncludes(extractHtml, 'href="/docs/convert-rvz-to-iso"', "extract RVZ to ISO guide link");
assertIncludes(extractHtml, 'href="/docs/extract-z3ds"', "extract Z3DS guide link");
assertIncludes(read("extract/index.html"), WORKFLOW_SEO_ROUTES.extract.description, "static-host extract description");
assertIncludes(
  identifyHtml,
  `href="https://rom-weaver.com/${WORKFLOW_SEO_ROUTES.identify.slug}"`,
  "identify canonical",
);
assertIncludes(identifyHtml, WORKFLOW_SEO_ROUTES.identify.description, "identify description");
assertIncludes(identifyHtml, 'href="/docs/search-rom-checksums"', "identify checksum search guide link");
assertIncludes(
  read("identify/index.html"),
  WORKFLOW_SEO_ROUTES.identify.description,
  "static-host identify description",
);
assertIncludes(testHtml, `href="https://rom-weaver.com/${WORKFLOW_SEO_ROUTES.test.slug}"`, "test canonical");
assertIncludes(testHtml, WORKFLOW_SEO_ROUTES.test.description, "test description");
assertIncludes(testHtml, 'href="/docs/emulator-support"', "test emulator support guide link");
assertIncludes(testHtml, 'href="/docs/play-ps2-games"', "test PS2 guide link");
assertIncludes(testHtml, 'href="/docs/play-gamecube-wii-games"', "test GameCube and Wii guide link");
assertIncludes(testHtml, 'href="/docs/play-3ds-roms"', "test 3DS guide link");
assertIncludes(read("test/index.html"), WORKFLOW_SEO_ROUTES.test.description, "static-host test description");
assertIncludes(
  applyHtml,
  'aria-current="page" aria-label="Apply Patches" class="nav-row" href="/apply-rom-patches" id="tab-patcher"',
  "apply prerendered workflow",
);
assertIncludes(
  weaveHtml,
  'aria-current="page" aria-label="Weave Patches" class="nav-row" href="/weave-rom-patches" id="tab-weave"',
  "bundle prerendered workflow",
);
assertIncludes(
  createHtml,
  'aria-current="page" aria-label="Create Patch" class="nav-row" href="/create-rom-patch" id="tab-creator"',
  "create prerendered workflow",
);
assertIncludes(identifyHtml, 'id="panel-identify"', "identify prerendered workflow");
assertHasClass(homeHtml, "build-tag", "preloaded build tag");
assertHasClass(applyHtml, "panel-threads-count", "preloaded Apply thread count");
assertHasClass(createHtml, "panel-threads-count", "preloaded Create thread count");
assertHasClass(homeHtml, "sub-status", "preloaded runtime status control");
assertIncludes(homeHtml, 'data-service-worker-enabled="true"', "service-worker build marker");
const runtimeResolver =
  '<span class="shell-identity" hidden=""></span><script>try{window.ROM_WEAVER_RESOLVE_SHELL_IDENTITY()}';
const threadResolver =
  '<span class="shell-threads-identity" hidden=""></span><script>try{window.ROM_WEAVER_RESOLVE_SHELL_IDENTITY()}';
for (const route of [
  "index.html",
  "apply.html",
  "bundle.html",
  "create.html",
  "identify.html",
  "404.html",
  "apply/index.html",
  "bundle/index.html",
  "create/index.html",
  "identify/index.html",
  "test/index.html",
  "trim/index.html",
  "tools/index.html",
]) {
  const html = read(route);
  assertIncludes(html, runtimeResolver, `${route} parser-time runtime status resolver placement`);
  assertIncludes(html, threadResolver, `${route} parser-time thread resolver placement`);
  assertCount(html, "ROM_WEAVER_RESOLVE_SHELL_IDENTITY()", 2, `${route} parser-time shell resolver`);
}
assertIncludes(
  read("create/index.html"),
  'aria-current="page" aria-label="Create Patch" class="nav-row" href="/create-rom-patch" id="tab-creator"',
  "static-host create prerendered workflow",
);
assertIncludes(
  homeHtml,
  `name="robots" content="${production ? "index, follow" : "noindex, nofollow"}"`,
  "home robots metadata",
);
// Tool pages expose one crawlable Docs destination without carrying the full
// guide tree in their app shell.
assertIncludes(applyHtml, 'class="nav-row" href="/docs" id="tab-docs"', "apply Docs link");
assertIncludes(createHtml, 'class="nav-row" href="/docs" id="tab-docs"', "create Docs link");
assertCount(applyHtml, 'class="guide-nav"', 0, "apply has no Docs navigation tree");
assertCount(createHtml, 'class="guide-nav"', 0, "create has no Docs navigation tree");

for (const name of DOCS_SCREENSHOT_NAMES) {
  const screenshotPath = path.join(distDir, "docs", "screenshots", name);
  if (!fs.statSync(screenshotPath).isFile()) throw new Error(`docs screenshot is missing: ${name}`);
}
const htmlPageNames = fs
  .readdirSync(distDir, { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith(".html"));
const shownScreenshots = new Set(
  htmlPageNames.flatMap((name) => [...read(name).matchAll(/docs\/screenshots\/([\w.-]+)/g)].map(([, file]) => file)),
);
const unshownScreenshots = fs
  .readdirSync(path.join(distDir, "docs", "screenshots"))
  .filter((file) => !shownScreenshots.has(file));
if (unshownScreenshots.length)
  throw new Error(`screenshots no published page shows must not ship: ${unshownScreenshots.join(", ")}`);
for (const { docsRoute, name } of DOCS_SCREENSHOT_CASES) {
  if (!docsRoute) continue;
  const docsHtml = read(`${docsRoute}.html`);
  // Relative, so the page's <base> keeps a sub-path deployment off the origin root.
  if (/(?:^|["\s,])\/docs\/screenshots\//.test(docsHtml))
    throw new Error(`${docsRoute} must reference its screenshots relative to the app root`);
  for (const { name: viewport } of DOCS_SCREENSHOT_VIEWPORTS) {
    for (const theme of DOCS_SCREENSHOT_THEMES) {
      for (const { extension } of DOCS_SCREENSHOT_FORMATS) {
        assertIncludes(
          docsHtml,
          `docs/screenshots/${name}-${viewport}-${theme}.${extension}`,
          `${docsRoute} ${name} ${viewport} ${theme} ${extension} screenshot`,
        );
      }
    }
  }
}

assertIncludes(homeHtml, '"@type":"SoftwareApplication"', "home SoftwareApplication JSON-LD");
assertIncludes(homeHtml, '"@type":"WebSite"', "home WebSite JSON-LD");
assertIncludes(homeHtml, `"name":"${SITE_NAME}"`, "canonical site name");
assertIncludes(homeHtml, `"alternateName":${JSON.stringify(SITE_ALTERNATE_NAMES)}`, "site alternate names");
assertIncludes(homeHtml, `"@id":${JSON.stringify(ORGANIZATION_ID)}`, "shared Organization JSON-LD");
assertIncludes(homeHtml, '"logo":"https://rom-weaver.com/icon-512.png"', "Organization logo");
assertIncludes(
  homeHtml,
  `"sameAs":["https://github.com/rom-weaver/rom-weaver","https://www.npmjs.com/package/rom-weaver"]`,
  "Organization sameAs",
);
assertIncludes(homeHtml, '"isAccessibleForFree":true', "home SoftwareApplication free access");
assertIncludes(homeHtml, '"image":"https://rom-weaver.com/social-preview.png"', "home SoftwareApplication image");
assertIncludes(homeHtml, '"browserRequirements":"Requires JavaScript and WebAssembly."', "browser requirements");
assertIncludes(homeHtml, `"publisher":{"@id":${JSON.stringify(ORGANIZATION_ID)}}`, "WebSite publisher");
assertIncludes(applyHtml, '"@type":"SoftwareApplication"', "apply SoftwareApplication JSON-LD");
assertIncludes(
  applyHtml,
  `"name":${JSON.stringify(WORKFLOW_SEO_ROUTES.patcher.title.replace(` | ${SITE_NAME}`, ""))}`,
  "apply SoftwareApplication name",
);
assertIncludes(applyHtml, '"@type":"BreadcrumbList"', "apply BreadcrumbList JSON-LD");
assertIncludes(applyHtml, `"author":{"@id":${JSON.stringify(ORGANIZATION_ID)}}`, "apply SoftwareApplication author");
assertIncludes(
  applyHtml,
  `"publisher":{"@id":${JSON.stringify(ORGANIZATION_ID)}}`,
  "apply SoftwareApplication publisher",
);
assertIncludes(applyHtml, '"image":"https://rom-weaver.com/social/apply-rom-patches.png"', "apply image");
if (applyHtml.includes('"@type":"WebSite"')) throw new Error("WebSite JSON-LD belongs on the home route only");
assertIncludes(createHtml, '"@type":"SoftwareApplication"', "create SoftwareApplication JSON-LD");
assertIncludes(
  createHtml,
  `"name":${JSON.stringify(WORKFLOW_SEO_ROUTES.creator.title.replace(` | ${SITE_NAME}`, ""))}`,
  "create SoftwareApplication name",
);
assertIncludes(createHtml, '"url":"https://rom-weaver.com/create-rom-patch"', "create JSON-LD canonical url");
if (createHtml.includes('"@type":"WebSite"')) throw new Error("WebSite JSON-LD belongs on the home route only");
// A breadcrumb names the tool only on workflow and entry pages; the apex landing page has none.
if (homeHtml.includes('"@type":"BreadcrumbList"')) throw new Error("Home must not carry a BreadcrumbList");
for (const route of [...Object.values(WORKFLOW_SEO_ROUTES), ...Object.values(WORKFLOW_ENTRY_ROUTES)]) {
  if (!route.slug) continue;
  const html = read(`${route.slug}/index.html`);
  assertIncludes(html, '"@type":"BreadcrumbList"', `${route.slug} BreadcrumbList JSON-LD`);
  assertIncludes(
    html,
    `"item":"https://rom-weaver.com/${route.slug}","name":${JSON.stringify(route.title.replace(` | ${SITE_NAME}`, ""))}`,
    `${route.slug} breadcrumb item`,
  );
}

const sitemapSource = production ? read("sitemap.xml") : "";
for (const route of DOC_ROUTES) {
  const docsHtml = read(`${route.slug}.html`);
  const directoryHtml = read(`${route.slug}/index.html`);
  const canonical = `href="https://rom-weaver.com/${route.slug}"`;
  const robotsDirective = `name="robots" content="${
    production ? (route.noindex ? "noindex, follow" : "index, follow") : "noindex, nofollow"
  }"`;
  assertIncludes(docsHtml, canonical, `${route.slug} canonical`);
  assertIncludes(directoryHtml, canonical, `${route.slug} directory canonical`);
  assertIncludes(docsHtml, route.description, `${route.slug} description`);
  assertIncludes(docsHtml, robotsDirective, `${route.slug} robots metadata`);
  assertIncludes(docsHtml, '<h1 id="', `${route.slug} heading`);
  assertIncludes(docsHtml, `>${route.title}</h1>`, `${route.slug} heading title`);
  if ((docsHtml.match(/<h1\b/g) || []).length !== 1) throw new Error(`${route.slug} must contain exactly one h1`);
  assertIncludes(docsHtml, `data-markdown-source="${route.source}"`, `${route.slug} Markdown source`);
  assertIncludes(docsHtml, 'class="guide-nav"', `${route.slug} Docs navigation tree`);
  assertIncludes(docsHtml, 'href="/docs" id="tab-docs"', `${route.slug} Docs overview link`);
  assertCount(
    docsHtml,
    'aria-current="page" href="/docs" id="tab-docs"',
    route.slug === "docs" ? 1 : 0,
    `${route.slug} Overview is current only on the Docs index`,
  );
  const currentGuideLinks = [...docsHtml.matchAll(/<a\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/g)].filter(([tag]) => {
    const attributes = new Map(
      [...tag.matchAll(/\s([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)].map(
        ([, name, doubleQuoted, singleQuoted, unquoted]) => [name, doubleQuoted ?? singleQuoted ?? unquoted ?? ""],
      ),
    );
    return attributes.get("aria-current") === "page" && attributes.get("href") === `/${route.slug}`;
  });
  // A translation is not on the navigation tree: its English guide is, and it links across by language.
  const expectedGuideLinks = route.locale ? 0 : 1;
  if (currentGuideLinks.length !== expectedGuideLinks)
    throw new Error(
      `${route.slug} has ${currentGuideLinks.length} current guide links; expected ${expectedGuideLinks}`,
    );
  if (route.locale) {
    assertIncludes(
      docsHtml,
      `hreflang="${route.locale}" href="https://rom-weaver.com/${route.slug}"`,
      `${route.slug} hreflang`,
    );
    assertIncludes(
      docsHtml,
      `hreflang="x-default" href="https://rom-weaver.com/${route.englishSlug}"`,
      `${route.slug} x-default`,
    );
    assertIncludes(docsHtml, `lang="${route.locale}" data-shell-language="en"`, `${route.slug} page language`);
    assertIncludes(docsHtml, `"inLanguage":"${route.locale}"`, `${route.slug} structured data language`);
  }
  assertIncludes(
    docsHtml,
    '<button aria-expanded="false" aria-label="Theme: Match system" class="tool theme-tool"',
    `${route.slug} React theme control`,
  );
  // The base MUST reach the app root relative to where each copy is served, never the origin root:
  // a sub-path deployment would otherwise request /assets/ from outside its prefix.
  const slugDepth = route.slug.split("/").length;
  // `./` at the app root keeps document.baseURI there after soft navigation into a guide.
  const extensionlessBase = slugDepth === 1 ? "./" : "../".repeat(slugDepth - 1);
  assertIncludes(docsHtml, `<base href="${extensionlessBase}" />`, `${route.slug} asset base`);
  assertIncludes(directoryHtml, `<base href="${"../".repeat(slugDepth)}" />`, `${route.slug} directory asset base`);
  assertIncludes(docsHtml, 'rel="stylesheet" crossorigin href="./assets/', `${route.slug} app stylesheet`);
  assertIncludes(docsHtml, '<article class="docs-article"', `${route.slug} translated article`);
  assertIncludes(docsHtml, 'translate="yes"', `${route.slug} browser translation`);
  assertIncludes(docsHtml, "<html ", `${route.slug} html`);
  assertIncludes(docsHtml, 'translate="no"', `${route.slug} shell translation guard`);
  const pageType = docsPageType(route.slug);
  assertIncludes(docsHtml, `"@type":"${pageType}"`, `${route.slug} structured data`);
  assertIncludes(docsHtml, `"@id":${JSON.stringify(ORGANIZATION_ID)}`, `${route.slug} Organization reference`);
  assertIncludes(
    docsHtml,
    `"image":${JSON.stringify(
      route.slug === "docs/notices"
        ? "https://rom-weaver.com/social-preview.png"
        : `https://rom-weaver.com/social/${route.slug.replaceAll("/", "-")}.png`,
    )}`,
    `${route.slug} structured data image`,
  );
  assertIncludes(
    docsHtml,
    `"mainEntityOfPage":{"@type":"WebPage","@id":"https://rom-weaver.com/${route.slug}"}`,
    `${route.slug} mainEntityOfPage`,
  );
  assertIncludes(docsHtml, `property="og:locale" content="${docsOgLocale(route.locale)}"`, `${route.slug} og:locale`);
  const dateModified = docsHtml.match(/"dateModified":"([^"]+)"/)?.[1];
  if (dateModified) {
    assertIncludes(
      docsHtml,
      `property="article:modified_time" content="${dateModified}"`,
      `${route.slug} article:modified_time`,
    );
  }
  assertIncludes(docsHtml, '"@type":"BreadcrumbList"', `${route.slug} breadcrumb structured data`);
  if (route.locale) {
    assertIncludes(
      docsHtml,
      `"item":"https://rom-weaver.com/docs","name":"${docsBreadcrumbLabel(route.locale)}"`,
      `${route.slug} localized breadcrumb`,
    );
  }
  assertContainerHasNoHeadings(docsHtml, "side-nav", route.slug);
  assertContainerHasNoHeadings(docsHtml, "guide-nav", route.slug);
  assertContainerHasNoHeadings(docsHtml, "docs-rail-head", route.slug);
  // The page MUST report the same modification date as its sitemap entry, including none.
  if (production && !route.noindex) {
    const lastmod = sitemapSource.match(
      new RegExp(`<loc>https://rom-weaver.com/${route.slug}</loc>(?:<lastmod>([^<]+)</lastmod>)?`),
    )?.[1];
    if (dateModified !== lastmod)
      throw new Error(`${route.slug} dateModified ${dateModified} must equal its sitemap lastmod ${lastmod}`);
  }
  if (production && route.noindex && sitemapSource.includes(`<loc>https://rom-weaver.com/${route.slug}</loc>`))
    throw new Error(`${route.slug} is noindex and must be omitted from sitemap.xml`);
  // The guided-sample offer is the hub's, not every page's: the guides all
  // closing on the same three buttons made it furniture. Each guide still reaches
  // the samples through the prose links its own author wrote.
  if (route.slug === "docs") {
    assertIncludes(docsHtml, 'href="/apply-rom-patches?guide=apply"', `${route.slug} guided Apply Patches link`);
    assertIncludes(docsHtml, 'href="/create-rom-patch?guide=create"', `${route.slug} guided Create link`);
    assertIncludes(docsHtml, 'href="/weave-rom-patches?guide=weave"', `${route.slug} guided Weave Patches link`);
    assertIncludes(docsHtml, 'href="/docs/faq"', `${route.slug} FAQ link`);
    assertIncludes(docsHtml, 'href="/docs/get-started"', `${route.slug} tutorial link`);
    assertIncludes(docsHtml, 'href="/docs/cli"', `${route.slug} CLI usage link`);
    assertIncludes(docsHtml, 'href="/docs/self-hosting"', `${route.slug} self-hosting link`);
  }
  // Pages with section headings MUST expose section links and an outline.
  if (route.sections.length > 0) {
    assertIncludes(docsHtml, `href="/${route.slug}#`, `${route.slug} in-page links`);
    assertIncludes(docsHtml, 'aria-label="On this page"', `${route.slug} section rail`);
  }
  for (const section of route.sections) {
    assertIncludes(docsHtml, `href="/${route.slug}#${section.id}"`, `${route.slug} rail link for ${section.id}`);
    assertIncludes(docsHtml, `<h2 id="${section.id}"`, `${route.slug} heading for rail entry ${section.id}`);
  }
  // Documentation links are authored repository-relative; every one of them must have
  // been rewritten to a route or an absolute repository URL.
  const unrewritten = route.html.match(/href="(?!https?:)[^"]*\.md(?:#[^"]*)?"/g);
  if (unrewritten) throw new Error(`${route.slug} has unrewritten Markdown links: ${unrewritten.join(", ")}`);
  // Documentation links to the app must be root-relative, so beta, nightly, and PR
  // previews keep the reader on the deployment they are already reading. Only
  // the page metadata below may name the production origin.
  const crossChannel = route.html.match(/href="https:\/\/rom-weaver\.com[^"]*"/g);
  if (crossChannel) throw new Error(`${route.slug} links to production: ${crossChannel.join(", ")}`);
  const guide = ["docs/tutorials/", "docs/how-to/", "docs/explanation/"].some((folder) =>
    route.source.startsWith(folder),
  );
  // These minimums catch accidentally empty pages; they are not writing targets.
  let minimumWords = guide ? 300 : 150;
  if (route.slug === "docs") minimumWords = 250;
  const wordCount = countVisibleWords(docsHtml);
  if (wordCount < minimumWords) {
    throw new Error(`${route.slug} has ${wordCount} visible words; expected at least ${minimumWords}`);
  }
}

for (const [slug, href] of [
  ["docs/es/apply-rom-patches", "/es/apply-rom-patches"],
  ["docs/de/convert-to-chd", "/de/compress-files?output=chd"],
  ["docs/pt-br/extract-z3ds", "/pt-br/extract-files"],
  ["docs/id/extract-z3ds", "/id/extract-files"],
  ["docs/fr/extract-z3ds", "/fr/extract-files"],
]) {
  assertIncludes(
    read(`${slug}.html`),
    `class="related-row related-row-tool" href="${href}"`,
    `${slug} localized RelatedStrip tool link`,
  );
  assertIncludes(
    read(`${slug}.html`),
    `class="btn ghost docs-tool" href="${href}"`,
    `${slug} localized guide tool link`,
  );
}
assertIncludes(
  read("docs/es/apply-rom-patches.html"),
  'class="btn ghost docs-tool docs-tool-sample" href="/es/apply-rom-patches?guide=apply-sample"',
  "docs/es/apply-rom-patches localized sample link",
);

// The guides are rendered to HTML at build time, so `marked` must stay a build
// tool. A parser reaching the bundle would ship MIT-licensed code that the
// attribution inventories - generated from the shipped dependency graph - do
// not cover, on top of the wasted bytes.
const bundledScripts = fs
  .readdirSync(path.join(distDir, "assets"))
  .filter((name) => name.endsWith(".js"))
  .map((name) => path.join("assets", name));
for (const script of bundledScripts) {
  if (read(script).includes("markedjs/marked"))
    throw new Error(`${script} bundles the Markdown parser; guides must be rendered at build time`);
}

// Every indexable page MUST name a preview image that ships. Pages MUST NOT share one, except the home card.
const socialImages = new Set();
for (const { slug } of [
  ...Object.values(WORKFLOW_SEO_ROUTES),
  ...Object.values(WORKFLOW_ENTRY_ROUTES),
  ...localizedRoutes.map((route) => ({ slug: route.slug })),
  WHATS_NEW_ROUTE,
  ...DOC_SOURCES,
]) {
  const html = read(slug ? `${slug}/index.html` : "index.html");
  const image = /property="og:image" content="https:\/\/rom-weaver\.com\/([^"]+)"/.exec(html)?.[1];
  if (!(image && fs.existsSync(path.join(distDir, image))))
    throw new Error(`${slug || "home"} og:image is missing: ${image}`);
  assertIncludes(
    html,
    `name="twitter:image" content="https://rom-weaver.com/${image}"`,
    `${slug || "home"} twitter:image`,
  );
  if (image !== "social-preview.png" && socialImages.has(image))
    throw new Error(`${slug} shares ${image} with another page`);
  socialImages.add(image);
}

for (const [slug, title] of [["whats-new", "What's new | ROM Weaver"]]) {
  const html = read(`${slug}/index.html`);
  assertIncludes(html, `<title>${title}`, `${slug} title`);
  assertIncludes(html, `property="og:title" content="${title}`, `${slug} og:title`);
  assertIncludes(html, `name="twitter:title" content="${title}`, `${slug} twitter:title`);
}
const whatsNewHtml = read("whats-new.html");
const whatsNewDirectoryHtml = read("whats-new/index.html");
const embeddedChangelogPattern = new RegExp(
  `<script id="${CHANGELOG_DATA_SCRIPT_ID}" type="application/json">([\\s\\S]*?)</script>`,
);
const builtChangelog = JSON.parse(read("changelog.json"));
for (const [file, html] of [
  ["whats-new.html", whatsNewHtml],
  ["whats-new/index.html", whatsNewDirectoryHtml],
]) {
  const embedded = embeddedChangelogPattern.exec(html)?.[1];
  if (!embedded) throw new Error(`${file} is missing the embedded changelog data`);
  if (JSON.stringify(JSON.parse(embedded)) !== JSON.stringify(builtChangelog)) {
    throw new Error(`${file} embedded changelog data does not match changelog.json`);
  }
  assertIncludes(html, 'class="changelog-list"', `${file} prerendered release notes`);
  assertIncludes(html, 'property="og:locale" content="en_US"', `${file} og:locale`);
  assertIncludes(html, '"@type":"CollectionPage"', `${file} CollectionPage JSON-LD`);
  assertIncludes(html, '"@type":"BreadcrumbList"', `${file} BreadcrumbList JSON-LD`);
  assertIncludes(html, `"@id":${JSON.stringify(ORGANIZATION_ID)}`, `${file} Organization reference`);
  assertIncludes(html, '"item":"https://rom-weaver.com/whats-new","name":"What\'s new"', `${file} breadcrumb item`);
}
assertIncludes(
  whatsNewDirectoryHtml,
  `name="robots" content="${production ? "index, follow" : "noindex, nofollow"}"`,
  "whats-new robots",
);
for (const route of Object.values(ALPHA_WORKFLOW_ROUTES)) {
  const html = read(`${route.slug}/index.html`);
  assertIncludes(html, 'name="robots" content="noindex, nofollow"', `${route.slug} noindex`);
  assertIncludes(html, `rel="canonical" href="https://rom-weaver.com/${route.slug}"`, `${route.slug} self canonical`);
}
for (const [route, panel] of Object.entries({
  "apply-rom-patches": "panel-patcher",
  "file-checksum": "panel-checksum",
  "create-rom-patch": "panel-creator",
  "convert-files": "panel-convert",
  "convert-save": "panel-convert",
  "extract-files": "panel-extract",
  "identify-rom": "panel-identify",
  "create-m3u-playlist": "panel-playlist",
  "ppf-undo": "panel-ppf-undo",
  "rom-save-editor": "panel-save-editor",
  "rom-emulator": "panel-test",
  "trim-rom": "panel-trim",
  "whats-new": "panel-whats-new",
  tools: "panel-ppf-undo",
})) {
  for (const file of [`${route}.html`, `${route}/index.html`]) {
    const html = read(file);
    assertIncludes(html, `id="${panel}"`, `${file} prerendered route panel`);
    if (panel !== "panel-patcher") assertExcludes(html, 'id="panel-patcher"', `${file} patcher fallback panel`);
  }
}
for (const [legacy, canonical] of Object.entries({
  "apply-patches": "apply-rom-patches",
  "weave-patches": "weave-rom-patches",
  "save-editor": "rom-save-editor",
  checksum: "file-checksum",
  compress: "compress-files",
  convert: "convert-files",
  "convert-rom": "convert-files",
  extract: "extract-files",
  "test-rom": "rom-emulator",
  play: "rom-emulator",
  "play-rom": "rom-emulator",
  emulate: "rom-emulator",
  emulator: "rom-emulator",
  apply: "apply-rom-patches",
  "apply-patch": "apply-rom-patches",
  bundle: "weave-rom-patches",
  "bundle-patches": "weave-rom-patches",
  create: "create-rom-patch",
  "create-patch": "create-rom-patch",
  identify: "identify-rom",
  test: "rom-emulator",
  trim: "trim-rom",
  tools: "ppf-undo",
  weave: "weave-rom-patches",
})) {
  for (const file of [`${legacy}.html`, `${legacy}/index.html`]) {
    assertIncludes(read(file), 'name="robots" content="noindex,follow"', `${file} noindex`);
    assertIncludes(read(file), `rel="canonical" href="https://rom-weaver.com/${canonical}"`, `${file} canonical`);
  }
  // Pages (_redirects) and the Docker image (nginx/redirects.conf) must send every legacy spelling to the
  // same workflow.
  for (const source of [`/${legacy}`, `/${legacy}/`, `/${legacy}.html`, `/${legacy}/index.html`]) {
    assertIncludes(redirects, `${source} /${canonical} 301`, `${source} Pages redirect`);
    assertIncludes(nginxRedirects, `  ${source} /${canonical};`, `${source} Docker redirect`);
  }
}
// The short /weave/ alias hydrates the canonical weave workflow.
// index.html is the landing page, so a host that applies neither the redirect
// nor this document would serve landing markup to a patcher route.
for (const weave of ["weave/index.html", "weave.html"]) {
  assertIncludes(
    read(weave),
    'aria-current="page" aria-label="Weave Patches" class="nav-row" href="/weave-rom-patches" id="tab-weave"',
    `${weave} weave shell`,
  );
  assertIncludes(read(weave), 'rel="canonical" href="https://rom-weaver.com/weave-rom-patches"', `${weave} canonical`);
}
// Trim left beta: its page is indexed, self-canonical, titled by its SEO route, and listed in the sitemap.
{
  const trimHtml = read("trim-rom/index.html");
  assertIncludes(trimHtml, `<title>${escapeHtml(WORKFLOW_SEO_ROUTES.trim.title)}`, "trim title");
  assertIncludes(trimHtml, WORKFLOW_SEO_ROUTES.trim.description, "trim description");
  assertIncludes(trimHtml, 'rel="canonical" href="https://rom-weaver.com/trim-rom"', "trim canonical");
  assertIncludes(
    trimHtml,
    `name="robots" content="${production ? "index, follow" : "noindex, nofollow"}"`,
    "trim robots directive",
  );
}
// Checks the Save Editor page the same way.
{
  const saveEditorHtml = read("rom-save-editor/index.html");
  const route = WORKFLOW_SEO_ROUTES["save-editor"];
  assertIncludes(saveEditorHtml, `<title>${escapeHtml(route.title)}`, "save editor title");
  assertIncludes(saveEditorHtml, route.description, "save editor description");
  assertIncludes(
    saveEditorHtml,
    'rel="canonical" href="https://rom-weaver.com/rom-save-editor"',
    "save editor canonical",
  );
  assertIncludes(
    saveEditorHtml,
    `name="robots" content="${production ? "index, follow" : "noindex, nofollow"}"`,
    "save editor robots directive",
  );
}
// The retired /tools/ slug follows the legacy-alias fallback when the host did not redirect it.
assertIncludes(read("tools/index.html"), 'name="robots" content="noindex,follow"', "tools alias noindex");
assertIncludes(
  read("tools/index.html"),
  'rel="canonical" href="https://rom-weaver.com/ppf-undo"',
  "tools alias canonical",
);

// The bundle reads its channel from <html> and its build info from build-info.js. A page
// stamped for another channel shows that one's badge.
const expectedChannelAttributes = channelAttributes(channel, channelLabel);
// The stamping job's git sets the build info, so this reads it from the built build-info.js.
// Another checkout, such as Lighthouse's shallow one, would compute different values.
const buildInfoSource = read(BUILD_INFO_SCRIPT_NAME);
const buildInfoJson = buildInfoSource.startsWith(`${BUILD_INFO_GLOBAL} = `)
  ? buildInfoSource.slice(`${BUILD_INFO_GLOBAL} = `.length, buildInfoSource.indexOf(";\n"))
  : null;
const buildInfo = buildInfoJson ? JSON.parse(buildInfoJson) : null;
if (typeof buildInfo?.version !== "string" || !buildInfo.commitHash)
  throw new Error(`${BUILD_INFO_SCRIPT_NAME} has no stamped build info`);
if (buildInfoSource !== buildInfoScript({ buildInfo, channel, channelLabel }))
  throw new Error(`${BUILD_INFO_SCRIPT_NAME} does not match its build info`);
for (const name of htmlPageNames) {
  const html = read(name);
  assertIncludes(html, expectedChannelAttributes, `${name} channel`);
  assertIncludes(html, `<script defer src="./${BUILD_INFO_SCRIPT_NAME}"></script>`, `${name} build info script`);
  // Pages with build info change on every release, so each offline copy downloads them again.
  assertExcludes(html, "data-build-info", `${name} build info attribute`);
  // A second root means a label's `$` text was read as replacement syntax.
  const mountPoints = html.split('id="webapp-root"').length - 1;
  if (mountPoints !== 1) throw new Error(`${name} has ${mountPoints} #webapp-root elements, expected 1`);
}

if (production) {
  if (homeHtml.includes("<html data-accent=")) throw new Error("production must use the default madder accent");
  assertIncludes(robots, "Allow: /", "production robots.txt");
  assertIncludes(robots, "Sitemap: https://rom-weaver.com/sitemap.xml", "production robots.txt");
  assertIncludes(read("sitemap.xml"), "<loc>https://rom-weaver.com/</loc>", "home sitemap entry");
  assertIncludes(read("sitemap.xml"), "https://rom-weaver.com/create-rom-patch", "sitemap");
  assertIncludes(read("sitemap.xml"), "https://rom-weaver.com/extract-files", "extract sitemap entry");
  assertIncludes(read("sitemap.xml"), "<loc>https://rom-weaver.com/trim-rom</loc>", "trim sitemap entry");
  assertIncludes(read("sitemap.xml"), "https://rom-weaver.com/identify-rom", "sitemap");
  assertIncludes(
    read("sitemap.xml"),
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    "sitemap xhtml namespace",
  );
  const sitemapWorkflowPages = workflowRoutes.flatMap((route) => [
    { baseSlug: route.slug, slug: route.slug },
    ...WORKFLOW_LOCALES.map((locale) => ({
      baseSlug: route.slug,
      slug: localizedWorkflowSlug(route.slug, locale.code),
    })),
  ]);
  const sitemapXml = read("sitemap.xml");
  for (const { baseSlug, slug } of sitemapWorkflowPages) {
    const marker = `<url><loc>https://rom-weaver.com/${slug}</loc>`;
    const start = sitemapXml.indexOf(marker);
    const end = start >= 0 ? sitemapXml.indexOf("</url>", start) : -1;
    if (start < 0 || end < 0) throw new Error(`${slug || "home"} is missing from sitemap.xml`);
    const entry = sitemapXml.slice(start + marker.length, end);
    for (const alternate of workflowLanguageAlternates(baseSlug)) {
      assertIncludes(
        entry,
        `<xhtml:link rel="alternate" hreflang="${alternate.hreflang}" href="https://rom-weaver.com/${alternate.slug}" />`,
        `${slug || "home"} sitemap ${alternate.hreflang} alternate`,
      );
    }
  }
  for (const route of DOC_ROUTES) {
    if (route.noindex) {
      assertExcludes(
        read("sitemap.xml"),
        `<loc>https://rom-weaver.com/${route.slug}</loc>`,
        `${route.slug} noindex sitemap entry`,
      );
      continue;
    }
    assertIncludes(read("sitemap.xml"), `https://rom-weaver.com/${route.slug}`, `${route.slug} sitemap entry`);
    const entry = new RegExp(
      `<url><loc>https://rom-weaver\\.com/${route.slug}</loc>(?:<lastmod>[^<]+</lastmod>)?([\\s\\S]*?)</url>`,
    ).exec(read("sitemap.xml"))?.[1];
    const alternates = docLanguageAlternates(route.slug);
    if (alternates.length > 0) {
      for (const alternate of [...alternates, { hreflang: "x-default", slug: alternates[0].slug }]) {
        assertIncludes(
          entry ?? "",
          `<xhtml:link rel="alternate" hreflang="${alternate.hreflang}" href="https://rom-weaver.com/${alternate.slug}" />`,
          `${route.slug} sitemap ${alternate.hreflang} alternate`,
        );
      }
    } else if (entry?.includes("xhtml:link")) {
      throw new Error(`${route.slug} must not carry hreflang alternates`);
    }
  }
  // Only the Markdown and schema rules carry noindex; the `/*` block that covers pages must not.
  if (headers.split("\n\n")[0].includes("X-Robots-Tag")) throw new Error("production headers must not block indexing");
} else {
  const expectedAccent = {
    beta: "woad",
    dev: "madder",
    nightly: "verdigris",
    preview: "plum",
  }[channel];
  if (expectedAccent && expectedAccent !== "madder")
    assertIncludes(homeHtml, `<html data-accent="${expectedAccent}"`, `${channel} channel accent`);
  assertIncludes(robots, "Disallow: /", `${channel} robots.txt`);
  assertIncludes(headers, "X-Robots-Tag: noindex, nofollow", `${channel} headers`);
  if (fs.existsSync(path.join(distDir, "sitemap.xml"))) throw new Error(`${channel} must not publish a sitemap`);
}

// A route missing from the precache is only visible offline, on a first visit to that
// route - the one case no test navigates through. Assert it here instead, where the
// generated manifest is on disk.
const precacheManifest = read("rom-weaver-service-worker.js");
assertExcludes(precacheManifest, '"downloadManifest":true', "offline download manifest precache entry");
// Its cache names use the version, so the service worker needs the pages' build info.
assertIncludes(precacheManifest, JSON.stringify(buildInfo), "service worker build info");
assertExcludes(precacheManifest, "__ROM_WEAVER_BUILD_INFO__", "service worker build info placeholder");
// Each page's precache revision is its MD5. A restamp MUST inject the manifest again,
// or the precache serves the previous channel's page.
for (const [, revision, url] of precacheManifest.matchAll(
  /"revision":"([0-9a-f]+)","sizeBytes":\d+,"url":"([^"?]+\.html)"/g,
)) {
  const actual = createHash("md5")
    .update(fs.readFileSync(path.join(distDir, url)))
    .digest("hex");
  if (actual !== revision) throw new Error(`precache revision for ${url} does not match the file on disk`);
}
assertIncludes(precacheManifest, '"404.html"', "404 precache entry");
const pagePackPaths = new Set(
  Array.from(precacheManifest.matchAll(/"pack":"(assets\/offline-pages-[0-9a-f]{16}\.json)"/gu), ([, pack]) => pack),
);
if (!pagePackPaths.size) throw new Error("the precache manifest names no offline page pack");
for (const pagePackPath of pagePackPaths) {
  const pages = Object.entries(JSON.parse(read(pagePackPath)));
  for (const [url, html] of pages) {
    if (html !== read(url)) throw new Error(`offline page pack copy of ${url} does not match the file on disk`);
  }
  if (pages.length > 1 && pages.some(([url]) => url === "whats-new/index.html")) {
    throw new Error("What's new shares an offline page pack, so each changelog change downloads other pages again");
  }
}
// The index is precached because pack selection needs it before any pack. No
// pack itself belongs there: the default set is downloaded by the background
// warm-up and an identify run fetches on demand what it needs sooner, so
// precaching them would put ~12 MB in front of the app being usable.
if (!/"assets\/identify-index-[0-9a-f]{16}\.json"/u.test(precacheManifest)) {
  throw new Error("precache manifest is missing the hashed identify index entry");
}
for (const entry of [...identifyDataIndex.systems, ...identifyDataIndex.cheats]) {
  const asset = `assets/identify-${entry.file}`;
  assertExcludes(precacheManifest, `"url":"${asset}`, "identify data precache entry");
  if (!entry.brotliFile) throw new Error(`${entry.file} has no Brotli asset in the identify index`);
  if (!fs.existsSync(path.join(distDir, "assets", `identify-${entry.brotliFile}`))) {
    throw new Error(`${entry.brotliFile} was not staged`);
  }
  const digest = createHash("sha256")
    .update(fs.readFileSync(path.join(distDir, asset)))
    .digest("hex");
  if (digest !== entry.sha256) {
    throw new Error(`${asset} does not match the identify index SHA-256`);
  }
}
for (const slug of [
  ...DOC_ROUTES.map((route) => route.slug),
  "apply",
  "checksum",
  "create",
  "compress",
  "identify",
  "create-m3u-playlist",
  "ppf-undo",
  "save-editor",
  "tools",
  "trim-rom",
  "whats-new",
]) {
  assertIncludes(precacheManifest, `"${slug}/index.html"`, `${slug} precache entry`);
}
for (const route of localizedRoutes) {
  assertIncludes(precacheManifest, `"${route.slug}/index.html"`, `${route.slug} localized precache entry`);
}

// A crawler may ignore <base href>, so every built link must resolve against its own page URL.
const crawlerBrokenLinks = findCrawlerBrokenLinks(distDir);
if (crawlerBrokenLinks.length) {
  throw new Error(
    `built pages link to missing paths when <base> is ignored:\n${crawlerBrokenLinks
      .slice(0, 20)
      .map((link) => `- ${link.page}: href="${link.href}" -> ${link.pathname}`)
      .join("\n")}`,
  );
}

console.log(`SEO build verified for ${channel}`);
