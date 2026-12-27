import { describe, expect, it } from "vitest";

import {
  encodeSerialIndex,
  looksLikeSerial,
  lookupSerial,
  parseSerialIndex,
} from "../../src/lib/identify/serial-index.mjs";

const index = parseSerialIndex(
  encodeSerialIndex([
    { releases: [{ name: "Disc Game (USA)", serials: ["SLUS-00594", "SLUS-80594-0"] }], slug: "sony-playstation" },
    { releases: [{ name: "Cube Game (USA)", serials: ["DL-DOL-GALE-USA"] }], slug: "nintendo-gamecube" },
    { releases: [{ name: "Portable Game (USA)", serials: ["BPEE"] }], slug: "nintendo-game-boy-advance" },
  ]),
);
const namesFor = (query: string) => lookupSerial(index, query).map((hit) => hit.name);

describe("game ID index", () => {
  it.each(["SLUS-00594", "slus_005.94", "SLUS80594"])("finds a disc serial written as %s", (query) => {
    expect(namesFor(query)).toEqual(["Disc Game (USA)"]);
  });

  it.each(["GALE", "GALE01", "dl-dol-gale-usa"])("finds a Nintendo disc by %s", (query) => {
    expect(namesFor(query)).toEqual(["Cube Game (USA)"]);
  });

  it.each(["BPEE", "AGB-BPEE"])("finds a cartridge code written as %s", (query) => {
    expect(looksLikeSerial(query)).toBe(true);
    expect(namesFor(query)).toEqual(["Portable Game (USA)"]);
  });

  it("leaves a game name alone", () => {
    expect(looksLikeSerial("zelda")).toBe(false);
    expect(namesFor("zelda")).toEqual([]);
  });
});
