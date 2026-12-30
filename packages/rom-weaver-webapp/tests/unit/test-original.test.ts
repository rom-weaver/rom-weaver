import { expect, it } from "vitest";
import { toPickedEntry } from "../../src/public/react/test-original.ts";

const zip = { kind: "zip", fileName: "games.zip" };
const sha1 = "a".repeat(40);
const rom = (fileName: string) => ({ kind: "rom", fileName });
const chd = (fileName: string) => ({ kind: "chd", fileName });

it.each(["B.nes", "US/game.nes"])("allows direct extraction of %s", (entryPath) => {
  expect(toPickedEntry([zip, rom(entryPath)], sha1)).toEqual({ directRom: true, entryPath, sha1 });
});

it.each(["chd", "pbp", "rvz", "cso", "z3ds"])("keeps B.%s for matching after extraction", (kind) => {
  const entryPath = `B.${kind}`;
  expect(toPickedEntry([zip, { kind, fileName: entryPath }], sha1)).toEqual({ entryPath, sha1 });
});

it.each(["zip", "7z", "rar", "tar"])("uses only the checksum for game.nes inside or beside extras.%s", (kind) => {
  expect(toPickedEntry([zip, { kind, fileName: `extras.${kind}` }, rom("game.nes")], sha1)).toEqual({ sha1 });
});

it("matches B.bin to B.chd among sibling discs", () => {
  expect(toPickedEntry([zip, chd("A.chd"), chd("B.chd"), rom("B.bin")], sha1)).toEqual({ entryPath: "B.chd", sha1 });
});

it("omits the path for B.bin when both B.chd and B.pbp match", () => {
  expect(toPickedEntry([zip, chd("B.chd"), { kind: "pbp", fileName: "B.pbp" }, rom("B.bin")], sha1)).toEqual({ sha1 });
});

it("omits the path when neither disc matches C.nes", () => {
  expect(toPickedEntry([zip, chd("A.chd"), chd("B.chd"), rom("C.nes")], sha1)).toEqual({ sha1 });
});

it("does not select a track of standalone B.chd", () => {
  expect(toPickedEntry([chd("B.chd"), rom("B.bin")], sha1)).toEqual({ sha1 });
});
