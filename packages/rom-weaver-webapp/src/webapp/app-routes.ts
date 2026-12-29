import { APP_BASE_PATH } from "./app-base.ts";
import { readRoutePath } from "./app-route-path.mjs";
import { readDocsSlugFromPathname } from "./docs-routing.mjs";
import {
  ALPHA_WORKFLOW_ROUTES,
  isWorkflowLocalePrefix,
  localizedWorkflowSlug,
  readWorkflowLocaleFromPathname,
} from "./workflow-seo.mjs";
import type { WebappView } from "./webapp-state-types.ts";

const VIEW_TO_ROUTE_SLUG: Record<WebappView, string> = {
  weave: "weave-rom-patches",
  creator: "create-rom-patch",
  checksum: "file-checksum",
  compress: "compress-files",
  convert: "convert-files",
  // The landing page is the app base itself, so its slug is empty and
  // writeWorkflowViewToPath resolves it back to readAppBaseUrl.
  home: "",
  docs: "docs",
  extract: "extract-files",
  identify: "identify-rom",
  patcher: "apply-rom-patches",
  "ppf-undo": "ppf-undo",
  playlist: "create-m3u-playlist",
  "save-editor": "rom-save-editor",
  test: "rom-emulator",
  trim: "trim-rom",
  "whats-new": "whats-new",
};
const ROUTE_SLUG_TO_VIEW: Record<string, WebappView> = {
  "apply-rom-patches": "patcher",
  "weave-rom-patches": "weave",
  "rom-save-editor": "save-editor",
  "file-checksum": "checksum",
  "compress-files": "compress",
  "convert-files": "convert",
  "convert-rom": "convert",
  "convert-save": "convert",
  "extract-files": "extract",
  "rom-emulator": "test",
  "play-rom": "test",
  play: "test",
  emulate: "test",
  emulator: "test",
  "apply-cheats": "patcher",
  "create-rom-cheat-patch": "creator",
  "create-rom-patch": "creator",
  "apply-patches": "patcher",
  "bundle-patches": "weave",
  bundle: "weave",
  "weave-patches": "weave",
  "apply-patch": "patcher",
  weave: "weave",
  "create-patch": "creator",
  checksum: "checksum",
  compress: "compress",
  convert: "convert",
  extract: "extract",
  "identify-rom": "identify",
  "create-m3u-playlist": "playlist",
  "test-rom": "test",
  "trim-rom": "trim",
  apply: "patcher",
  create: "creator",
  identify: "identify",
  "ppf-undo": "ppf-undo",
  playlist: "playlist",
  "save-editor": "save-editor",
  test: "test",
  trim: "trim",
  "whats-new": "whats-new",
  // Keep old links usable when a host has not applied the server redirect.
  tools: "ppf-undo",
};

/**
 * The view a pathname addresses below the app base, or `null` for a path the app does not serve.
 * The base itself is the landing page.
 */
const matchWorkflowSlug = (slug: string): WebappView | null =>
  slug === "docs" || slug.startsWith("docs/")
    ? null
    : Object.hasOwn(ROUTE_SLUG_TO_VIEW, slug)
      ? (ROUTE_SLUG_TO_VIEW[slug] ?? null)
      : null;

const matchRouteSlug = (slug: string): WebappView | null => {
  const [head, ...rest] = slug.split("/");
  if (!isWorkflowLocalePrefix(head ?? "")) return matchWorkflowSlug(slug);
  if (rest.length === 0) return "home";
  return rest.length === 1 ? matchWorkflowSlug(rest[0] ?? "") : null;
};

const matchAppRoute = (pathname?: string, basePath = APP_BASE_PATH): WebappView | null => {
  const path = pathname ?? (typeof window === "undefined" ? "" : window.location.pathname);
  const route = readRoutePath(path, basePath);
  if (route === null) return null;
  if (route === "") return "home";
  const slug = route.replace(/\.html$/u, "");
  if (slug === "docs" || slug.startsWith("docs/")) return readDocsSlugFromPathname(path, basePath) ? "docs" : null;
  return matchRouteSlug(slug);
};

/**
 * Where the app itself is served, as an absolute URL ending in `/`. Anything the app addresses by a bare
 * name - route links, `?weave=` targets, sample assets - resolves against this rather than `location.href`,
 * which points inside the current route.
 */
const readAppBaseUrl = (): string =>
  typeof window === "undefined" ? "/" : new URL(APP_BASE_PATH, window.location.origin).href;

/** The locale a build-time server render is producing; browser renders read the URL instead. */
let prerenderToolLocale: string | null = null;
const setPrerenderToolLocale = (locale: string | null): void => {
  prerenderToolLocale = locale;
};

const readActiveToolLocale = (): string => {
  if (typeof window === "undefined") return prerenderToolLocale ?? "en";
  return readWorkflowLocaleFromPathname(window.location.pathname, APP_BASE_PATH) ?? "en";
};

const isLocalizedToolHref = (routePath: string): boolean => {
  if (!routePath) return false;
  const head = routePath.split("/")[0] ?? "";
  if (head === "docs" || head === "whats-new" || isWorkflowLocalePrefix(head)) return false;
  // `docs` is the only nested English route outside the localized workflow/entry pages.
  return !routePath.includes("/");
};

const localizeToolHref = (routePath: string, locale: string): string =>
  locale !== "en" && isLocalizedToolHref(routePath) ? localizedWorkflowSlug(routePath, locale) : routePath;

/**
 * Re-roots an in-app path (`/docs/faq#a`, `apply-rom-patches`) on the app base so
 * a sub-path deployment keeps its prefix. Leading slashes are dropped first: a
 * doubled slash would be a protocol-relative URL. On a localized tool page,
 * workflow and entry links keep the locale prefix. Docs and What's new stay English.
 */
const appPathHref = (href: string, appBaseUrl: string, locale = readActiveToolLocale()): string => {
  const parsedHref = new URL(href.replace(/^\/+/, ""), "https://app.invalid");
  const routePath = parsedHref.pathname.replace(/^\/+/, "");
  const localizedPath = localizeToolHref(routePath, locale);
  // The server render has no window, so its base is the bare "/"; the throwaway origin only lets that parse.
  const url = new URL(
    `${localizedPath}${parsedHref.search}${parsedHref.hash}`,
    new URL(appBaseUrl, "https://app.invalid"),
  );
  return `${url.pathname}${url.search}${url.hash}`;
};

/** The landing-page link for the current locale, leaving the root path unchanged in English. */
const appHomeHref = (appBaseUrl: string): string => {
  const locale = readActiveToolLocale();
  if (locale === "en") return appBaseUrl;
  const url = new URL(localizedWorkflowSlug("", locale), new URL(appBaseUrl, "https://app.invalid"));
  return `${url.pathname}${url.search}${url.hash}`;
};

/** Wraps a docs page's H1, which names the page's region. */
const DOCS_PAGE_TITLE_ID = "docs-page-title";

type CreatorMode = "cheats" | "rom";

/** `?mode=rom` or `?mode=cheats` asks Create to switch how the modification is supplied. */
const readCreatorModeFromSearch = (search: string): CreatorMode | null => {
  const mode = new URLSearchParams(search).get("mode");
  return mode === "cheats" || mode === "rom" ? mode : null;
};

const appendCreatorMode = (href: string, mode: CreatorMode | undefined): string =>
  mode ? `${href}?mode=${mode}` : href;

/** Drops one key from a raw query string; URLSearchParams would re-encode the other values. */
const removeQueryKey = (search: string, key: string): string =>
  search
    .replace(/^\?/u, "")
    .split("&")
    .filter((part) => part !== key && !part.startsWith(`${key}=`))
    .join("&");

const removeCreatorModeFromSearch = (search: string): string => removeQueryKey(search, "mode");

type RequestedOutput = "chd";

/** `?output=chd` asks Compress to select CHD once the added files can make one. */
const readRequestedOutputFromSearch = (search: string): RequestedOutput | null =>
  new URLSearchParams(search).get("output") === "chd" ? "chd" : null;

const appendRequestedOutput = (href: string, output: RequestedOutput | undefined): string =>
  output ? `${href}${href.includes("?") ? "&" : "?"}output=${output}` : href;

const removeRequestedOutputFromSearch = (search: string): string => removeQueryKey(search, "output");

/** Views that stay behind the alpha-tools setting. None right now. */
const ALPHA_WORKFLOW_VIEWS: ReadonlySet<WebappView> = new Set(Object.keys(ALPHA_WORKFLOW_ROUTES) as WebappView[]);

/** Generally available views that wear a Beta chip. */
const BETA_WORKFLOW_VIEWS: ReadonlySet<WebappView> = new Set<WebappView>(["save-editor"]);

export {
  appendCreatorMode,
  appendRequestedOutput,
  readRequestedOutputFromSearch,
  removeRequestedOutputFromSearch,
  type RequestedOutput,
  ALPHA_WORKFLOW_VIEWS,
  BETA_WORKFLOW_VIEWS,
  appHomeHref,
  appPathHref,
  type CreatorMode,
  DOCS_PAGE_TITLE_ID,
  matchAppRoute,
  readActiveToolLocale,
  readAppBaseUrl,
  readCreatorModeFromSearch,
  removeCreatorModeFromSearch,
  setPrerenderToolLocale,
  VIEW_TO_ROUTE_SLUG,
};
