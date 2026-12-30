// @vitest-environment happy-dom
import { fireEvent, render, screen, within } from "@testing-library/react";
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
/** The links in the body's rows, not the icon links in the header. */
const rowLinks = () => within(screen.getByRole("list")).getAllByRole("link");
const headerNames = () => screen.getAllByRole("link").map((anchor) => anchor.getAttribute("aria-label"));
const linkNames = () => rowLinks().map((anchor) => anchor.textContent);

describe("IdentifyHackLinks", () => {
  it("starts closed, with an icon link for each site in the header", () => {
    renderClosed(link("Romhacking.net", "Game: hacks"), link("SMW Central", "Game hacks"));
    const head = screen.getByRole("button", { name: "ROM hack websites" });
    expect(head.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("list")).toBeNull();
    expect(headerNames()).toEqual(["Romhacking.net", "SMW Central"]);
    fireEvent.click(head);
    expect(head.getAttribute("aria-expanded")).toBe("true");
    expect(rowLinks()).toHaveLength(2);
  });

  it("marks only the search links as searches", () => {
    const { container } = renderClosed(
      link("Romhacking.net", "Game: hacks"),
      link("ROMhack Plaza", "Search for Game", "search"),
    );
    expect(headerNames()).toEqual(["Romhacking.net", "ROMhack Plaza - Search for Game"]);
    const marked = [...container.querySelectorAll(".identify-hack-badge")].map((badge) =>
      badge.closest("a")?.getAttribute("aria-label"),
    );
    expect(marked).toEqual(["ROMhack Plaza - Search for Game"]);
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

  it("renders direct ROMhack Plaza and GameBanana links without search badges", () => {
    const { container } = renderLinks(
      {
        kind: "direct",
        label: "Star Fox: hacks",
        site: "ROMhack Plaza",
        url: "https://romhackplaza.org/database?platforms%5B0%5D=34&games%5B0%5D=84",
      },
      {
        kind: "direct",
        label: "Pokemon Emerald: mods",
        site: "GameBanana",
        url: "https://gamebanana.com/games/14425",
      },
    );
    expect(screen.getByRole("list", { name: "ROM hack websites" })).toBeTruthy();
    expect(linkNames()).toEqual(["ROMhack Plaza", "GameBanana"]);
    expect(container.querySelectorAll(".identify-hack-badge")).toHaveLength(0);
    expect(rowLinks().map((anchor) => anchor.getAttribute("href"))).toEqual([
      "https://romhackplaza.org/database?platforms%5B0%5D=34&games%5B0%5D=84",
      "https://gamebanana.com/games/14425",
    ]);
  });

  // The Rust lookup adds the first three sites. The rest come from the seed.
  it("has an icon for every known site except GameBanana and Metroid Construction", () => {
    const sites = new Set(["Romhacking.net", "ROMhack Plaza", "GameBanana", ...seed.hubs.map(({ site }) => site)]);
    renderLinks(...[...sites].map((site) => link(site, site)));
    const withoutIcon = rowLinks().filter((anchor) => !anchor.querySelector("img"));
    expect(withoutIcon.map((anchor) => anchor.textContent)).toEqual(["GameBanana", "Metroid Construction"]);
  });
});
