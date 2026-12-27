// @vitest-environment happy-dom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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

const renderClosed = (...hackLinks: ParsedIdentifyHackLink[]) =>
  render(
    <RomWeaverSettingsProvider>
      <IdentifyHackLinks matches={[{ hackLinks, name: "Game", platform: "Platform" }]} />
    </RomWeaverSettingsProvider>,
  );
const renderLinks = (...hackLinks: ParsedIdentifyHackLink[]) => {
  const result = renderClosed(...hackLinks);
  fireEvent.click(screen.getByRole("button"));
  return result;
};
const linkNames = () => screen.getAllByRole("link").map((anchor) => anchor.textContent);

describe("IdentifyHackLinks", () => {
  it("starts closed, showing how many links it holds", () => {
    renderClosed(link("Romhacking.net", "Game: hacks"), link("SMW Central", "Game hacks"));
    const head = screen.getByRole("button", { name: /ROM hack websites\s*2 links/ });
    expect(head.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    fireEvent.click(head);
    expect(head.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getAllByRole("link")).toHaveLength(2);
  });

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

  // The Rust lookup adds the first two sites. The rest come from the seed.
  it("has an icon for every known site except Metroid Construction", () => {
    const sites = new Set(["Romhacking.net", "ROMhack Plaza", ...seed.hubs.map(({ site }) => site)]);
    renderLinks(...[...sites].map((site) => link(site, site)));
    const withoutIcon = screen.getAllByRole("link").filter((anchor) => !anchor.querySelector("img"));
    expect(withoutIcon.map((anchor) => anchor.textContent)).toEqual(["Metroid Construction"]);
  });
});
