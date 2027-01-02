import { describe, expect, it } from "vitest";
import {
  appendFileNameExtension,
  getBaseFileName,
  getFileNameWithoutExtension,
  normalizeArchiveEntryName,
  normalizeArchiveEntryPath,
} from "../../src/lib/input/path-utils.ts";

describe("archive entry paths", () => {
  it("makes an absolute entry relative", () => {
    expect(normalizeArchiveEntryPath("//disc\\game.bin")).toBe("disc/game.bin");
    expect(normalizeArchiveEntryPath("disc/game.bin")).toBe("disc/game.bin");
    expect(normalizeArchiveEntryName("/disc/game.bin?raw")).toBe("disc/game.bin");
  });
});

describe("base names", () => {
  it("drops the folders", () => {
    expect(getBaseFileName("disc\\cd1/game.bin")).toBe("game.bin");
  });
});

describe("file name extensions", () => {
  it("adds an extension only when there is one", () => {
    expect(appendFileNameExtension("game", ".ips")).toBe("game.ips");
    expect(appendFileNameExtension("game", "")).toBe("game");
  });

  it("names an unnamed file disc", () => {
    expect(getFileNameWithoutExtension("game.cue")).toBe("game");
    expect(getFileNameWithoutExtension("")).toBe("disc");
  });
});
