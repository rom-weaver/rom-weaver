import { ArrowRight } from "lucide-react";
import { Fragment } from "react";
import { resolveGuidedSampleHref } from "../../public/react/guided-sample-start.ts";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { RELATED_LINKS } from "../related-links.ts";
import {
  appendCreatorMode,
  appendRequestedOutput,
  appPathHref,
  ALPHA_WORKFLOW_VIEWS,
  VIEW_TO_ROUTE_SLUG,
} from "../app-routes.ts";
import { useAppBaseUrl } from "../use-app-base-url.ts";

const DocsToolLinks = ({ locale, slug }: { locale?: string; slug: string }) => {
  const localizer = useUiLocalizer();
  const appBaseUrl = useAppBaseUrl();
  const tools = RELATED_LINKS[slug]?.tools ?? [];
  if (tools.length === 0) return null;
  const label = localizer.message("ui.docs.tools");
  return (
    <nav aria-label={label} className="related-strip docs-tools" lang={localizer.locale}>
      <span className="related-hint">{label}</span>
      <ul>
        {tools.map((tool) => {
          // Keep alpha links in the static markup; CSS follows the boot-time setting.
          const alpha = ALPHA_WORKFLOW_VIEWS.has(tool.view) ? "true" : undefined;
          return (
            <Fragment key={tool.view}>
              <li data-alpha={alpha}>
                <a
                  className="btn ghost docs-tool"
                  href={appendRequestedOutput(
                    appendCreatorMode(
                      appPathHref(tool.entry ?? VIEW_TO_ROUTE_SLUG[tool.view], appBaseUrl, locale),
                      tool.mode,
                    ),
                    tool.output,
                  )}
                >
                  {localizer.message(tool.labelId)}
                  <ArrowRight aria-hidden="true" size={14} />
                </a>
              </li>
              {tool.sample ? (
                <li data-alpha={alpha}>
                  <a
                    className="btn ghost docs-tool docs-tool-sample"
                    href={resolveGuidedSampleHref(appBaseUrl, tool.sample.guide, locale)}
                  >
                    {localizer.message(tool.sample.labelId)}
                    <ArrowRight aria-hidden="true" size={14} />
                  </a>
                </li>
              ) : null}
            </Fragment>
          );
        })}
      </ul>
    </nav>
  );
};

export { DocsToolLinks };
