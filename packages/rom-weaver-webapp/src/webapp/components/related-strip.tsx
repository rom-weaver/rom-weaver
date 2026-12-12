import {
  appendCreatorMode,
  appendRequestedOutput,
  appPathHref,
  ALPHA_WORKFLOW_VIEWS,
  VIEW_TO_ROUTE_SLUG,
} from "../app-routes.ts";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { DOC_SOURCES } from "../docs-routing.mjs";
import { RELATED_LINKS } from "../related-links.ts";
import { useAppBaseUrl } from "../use-app-base-url.ts";

type RelatedStripProps = {
  /** A `WebappView` id (workflow result) or a docs slug (guide tools). */
  entryKey: string;
  /** The same handler the nav uses to switch tabs; never resolved here. */
  onSelectTab: (id: string) => void;
};

/**
 * "What's next" strip: up to two tool rows and one guide row. Tool rows switch
 * the app's own tab through `onSelectTab`; task and guide rows are plain links so the
 * document-level soft-navigation listener (see `webapp.ts`) picks them up.
 *
 * Alpha rows are marked `data-alpha` and hidden by CSS, so the markup MUST NOT
 * branch on the alpha setting. The prerendered HTML must match every client's
 * first render (see readHydrationAlphaToolsEnabled in webapp.ts).
 */
const RelatedStrip = ({ entryKey, onSelectTab }: RelatedStripProps) => {
  const localizer = useUiLocalizer();
  const appBaseUrl = useAppBaseUrl();
  const entry = RELATED_LINKS[entryKey];
  const tools = entry?.tools ?? [];
  const guideRoute = entry?.guide ? DOC_SOURCES.find((route) => route.slug === entry.guide?.slug) : undefined;
  if (tools.length === 0 && !guideRoute) return null;
  return (
    <nav aria-label={localizer.message("ui.related.heading")} className="related-strip">
      <ul>
        {tools.map((tool) => {
          const label = (
            <>
              <span className="related-kind mono">{localizer.message("ui.related.kindTool")}</span>
              <span className="related-label">{localizer.message(tool.labelId)}</span>
              <span className="related-hint">{localizer.message(tool.hintId ?? "ui.related.hintTool")}</span>
            </>
          );
          return (
            <li data-alpha={ALPHA_WORKFLOW_VIEWS.has(tool.view) ? "true" : undefined} key={tool.view}>
              {tool.entry || tool.mode || tool.output ? (
                <a
                  className="related-row related-row-tool"
                  href={appendRequestedOutput(
                    appendCreatorMode(appPathHref(tool.entry ?? VIEW_TO_ROUTE_SLUG[tool.view], appBaseUrl), tool.mode),
                    tool.output,
                  )}
                >
                  {label}
                </a>
              ) : (
                <button className="related-row related-row-tool" onClick={() => onSelectTab(tool.view)} type="button">
                  {label}
                </button>
              )}
            </li>
          );
        })}
        {guideRoute ? (
          <li>
            <a className="related-row related-row-guide" href={appPathHref(guideRoute.slug, appBaseUrl)}>
              <span className="related-kind mono">{localizer.message("ui.related.kindGuide")}</span>
              <span className="related-label">{guideRoute.label}</span>
              <span className="related-hint">{localizer.message("ui.related.hintGuide")}</span>
            </a>
          </li>
        ) : null}
      </ul>
    </nav>
  );
};

export { RelatedStrip };
