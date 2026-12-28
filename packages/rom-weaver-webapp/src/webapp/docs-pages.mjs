import fs from "node:fs";
import path from "node:path";
import { createDocRoute, DOC_SOURCES } from "./docs-content.mjs";
import {
  createDocsSeoMetadata,
  docLanguageAlternates,
  isLegalDocRoute,
  isRootPath,
  mapDocImageUrls,
  SITE_ORIGIN,
} from "./docs-routing.mjs";
import { escapeHtml, replaceBetween, replaceMetaContent } from "./escape-html.mjs";
import {
  CHANGELOG_DATA_SCRIPT_ID,
  createOrganizationNode,
  ORGANIZATION_ID,
  routeSocialImageUrl,
  SITE_NAME,
} from "./workflow-seo.mjs";

const docsDirectory = path.resolve(import.meta.dirname, "../../../../docs");
const generatedDocsDirectory = path.resolve(import.meta.dirname, "../wasm");

/** @param {{ file: string }} source */
const docSourcePath = (source) =>
  source.file.startsWith("wasm/")
    ? path.join(generatedDocsDirectory, source.file.slice("wasm/".length))
    : path.join(docsDirectory, source.file);

/** Read and render every published document from disk. The dev plugin re-runs this on edit. */
const readDocRoutes = () =>
  Object.freeze(DOC_SOURCES.map((source) => createDocRoute(source, fs.readFileSync(docSourcePath(source), "utf8"))));

const DOC_ROUTES = readDocRoutes();

// A `<script>` element is raw text: the parser reads no entities and closes on
// the first `</script`, so guide-derived JSON headed for an inline script has
// its `<` escaped. `<` is the same character to a JSON reader.
/** @param {unknown} value */
const serializeInlineJson = (value) => JSON.stringify(value).replaceAll("<", "\\u003c");

/** @type {Readonly<Record<string, string>>} */
const DOC_OG_LOCALES = Object.freeze({
  de: "de_DE",
  en: "en_US",
  es: "es_ES",
  id: "id_ID",
  "pt-BR": "pt_BR",
});

/** @type {Readonly<Record<string, string>>} */
const DOC_BREADCRUMB_LABELS = Object.freeze({
  es: "Documentación",
  "pt-BR": "Documentação",
  id: "Dokumentasi",
  de: "Dokumentation",
});

/** @param {string | undefined} locale */
const docsOgLocale = (locale) => DOC_OG_LOCALES[locale ?? "en"] ?? "en_US";

/** @param {string | undefined} locale */
const docsBreadcrumbLabel = (locale) => (locale ? DOC_BREADCRUMB_LABELS[locale] : undefined) ?? "Documentation";

/**
 * @param {string} slug
 * @param {string | undefined} locale
 */
const alternateOgLocales = (slug, locale) =>
  docLanguageAlternates(slug)
    .filter(({ hreflang }) => hreflang !== (locale ?? "en"))
    .map(({ hreflang }) => docsOgLocale(hreflang));

/** @param {string} slug */
const docsPageType = (slug) => {
  if (slug === "docs") return "CollectionPage";
  if (isLegalDocRoute(slug)) return "WebPage";
  return "TechArticle";
};

/** @param {string} html @param {unknown} changelog */
const injectChangelogData = (html, changelog) =>
  html.replace(
    "</head>",
    () =>
      `  <script id="${CHANGELOG_DATA_SCRIPT_ID}" type="application/json">${serializeInlineJson(changelog)}</script>\n  </head>`,
  );

/**
 * Replaces a route meta tag when the shell carries it and adds it otherwise.
 * @param {string} html
 * @param {string} attribute
 * @param {string} name
 * @param {string} content
 */
const setMetaContent = (html, attribute, name, content) => {
  const tagPattern = new RegExp(`<meta\\s+${attribute}="${name}"[^>]*>`);
  if (!tagPattern.test(html)) {
    return html.replace("</head>", () => `  <meta ${attribute}="${name}" content="${escapeHtml(content)}" />\n</head>`);
  }
  return replaceMetaContent(html, attribute, name, content);
};

/**
 * Guides name their screenshots by root-absolute path (`/docs/screenshots/x.webp`). Written
 * relative instead, the page's `<base>` resolves them against the app root on any deployment,
 * so a sub-path host does not request them from the origin root before the app has booted.
 */
const relativeImagePaths = (/** @type {string} */ html) =>
  mapDocImageUrls(html, (/** @type {string} */ url) => (isRootPath(url) ? url.slice(1) : url));

/**
 * Point the shell's relative asset URLs at the app root from wherever a static host serves
 * the file: `docs/faq.html` answers at `/docs/faq`, `docs/faq/index.html` at `/docs/faq/`.
 * A fixed `<base href="/">` would send a sub-path deployment's assets to the origin root.
 * `docs.html` at the app root still gets `./`: soft navigation into a guide moves the URL to
 * `/docs/<slug>`, and without a base `document.baseURI` would follow it.
 *
 * @param {string} html
 * @param {string} slug
 * @param {boolean} directoryIndex whether this is the `<slug>/index.html` copy
 */
const withDocsBase = (html, slug, directoryIndex) => {
  const depth = slug.split("/").length - (directoryIndex ? 0 : 1);
  const base = depth === 0 ? "./" : "../".repeat(depth);
  return relativeImagePaths(html).replace("<head>", `<head>\n    <base href="${base}" />`);
};

/**
 * `hreflang` links tying a guide to its translations (itself included), with the
 * English original as `x-default`. Empty for a guide with no translation.
 *
 * @param {string} slug
 */
const createLanguageAlternateLinks = (slug) => {
  const [original, ...translations] = docLanguageAlternates(slug);
  if (!original) return "";
  const pages = [original, ...translations, { hreflang: "x-default", slug: original.slug }];
  return pages
    .map(
      ({ hreflang, slug: pageSlug }) =>
        `  <link rel="alternate" hreflang="${hreflang}" href="${SITE_ORIGIN}/${pageSlug}" />\n`,
    )
    .join("");
};

/**
 * Stamp route-specific metadata onto the same app document and React shell used
 * by every other top-level page.
 *
 * @param {string} html
 * @param {(typeof DOC_ROUTES)[number]} route
 * @param {string} channel
 * @param {string} channelLabel
 * @param {string | null} [dateModified] the page's sitemap `<lastmod>`; omitted when unknown
 */
const createDocsRouteHtml = (html, route, channel, channelLabel, dateModified) => {
  const { canonicalUrl, metadata, title } = createDocsSeoMetadata(route, channel === "prod" ? "" : channelLabel);
  const pageType = docsPageType(route.slug);
  const breadcrumbItems = [
    { "@type": "ListItem", item: `${SITE_ORIGIN}/`, name: SITE_NAME, position: 1 },
    { "@type": "ListItem", item: `${SITE_ORIGIN}/docs`, name: docsBreadcrumbLabel(route.locale), position: 2 },
  ];
  if (route.slug !== "docs") {
    breadcrumbItems.push({ "@type": "ListItem", item: canonicalUrl, name: route.title, position: 3 });
  }
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      createOrganizationNode(),
      {
        "@type": pageType,
        ...(dateModified ? { dateModified } : {}),
        description: route.description,
        headline: route.title,
        image: routeSocialImageUrl(route.slug),
        inLanguage: route.locale ?? "en",
        mainEntityOfPage: { "@type": "WebPage", "@id": canonicalUrl },
        publisher: { "@id": ORGANIZATION_ID },
        url: canonicalUrl,
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: breadcrumbItems,
      },
    ],
  };
  // The guide's language is the page language. The shell is prerendered in English, and hydration MUST
  // render that language, so `data-shell-language` records it.
  const languageHtml = route.locale
    ? html.replace(/(<html\b[^>]*\s)lang="([^"]*)"/, `$1lang="${route.locale}" data-shell-language="$2"`)
    : html;
  let routeHtml = replaceBetween(languageHtml, /(<title>)[^<]*(<\/title>)/, title);
  routeHtml = replaceBetween(routeHtml, /(<link\s+rel="canonical"\s+href=")[^"]*(")/, canonicalUrl);
  routeHtml = routeHtml.replace(/(<meta\s+property="og:type"\s+content=")[^"]*(")/, "$1article$2");
  for (const [attribute, name, content] of metadata) {
    routeHtml = replaceMetaContent(routeHtml, attribute, name, content);
  }
  routeHtml = setMetaContent(routeHtml, "property", "og:locale", docsOgLocale(route.locale));
  const localeMetaTags = alternateOgLocales(route.slug, route.locale)
    .map((locale) => `  <meta property="og:locale:alternate" content="${escapeHtml(locale)}" />\n`)
    .join("");
  const modifiedMetaTag = dateModified
    ? `  <meta property="article:modified_time" content="${escapeHtml(dateModified)}" />\n`
    : "";
  return routeHtml.replace(
    "</head>",
    () =>
      `${createLanguageAlternateLinks(route.slug)}${localeMetaTags}${modifiedMetaTag}  <link rel="alternate" type="text/markdown" href="${escapeHtml(route.slug)}.md" />\n  <script type="application/ld+json">${serializeInlineJson(structuredData)}</script>\n  </head>`,
  );
};

export {
  alternateOgLocales,
  createDocsRouteHtml,
  DOC_ROUTES,
  docsBreadcrumbLabel,
  docsDirectory,
  docsOgLocale,
  docsPageType,
  docSourcePath,
  generatedDocsDirectory,
  injectChangelogData,
  readDocRoutes,
  serializeInlineJson,
  withDocsBase,
};
