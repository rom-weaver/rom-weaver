import fs from "node:fs";
import path from "node:path";
import {
  API_CATALOG_CONTENT_TYPE,
  API_CATALOG_PATH,
  OPENAPI_PATH,
  WEBAPP_URL_SESSION_DOC_PATH,
} from "../../src/webapp/api-catalog.mjs";
import { MARKDOWN_ROUTES } from "../../functions/markdown-routes.js";

// SharedArrayBuffer (the wasm thread pool) needs a cross-origin isolated page: COOP/COEP on the
// document and COEP on every dedicated-worker script, so these apply to every response. Also the
// source for the deployed _headers file - see writeCloudflareHeaders.
const crossOriginIsolationHeaders = {
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
};
export const securityHeaders = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  ...crossOriginIsolationHeaders,
  Expires: "0",
  Pragma: "no-cache",
};

// Emit isolation headers for Pages' static responses; Functions set their own.
// Hosts without header control use the service worker's isolation fallback.
export const writeCloudflareHeaders = (distDir, channel) => {
  const headers = {
    ...crossOriginIsolationHeaders,
    // Deploys replace the whole asset set, so HTML held past a redeploy
    // references hashed URLs that now 404 - force revalidation on every
    // document load. The service worker script needs the same treatment and
    // inherits it from here; only /assets/* detaches it below.
    "Cache-Control": "no-cache",
    "Content-Signal": `ai-train=${channel === "prod" ? "yes" : "no"}, search=${channel === "prod" ? "yes" : "no"}, ai-input=${channel === "prod" ? "yes" : "no"}`,
    ...(channel === "prod" ? {} : { "X-Robots-Tag": "noindex, nofollow" }),
  };
  const outputPath = path.join(distDir, "_headers");
  const headerLines = Object.entries(headers)
    .map(([name, value]) => `  ${name}: ${value}`)
    .join("\n");
  // Prod only: other channels get `noindex, nofollow` from `/*`. robots.txt
  // MUST NOT block these paths, or crawlers never see the noindex.
  const noindex = channel === "prod" ? "  X-Robots-Tag: noindex\n" : "";
  // Attribution files such as `LICENSE-APACHE`, `COPYING` and `NOTICE` have no extension.
  // Neither do EmulatorJS's `LICENSE` and `NOTICE`.
  // Cloudflare types extensionless files as binary downloads.
  // That skips compression for 2.1 MB of text and makes browsers download them.
  const licenseHeaders = `/third_party/licenses/*\n  Content-Type: text/plain; charset=utf-8\n${noindex}\n/NOTICE\n  Content-Type: text/plain; charset=utf-8\n${noindex}\n/WEBAPP_NOTICE\n  Content-Type: text/plain; charset=utf-8\n${noindex}\n/emulatorjs/LICENSE\n  Content-Type: text/plain; charset=utf-8\n${noindex}\n/emulatorjs/NOTICE\n  Content-Type: text/plain; charset=utf-8\n${noindex}`;
  const installerContentType = "/install.sh\n  Content-Type: text/plain; charset=utf-8\n";
  // The catalog file has no extension, so Cloudflare would serve it as a
  // binary download. The Link header satisfies the RFC 9727 HEAD response.
  const apiCatalogHeaders = `${API_CATALOG_PATH}\n  Content-Type: ${API_CATALOG_CONTENT_TYPE}\n  Link: <${API_CATALOG_PATH}>; rel="api-catalog"\n\n`;
  const discoveryLinks = [
    `<${API_CATALOG_PATH}>; rel="api-catalog"`,
    `<${OPENAPI_PATH}>; rel="service-desc"; type="application/json"`,
    `<${WEBAPP_URL_SESSION_DOC_PATH}>; rel="service-doc"; type="text/html"`,
    '</llms.txt>; rel="describedby"; type="text/plain"',
  ].join(", ");
  // sws.toml mirrors this homepage rule.
  const homeDiscoveryHeaders = `/\n  Link: ${discoveryLinks}, </index.md>; rel="alternate"; type="text/markdown"\n`;
  // Docs pages name their Markdown copy in the HTML only: Pages applies at most 100 rules.
  const alternateHeaders = MARKDOWN_ROUTES.filter(({ alternateLink }) => alternateLink)
    .map(
      ({ path: route, markdownPath }) => `${route}\n  Link: <${markdownPath}>; rel="alternate"; type="text/markdown"\n`,
    )
    .join("\n");
  // Exact rules, not `:page` placeholders: a placeholder also matches missing
  // Markdown URLs and would serve their HTML 404 page as text/markdown.
  const authMarkdownHeaders = `/auth.md\n  Content-Type: text/markdown; charset=utf-8\n${noindex}\n`;
  // Docs pages share one wildcard, so a new page adds no rule.
  // Missing docs Markdown URLs also return a text/markdown 404.
  const markdownPatterns = [
    ...MARKDOWN_ROUTES.map(({ markdownPath }) => markdownPath).filter(
      (markdownPath) => !markdownPath.startsWith("/docs/"),
    ),
    "/docs/*.md",
  ];
  // No canonical Link here: noindex plus a canonical pointing at the HTML page risks the
  // noindex being applied to, or cancelled for, the page that must stay indexed.
  const markdownHeaders = markdownPatterns
    .map((pattern) => `${pattern}\n  Content-Type: text/markdown; charset=utf-8\n${noindex}`)
    .join("\n");
  // The Markdown copies and JSON schemas stay fetchable for LLMs and tools but out of
  // search results, as does the PS2 player page the Test page frames. The Markdown rules
  // above carry their noindex, which keeps _headers within Pages' 100-rule cap; one
  // wildcard each covers the schemas and the player.
  const noindexHeaders =
    channel === "prod"
      ? "\n/*.schema.json\n  X-Robots-Tag: noindex\n\n/tabstationtoo/*\n  X-Robots-Tag: noindex\n"
      : "";
  // Cloudflare compresses by content type and skips application/octet-stream, the type it
  // gives these identify files; application/x-protobuf is the binary type on its list.
  // https://developers.cloudflare.com/speed/optimization/content/compression/
  const identifyBinaryHeaders = ["/assets/*.pack", "/assets/*.bin"]
    .map((pattern) => `${pattern}\n  Content-Type: application/x-protobuf\n`)
    .join("\n");
  fs.writeFileSync(
    outputPath,
    `/*\n${headerLines}\n  ! Link\n\n/assets/*\n  ! Cache-Control\n  Cache-Control: public, max-age=31536000, immutable\n\n${identifyBinaryHeaders}\n${licenseHeaders}\n${installerContentType}\n${homeDiscoveryHeaders}\n${alternateHeaders}\n${apiCatalogHeaders}${authMarkdownHeaders}${markdownHeaders}${noindexHeaders}`,
  );
};
