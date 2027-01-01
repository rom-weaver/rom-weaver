import { readExtensionlessRoutePath } from "./app-route-path.mjs";
import { WORKFLOW_SEO_LOCALES } from "./workflow-seo-locales.mjs";

const SITE_NAME = "ROM Weaver";
const SITE_ALTERNATE_NAMES = Object.freeze(["rom-weaver", "RomWeaver", "Rom Weaver", "rom weaver"]);
const ORGANIZATION_ID = "https://rom-weaver.com/#organization";
const CHANGELOG_DATA_SCRIPT_ID = "rom-weaver-changelog-data";

const createOrganizationNode = () => ({
  "@type": "Organization",
  "@id": ORGANIZATION_ID,
  logo: "https://rom-weaver.com/icon-512.png",
  name: SITE_NAME,
  sameAs: ["https://github.com/rom-weaver/rom-weaver", "https://www.npmjs.com/package/rom-weaver"],
  url: "https://rom-weaver.com/",
});

/**
 * @typedef {{
 *   badge: string,
 *   code: string,
 *   hreflang: string,
 *   htmlLang: string,
 *   ogLocale: string,
 *   prefix: string,
 * }} WorkflowLocale
 */

/**
 * Localized tool routes for the shipped non-English UI locales. The fields hold
 * the URL prefix, UI code (Lingui/settings), BCP-47 tag, and Open Graph locale.
 * @type {readonly WorkflowLocale[]}
 */
const WORKFLOW_LOCALES = Object.freeze([
  Object.freeze({
    badge: "Herramienta gratis en línea",
    code: "es",
    hreflang: "es",
    htmlLang: "es",
    ogLocale: "es_ES",
    prefix: "es",
  }),
  Object.freeze({
    badge: "Kostenloses Online-Tool",
    code: "de",
    hreflang: "de",
    htmlLang: "de",
    ogLocale: "de_DE",
    prefix: "de",
  }),
  Object.freeze({
    badge: "Ferramenta grátis online",
    code: "pt-br",
    hreflang: "pt-BR",
    htmlLang: "pt-BR",
    ogLocale: "pt_BR",
    prefix: "pt-br",
  }),
  Object.freeze({
    badge: "Alat online gratis",
    code: "id",
    hreflang: "id",
    htmlLang: "id",
    ogLocale: "id_ID",
    prefix: "id",
  }),
  Object.freeze({
    badge: "Outil en ligne gratuit",
    code: "fr",
    hreflang: "fr",
    htmlLang: "fr",
    ogLocale: "fr_FR",
    prefix: "fr",
  }),
]);

/** @type {WorkflowLocale} */
const DEFAULT_WORKFLOW_LOCALE = Object.freeze({
  badge: "Free online tool",
  code: "en",
  hreflang: "en",
  htmlLang: "en",
  ogLocale: "en_US",
  prefix: "",
});
/** @type {readonly WorkflowLocale[]} */
const ALL_WORKFLOW_LOCALES = Object.freeze([DEFAULT_WORKFLOW_LOCALE, ...WORKFLOW_LOCALES]);
/** @type {ReadonlyMap<string, WorkflowLocale>} */
const WORKFLOW_LOCALE_BY_CODE = new Map(ALL_WORKFLOW_LOCALES.map((locale) => [locale.code, locale]));
/** @type {ReadonlyMap<string, WorkflowLocale>} */
const WORKFLOW_LOCALE_BY_PREFIX = new Map(WORKFLOW_LOCALES.map((locale) => [locale.prefix, locale]));
/** @type {Record<string, Record<string, { description: string, title: string }>>} */
const WORKFLOW_SEO_LOCALES_BY_CODE = WORKFLOW_SEO_LOCALES;

/**
 * The locale object for a UI locale code, or `null` for an unknown code.
 * @param {string} [localeCode]
 */
const readWorkflowLocale = (localeCode = "en") =>
  WORKFLOW_LOCALE_BY_CODE.get(
    String(localeCode || "en")
      .trim()
      .toLowerCase(),
  ) ?? null;

/**
 * True for a localized tool URL segment such as `es`, `de`, or `pt-br`.
 * @param {string} segment
 */
const isWorkflowLocalePrefix = (segment) => WORKFLOW_LOCALE_BY_PREFIX.has(segment);

/**
 * The URL slug of `routeSlug` in `localeCode` (`""` for home; English stays unprefixed).
 * @param {string} routeSlug
 * @param {string} [localeCode]
 */
const localizedWorkflowSlug = (routeSlug, localeCode = "en") => {
  const locale = readWorkflowLocale(localeCode) ?? DEFAULT_WORKFLOW_LOCALE;
  if (!locale.prefix) return routeSlug;
  return routeSlug ? `${locale.prefix}/${routeSlug}` : locale.prefix;
};

/**
 * Every language version of a workflow route, including `x-default` for English.
 * @param {string} routeSlug
 */
const workflowLanguageAlternates = (routeSlug) =>
  Object.freeze([
    { hreflang: DEFAULT_WORKFLOW_LOCALE.hreflang, slug: routeSlug },
    ...WORKFLOW_LOCALES.map((locale) => ({
      hreflang: locale.hreflang,
      slug: localizedWorkflowSlug(routeSlug, locale.code),
    })),
    { hreflang: "x-default", slug: routeSlug },
  ]);

/**
 * The Open Graph locale of `localeCode` and the locales of its alternates.
 * @param {string} [localeCode]
 */
const workflowOgLocales = (localeCode = "en") => {
  const current = readWorkflowLocale(localeCode) ?? DEFAULT_WORKFLOW_LOCALE;
  return {
    alternates: ALL_WORKFLOW_LOCALES.filter((locale) => locale.code !== current.code).map((locale) => locale.ogLocale),
    current: current.ogLocale,
  };
};

/**
 * The BCP-47 `lang` value for a UI locale code.
 * @param {string} [localeCode]
 */
const workflowHtmlLang = (localeCode = "en") => (readWorkflowLocale(localeCode) ?? DEFAULT_WORKFLOW_LOCALE).htmlLang;

/**
 * A localized route object with its title, description, URL slug and locale.
 * English returns a clone with the same metadata; a missing locale entry throws.
 * @template {{ slug: string, title: string, description: string, baseSlug?: string }} Route
 * @param {Route} route
 * @param {string} [localeCode]
 */
const createLocalizedWorkflowRoute = (route, localeCode = "en") => {
  const locale = readWorkflowLocale(localeCode) ?? DEFAULT_WORKFLOW_LOCALE;
  const baseSlug = route.baseSlug ?? route.slug;
  if (locale.code === DEFAULT_WORKFLOW_LOCALE.code)
    return { ...route, baseSlug, locale: DEFAULT_WORKFLOW_LOCALE, slug: baseSlug };
  const localized = WORKFLOW_SEO_LOCALES_BY_CODE[locale.code]?.[baseSlug];
  if (!localized)
    throw new Error(`Missing SEO metadata for workflow route ${baseSlug || "home"} in locale ${locale.code}`);
  return {
    ...route,
    baseSlug,
    description: localized.description,
    locale,
    slug: localizedWorkflowSlug(baseSlug, locale.code),
    title: localized.title,
  };
};

const WORKFLOW_SEO_ROUTES = Object.freeze({
  weave: Object.freeze({
    description:
      "Package multiple ROM patches, their order, and checksums into one weave locally in your browser, then apply with verification. No uploads.",
    slug: "weave-rom-patches",
    title: `Package multiple ROM patches into one weave | ${SITE_NAME}`,
  }),
  creator: Object.freeze({
    description:
      "Create BPS, IPS, UPS, xdelta, PPF, RUP, BDF, APS, and other ROM patches online from modified ROMs or supported cheat codes. No uploads.",
    slug: "create-rom-patch",
    title: `Create ROM patches online | ${SITE_NAME}`,
  }),
  checksum: Object.freeze({
    description:
      "Calculate CRC32, MD5, SHA-1, SHA-256, and RetroAchievements (RA) hashes locally in your browser. Verify ROMs or files against expected hashes.",
    slug: "file-checksum",
    title: `CRC32, MD5 & SHA checksum calculator online | ${SITE_NAME}`,
  }),
  compress: Object.freeze({
    description:
      "Compress ISO or BIN/CUE to CHD or PBP, ISO to CSO, ZSO, or RVZ, and 3DS ROMs to Z3DS/ZCCI locally in your browser, plus ZIP and 7z. No uploads.",
    slug: "compress-files",
    title: `ISO to CHD & RVZ: Compress ROMs online | ${SITE_NAME}`,
  }),
  convert: Object.freeze({
    description:
      "Convert discs to CHD, RVZ, PBP, CSO, or ZSO, extract CHD, RVZ, Z3DS, and archives back to raw files, and convert saves in your browser. No uploads.",
    slug: "convert-files",
    title: `Convert ROMs online: CHD, RVZ, ISO & Z3DS | ${SITE_NAME}`,
  }),
  extract: Object.freeze({
    description:
      "Convert RVZ to ISO and CHD to ISO, BIN/CUE, or GDI locally in your browser. Extract ZIP, 7z, RAR archives and Z3DS/ZCCI 3DS ROMs. No uploads.",
    slug: "extract-files",
    title: `RVZ to ISO & CHD to ISO converter online | ${SITE_NAME}`,
  }),
  // The apex. An empty slug is deliberate: the canonical URL is the bare origin.
  home: Object.freeze({
    description:
      "Free online ROM patcher and toolkit: apply BPS, IPS, UPS, and xdelta patches, convert CHD or RVZ to ISO, edit saves, and play locally. No uploads.",
    slug: "",
    title: `${SITE_NAME}: Online ROM Patcher & ROM Toolkit`,
  }),
  identify: Object.freeze({
    description:
      "Identify ROMs or check CRC32, MD5, and SHA-1 hashes against known dumps. Find games, regions, and revisions, then inspect known cheat codes. No uploads.",
    slug: "identify-rom",
    title: `ROM identifier & checksum checker online | ${SITE_NAME}`,
  }),
  patcher: Object.freeze({
    description:
      "Drop a ROM and IPS patch together in your browser without uploads. Try sample files. Add supported cheat codes, or apply BPS, UPS, xdelta, and PPF.",
    slug: "apply-rom-patches",
    title: `ROM Patcher Online: BPS, IPS, UPS, xdelta & PPF | ${SITE_NAME}`,
  }),
  trim: Object.freeze({
    description:
      "Trim unused padding from Nintendo DS, GBA, 3DS, and Xbox XISO ROMs, or restore padding back to full size, locally in your browser. No uploads.",
    slug: "trim-rom",
    title: `Trim ROMs online: NDS, GBA, 3DS & Xbox | ${SITE_NAME}`,
  }),
  "ppf-undo": Object.freeze({
    description:
      "Undo a PPF3 patch using its stored original bytes and download a restored ROM locally in your browser. Requires the exact patch with undo data. No uploads.",
    slug: "ppf-undo",
    title: `Undo PPF patches online | ${SITE_NAME}`,
  }),
  playlist: Object.freeze({
    description:
      "Make an M3U playlist for a multi-disc game locally in your browser. Rename the discs, arrange the files for your frontend, and download a ZIP. No uploads.",
    slug: "create-m3u-playlist",
    title: `Make M3U playlists for multi-disc games | ${SITE_NAME}`,
  }),
  "save-editor": Object.freeze({
    description:
      "Edit supported game saves, including Pokémon, Zelda, and Super Mario World, locally in your browser. Checksums are recalculated on export. No uploads.",
    slug: "rom-save-editor",
    title: `Game Save Editor Online: Pokémon, Zelda & more | ${SITE_NAME}`,
  }),
  test: Object.freeze({
    description:
      "Emulate ROMs with EmulatorJS: NES, SNES, GBA, N64, DS, 3DS, GameCube, Wii, PS1, PS2, PSP, Saturn, Atari, PC Engine, Neo Geo Pocket, and more. No uploads.",
    slug: "rom-emulator",
    title: `ROM Emulator Online: Play and Test ROMs | ${SITE_NAME}`,
  }),
});

const WORKFLOW_ENTRY_ROUTES = Object.freeze({
  "apply-cheats": Object.freeze({
    slug: "apply-cheats",
    view: "patcher",
    title: `Apply cheat codes to ROMs online | ${SITE_NAME}`,
    description:
      "Apply supported cheat codes to ROM files locally in your browser and download the modified ROM. No uploads or account required.",
  }),
  "create-rom-cheat-patch": Object.freeze({
    slug: "create-rom-cheat-patch",
    view: "creator",
    title: `Create ROM patches from cheat codes online | ${SITE_NAME}`,
    description:
      "Create a ROM patch from supported cheat codes locally in your browser. Choose a patch format and download the patch without uploading your ROM.",
  }),
  "convert-save": Object.freeze({
    slug: "convert-save",
    view: "convert",
    title: `Convert game saves online: SAV, SRM, DSV | ${SITE_NAME}`,
    description:
      "Convert game saves between emulator and flashcart formats, such as DSV, SPS, SRM, and SAV, or change a save's size, locally in your browser. No uploads.",
  }),
});

const ROUTE_SOCIAL_CARD_SIZE = Object.freeze({ height: 630, width: 1200 });

/**
 * Home keeps the site-wide card. Notices has no tracked source to read a title from.
 *
 * @param {string} slug
 */
const hasRouteSocialCard = (slug) => slug !== "" && slug !== "docs/notices" && !WORKFLOW_LOCALE_BY_PREFIX.has(slug);

/** @param {string} slug */
const routeSocialCardPath = (slug) => `social/${slug.replaceAll("/", "-")}.png`;

/** @param {string} slug */
const routeSocialImageUrl = (slug) =>
  `https://rom-weaver.com/${hasRouteSocialCard(slug) ? routeSocialCardPath(slug) : "social-preview.png"}`;

/** Describes `social-preview.png`; index.html carries the same text. */
const SITE_SOCIAL_IMAGE_ALT =
  "ROM Weaver: Your ROM workflow. One toolkit. Patch, Convert, Compress, Identify, Cheat, Edit saves, Play. rom-weaver.com.";

/**
 * The link-preview image tags of a page, as `[attribute, name, content]`.
 *
 * @param {string} slug
 * @param {string} title
 * @returns {Array<[string, string, string]>}
 */
const createSocialImageMetadata = (slug, title) => {
  const own = hasRouteSocialCard(slug);
  const image = routeSocialImageUrl(slug);
  const alt = own ? title : SITE_SOCIAL_IMAGE_ALT;
  const { height, width } = own ? ROUTE_SOCIAL_CARD_SIZE : { height: 1280, width: 2560 };
  return [
    ["property", "og:image", image],
    ["property", "og:image:width", String(width)],
    ["property", "og:image:height", String(height)],
    ["property", "og:image:alt", alt],
    ["name", "twitter:image", image],
    ["name", "twitter:image:alt", alt],
  ];
};

/**
 * @param {string | undefined} pathname
 * @param {string} [basePath]
 * @returns {keyof typeof WORKFLOW_ENTRY_ROUTES | null}
 */
const readWorkflowEntryFromPathname = (pathname, basePath = "/") => {
  const route = readExtensionlessRoutePath(pathname, basePath);
  if (route === null) return null;
  const [head = "", ...rest] = route.split("/");
  const slug = WORKFLOW_LOCALE_BY_PREFIX.has(head)
    ? rest.length === 1
      ? (rest[0] ?? null)
      : null
    : route.includes("/")
      ? null
      : route;
  return slug !== null && Object.hasOwn(WORKFLOW_ENTRY_ROUTES, slug)
    ? /** @type {keyof typeof WORKFLOW_ENTRY_ROUTES} */ (slug)
    : null;
};

/**
 * The entry route a page opened on, while that entry's own view is shown; null on any other view.
 * @param {string} view
 * @param {keyof typeof WORKFLOW_ENTRY_ROUTES | null | undefined} workflowEntry
 * @returns {keyof typeof WORKFLOW_ENTRY_ROUTES | null}
 */
const activeWorkflowEntry = (view, workflowEntry) =>
  workflowEntry && WORKFLOW_ENTRY_ROUTES[workflowEntry].view === view ? workflowEntry : null;

/**
 * Alpha views keyed by view id. Each gets a prerendered page marked noindex.
 * It MUST stay out of WORKFLOW_SEO_ROUTES: no sitemap entry, no Markdown twin.
 * app-routes.ts derives ALPHA_WORKFLOW_VIEWS from the keys.
 * @type {Readonly<Record<string, { slug: string, title: string }>>}
 */
const ALPHA_WORKFLOW_ROUTES = Object.freeze({});

// An indexed page outside WORKFLOW_SEO_ROUTES. Its content is fetched release notes, so it has no Markdown twin.
const WHATS_NEW_ROUTE = Object.freeze({
  description: "Release notes for ROM Weaver: what changed in each version of the browser app and command-line tool.",
  slug: "whats-new",
  title: `What's new | ${SITE_NAME}`,
});

/**
 * Mark a page title with the build channel (beta, nightly, dev); production has no badge.
 * @param {string} title
 * @param {string} badge
 * @returns {string}
 */
// A replacer function keeps `$` sequences in the badge literal.
const withChannelBadge = (title, badge) => (badge ? title.replace(SITE_NAME, () => `${SITE_NAME} ${badge}`) : title);

const LEGACY_WORKFLOW_ROUTES = {
  apply: "apply-rom-patches",
  "apply-patch": "apply-rom-patches",
  bundle: "weave-rom-patches",
  "bundle-patches": "weave-rom-patches",
  create: "create-rom-patch",
  "create-patch": "create-rom-patch",
  identify: "identify-rom",
  test: "rom-emulator",
  trim: "trim-rom",
  weave: "weave-rom-patches",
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
  tools: "ppf-undo",
};

/** Every slug the localized build serves below a locale prefix: workflow and entry pages. */
const LOCALIZED_TOOL_SLUGS = new Set([
  ...Object.values(WORKFLOW_SEO_ROUTES)
    .map((route) => route.slug)
    .filter(Boolean),
  ...Object.keys(WORKFLOW_ENTRY_ROUTES),
]);

/**
 * The locale code for a localized pathname, or `null` for English or unknown routes.
 * @param {string | undefined} pathname
 * @param {string} [basePath]
 */
const readWorkflowLocaleFromPathname = (pathname, basePath = "/") => {
  const route = readExtensionlessRoutePath(pathname, basePath);
  if (route === null) return null;
  const [head = "", ...rest] = route.split("/");
  const code = WORKFLOW_LOCALE_BY_PREFIX.get(head)?.code;
  if (!code) return null;
  if (rest.length === 0) return code;
  if (rest.length !== 1) return null;
  return LOCALIZED_TOOL_SLUGS.has(rest[0] ?? "") ? code : null;
};

/** @param {{ title: string }} route */
const routePageName = (route) => route.title.replace(` | ${SITE_NAME}`, "");

/**
 * @param {string} canonicalUrl
 * @param {string} pageName
 */
const createBreadcrumbNode = (canonicalUrl, pageName) => ({
  "@type": "BreadcrumbList",
  itemListElement: [
    { "@type": "ListItem", item: "https://rom-weaver.com/", name: SITE_NAME, position: 1 },
    { "@type": "ListItem", item: canonicalUrl, name: pageName, position: 2 },
  ],
});

/**
 * The schema.org graph shared by workflow, entry, and localized tool pages.
 * Only the home entities carry alternateName, which keeps legacy spellings discoverable.
 * @param {{ title: string, description: string, slug: string, baseSlug?: string, locale?: WorkflowLocale }} route
 * @param {boolean} includeWebsite
 */
const createWorkflowStructuredData = (route, includeWebsite) => {
  const canonicalUrl = `https://rom-weaver.com/${route.slug}`;
  const home = (route.baseSlug ?? route.slug) === "";
  const applicationName = home ? SITE_NAME : routePageName(route);
  const locale = route.locale ?? DEFAULT_WORKFLOW_LOCALE;
  const inLanguage = locale.hreflang;
  /** @type {Array<Record<string, unknown>>} */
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
  return {
    "@context": "https://schema.org",
    "@graph": graph,
  };
};

/**
 * The schema.org graph for the What's new release-notes page.
 * @param {{ title: string, description: string, slug: string }} route
 */
const createWhatsNewStructuredData = (route) => {
  const canonicalUrl = `https://rom-weaver.com/${route.slug}`;
  const pageName = routePageName(route);
  return {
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
};

export {
  createLocalizedWorkflowRoute,
  createOrganizationNode,
  createSocialImageMetadata,
  createWhatsNewStructuredData,
  createWorkflowStructuredData,
  CHANGELOG_DATA_SCRIPT_ID,
  DEFAULT_WORKFLOW_LOCALE,
  hasRouteSocialCard,
  isWorkflowLocalePrefix,
  LOCALIZED_TOOL_SLUGS,
  localizedWorkflowSlug,
  ORGANIZATION_ID,
  readWorkflowEntryFromPathname,
  readWorkflowLocale,
  readWorkflowLocaleFromPathname,
  ROUTE_SOCIAL_CARD_SIZE,
  routeSocialCardPath,
  routeSocialImageUrl,
  LEGACY_WORKFLOW_ROUTES,
  activeWorkflowEntry,
  WORKFLOW_ENTRY_ROUTES,
  WORKFLOW_LOCALES,
  workflowHtmlLang,
  workflowLanguageAlternates,
  workflowOgLocales,
  ALPHA_WORKFLOW_ROUTES,
  WHATS_NEW_ROUTE,
  withChannelBadge,
  SITE_ALTERNATE_NAMES,
  SITE_NAME,
  WORKFLOW_SEO_ROUTES,
};
