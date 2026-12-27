import { describe, expect, it } from "vitest";

import { discSetOf, groupDiscReleases, matchedDiscs } from "../../src/lib/identify/disc-set.ts";
import type { ParsedIdentifyTitleMatch } from "../../src/types/identify.ts";

const match = (name: string, extra: Partial<ParsedIdentifyTitleMatch> = {}): ParsedIdentifyTitleMatch => ({
  algorithm: "components",
  database: "test.pack",
  name,
  platform: "Test System",
  variant: "manual",
  ...extra,
});

const releases = [
  match("Game (USA) (Disc 2)"),
  match("Game (USA) (Disc 2) (Rev 1)"),
  match("Game (USA) (Disc 1)"),
  match("Game (USA) (Disc 1) (Rev 1)"),
  match("Game (Europe) (Disc 1)"),
  match("Game (USA) (Demo)"),
];
const named = (name: string) => releases.find((release) => release.name === name) as ParsedIdentifyTitleMatch;
const names = (chosen: string) => discSetOf(named(chosen), releases).map((entry) => entry.match.name);

describe("discSetOf", () => {
  it("puts the discs of the chosen revision together, in disc order", () => {
    expect(names("Game (USA) (Disc 2)")).toEqual(["Game (USA) (Disc 1)", "Game (USA) (Disc 2)"]);
    expect(names("Game (USA) (Disc 1) (Rev 1)")).toEqual([
      "Game (USA) (Disc 1) (Rev 1)",
      "Game (USA) (Disc 2) (Rev 1)",
    ]);
  });

  it("takes the untagged disc when the other disc has no such revision", () => {
    const chosen = match("Game (USA) (Disc 1) (Rev 2)");
    expect(discSetOf(chosen, releases).map((entry) => entry.match.name)).toEqual([
      "Game (USA) (Disc 1) (Rev 2)",
      "Game (USA) (Disc 2)",
    ]);
  });

  it("is empty for one disc", () => {
    expect(names("Game (Europe) (Disc 1)")).toEqual([]);
    expect(names("Game (USA) (Demo)")).toEqual([]);
  });
});

describe("groupDiscReleases", () => {
  it("gives the discs of each release one row", () => {
    expect(groupDiscReleases(releases).map((group) => group.map((release) => release.name))).toEqual([
      ["Game (USA) (Disc 1)", "Game (USA) (Disc 2)"],
      ["Game (USA) (Disc 1) (Rev 1)", "Game (USA) (Disc 2) (Rev 1)"],
      ["Game (Europe) (Disc 1)"],
      ["Game (USA) (Demo)"],
    ]);
  });
});

describe("matchedDiscs", () => {
  const discs = discSetOf(named("Game (USA) (Disc 1)"), releases);

  it("marks the disc that was named, also by an alternate name", () => {
    expect([...matchedDiscs(discs, ["Game (USA) (Disc 2)"])]).toEqual(["2"]);
    const renamed = [
      { disc: "1", match: match("A (Disc 1)", { alternateNames: ["B (Disc 1)"] }) },
      discs[1] as (typeof discs)[number],
    ];
    expect([...matchedDiscs(renamed, ["B (Disc 1)"])]).toEqual(["1"]);
  });

  it("marks nothing when no disc, or every disc, was named", () => {
    expect(matchedDiscs(discs, undefined).size).toBe(0);
    expect(matchedDiscs(discs, ["Game (USA) (Disc 1)", "Game (USA) (Disc 2)"]).size).toBe(0);
  });
});
