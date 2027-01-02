import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setFileNameSettings } from "../../src/lib/file-name-rule.ts";
import { checkGameName, gameNameFromTitle } from "../../src/storage/browser/playlist-game-name.ts";

// The longest file a rename makes is `<game> (Disc 99) (Track 99).bin`.
const LONGEST_GAME_NAME_BYTES = 255 - " (Disc 99) (Track 99).bin".length;

describe("checkGameName", () => {
  it("allows a name whose longest renamed file name is 255 bytes", () => {
    expect(checkGameName("a".repeat(LONGEST_GAME_NAME_BYTES))).toBeNull();
    expect(checkGameName("a".repeat(LONGEST_GAME_NAME_BYTES + 1))).toBe("length");
  });

  it("counts UTF-8 bytes, not characters", () => {
    const characters = Math.floor(LONGEST_GAME_NAME_BYTES / 3);
    expect(checkGameName("\u4e2d".repeat(characters))).toBeNull();
    expect(checkGameName("\u4e2d".repeat(characters + 1))).toBe("length");
    expect(checkGameName("\u4e2d".repeat(100))).toBe("length");
  });

  it("refuses reserved characters, Windows device names, and a trailing dot", () => {
    expect(checkGameName("A/B")).toBe("characters");
    expect(checkGameName("CON")).toBe("windows");
    for (const device of ["CONIN$", "clock$", "COM\u00b9", "aux .v2"]) expect(checkGameName(device)).toBe("windows");
    expect(checkGameName("Game.")).toBe("dot");
    expect(checkGameName("  ")).toBeNull();
  });

  it("accepts a trailing space, which the name loses when trimmed", () => {
    expect(checkGameName("Final ")).toBeNull();
  });
});

describe("gameNameFromTitle", () => {
  it.each([
    ["Final Fantasy VII (USA) (Disc 1)", "Final Fantasy VII (USA)"],
    ["Final Fantasy VII (USA) (Disc 3 of 3)", "Final Fantasy VII (USA)"],
    ["Final Fantasy VII (USA) (Disc 2) (Rev 1)", "Final Fantasy VII (USA) (Rev 1)"],
    ["Crash Bandicoot (Europe)", "Crash Bandicoot (Europe)"],
    ["Game: The Sequel (Disc 1)", "Game - The Sequel"],
  ])("names the game of %s", (title, name) => {
    expect(gameNameFromTitle(title)).toBe(name);
  });

  it("gives no name when the title cannot name a file", () => {
    expect(gameNameFromTitle("??? (Disc 1)")).toBe("");
    expect(gameNameFromTitle("(Disc 1)")).toBe("");
  });
});

describe("with original names kept", () => {
  beforeEach(() => setFileNameSettings({ keepNames: true, replaceChar: "" }));
  afterEach(() => setFileNameSettings({ keepNames: false, replaceChar: "" }));

  it("refuses only what no file name can hold", () => {
    for (const name of ["Zelda: A?", "CON", "Game."]) expect(checkGameName(name)).toBeNull();
    for (const name of ["A/B", "A\\B"]) expect(checkGameName(name)).toBe("separators");
  });

  it("still refuses names that a picked folder cannot hold", () => {
    expect(checkGameName("Zelda: A?", { inFolder: true })).toBe("characters");
    expect(checkGameName("CON", { inFolder: true })).toBe("windows");
  });

  it("keeps a database title", () => {
    expect(gameNameFromTitle("Zelda: A? (Disc 1)")).toBe("Zelda: A?");
  });
});
