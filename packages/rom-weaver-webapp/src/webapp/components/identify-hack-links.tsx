import { ExternalLink, Globe, Search } from "lucide-react";
import { Drawer } from "../../public/react/components/ds/drawer.tsx";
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
 * A closed card section like Properties, so it must render inside a card. Its header
 * links each site by icon, and the body has one named row per link. A search
 * link carries a magnifier in both places.
 */
const IdentifyHackLinks = ({ matches }: { matches: readonly ParsedIdentifyTitleMatch[] }) => {
  const localizer = useUiLocalizer();
  const linksByUrl = new Map(matches.flatMap((match) => match.hackLinks ?? []).map((link) => [link.url, link]));
  if (!linksByUrl.size) return null;
  const links = [...linksByUrl.values()];
  const isOnlyLinkTo = (site: string) => links.filter((link) => link.site === site).length === 1;
  const searchOnly = links.every(({ kind }) => kind === "search");
  const heading = localizer.message(searchOnly ? "ui.identify.hackSearch" : "ui.identify.hackLinks");
  // The label names the game, which tells two links to one site apart.
  const rowName = ({ label, site }: (typeof links)[number]) => (isOnlyLinkTo(site) ? site : `${site} - ${label}`);
  const HeadingIcon = searchOnly ? Search : Globe;
  return (
    <Drawer
      action={
        <span className="identify-hack-shortcuts">
          {links.map((link) => {
            // An icon alone does not say that it opens a search, so the name does.
            const name = link.kind === "search" ? `${link.site} - ${link.label}` : rowName(link);
            return (
              <a aria-label={name} href={link.url} key={link.url} rel="noreferrer" target="_blank" title={name}>
                <SiteIcon site={link.site} />
                {link.kind === "search" ? <Search aria-hidden="true" className="identify-hack-badge" /> : null}
              </a>
            );
          })}
        </span>
      }
      bodyClassName="identify-hack-rows"
      className="identify-hack-links"
      integrated
      label={heading}
      labelIcon={<HeadingIcon aria-hidden="true" />}
    >
      <ul aria-label={heading}>
        {links.map((link) => {
          const OutIcon = link.kind === "search" ? Search : ExternalLink;
          return (
            <li key={link.url}>
              <a href={link.url} rel="noreferrer" target="_blank">
                <SiteIcon site={link.site} />
                <span>{rowName(link)}</span>
                <OutIcon aria-hidden="true" className="identify-hack-out" />
              </a>
            </li>
          );
        })}
      </ul>
    </Drawer>
  );
};

export { IdentifyHackLinks };
