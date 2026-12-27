// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import rust from "../../../../crates/rom-weaver-cli/src/identify_hack_links.rs?raw";
import seed from "../../../../data/rom-hack-links-seed.json";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import type { ParsedIdentifyHackLink } from "../../src/types/identify.ts";
import { IdentifyHackLinks } from "../../src/webapp/components/identify-hack-links.tsx";

const link = (site: string, label: string, kind: ParsedIdentifyHackLink["kind"] = "direct") => ({
  kind,
  label,
  site,
  url: `https://example.com/${encodeURIComponent(label)}`,
});

const renderLinks = (...hackLinks: ParsedIdentifyHackLink[]) =>
  render(
    <RomWeaverSettingsProvider>
      <IdentifyHackLinks matches={[{ hackLinks, name: "Game", platform: "Platform" }]} />
    </RomWeaverSettingsProvider>,
  );
const linkNames = () => screen.getAllByRole("link").map((anchor) => anchor.textContent);

describe("IdentifyHackLinks", () => {
  it("names each site once, without the game", () => {
    renderLinks(link("Romhacking.net", "Game: hacks"), link("SMW Central", "Game hacks"));
    expect(linkNames()).toEqual(["Romhacking.net", "SMW Central"]);
    expect(screen.getByRole("list", { name: "ROM hack websites" })).toBeTruthy();
  });

  it("adds the game to links that share a site", () => {
    renderLinks(
      link("Romhacking.net", "Game 1: hacks"),
      link("Romhacking.net", "Game 2: hacks"),
      link("Sonic Retro", "Sonic hacks"),
    );
    expect(linkNames()).toEqual(["Romhacking.net - Game 1: hacks", "Romhacking.net - Game 2: hacks", "Sonic Retro"]);
  });

  it("says that the links are searches only when all of them are", () => {
    const search = link("ROMhack Plaza", "Search for Game", "search");
    const { unmount } = renderLinks(search);
    expect(screen.getByRole("list", { name: "Search for ROM hacks" })).toBeTruthy();
    unmount();
    renderLinks(search, link("Romhacking.net", "Game: hacks"));
    expect(screen.getByRole("list", { name: "ROM hack websites" })).toBeTruthy();
  });

  // The icons are keyed by the site names that the Rust lookup and the seed produce.
  it("has an icon for every known site except Metroid Construction", () => {
    const rustSites = [...rust.matchAll(/_SITE: &str = "([^"]+)"/g)].map((match) => match[1] ?? "");
    const sites = [...new Set([...rustSites, ...seed.hubs.map(({ site }) => site)])];
    expect(rustSites).toHaveLength(2);
    renderLinks(...sites.map((site) => link(site, site)));
    const withoutIcon = screen.getAllByRole("link").filter((anchor) => !anchor.querySelector("img"));
    expect(withoutIcon.map((anchor) => anchor.textContent)).toEqual(["Metroid Construction"]);
  });
});
