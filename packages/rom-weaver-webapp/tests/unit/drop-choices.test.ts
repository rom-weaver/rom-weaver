// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { isDiscSet, planRomChoices } from "../../src/public/react/drop-choices.ts";

const views = (names: string[], convertsAsDisc?: boolean) =>
  planRomChoices(names, convertsAsDisc).map((choice) => choice.view);

describe("planRomChoices", () => {
  it.each([
    ["moon.gba", ["patcher", "test", "identify", "trim"]],
    ["moon.sfc", ["patcher", "test", "identify"]],
    ["moon.zcci", ["convert", "patcher", "test", "identify", "trim"]],
    ["moon.cci", ["convert", "patcher", "test", "identify", "trim"]],
    ["moon.cia", ["convert", "patcher", "identify"]],
    ["moon.iso", ["convert", "patcher", "test", "identify"]],
    ["moon.rvz", ["convert", "patcher", "test", "identify"]],
    ["moon.wbfs", ["convert", "patcher", "identify"]],
    ["moon.zip", ["patcher", "test", "extract", "identify"]],
    ["moon.rar", ["patcher", "extract", "identify"]],
    ["moon.tar.gz", ["patcher", "test", "extract", "identify"]],
    ["moon.pce", ["patcher", "test", "identify"]],
    ["moon.a26", ["patcher", "test", "identify"]],
    ["moon.vb", ["patcher", "test", "identify"]],
    ["moon.ngp", ["patcher", "test", "identify"]],
    ["moon.wsc", ["patcher", "test", "identify"]],
    ["moon.32x", ["patcher", "test", "identify"]],
    ["moon.mdf", ["patcher", "test", "identify"]],
    ["moon.sgb", ["patcher", "test", "identify"]],
    ["notes.txt", ["patcher", "identify"]],
  ])("offers the jobs that work for %s, likeliest first", (name, expected) => {
    expect(views([name])).toEqual(expected);
  });

  it("offers Emulate for 3DS games, and never for a CIA", () => {
    expect(views(["moon.zcci"])).toContain("test");
    expect(views(["moon.cia"])).not.toContain("test");
  });

  it("leaves the single-file jobs out for a cue sheet with its tracks", () => {
    expect(views(["moon.cue", "moon.bin"], true)).toEqual(["convert", "patcher", "test"]);
  });

  it("mentions cheat codes only for systems that take them", () => {
    const note = (name: string) => planRomChoices([name]).find((choice) => choice.view === "patcher")?.note;
    expect(note("moon.gba")).toBe("ui.drop.notePatchOrCheats");
    expect(note("moon.zcci")).toBe("ui.drop.notePatch");
  });
});

describe("isDiscSet", () => {
  it("accepts the numbered discs of one game", () => {
    expect(isDiscSet(["Moon (Disc 1).chd", "Moon (Disc 2).chd"])).toBe(true);
    expect(isDiscSet(["moon.disc01.cue", "moon.disc02.cue"])).toBe(true);
    expect(isDiscSet(["Moon CD1.iso", "Moon CD2.iso"])).toBe(true);
    expect(isDiscSet(["Moon (CD32) (Disc 1).chd", "Moon (CD32) (Disc 2).chd"])).toBe(true);
    expect(isDiscSet(["Moon (Sega CD 32X) (CD1).chd", "Moon (Sega CD 32X) (CD2).chd"])).toBe(true);
  });

  it("rejects one disc, another game's disc, a repeated number, and names with no disc number", () => {
    expect(isDiscSet(["Moon (Disc 1).chd"])).toBe(false);
    expect(isDiscSet(["Moon (Disc 1).chd", "Sun (Disc 2).chd"])).toBe(false);
    expect(isDiscSet(["Moon (Disc 1).chd", "Moon (Disc 1) (Edited).chd"])).toBe(false);
    expect(isDiscSet(["original.sfc", "my-hack.sfc"])).toBe(false);
    expect(isDiscSet(["abcd1.sfc", "abcd2.sfc"])).toBe(false);
  });
});
