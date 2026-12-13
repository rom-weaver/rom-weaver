import { describe, expect, it } from "vitest";
import { getMsu1PackName } from "../../src/public/react/apply-msu1-pack-job.tsx";

describe("MSU-1 pack name", () => {
  it.each([
    ["Game (Hack).sfc", "Game (Hack)"],
    ["Game (Hack).smc", "Game (Hack)"],
    ["Game (Hack).zip", "Game (Hack)"],
    ["Game (Hack).sfc.zip", "Game (Hack)"],
    ["Zelda Hack v1.2", "Zelda Hack v1.2"],
    ["Zelda Hack v1.2.sfc", "Zelda Hack v1.2"],
    ["  Spaced.sfc  ", "Spaced"],
    ["", ""],
    [null, ""],
  ])("names the pack for %j as %j", (outputFileName, expected) => {
    expect(getMsu1PackName(outputFileName)).toBe(expected);
  });
});
