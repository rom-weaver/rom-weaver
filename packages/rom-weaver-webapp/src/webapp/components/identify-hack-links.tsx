import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import type { ParsedIdentifyTitleMatch } from "../../types/identify.ts";

/** Links from the matched titles to their ROM hack website pages, or to site searches. */
const IdentifyHackLinks = ({ matches }: { matches: readonly ParsedIdentifyTitleMatch[] }) => {
  const localizer = useUiLocalizer();
  const linksByUrl = new Map(matches.flatMap((match) => match.hackLinks ?? []).map((link) => [link.url, link]));
  if (!linksByUrl.size) return null;
  return (
    <nav aria-label={localizer.message("ui.identify.hackLinks")} className="identify-hack-links">
      <div className="ck-group-head">{localizer.message("ui.identify.hackLinks")}</div>
      <ul>
        {[...linksByUrl.values()].map(({ label, site, url }) => (
          <li key={url}>
            <a className="rel-link" href={url} rel="noreferrer" target="_blank">
              {site} - {label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
};

export { IdentifyHackLinks };
