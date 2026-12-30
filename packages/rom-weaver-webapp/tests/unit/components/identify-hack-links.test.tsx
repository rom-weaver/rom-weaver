// @vitest-environment happy-dom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { parseIdentifyCommandResult } from "../../../src/lib/runtime/ingest-result.ts";
import { IdentifyHackLinks } from "../../../src/webapp/components/identify-hack-links.tsx";

const direct = {
  kind: "direct",
  label: "Game: hacks",
  site: "Romhacking.net",
  url: "https://www.romhacking.net/games/1/",
};
const wireMatch = (hack_links?: unknown[]) => ({
  name: "Game",
  platform: "NES",
  ...(hack_links ? { hack_links } : {}),
});
const parseMatches = (...matches: unknown[]) =>
  parseIdentifyCommandResult({ identify: { input: "x", matches, status: "matched" } })?.matches ?? [];

describe("IdentifyHackLinks", () => {
  it("links each reported page once and drops a URL that is not https", () => {
    const unsafe = { ...direct, url: "javascript:alert(1)" };
    const { container } = render(
      <IdentifyHackLinks matches={parseMatches(wireMatch([direct, unsafe]), wireMatch([direct]))} />,
    );
    // Once as a header icon and once as a row.
    for (const selector of [".identify-hack-shortcuts a", "ul a"]) {
      const anchors = [...container.querySelectorAll(selector)];
      expect(anchors.map((anchor) => anchor.getAttribute("href"))).toEqual([direct.url]);
      expect(anchors[0]?.getAttribute("target")).toBe("_blank");
      expect(anchors[0]?.getAttribute("rel")).toBe("noreferrer");
    }
    expect(container.querySelectorAll("a")).toHaveLength(2);
  });

  it("renders nothing for a match without links", () => {
    const { container } = render(<IdentifyHackLinks matches={parseMatches(wireMatch())} />);
    expect(container.innerHTML).toBe("");
  });
});
