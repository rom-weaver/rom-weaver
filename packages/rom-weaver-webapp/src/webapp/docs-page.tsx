import "./design-system/docs-route.css";
import { ArrowUpToLine, ChevronLeft, ChevronRight } from "lucide-react";
import { type ComponentProps, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { DOC_PAGE_LOADERS, DOC_ROUTES } from "virtual:rom-weaver-docs";
import { copyToClipboard } from "../lib/clipboard.ts";
import { createLogger } from "../lib/logging.ts";
import { CHANNEL_BADGE, IS_PRODUCTION_CHANNEL } from "./build-channel.ts";
import { LoadRetryNotice } from "./components/load-retry-notice.tsx";
import { RelatedStrip } from "./components/related-strip.tsx";
import { DocsToolLinks } from "./components/docs-tool-links.tsx";
import { DocsConvertPicker } from "./components/docs-convert-picker.tsx";
import type { Localizer } from "../presentation/localization/index.ts";
import { useRomWeaverAssetBaseUrl, useUiLocalizer } from "../public/react/settings-context.tsx";
import { useLatestRef } from "../public/react/use-latest-ref.ts";
import {
  createDocsSeoMetadata,
  DOC_LANGUAGE_NAMES,
  docLanguageAlternates,
  docsRobotsContent,
  groupDocRoutes,
  readDocsSlugFromPathname,
} from "./docs-routing.mjs";
import { APP_BASE_PATH } from "./app-base.ts";
import { appPathHref, DOCS_PAGE_TITLE_ID } from "./app-routes.ts";
import { findSearchLiteral, findSearchToken } from "./docs-search.mjs";
import { AUTHORED_SAMPLE_BASE, rebaseRootUrls, retargetSampleUrls } from "./docs-sample-origin.ts";
import { DocsBar } from "./docs-bar.tsx";
import { focusMainLanding } from "./focus-main.ts";
import {
  docShelfFor,
  docsLabelFor,
  docsNeighbours,
  shelfTitle,
  useDocsAudience,
  type DocsAudience,
} from "./docs-navigation.tsx";
import { GITHUB_URL } from "./project-links.ts";
import { useAppBaseUrl } from "./use-app-base-url.ts";
import { useReadingProgress } from "./use-reading-progress.ts";

import { useDocShelfState, type DocShelfState } from "./use-doc-shelf-state.ts";

type DocRoute = (typeof DOC_ROUTES)[number];

const logger = createLogger("docs-page");

/** Translations are reached from their English guide, so shelves list only the originals. */
const ENGLISH_DOC_ROUTES = DOC_ROUTES.filter((route) => !route.locale);
/** Shelves are fixed at build time; the route table never changes at runtime. */
const DOC_SHELVES = groupDocRoutes(ENGLISH_DOC_ROUTES);
/** The landing route: an index of the guides rather than one of them. */
const HUB_SLUG = "docs";
const GITHUB_BASE_URL = GITHUB_URL.replace(/\/$/, "");

const setDocumentMeta = (attribute: string, name: string, content: string) => {
  let element = document.querySelector<HTMLMetaElement>(`meta[${attribute}="${name}"]`);
  if (!element) {
    element = document.createElement("meta");
    element.setAttribute(attribute, name);
    document.head.append(element);
  }
  element.setAttribute("content", content);
};

const syncDocsSeoMetadata = (route: DocRoute) => {
  const { canonicalUrl, metadata, title } = createDocsSeoMetadata(route, CHANNEL_BADGE);
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  const samePage = canonical?.getAttribute("href") === canonicalUrl;
  document.title = title;
  for (const [attribute, name, content] of metadata) {
    document.querySelector<HTMLMetaElement>(`meta[${attribute}="${name}"]`)?.setAttribute("content", content);
  }
  document.querySelector<HTMLMetaElement>('meta[property="og:type"]')?.setAttribute("content", "article");
  canonical?.setAttribute("href", canonicalUrl);
  setDocumentMeta("name", "robots", docsRobotsContent(route.noindex === true, IS_PRODUCTION_CHANNEL ? "prod" : "dev"));
  setDocumentMeta("property", "og:locale", route.ogLocale);
  for (const element of document.querySelectorAll('meta[property="og:locale:alternate"]')) element.remove();
  for (const locale of route.ogLocaleAlternates) {
    const element = document.createElement("meta");
    element.setAttribute("property", "og:locale:alternate");
    element.setAttribute("content", locale);
    document.head.append(element);
  }
  if (!samePage) {
    for (const element of document.querySelectorAll('meta[property="article:modified_time"]')) element.remove();
  }
};

const findDocsRoute = (slug: string) => {
  const route = DOC_ROUTES.find((entry) => entry.slug === slug) ?? DOC_ROUTES.at(0);
  if (!route) throw new Error("Docs must define at least one route");
  return route;
};

/**
 * Each guide's HTML is its own lazy chunk (scripts/docs-virtual-module.mjs), so
 * a docs visit downloads the page being read instead of every guide at once.
 *
 * The cache is read synchronously during render, mirroring the workflow-routes
 * preload contract: a page resolved before its first render - the prerendered
 * landing guide, or a hover-warmed neighbour - never flashes empty. Prerender
 * and the client boot both await `preloadDocsHtml` before mounting a docs
 * document (see prerender-entry.tsx and webapp.ts), so hydration always finds
 * the article it is standing on.
 */
const docsHtmlCache = new Map<string, string>();
const docsHtmlPending = new Map<string, Promise<void>>();

const resolveDocsSlug = (slug?: string): string => {
  if (slug) return findDocsRoute(slug).slug;
  if (typeof window === "undefined") return HUB_SLUG;
  return findDocsRoute(readDocsSlugFromPathname(window.location.pathname, APP_BASE_PATH) ?? HUB_SLUG).slug;
};

// The served document already carries the guide it is standing on: importing
// that guide's HTML chunk would fetch the same article a second time, up to
// 14 kB brotli on the largest page, on the path the route mount awaits.
// Adopting the parsed markup instead also makes hydration a guaranteed match,
// because the string React re-applies is the one the parser built. Guides the
// reader navigates to still load their own chunk.
const adoptPrerenderedDocsHtml = () => {
  if (typeof document === "undefined") return;
  const article = document.querySelector(".docs-article[data-markdown-source]");
  if (!article) return;
  const slug = resolveDocsSlug();
  if (article.getAttribute("data-markdown-source") !== findDocsRoute(slug).source) return;
  const fragments = article.querySelectorAll("[data-docs-markdown]");
  docsHtmlCache.set(slug, Array.from(fragments, (fragment) => fragment.innerHTML).join(""));
};

adoptPrerenderedDocsHtml();

const DocsMarkdown = ({ html, id, standfirst }: { html: string; id?: string; standfirst?: boolean }) => (
  <div
    className="docs-markdown"
    data-docs-markdown=""
    data-docs-standfirst={standfirst ? "" : undefined}
    id={id}
    // Committed repository Markdown, rendered to HTML at build time by
    // the same parser that feeds the prerendered page.
    // biome-ignore lint/security/noDangerouslySetInnerHtml: trusted repository Markdown is the page source
    dangerouslySetInnerHTML={{ __html: html }}
  />
);

const DocsArticleContent = ({
  html,
  locale,
  onFiles,
  slug,
}: ComponentProps<typeof DocsConvertPicker> & { html: string; locale?: string }) => {
  const heading = html.indexOf("</h1>");
  if (heading === -1) return <DocsMarkdown html={html} />;
  const titleEnd = heading + "</h1>".length;
  // The 3DS guide explains which files need decompression before offering the picker.
  const intro = slug === "docs/extract-z3ds" ? /^\s*<p\b[^>]*>[\s\S]*?<\/p>/.exec(html.slice(titleEnd)) : null;
  const toolsStart = intro ? titleEnd + intro[0].length : titleEnd;
  return (
    <>
      <DocsMarkdown html={html.slice(0, titleEnd)} id={DOCS_PAGE_TITLE_ID} />
      {intro ? <DocsMarkdown html={intro[0]} standfirst /> : null}
      <DocsConvertPicker onFiles={onFiles} slug={slug} />
      <DocsToolLinks locale={locale} slug={slug} />
      <DocsMarkdown html={html.slice(toolsStart)} standfirst={!intro} />
    </>
  );
};

const preloadDocsHtml = (slug?: string): Promise<void> => {
  const resolved = resolveDocsSlug(slug);
  if (docsHtmlCache.has(resolved)) return Promise.resolve();
  const pending = docsHtmlPending.get(resolved);
  if (pending) return pending;
  const loader = DOC_PAGE_LOADERS[resolved];
  if (!loader) return Promise.resolve();
  logger.trace("Docs page HTML requested", { slug: resolved });
  const load = loader().then(
    (module) => {
      docsHtmlPending.delete(resolved);
      docsHtmlCache.set(resolved, module.html);
      logger.trace("Docs page HTML loaded", { slug: resolved });
    },
    (error) => {
      // Dropped from `pending` so the next navigation to the page retries.
      docsHtmlPending.delete(resolved);
      logger.warn("Docs page HTML failed to load", {
        message: error instanceof Error ? error.message : String(error || ""),
        slug: resolved,
      });
      throw error;
    },
  );
  docsHtmlPending.set(resolved, load);
  return load;
};

/** Fire-and-forget warmup for link hover/focus; failures retry on navigation. */
const warmDocsHtml = (slug: string) => {
  void preloadDocsHtml(slug).catch(() => undefined);
};

const reloadPage = () => window.location.reload();
const holdsNothing = () => false;

/** One guide's HTML, and whether its chunk failed to load. */
const useDocsHtml = (slug: string, active: boolean, holdsWork: () => boolean) => {
  const cached = docsHtmlCache.get(slug);
  const [, forceRender] = useReducer((count: number) => count + 1, 0);
  const [attempt, retry] = useReducer((count: number) => count + 1, 0);
  const [failedSlug, setFailedSlug] = useState<string | null>(null);
  const holdsWorkRef = useLatestRef(holdsWork);
  useEffect(() => {
    if (cached !== undefined) return;
    let live = true;
    preloadDocsHtml(slug).then(
      () => {
        if (!live) return;
        setFailedSlug(null);
        forceRender();
      },
      () => {
        if (!live) return;
        const shown = active && readDocsSlugFromPathname(window.location.pathname, APP_BASE_PATH) === slug;
        // A visible guide can recover from a stale chunk manifest by asking
        // the server for its prerendered route, which carries current assets.
        // That reload drops staged work, and offline it can lose the app too.
        if (shown && navigator.onLine !== false && !holdsWorkRef.current()) {
          logger.debug("Docs page reloads to recover from a failed load", { attempt, slug });
          reloadPage();
          return;
        }
        setFailedSlug(slug);
      },
    );
    return () => {
      live = false;
    };
  }, [active, attempt, cached, holdsWorkRef, slug]);
  return { failed: cached === undefined && failedSlug === slug, html: cached, retry };
};

/** Stands in for an article whose HTML did not load. It shows the requested guide's title. */
const DocsLoadFailed = ({
  onReload,
  onRetry,
  route,
}: {
  onReload: () => void;
  onRetry: () => void;
  route: DocRoute;
}) => {
  const localizer = useUiLocalizer();
  return (
    <article className="docs-article" lang={route.locale}>
      <h1>{route.label}</h1>
      <div lang={localizer.locale}>
        <LoadRetryNotice message={localizer.message("ui.loadFailed.guide")} onReload={onReload} onRetry={onRetry} />
      </div>
    </article>
  );
};

/**
 * True once the reader has changed guide at least once.
 *
 * The article's entrance IS the page transition, and it must not play on the
 * first render: that article is the prerendered document, and fading it in
 * would push the largest paint back by the length of the animation.
 */
const useDocsPageTurned = (slug: string) => {
  const renderedSlug = useRef(slug);
  const turned = useRef(false);
  if (renderedSlug.current !== slug) {
    renderedSlug.current = slug;
    turned.current = true;
  }
  return turned.current;
};

/** One outline entry: label and the weft pick that marks the read one. */
const OutlineLink = ({
  current,
  href,
  label,
  onNavigate,
  read,
}: {
  current: boolean;
  href: string;
  label: string;
  onNavigate?: (event: React.MouseEvent<HTMLAnchorElement>) => void;
  read: boolean;
}) => (
  <a
    aria-current={current ? "true" : undefined}
    className={read ? "is-read" : undefined}
    href={href}
    onClick={onNavigate}
  >
    <span aria-hidden="true" className="warp-pick" />
    {label}
  </a>
);

/**
 * The warp: the lengthwise threads a piece is woven on. A guide's section order
 * is its own structural axis, so the rail carries the outline and marks the
 * section being read with a weft pick crossing the warp line. The introduction
 * counts as the first part, the same way the phone docs bar counts it.
 */
const SectionRail = ({
  activeIndex,
  initializing,
  route,
}: {
  activeIndex: number;
  initializing: boolean;
  route: DocRoute;
}) => {
  const localizer = useUiLocalizer();
  const appBaseUrl = useAppBaseUrl();
  const onThisPage = localizer.message("ui.docs.onThisPage");
  const parts = [{ id: null, label: localizer.message("ui.docs.introduction") }, ...route.sections];
  return (
    <nav aria-label={onThisPage} className={initializing ? "warp-rail is-initializing" : "warp-rail"}>
      <p className="warp-rail-title">
        <span>{shelfTitle(docShelfFor(route.slug), localizer) ?? onThisPage}</span>
        <span className="warp-rail-count">
          {localizer.message("ui.docs.partOf", { current: activeIndex + 2, total: parts.length })}
        </span>
      </p>
      <ol className="warp-rail-list">
        {parts.map((part, index) => (
          <li key={part.id ?? "introduction"}>
            <OutlineLink
              current={index - 1 === activeIndex}
              href={appPathHref(part.id ? `${route.slug}#${part.id}` : route.slug, appBaseUrl)}
              label={part.label}
              onNavigate={
                part.id
                  ? undefined
                  : (event) => {
                      // Scroll without changing the URL fragment; scrollTo honors the page scroll behavior.
                      event.preventDefault();
                      window.scrollTo({ top: 0 });
                    }
              }
              read={index - 1 < activeIndex}
            />
          </li>
        ))}
      </ol>
    </nav>
  );
};

/** Links to the same guide in its other languages; renders nothing for a guide with no translation. */
const DocsLanguageLinks = ({ slug }: { slug: string }) => {
  const localizer = useUiLocalizer();
  const appBaseUrl = useAppBaseUrl();
  const others = docLanguageAlternates(slug).filter((alternate) => alternate.slug !== slug);
  if (others.length === 0) return null;
  const label = localizer.message("ui.docs.languages");
  return (
    <nav aria-label={label} className="docs-crumb">
      <span aria-hidden="true">{`${label}:`}</span>
      {others.map((alternate) => (
        <a
          href={appPathHref(alternate.slug, appBaseUrl)}
          hrefLang={alternate.hreflang}
          key={alternate.slug}
          lang={alternate.hreflang}
          onFocus={() => warmDocsHtml(alternate.slug)}
          onPointerEnter={() => warmDocsHtml(alternate.slug)}
        >
          {DOC_LANGUAGE_NAMES[alternate.hreflang as keyof typeof DOC_LANGUAGE_NAMES] ?? alternate.hreflang}
        </a>
      ))}
    </nav>
  );
};

/** Every page and its opening sentence, grouped by audience and kept in route order. */
const DocsIndex = ({
  currentSlug,
  onShelfToggle,
  openShelves,
}: {
  currentSlug: string;
  onShelfToggle: (title: string, open: boolean) => void;
  openShelves: DocShelfState;
}) => {
  const appBaseUrl = useAppBaseUrl();
  return (
    <nav aria-label="All documentation" className="docs-index">
      {DOC_SHELVES.map((shelf) => {
        const routes = shelf.routes.filter((entry) => entry.slug !== currentSlug);
        return (
          <details
            className="docs-index-shelf"
            key={shelf.title}
            onToggle={(event) => onShelfToggle(shelf.title, event.currentTarget.open)}
            open={openShelves[shelf.title]}
          >
            <summary>
              <h2 className="docs-index-title">{shelf.title}</h2>
              <span className="docs-index-count">{`${routes.length} ${routes.length === 1 ? "page" : "pages"}`}</span>
            </summary>
            <ul>
              {routes.map((entry) => (
                <li key={entry.slug}>
                  <a
                    href={appPathHref(entry.slug, appBaseUrl)}
                    onFocus={() => warmDocsHtml(entry.slug)}
                    onPointerEnter={() => warmDocsHtml(entry.slug)}
                  >
                    <span className="docs-index-label">{entry.label}</span>
                    <span className="docs-index-blurb">{entry.description}</span>
                  </a>
                </li>
              ))}
            </ul>
          </details>
        );
      })}
    </nav>
  );
};

const DocsFaqPreview = () => {
  const appBaseUrl = useAppBaseUrl();
  return (
    <section aria-labelledby="docs-faq-title" className="docs-faq-preview">
      <div className="docs-faq-heading">
        <h2 id="docs-faq-title">Quick answers</h2>
        <a href={appPathHref("docs/faq", appBaseUrl)}>Read the full FAQ</a>
      </div>
      <div className="docs-faq-list">
        <div className="docs-faq-item">
          <h3>Do my files get uploaded?</h3>
          <p>No. The webapp reads, patches, and writes files on your device.</p>
        </div>
        <div className="docs-faq-item">
          <h3>Which patch format should I use?</h3>
          <p>Applying a patch? Use the file you were given. Creating one? BPS is a good cartridge default.</p>
        </div>
        <div className="docs-faq-item">
          <h3>Why does my ROM not match?</h3>
          <p>The region, revision, header, byte order, archive entry, or patch order differs from the author's file.</p>
        </div>
      </div>
    </section>
  );
};

/** One end-of-guide step: the direction it goes, and the page it lands on. */
const OnwardLink = ({
  audience,
  direction,
  route,
}: {
  audience: DocsAudience;
  direction: "next" | "previous";
  route: { label: string; slug: string };
}) => {
  const localizer = useUiLocalizer();
  const appBaseUrl = useAppBaseUrl();
  const directionLabel = localizer.message(direction === "next" ? "ui.docs.next" : "ui.docs.previous");
  return (
    <a
      aria-label={`${directionLabel}: ${docsLabelFor(route, audience)}`}
      className="docs-step"
      data-direction={direction}
      href={appPathHref(route.slug, appBaseUrl)}
      onClick={(event) => {
        // Soft navigation replaces the page under this footer link; land on the new page.
        if (!(event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey))
          focusMainLanding();
      }}
      onFocus={() => warmDocsHtml(route.slug)}
      onPointerEnter={() => warmDocsHtml(route.slug)}
    >
      {direction === "previous" ? <ChevronLeft aria-hidden="true" /> : null}
      <span className="docs-step-copy">
        <small>{directionLabel}</small> <b>{docsLabelFor(route, audience)}</b>
      </span>
      {direction === "next" ? <ChevronRight aria-hidden="true" /> : null}
    </a>
  );
};

/**
 * The end of the guide: the way on, the way back, and (on phones, where the
 * sidebar is not there to glance at) the way back up.
 *
 * The pair follows the sidebar's order for the reader's audience. A guide
 * that closes on a hand-written onward link still keeps it - that link says why
 * to go somewhere, and these two say where you are in the sequence.
 */
const ArticleEnd = ({ onSelectTab, slug }: { onSelectTab?: (id: string) => void; slug: string }) => {
  const localizer = useUiLocalizer();
  const route = findDocsRoute(slug);
  const [audience] = useDocsAudience(slug);
  const { next, previous } = docsNeighbours(slug, audience);
  return (
    <footer className="docs-footer">
      <nav aria-label={localizer.message("ui.docs.guidePages")} className="docs-onward">
        {previous ? (
          <OnwardLink audience={audience} direction="previous" route={previous} />
        ) : (
          <span className="docs-step-gap" />
        )}
        {/* Scroll without changing the URL fragment; scrollTo honors the page scroll behavior. */}
        <button className="docs-to-top" onClick={() => window.scrollTo({ top: 0 })} type="button">
          <ArrowUpToLine aria-hidden="true" />
          {localizer.message("ui.docs.backToTop")}
        </button>
        {next ? <OnwardLink audience={audience} direction="next" route={next} /> : <span className="docs-step-gap" />}
      </nav>
      {route.editable === false ? null : (
        <a
          className="docs-source-link"
          href={`${GITHUB_BASE_URL}/edit/main/${route.source}`}
          rel="noreferrer"
          target="_blank"
        >
          {localizer.message("ui.docs.suggestChanges")}
        </a>
      )}
      {onSelectTab ? (
        <RelatedStrip entryKey={route.englishSlug ?? route.slug} locale={route.locale} onSelectTab={onSelectTab} />
      ) : null}
    </footer>
  );
};

const readDocsHighlight = (routeSlug?: string) => {
  if (typeof window === "undefined") return { query: "", sectionId: null };
  const url = new URL(window.location.href);
  if (routeSlug && !url.pathname.replace(/\/$/, "").endsWith(`/${routeSlug}`)) {
    return { query: "", sectionId: null };
  }
  return {
    query: url.searchParams.get("highlight") ?? "",
    sectionId: url.hash ? decodeURIComponent(url.hash.slice(1)) : null,
  };
};

const clearDocsHighlightParam = () => {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has("highlight")) return;
  url.searchParams.delete("highlight");
  window.history.replaceState(window.history.state, "", url);
};

const DOCS_COPY_LABELS = { copied: "ui.docs.copied", failed: "ui.docs.copyFailed" } as const;

const setDocsCopyState = (
  button: HTMLButtonElement,
  state: keyof typeof DOCS_COPY_LABELS | null,
  localizer: Localizer,
) => {
  if (state) button.dataset.copyState = state;
  else delete button.dataset.copyState;
  const name = localizer.message(state ? DOCS_COPY_LABELS[state] : "ui.docs.copyCode");
  const label = button.querySelector<HTMLElement>("[data-docs-copy-label]");
  if (label) label.textContent = state ? name : "";
  button.title = name;
  button.setAttribute("aria-label", name);
};

const startsAtOrAfterHeading = (element: Element, heading: Element | null) =>
  !heading ||
  heading === element ||
  Boolean(heading.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING);

const startsBeforeNextHeading = (element: Element, nextHeading: Element | null | undefined) =>
  !nextHeading ||
  nextHeading === element ||
  Boolean(nextHeading.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_PRECEDING);

const collectSectionTextNodes = (article: HTMLElement, sectionId: string | null): Text[] => {
  const heading = sectionId ? document.getElementById(sectionId) : null;
  const nextHeading = heading
    ? [...article.querySelectorAll("h2")].find(
        (candidate) => heading.compareDocumentPosition(candidate) & Node.DOCUMENT_POSITION_FOLLOWING,
      )
    : null;
  const textNodes: Text[] = [];
  const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const textNode = node as Text;
    const parent = textNode.parentElement;
    if (parent && startsAtOrAfterHeading(parent, heading) && startsBeforeNextHeading(parent, nextHeading))
      textNodes.push(textNode);
    node = walker.nextNode();
  }
  return textNodes;
};

const highlightDocsTerm = (article: HTMLElement, query: string, sectionId: string | null) => {
  for (const mark of article.querySelectorAll("mark.docs-search-highlight")) {
    mark.replaceWith(document.createTextNode(mark.textContent ?? ""));
  }
  const textNodes = collectSectionTextNodes(article, sectionId);
  // An exact flag or phrase anywhere in the section beats an earlier fuzzy word.
  const literal = textNodes.find((textNode) => findSearchLiteral(textNode.nodeValue ?? "", query));
  for (const textNode of literal ? [literal] : textNodes) {
    const match = findSearchToken(textNode.nodeValue ?? "", query);
    if (!match) continue;
    const mark = document.createElement("mark");
    mark.className = "docs-search-highlight";
    const range = document.createRange();
    range.setStart(textNode, match.index);
    range.setEnd(textNode, match.index + match.text.length);
    range.surroundContents(mark);
    return mark;
  }
  return null;
};

const useShownRoute = (targetRoute: DocRoute, ready: boolean, failed: boolean): DocRoute => {
  // A navigation keeps the current article, rails, outline, and metadata while
  // the new HTML chunk downloads. The reader stays on that guide until the new
  // one can paint whole.
  const lastReadyRoute = useRef(targetRoute);
  if (ready) lastReadyRoute.current = targetRoute;
  // Without its article a guide has no sections to outline or jump to.
  const failedRoute = useMemo(() => (failed ? { ...targetRoute, sections: [] } : null), [failed, targetRoute]);
  return failedRoute ?? (ready ? targetRoute : lastReadyRoute.current);
};

const DocsPage = ({
  active,
  holdsWork = holdsNothing,
  onConvertFiles,
  onReload = reloadPage,
  onSelectTab,
  slug,
}: {
  active: boolean;
  /** Whether a reload would drop files or unsaved changes in any tool. */
  holdsWork?: () => boolean;
  onConvertFiles?: (files: File[]) => Promise<void>;
  onReload?: () => void;
  onSelectTab?: (id: string) => void;
  slug: string;
}) => {
  const localizer = useUiLocalizer();
  const targetRoute = findDocsRoute(slug);
  const { failed, html: targetHtml, retry } = useDocsHtml(targetRoute.slug, active, holdsWork);
  const route = useShownRoute(targetRoute, targetHtml !== undefined, failed);
  const routeHtml = docsHtmlCache.get(route.slug) ?? "";
  const hub = route.slug === HUB_SLUG;
  // One subscription for the page: the desktop rail and the phone docs bar
  // use the same active section.
  const { activeIndex, initializing } = useReadingProgress(route.sections, active);
  const pageTurned = useDocsPageTurned(route.slug);
  const { onShelfToggle, openShelves } = useDocShelfState(DOC_SHELVES);
  const assetBaseUrl = useRomWeaverAssetBaseUrl();
  const appBaseUrl = useAppBaseUrl();
  const initialHighlight = readDocsHighlight();
  const [highlightQuery, setHighlightQuery] = useState(initialHighlight.query);
  const [highlightSection, setHighlightSection] = useState<string | null>(initialHighlight.sectionId);
  // Starts on the base the guides are authored against, which is what the
  // served document was rendered with, so hydration has nothing to reconcile.
  // The deployment's own base applies after mount, and only re-renders the
  // guides where the two differ.
  const [sampleBase, setSampleBase] = useState(AUTHORED_SAMPLE_BASE);
  const html = useMemo(
    () => rebaseRootUrls(retargetSampleUrls(routeHtml, sampleBase), appBaseUrl),
    [appBaseUrl, routeHtml, sampleBase],
  );
  useEffect(() => {
    if (!(active && html)) return undefined;
    const article = document.querySelector<HTMLElement>(".docs-article");
    if (!article) return undefined;
    const timers = new Map<HTMLButtonElement, ReturnType<typeof setTimeout>>();
    const buttons = [...article.querySelectorAll<HTMLElement>("[data-docs-copy-container]")].map((container) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "docs-copy-button";
      button.dataset.docsCopy = "";
      button.innerHTML =
        '<svg aria-hidden="true" class="docs-copy-icon" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" viewBox="0 0 24 24"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"></rect><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"></path></svg><svg aria-hidden="true" class="docs-copy-check" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" viewBox="0 0 24 24"><path d="m20 6-11 11-5-5"></path></svg><span class="sr-only" data-docs-copy-label aria-live="polite"></span>';
      setDocsCopyState(button, null, localizer);
      container.prepend(button);
      return button;
    });
    const scheduleReset = (button: HTMLButtonElement, delay: number) => {
      const previous = timers.get(button);
      if (previous) clearTimeout(previous);
      const timer = setTimeout(() => {
        timers.delete(button);
        setDocsCopyState(button, null, localizer);
      }, delay);
      timers.set(button, timer);
    };
    const handlers = buttons.map((button) => {
      const handleClick = () => {
        const value = button.closest(".docs-code-block")?.querySelector("code")?.textContent ?? "";
        if (!value) return;
        copyToClipboard(value).then(
          () => {
            setDocsCopyState(button, "copied", localizer);
            scheduleReset(button, 1100);
          },
          (error) => {
            logger.trace("Documentation code copy failed", { message: String(error) });
            setDocsCopyState(button, "failed", localizer);
            scheduleReset(button, 1600);
          },
        );
      };
      button.addEventListener("click", handleClick);
      return () => button.removeEventListener("click", handleClick);
    });
    return () => {
      for (const cleanup of handlers) cleanup();
      for (const timer of timers.values()) clearTimeout(timer);
      for (const button of buttons) button.remove();
    };
  }, [active, html, localizer]);
  useEffect(() => {
    if (!active) {
      setDocumentMeta("name", "robots", IS_PRODUCTION_CHANNEL ? "index, follow" : "noindex, nofollow");
      return;
    }
    syncDocsSeoMetadata(route);
  }, [active, route]);
  useEffect(() => setSampleBase(assetBaseUrl || AUTHORED_SAMPLE_BASE), [assetBaseUrl]);
  const highlight = readDocsHighlight(route.slug);
  useEffect(() => {
    if (!active) return;
    setHighlightQuery(highlight.query);
    setHighlightSection(highlight.sectionId);
  }, [active, highlight.query, highlight.sectionId]);
  useEffect(() => {
    if (!(active && highlightQuery && html)) return;
    const article = document.querySelector<HTMLElement>(".docs-article");
    if (!article) return;
    const mark = highlightDocsTerm(article, highlightQuery, highlightSection);
    const frame = window.requestAnimationFrame(() => {
      (mark ?? (highlightSection ? document.getElementById(highlightSection) : null))?.scrollIntoView({
        block: "center",
      });
      clearDocsHighlightParam();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [active, highlightQuery, highlightSection, html]);
  useEffect(() => {
    if (!(active && html && window.location.hash)) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(decodeURIComponent(window.location.hash.slice(1)))?.scrollIntoView({ block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [active, html]);
  return (
    <div className="docs-workbench" id="main">
      {/* Keyed on the route so moving to another guide closes its overlays,
          rather than leaving them open over a guide they no longer describe. */}
      {active ? <DocsBar activeIndex={activeIndex} key={route.slug} route={route} /> : null}
      <div className={route.sections.length > 0 ? "docs-layout" : "docs-layout docs-layout-full"}>
        {route.sections.length > 0 ? (
          <div className="docs-rails">
            <SectionRail activeIndex={activeIndex} initializing={initializing} route={route} />
          </div>
        ) : null}
        <section className="docs-panel">
          {hub ? null : (
            <nav aria-label={localizer.message("ui.docs.breadcrumb")} className="docs-crumb">
              <a href={appPathHref(HUB_SLUG, appBaseUrl)}>{localizer.message("ui.nav.docs")}</a>
              <span aria-hidden="true">/</span>
              <span>{shelfTitle(docShelfFor(route.slug), localizer)}</span>
            </nav>
          )}
          <DocsLanguageLinks slug={route.slug} />
          {failed ? (
            <DocsLoadFailed onReload={onReload} onRetry={retry} route={route} />
          ) : (
            /* Keyed on the route so a guide switch remounts the article and
              replays its entrance - that animation IS the page transition. */
            <article
              className="docs-article"
              key={route.slug}
              lang={route.locale}
              translate="yes"
              data-markdown-source={route.source}
              data-page-turn={pageTurned ? "true" : undefined}
            >
              <DocsArticleContent
                html={html}
                locale={route.locale}
                onFiles={onConvertFiles}
                slug={route.englishSlug ?? route.slug}
              />
            </article>
          )}
          {hub ? <DocsFaqPreview /> : null}
          {hub ? <DocsIndex currentSlug={route.slug} onShelfToggle={onShelfToggle} openShelves={openShelves} /> : null}
          <ArticleEnd onSelectTab={onSelectTab} slug={route.slug} />
        </section>
      </div>
    </div>
  );
};

export { DocsArticleContent, DocsPage, preloadDocsHtml };
