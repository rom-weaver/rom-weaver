import { ExternalLink, Globe } from "lucide-react";
import { Drawer, DrawerReadout } from "../../public/react/components/ds/drawer.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import type { ParsedIdentifyTitleMatch } from "../../types/identify.ts";
import romhackPlazaIcon from "../assets/hack-sites/romhack-plaza.png?inline";
import romhackingIcon from "../assets/hack-sites/romhacking-net.png?inline";
import smwCentralIcon from "../assets/hack-sites/smw-central.png?inline";
import sonicRetroIcon from "../assets/hack-sites/sonic-retro.png?inline";

// Keyed by the `site` names in crates/rom-weaver-cli/src/identify_hack_links.rs and
// data/rom-hack-links-seed.json. A site without an entry shows a globe.
const SITE_ICONS = new Map([
  ["Romhacking.net", romhackingIcon],
  ["ROMhack Plaza", romhackPlazaIcon],
  ["SMW Central", smwCentralIcon],
  ["Sonic Retro", sonicRetroIcon],
]);

const SiteIcon = ({ site }: { site: string }) => {
  const icon = SITE_ICONS.get(site);
  return icon ? <img alt="" height={16} src={icon} width={16} /> : <Globe aria-hidden="true" size={16} />;
};

/**
 * Links from the matched titles to their ROM hack website pages, or to site searches.
 * A closed card section like Checks, one row per link, so it must render inside a card.
 */
const IdentifyHackLinks = ({ matches }: { matches: readonly ParsedIdentifyTitleMatch[] }) => {
  const localizer = useUiLocalizer();
  const linksByUrl = new Map(matches.flatMap((match) => match.hackLinks ?? []).map((link) => [link.url, link]));
  if (!linksByUrl.size) return null;
  const links = [...linksByUrl.values()];
  const isOnlyLinkTo = (site: string) => links.filter((link) => link.site === site).length === 1;
  const heading = localizer.message(
    links.every(({ kind }) => kind === "search") ? "ui.identify.hackSearch" : "ui.identify.hackLinks",
  );
  return (
    <Drawer
      bodyClassName="identify-hack-rows"
      className="identify-hack-links"
      integrated
      label={heading}
      labelIcon={<Globe aria-hidden="true" />}
      readouts={
        <DrawerReadout>{localizer.message("ui.identify.hackLinkCount", { count: links.length })}</DrawerReadout>
      }
    >
      <ul aria-label={heading}>
        {links.map(({ label, site, url }) => (
          <li key={url}>
            <a href={url} rel="noreferrer" target="_blank">
              <SiteIcon site={site} />
              {/* The label names the game, which tells two links to one site apart. */}
              <span>{isOnlyLinkTo(site) ? site : `${site} - ${label}`}</span>
              <ExternalLink aria-hidden="true" className="identify-hack-out" />
            </a>
          </li>
        ))}
      </ul>
    </Drawer>
  );
};

export { IdentifyHackLinks };
