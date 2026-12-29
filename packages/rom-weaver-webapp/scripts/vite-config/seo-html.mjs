import fs from "node:fs";
import path from "node:path";
import { Lexer } from "marked";
import { createDocsMarkdown, readFileLastmods } from "../docs-discovery.mjs";
import { readNoticesLastmod } from "../notices-lastmod.mjs";
import { readLatestReleaseDate } from "../version.mjs";
import { docSourcePath, serializeInlineJson } from "../../src/webapp/docs-pages.mjs";
import { replaceBetween, replaceMetaContent } from "../../src/webapp/escape-html.mjs";
import { ROOT_BASE_TAG } from "../../src/webapp/pwa/document-base.mjs";
import { DOC_SOURCES, docLanguageAlternates } from "../../src/webapp/docs-routing.mjs";
import {
  createOrganizationNode,
  createSocialImageMetadata,
  DEFAULT_WORKFLOW_LOCALE,
  localizedWorkflowSlug,
  ORGANIZATION_ID,
  readWorkflowLocale,
  routeSocialImageUrl,
  SITE_ALTERNATE_NAMES,
  SITE_NAME,
  WHATS_NEW_ROUTE,
  WORKFLOW_LOCALES,
  WORKFLOW_SEO_ROUTES,
  WORKFLOW_ENTRY_ROUTES,
  workflowLanguageAlternates,
  workflowOgLocales,
  withChannelBadge,
} from "../../src/webapp/workflow-seo.mjs";
import { injectChangelogData } from "./changelog.mjs";
import { repoRoot, rootDir } from "./paths.mjs";

export const createRobotsSource = (channel) =>
  `User-agent: *\nContent-Signal: ai-train=${channel === "prod" ? "yes" : "no"}, search=${channel === "prod" ? "yes" : "no"}, ai-input=${channel === "prod" ? "yes" : "no"}\n` +
  (channel === "prod" ? "Allow: /\nSitemap: https://rom-weaver.com/sitemap.xml\n" : "Disallow: /\n");

const TITLE_PATTERN = /(<title>)[^<]*(<\/title>)/;

export const createPageRouteHtml = (html, route, channel, channelLabel) => {
  const title = channel === "prod" ? route.title : withChannelBadge(route.title, channelLabel);
  const canonicalUrl = `https://rom-weaver.com/${route.slug}`;
  let routeHtml = replaceBetween(html, TITLE_PATTERN, title).replace(
    /(<link\s+rel="canonical"\s+href=")[^"]*(")/,
    `$1${canonicalUrl}$2`,
  );
  for (const [attribute, name, content] of [
    ["name", "description", route.description],
    ["property", "og:title", title],
    ["property", "og:description", route.description],
    ["property", "og:url", canonicalUrl],
    ["name", "twitter:title", title],
    ["name", "twitter:description", route.description],
    ...createSocialImageMetadata(route.slug, title),
  ]) {
    routeHtml = replaceMetaContent(routeHtml, attribute, name, content);
  }
  return routeHtml;
};

const isLocalizedWorkflowRoute = (route) => {
  const code = route.locale?.code ?? "en";
  return code !== "en";
};

const createLanguageAlternateLinks = (route) => {
  const baseSlug = route.baseSlug ?? route.slug;
  return workflowLanguageAlternates(baseSlug)
    .map(
      ({ hreflang, slug }) =>
        `  <link rel="alternate" hreflang="${hreflang}" href="https://rom-weaver.com/${slug}" />\n`,
    )
    .join("");
};

export const createWorkflowRouteHtml = (html, route, channel, channelLabel) => {
  const baseSlug = route.baseSlug ?? route.slug;
  const localeCode = route.locale?.code ?? "en";
  const ogLocales = workflowOgLocales(localeCode);
  const routeHtml = replaceMetaContent(
    createPageRouteHtml(html, route, channel, channelLabel),
    "property",
    "og:locale",
    ogLocales.current,
  );
  const localeMetaTags = ogLocales.alternates
    .map((locale) => `  <meta property="og:locale:alternate" content="${locale}" />\n`)
    .join("");
  // Localized pages have no Markdown twin (localized guides stay in docs).
  const markdownLink = isLocalizedWorkflowRoute(route)
    ? ""
    : `  <link rel="alternate" type="text/markdown" href="/${baseSlug || "index"}.md" />\n`;
  return routeHtml.replace(
    "</head>",
    () => `${createLanguageAlternateLinks(route)}${localeMetaTags}${markdownLink}</head>`,
  );
};

const routeBaseSlug = (route) => route.baseSlug ?? route.slug;
const routeIsHome = (route) => routeBaseSlug(route) === "";
const routePageName = (route) => route.title.replace(` | ${SITE_NAME}`, "");

const createBreadcrumbNode = (canonicalUrl, pageName) => ({
  "@type": "BreadcrumbList",
  itemListElement: [
    { "@type": "ListItem", item: "https://rom-weaver.com/", name: SITE_NAME, position: 1 },
    { "@type": "ListItem", item: canonicalUrl, name: pageName, position: 2 },
  ],
});

// Describe both the site name and free browser tool in one graph.
// Only the home entities carry alternateName, which keeps legacy spellings discoverable.
const createStructuredDataLdJson = (route, includeWebsite) => {
  const canonicalUrl = `https://rom-weaver.com/${route.slug}`;
  const home = routeIsHome(route);
  const applicationName = home ? SITE_NAME : routePageName(route);
  const locale = route.locale ?? DEFAULT_WORKFLOW_LOCALE;
  const inLanguage = locale.hreflang;
  const graph = [createOrganizationNode()];
  if (includeWebsite) {
    graph.push({
      "@type": "WebSite",
      alternateName: SITE_ALTERNATE_NAMES,
      inLanguage,
      name: SITE_NAME,
      publisher: { "@id": ORGANIZATION_ID },
      url: home ? canonicalUrl : "https://rom-weaver.com/",
    });
  }
  graph.push({
    "@type": "SoftwareApplication",
    ...(home ? { alternateName: SITE_ALTERNATE_NAMES } : {}),
    applicationCategory: "UtilitiesApplication",
    author: { "@id": ORGANIZATION_ID },
    browserRequirements: "Requires JavaScript and WebAssembly.",
    description: route.description,
    image: routeSocialImageUrl(route.slug),
    inLanguage,
    isAccessibleForFree: true,
    name: applicationName,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    operatingSystem: "Web browser",
    publisher: { "@id": ORGANIZATION_ID },
    url: canonicalUrl,
  });
  if (!home) {
    graph.push(createBreadcrumbNode(canonicalUrl, applicationName));
  }
  const data = {
    "@context": "https://schema.org",
    "@graph": graph,
  };
  return `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
};

export const injectLdJson = (html, route, includeWebsite = false) =>
  html.replace("</head>", `  ${createStructuredDataLdJson(route, includeWebsite)}\n  </head>`);

const createWhatsNewStructuredDataLdJson = (route) => {
  const canonicalUrl = `https://rom-weaver.com/${route.slug}`;
  const pageName = routePageName(route);
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      createOrganizationNode(),
      {
        "@type": "CollectionPage",
        description: route.description,
        inLanguage: "en",
        name: pageName,
        publisher: { "@id": ORGANIZATION_ID },
        url: canonicalUrl,
      },
      createBreadcrumbNode(canonicalUrl, pageName),
    ],
  };
  return `<script type="application/ld+json">${serializeInlineJson(data)}</script>`;
};

export const createWhatsNewRouteHtml = ({ html, route, channel, channelLabel, changelog }) =>
  injectChangelogData(
    createPageRouteHtml(html, route, channel, channelLabel).replace(
      "</head>",
      () => `  ${createWhatsNewStructuredDataLdJson(route)}\n  </head>`,
    ),
    changelog,
  );

// Alpha views and legacy aliases are prerendered but must not be indexed.
// Swap the index directive for noindex and point the canonical at `route.slug`.
export const makeNoindexRoute = (html, route, channel = "prod", channelLabel = "") => {
  const noindexHtml = html
    .replace('<meta name="robots" content="index, follow" />', '<meta name="robots" content="noindex, nofollow" />')
    .replace(/(<link\s+rel="canonical"\s+href=")[^"]*(")/, `$1https://rom-weaver.com/${route.slug}$2`);
  if (!route.title) return noindexHtml;
  const title = channel === "prod" ? route.title : withChannelBadge(route.title, channelLabel);
  let titledHtml = replaceBetween(noindexHtml, TITLE_PATTERN, title);
  for (const [attribute, name] of [
    ["property", "og:title"],
    ["name", "twitter:title"],
  ])
    titledHtml = replaceMetaContent(titledHtml, attribute, name, title);
  return titledHtml;
};

/** Marks a localized tool document with its BCP-47 page language and UI shell locale. */
export const applyWorkflowLocaleHtml = (html, localeCode) => {
  const locale = readWorkflowLocale(localeCode);
  if (!locale || locale.code === DEFAULT_WORKFLOW_LOCALE.code) return html;
  return html.replace(
    /<html\b[^>]*>/u,
    (tag) => `${tag.replace(/\slang="[^"]*"/u, ` lang="${locale.htmlLang}" data-shell-language="${locale.code}"`)}`,
  );
};

export const createNotFoundHtml = (html, channel, channelLabel) => {
  const title = `Page not found | ${SITE_NAME}${channel === "prod" ? "" : ` ${channelLabel}`}`;
  const description = "The requested rom-weaver page could not be found.";
  // Cloudflare serves 404.html as the body at whatever URL missed, so the
  // base:"./" relative asset URLs resolve wrong at any nested path without this.
  let notFoundHtml = replaceBetween(
    html.replace("<html ", '<html data-page="not-found" ').replace("<head>", `<head>\n    ${ROOT_BASE_TAG}`),
    TITLE_PATTERN,
    title,
  )
    .replace(/(<meta\s+name="robots"\s+content=")[^"]*(")/, "$1noindex$2")
    .replace(
      'aria-selected="true" class="mode" data-mode="patcher"',
      'aria-selected="false" class="mode" data-mode="patcher"',
    )
    .replace(/\s*<link\s+rel="canonical"\s+href="[^"]*"\s*\/>/, "");
  for (const [attribute, name, content] of [
    ["name", "description", description],
    ["property", "og:title", title],
    ["property", "og:description", description],
    ["property", "og:url", "https://rom-weaver.com/"],
    ["name", "twitter:title", title],
    ["name", "twitter:description", description],
  ]) {
    notFoundHtml = replaceMetaContent(notFoundHtml, attribute, name, content);
  }
  return notFoundHtml;
};

// The newest commit to the route table and view files sets <lastmod>.
// A dirty or shallow checkout omits it.
const WORKFLOW_SEO_SOURCE = "src/webapp/workflow-seo.mjs";
export const WORKFLOW_ROUTE_LASTMOD_SOURCES = Object.freeze({
  "": [
    "src/webapp/components/home-page.tsx",
    "src/webapp/components/home-sections.tsx",
    "src/webapp/components/home-loom.tsx",
    "src/wasm/generated/rom-weaver-format-metadata.ts",
  ],
  "apply-rom-patches": [
    "src/public/react/apply-workflow-form-view.tsx",
    "src/public/react/apply-form-sections.tsx",
    "src/public/react/apply-form-output-steps.tsx",
    "src/public/react/workflow-guides.ts",
    "src/webapp/components/workflow-about.tsx",
  ],
  "apply-cheats": [
    "src/public/react/apply-workflow-form-view.tsx",
    "src/public/react/apply-form-sections.tsx",
    "src/public/react/apply-form-output-steps.tsx",
    "src/public/react/use-apply-cheats.ts",
    "src/public/react/workflow-guides.ts",
    "src/webapp/components/workflow-about.tsx",
  ],
  "create-rom-patch": [
    "src/public/react/create-patch-form.tsx",
    "src/public/react/create-patch-form-view.tsx",
    "src/public/react/workflow-guides.ts",
    "src/webapp/components/workflow-about.tsx",
  ],
  "create-rom-cheat-patch": [
    "src/public/react/create-patch-form.tsx",
    "src/public/react/create-cheat-codes-model.ts",
    "src/public/react/workflow-guides.ts",
    "src/webapp/components/workflow-about.tsx",
  ],
  "weave-rom-patches": [
    "src/public/react/apply-workflow-form-view.tsx",
    "src/public/react/apply-form-sections.tsx",
    "src/public/react/apply-form-output-steps.tsx",
    "src/public/react/weave-export.tsx",
    "src/public/react/workflow-guides.ts",
    "src/webapp/components/workflow-about.tsx",
  ],
  "file-checksum": [
    "src/webapp/components/checksum-form.tsx",
    "src/public/react/workflow-guides.ts",
    "src/webapp/components/workflow-about.tsx",
  ],
  "compress-files": [
    "src/webapp/components/compress-form.tsx",
    "src/public/react/workflow-guides.ts",
    "src/webapp/components/workflow-about.tsx",
  ],
  "convert-files": [
    "src/webapp/components/convert-form.tsx",
    "src/webapp/components/convert-tool.tsx",
    "src/public/react/workflow-guides.ts",
    "src/webapp/components/workflow-about.tsx",
  ],
  "convert-save": [
    "src/webapp/components/convert-tool.tsx",
    "src/webapp/components/save-converter.tsx",
    "src/webapp/save-convert-options.ts",
    "src/public/react/workflow-guides.ts",
    "src/webapp/components/workflow-about.tsx",
  ],
  "extract-files": [
    "src/webapp/components/extract-form.tsx",
    "src/public/react/workflow-guides.ts",
    "src/webapp/components/workflow-about.tsx",
  ],
  "identify-rom": [
    "src/webapp/components/identify-form.tsx",
    "src/public/react/workflow-guides.ts",
    "src/webapp/components/workflow-about.tsx",
  ],
  "ppf-undo": [
    "src/webapp/components/ppf-undo-form.tsx",
    "src/public/react/workflow-guides.ts",
    "src/webapp/components/workflow-about.tsx",
  ],
  "create-m3u-playlist": [
    "src/webapp/components/playlist-form.tsx",
    "src/public/react/workflow-guides.ts",
    "src/webapp/components/workflow-about.tsx",
  ],
  "rom-save-editor": [
    "src/webapp/components/save-editor.tsx",
    "src/public/react/workflow-guides.ts",
    "src/webapp/components/workflow-about.tsx",
  ],
  "trim-rom": [
    "src/public/react/trim-form.tsx",
    "src/public/react/trim-form-view.tsx",
    "src/public/react/workflow-guides.ts",
    "src/webapp/components/workflow-about.tsx",
  ],
  "rom-emulator": [
    "src/public/react/emulator-test-view.tsx",
    "src/public/react/emulator-test-view-parts.tsx",
    "src/public/react/emulator-player.tsx",
    "src/public/react/workflow-guides.ts",
    "src/webapp/components/workflow-about.tsx",
  ],
});
const ALL_WORKFLOW_LASTMOD_SOURCES = [
  ...new Set([WORKFLOW_SEO_SOURCE, ...Object.values(WORKFLOW_ROUTE_LASTMOD_SOURCES).flat()]),
];
const readWorkflowLastmod = (route, sourceLastmods) => {
  const routeSources = WORKFLOW_ROUTE_LASTMOD_SOURCES[route.slug];
  if (!routeSources) throw new Error(`Missing workflow lastmod sources for route: ${route.slug || "home"}`);
  const files = [WORKFLOW_SEO_SOURCE, ...routeSources];
  const dates = files.map((file) => sourceLastmods.get(file));
  return dates.includes(null) ? null : dates.sort((a, b) => a.localeCompare(b)).at(-1);
};

// Notices is generated and untracked, so git cannot date it; readNoticesLastmod finds the release
// that last changed its text. The sitemap and each page's structured data MUST share these dates.
export const readDocLastmods = (repo = repoRoot, generatedLastmod = readNoticesLastmod(repo)) => {
  const trackedSources = DOC_SOURCES.filter((source) => !source.file.startsWith("wasm/"));
  const lastmods = readFileLastmods(trackedSources.map(docSourcePath), repo);
  return new Map(
    DOC_SOURCES.map((source) => [
      source.slug,
      source.file.startsWith("wasm/") ? generatedLastmod : lastmods.get(docSourcePath(source)),
    ]),
  );
};

const sitemapEntry = (slug, lastmod, alternates = []) =>
  `  <url><loc>https://rom-weaver.com/${slug}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}${alternates
    .map(
      ({ hreflang, slug: alternateSlug }) =>
        `<xhtml:link rel="alternate" hreflang="${hreflang}" href="https://rom-weaver.com/${alternateSlug}" />`,
    )
    .join("")}</url>`;

const sitemapLanguageAlternates = (slug) => {
  const alternates = docLanguageAlternates(slug);
  if (!alternates.length) return [];
  const defaultAlternate = alternates.find(({ hreflang }) => hreflang === "en") ?? alternates[0];
  return [...alternates, { hreflang: "x-default", slug: defaultAlternate.slug }];
};

export const createSitemapSource = ({
  root = rootDir,
  repo = repoRoot,
  generatedLastmod,
  docLastmods = readDocLastmods(repo, generatedLastmod),
  // The What's new page changes with each release.
  releaseLastmod = readLatestReleaseDate(path.join(repo, "CHANGELOG.md")),
} = {}) => {
  const workflowSourceLastmods = readFileLastmods(ALL_WORKFLOW_LASTMOD_SOURCES, root);
  const workflowEntries = [...Object.values(WORKFLOW_SEO_ROUTES), ...Object.values(WORKFLOW_ENTRY_ROUTES)].flatMap(
    (route) => {
      const lastmod = readWorkflowLastmod(route, workflowSourceLastmods);
      const alternates = workflowLanguageAlternates(route.slug);
      return [route.slug, ...WORKFLOW_LOCALES.map((locale) => localizedWorkflowSlug(route.slug, locale.code))].map(
        (slug) => sitemapEntry(slug, lastmod, alternates),
      );
    },
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${workflowEntries.join("\n")}
${sitemapEntry(WHATS_NEW_ROUTE.slug, releaseLastmod)}
${DOC_SOURCES.filter((source) => !source.noindex)
  .map((source) => sitemapEntry(source.slug, docLastmods.get(source.slug), sitemapLanguageAlternates(source.slug)))
  .join("\n")}
</urlset>
`;
};

// The Canonical line names production; the links name the serving deployment.
const WORKFLOW_MARKDOWN_GUIDES = {
  "": {
    slug: "docs/features",
    sections: ["Change a game", "Check and prepare files", "Play and manage saves"],
  },
  "apply-rom-patches": {
    slug: "docs/apply-rom-patches",
    sections: [
      "Patch a ROM in four steps",
      "What do you need?",
      "Apply a Dreamcast DCP patch",
      "If the ROM does not match",
    ],
  },
  "create-rom-patch": {
    slug: "docs/create-rom-patches",
    sections: ["Add Original and Modified", "Choose a patch format", "Create and download the patch"],
  },
  "weave-rom-patches": {
    slug: "docs/create-bundles",
    sections: ["Choose what to include", "Build the patch recipe", "Turn on weave output and download it"],
  },
  "file-checksum": {
    slug: "docs/checksum-roms-browser",
    sections: ["Calculate checksums", "Add an algorithm", "Compare with an expected checksum"],
  },
  "compress-files": {
    slug: "docs/convert-roms-browser",
    sections: ["Add files", "Choose an output", "Check the result"],
  },
  "convert-files": {
    slug: "docs/convert-files-browser",
    sections: ["Add a file", "Choose the output", "Download the result"],
  },
  "extract-files": {
    slug: "docs/extract-files-browser",
    sections: ["Extract an archive", "Download the files", "Convert CHD to ISO or BIN/CUE"],
  },
  "identify-rom": {
    slug: "docs/identify-roms-browser",
    sections: ["Identify a file", "Search without a file", "Compare a checksum"],
  },
  "create-m3u-playlist": {
    slug: "docs/make-playlist-browser",
    sections: ["Download the playlist and discs as a ZIP"],
  },
  "ppf-undo": {
    slug: "docs/undo-ppf-browser",
    sections: ["Restore the saved bytes", "Check the restored copy"],
  },
  "rom-save-editor": {
    slug: "docs/edit-game-saves",
    sections: ["Check the input file", "Use the browser", "Test the edited copy"],
  },
  "trim-rom": {
    slug: "docs/trim-roms-browser",
    sections: ["Open Trim", "Save a trimmed copy", "Restore padding"],
  },
  "rom-emulator": {
    slug: "docs/play-roms",
    sections: ["Check platform support", "Load a ROM", "Fix a game that does not start"],
  },
  "apply-cheats": {
    slug: "docs/use-cheats",
    sections: ["Add cheats to a ROM", "Add a code manually"],
  },
  "create-rom-cheat-patch": {
    slug: "docs/create-rom-patches",
    sections: ["Build from patches and cheats"],
  },
  "convert-save": {
    slug: "docs/convert-game-saves-browser",
    sections: ["Convert a save", "Change a save's size", "Check the converted save"],
  },
};

export const createWorkflowMarkdown = (route, siteOrigin = "https://rom-weaver.com") => {
  const guide = WORKFLOW_MARKDOWN_GUIDES[route.slug];
  if (!guide) throw new Error(`No Markdown guide for workflow: ${route.slug}`);
  const source = DOC_SOURCES.find(({ slug }) => slug === guide.slug);
  if (!source) throw new Error(`No documentation source for workflow guide: ${guide.slug}`);
  const sections = new Set(guide.sections);
  const found = new Set();
  let include = false;
  const excerpt = Lexer.lex(fs.readFileSync(docSourcePath(source), "utf8"))
    .filter((token) => {
      if (token.type === "heading" && token.depth === 2) {
        include = sections.has(token.text);
        if (include) found.add(token.text);
      }
      return include && token.type !== "html";
    })
    .map(({ raw }) => raw)
    .join("");
  for (const section of sections) {
    if (!found.has(section)) throw new Error(`Missing workflow guide section in ${source.file}: ${section}`);
  }
  const markdown = createDocsMarkdown({ ...source, slug: route.slug }, excerpt, siteOrigin);
  const body = markdown.slice(markdown.indexOf("\n\n") + 2).trim();
  return `Canonical: https://rom-weaver.com/${route.slug}\n\n# ${route.title}\n\n${route.description}\n\n[Open in browser](${siteOrigin}/${route.slug})\n\n[Documentation](${siteOrigin}/docs.md)\n\n[Full guide](${siteOrigin}/${guide.slug}.md)\n\n${body}\n`;
};
