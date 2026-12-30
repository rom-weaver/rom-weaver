/**
 * The per-page social cards: which routes get one, and the page each is drawn from.
 * `generate-channel-icons.mjs` rasterizes them as PNG, which every link-preview crawler reads.
 */

import fs from "node:fs";
import path from "node:path";
import { DOC_SOURCES } from "../src/webapp/docs-routing.mjs";
import { escapeHtml } from "../src/webapp/escape-html.mjs";
import {
  createLocalizedWorkflowRoute,
  hasRouteSocialCard,
  ROUTE_SOCIAL_CARD_SIZE,
  routeSocialCardPath,
  SITE_NAME,
  WHATS_NEW_ROUTE,
  WORKFLOW_ENTRY_ROUTES,
  WORKFLOW_LOCALES,
  WORKFLOW_SEO_ROUTES,
} from "../src/webapp/workflow-seo.mjs";

const docsDirectory = path.resolve(import.meta.dirname, "../../../docs");
const GUIDE_LABELS = { de: "Anleitung", en: "Guide", es: "Guía", fr: "Guide", id: "Panduan", "pt-BR": "Guia" };

const readGuideTitle = (file) => {
  const heading = /^# (.+)$/m.exec(fs.readFileSync(path.join(docsDirectory, file), "utf8"));
  if (!heading) throw new Error(`docs/${file} has no title for its social card`);
  return heading[1].replaceAll("`", "").trim();
};

/** Every page with a card of its own, as `{ label, lang, path, title }`. */
const workflowSocialCards = () => [...Object.values(WORKFLOW_SEO_ROUTES), ...Object.values(WORKFLOW_ENTRY_ROUTES)];

export const readRouteSocialCards = () => [
  ...workflowSocialCards()
    .filter(({ slug }) => hasRouteSocialCard(slug))
    .map(({ slug, title }) => ({
      label: "Free online tool",
      lang: "en",
      path: routeSocialCardPath(slug),
      title: title.replace(` | ${SITE_NAME}`, ""),
    })),
  ...WORKFLOW_LOCALES.flatMap((locale) =>
    workflowSocialCards()
      .filter(({ slug }) => hasRouteSocialCard(slug))
      .map((route) => {
        const localized = createLocalizedWorkflowRoute(route, locale.code);
        return {
          label: locale.badge,
          lang: locale.htmlLang,
          path: routeSocialCardPath(localized.slug),
          title: localized.title.replace(` | ${SITE_NAME}`, ""),
        };
      }),
  ),
  {
    label: "Release notes",
    lang: "en",
    path: routeSocialCardPath(WHATS_NEW_ROUTE.slug),
    title: WHATS_NEW_ROUTE.title.replace(` | ${SITE_NAME}`, ""),
  },
  ...DOC_SOURCES.filter(({ slug }) => hasRouteSocialCard(slug)).map(({ file, locale = "en", slug }) => ({
    label: GUIDE_LABELS[locale],
    lang: locale,
    path: routeSocialCardPath(slug),
    title: readGuideTitle(file),
  })),
];

// Long titles step down so every one fits in the card's three lines.
const titleSize = (title) => (title.length > 60 ? 64 : title.length > 36 ? 76 : 92);

/** The page a card is a screenshot of. `brandMark` is SVG source. */
export const renderRouteSocialCardHtml = ({ label, lang, title }, { accentColor, brandMark }) => {
  const { height, width } = ROUTE_SOCIAL_CARD_SIZE;
  const mark = `data:image/svg+xml;base64,${Buffer.from(brandMark).toString("base64")}`;
  return `<!doctype html><html lang="${lang}"><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
body{background:#fbf8f2;border-left:24px solid ${accentColor};color:#20282d;display:flex;flex-direction:column;font-family:system-ui,sans-serif;height:${height}px;justify-content:space-between;padding:64px 72px;width:${width}px}
header,footer{align-items:center;display:flex;font-size:34px;font-weight:600;justify-content:space-between}
.brand{align-items:center;display:flex;font-size:44px;font-weight:800;gap:20px}
img{height:72px;width:72px}
h1{font-size:${titleSize(title)}px;font-weight:800;letter-spacing:-.02em;line-height:1.1;text-wrap:balance}
footer{color:#59636a}
</style><header><span class="brand"><img alt="" src="${mark}">${SITE_NAME}</span><span>${escapeHtml(label)}</span></header><h1>${escapeHtml(title)}</h1><footer>rom-weaver.com</footer></html>`;
};
