import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { HACK_LINKS_FORMAT, HACK_LINKS_SOURCE } from "./build-identify-index.mjs";
import {
  buildHackLinks,
  encodeHackLinks,
  parseRomInfoHashes,
  parseSqlRows,
} from "./import-rom-hack-links.mjs";

const SEED_FILE = new URL("../data/rom-hack-links-seed.json", import.meta.url);
const hub = {
  site: "Hub",
  label: "Hub hacks",
  url: "https://example.com/hacks",
  platforms: ["nintendo-super-nintendo-entertainment-system"],
  titles: ["Game"],
};

const SQL = String.raw`
INSERT INTO ${"`console`"} (${"`consoleid`, `description`"}) VALUES
(9, 'Super Nintendo'),
(20, 'PC');
INSERT INTO ${"`gamedata`"} (${"`gamekey`, `gametitle`, `japtitle`, `platformid`"}) VALUES
(12, 'Tom &amp; Jerry&#039;s Game', NULL, 9),
(3, 'It''s a (test); \'quoted\'', 'Other, Name', 9);
INSERT INTO ${"`gamedata`"} (${"`gamekey`, `gametitle`, `japtitle`, `platformid`"}) VALUES
(40, 'A PC Game', '', 20);
INSERT INTO ${"`Hacks`"} (${"`hackkey`, `gamekey`, `rominfo`"}) VALUES
(1, 12, 'CRC32: B19ED489\r\nSHA-1: 6B47BB75D16514B6A476AA0C73A683A2A4C18765'),
(2, 12, 'CRC32: DEADBEEF');
INSERT INTO ${"`transdata`"} (${"`transkey`, `gamekey`, `rominfo`"}) VALUES
(1, 3, 'CRC32: DEADBEEF');
`;

test("rows survive quotes, escapes, and punctuation inside values, across INSERT statements", () => {
  const rows = parseSqlRows(SQL, "gamedata");
  assert.deepEqual(
    rows.map((row) => [row.gamekey, row.gametitle, row.japtitle]),
    [
      ["12", "Tom &amp; Jerry&#039;s Game", null],
      ["3", "It's a (test); 'quoted'", "Other, Name"],
      ["40", "A PC Game", ""],
    ],
  );
  assert.throws(() => parseSqlRows("INSERT INTO `t` (`a`, `b`) VALUES\n(1);", "t"), /1 values for 2 columns/u);
});

test("ROM hashes are read from the label styles the dump uses", () => {
  assert.deepEqual(
    parseRomInfoHashes(
      "CRC32: \t5DED683E (With Header)\r\nROM CRC32: 1D15128C\nFile SHA-1: 1E31AE50322D84C99FB86496F256607E7DC08537\n" +
        "SHA1:   2F883815 57339A14 C2042845 5F6991C1 EB902C99\nMD5: 4D4FFDFE\n" +
        "SHA-256: 0838E531FE22C077528FEBE14CB3FF7C492F1F5FA8DE354192BDFF7137C27F5B",
    ),
    {
      crc32: ["5ded683e", "1d15128c"],
      sha1: ["1e31ae50322d84c99fb86496f256607e7dc08537", "2f88381557339a14c20428455f6991c1eb902c99"],
    },
  );
});

test("games keep their flags and only the hashes that one game claims", () => {
  const links = buildHackLinks(SQL, { hubs: [hub] });
  assert.equal(links.format, HACK_LINKS_FORMAT);
  assert.deepEqual(links.games, [
    {
      id: 3,
      platforms: ["nintendo-super-nintendo-entertainment-system"],
      titles: ["It's a (test); 'quoted'", "Other, Name"],
      hasTranslations: true,
    },
    {
      id: 12,
      platforms: ["nintendo-super-nintendo-entertainment-system"],
      titles: ["Tom & Jerry's Game"],
      hasHacks: true,
      crc32: ["b19ed489"],
      sha1: ["6b47bb75d16514b6a476aa0c73a683a2a4c18765"],
    },
  ]);
  assert.deepEqual(JSON.parse(encodeHackLinks(links)), links);
});

test("hubs on an excluded or insecure host are rejected", () => {
  for (const url of ["https://romhackpatcher.com/x", "http://example.com/"]) {
    assert.throws(() => buildHackLinks(SQL, { hubs: [{ ...hub, url }] }), /hub URL is not allowed/u);
  }
});

test("the committed links carry the committed seed", () => {
  assert.ok(existsSync(HACK_LINKS_SOURCE));
  const links = JSON.parse(readFileSync(HACK_LINKS_SOURCE, "utf8"));
  assert.deepEqual(links.hubs, JSON.parse(readFileSync(SEED_FILE, "utf8")).hubs);
});
