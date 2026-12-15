import { ArrowRight } from "lucide-react";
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

const DocsToolLinks = ({ slug }: { slug: string }) => {
  const localizer = useUiLocalizer();
  const appBaseUrl = useAppBaseUrl();
  const tools = RELATED_LINKS[slug]?.tools ?? [];
  if (tools.length === 0) return null;
  const label = localizer.message("ui.docs.tools");
  return (
    <nav aria-label={label} className="related-strip docs-tools" lang={localizer.locale}>
      <span className="related-hint">{label}</span>
      <ul>
        {tools.map((tool) => (
          // Keep alpha links in the static markup; CSS follows the boot-time setting.
          <li data-alpha={ALPHA_WORKFLOW_VIEWS.has(tool.view) ? "true" : undefined} key={tool.view}>
            <a
              className="btn ghost docs-tool"
              href={appendRequestedOutput(
                appendCreatorMode(appPathHref(tool.entry ?? VIEW_TO_ROUTE_SLUG[tool.view], appBaseUrl), tool.mode),
                tool.output,
              )}
            >
              {localizer.message(tool.labelId)}
              <ArrowRight aria-hidden="true" size={14} />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
};

export { DocsToolLinks };
