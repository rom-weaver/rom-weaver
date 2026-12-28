import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { TITLE_INDEX_FORMAT } from "../packages/rom-weaver-webapp/src/lib/identify/title-index.mjs";
import { HACK_LINKS_FORMAT, HACK_LINKS_SOURCE } from "./build-identify-index.mjs";
import {
  buildHackLinks,
  encodeHackLinks,
  fetchGamebananaGames,
  fetchRomhackPlazaApi,
  loadIdentifyCatalog,
  main,
  mapGamebananaGames,
  parseCliArgs,
  parseGamebananaSnapshot,
  parseRomInfoHashes,
  parseRomhackPlazaSnapshot,
  parseSqlRows,
  resolvePlatformSlugs,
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

const jsonResponse = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
});
const remoteFailure = () => Object.assign(new Error("network unreachable"), { retryable: false });

const uvarint = (value) => {
  const bytes = [];
  let remaining = value;
  do {
    let byte = remaining & 0x7f;
    remaining >>>= 7;
    if (remaining) byte |= 0x80;
    bytes.push(byte);
  } while (remaining);
  return Buffer.from(bytes);
};
const u16le = (value) => {
  const bytes = Buffer.alloc(2);
  bytes.writeUInt16LE(value);
  return bytes;
};
const u32le = (value) => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value);
  return bytes;
};
const u64le = (value) => {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64LE(BigInt(value));
  return bytes;
};

/** Minimal RWFP1 pack with one component per game row, enough for the importer's title reader. */
const encodePack = (games) => {
  const strings = [];
  const rows = games.map((game) => ({
    componentId: strings.push(game.component ?? `${game.name}.gba`) - 1,
    legacy: Boolean(game.legacy),
    nameId: strings.push(game.name) - 1,
  }));
  const stringBytes = strings.map((text) => {
    const bytes = Buffer.from(text, "utf8");
    return Buffer.concat([uvarint(bytes.length), bytes]);
  });
  const members = [
    ["strings.bin", Buffer.concat([Buffer.alloc(5), uvarint(strings.length), ...stringBytes])],
    [
      "components.bin",
      Buffer.concat([
        Buffer.alloc(5),
        uvarint(rows.length),
        ...rows.map((row) =>
          Buffer.concat([uvarint(0), Buffer.from([1]), uvarint(row.componentId), Buffer.from([0, 0])]),
        ),
      ]),
    ],
    [
      "games.bin",
      Buffer.concat([
        Buffer.alloc(5),
        uvarint(rows.length),
        ...rows.map((row) =>
          Buffer.concat([
            uvarint(row.nameId),
            Buffer.from([row.legacy ? 0x80 : 0]),
            uvarint(1),
            uvarint(0),
            uvarint(0),
          ]),
        ),
      ]),
    ],
  ];
  const toc = members.map(([name, bytes]) => {
    const nameBytes = Buffer.from(name, "utf8");
    return Buffer.concat([u16le(nameBytes.length), u64le(bytes.length), nameBytes]);
  });
  return Buffer.concat([
    Buffer.from("RWFP1\0\0\0", "binary"),
    u32le(members.length),
    ...toc,
    ...members.map(([, bytes]) => bytes),
  ]);
};

const writeMainFixture = (dir) => {
  const paths = {
    gamebanana: join(dir, "gb.json"),
    missingIdentify: join(dir, "missing-identify"),
    output: join(dir, "rom-hack-links.json"),
    romhackplaza: join(dir, "rhp.json"),
    seed: join(dir, "seed.json"),
    sql: join(dir, "romhacking.sql"),
  };
  writeFileSync(paths.sql, SQL);
  writeFileSync(paths.seed, JSON.stringify({ hubs: [hub] }));
  writeFileSync(
    paths.romhackplaza,
    JSON.stringify({
      games: [{ id: 84, platformId: 34, title: "Star Fox", hasHacks: true }],
    }),
  );
  writeFileSync(
    paths.gamebanana,
    JSON.stringify({
      _aRecords: [
        {
          _idRow: 6449,
          _sName: "Tom & Jerry's Game",
          _sProfileUrl: "https://gamebanana.com/games/6449",
        },
      ],
    }),
  );
  return paths;
};
const mainBaseArgs = (paths) => [
  "--seed",
  paths.seed,
  "--identify-dir",
  paths.missingIdentify,
  "--output",
  paths.output,
];
const mainSnapshotArgs = (paths) => [
  "--romhacking",
  paths.sql,
  ...mainBaseArgs(paths),
  "--romhackplaza",
  paths.romhackplaza,
  "--gamebanana",
  paths.gamebanana,
  "--offline",
];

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
  assert.throws(
    () => parseSqlRows("INSERT INTO `t` (`a`, `b`) VALUES\n(1);", "t"),
    /1 values for 2 columns/u,
  );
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
      sha1: [
        "1e31ae50322d84c99fb86496f256607e7dc08537",
        "2f88381557339a14c20428455f6991c1eb902c99",
      ],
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
  assert.deepEqual(links.romhackPlaza, []);
  assert.deepEqual(links.gamebanana, []);
  assert.deepEqual(JSON.parse(encodeHackLinks(links)), links);
});

test("hubs on an excluded, insecure, or invalid URL are rejected", () => {
  for (const url of ["https://romhackpatcher.com/x", "http://example.com/"]) {
    assert.throws(() => buildHackLinks(SQL, { hubs: [{ ...hub, url }] }), /hub URL is not allowed/u);
  }
  assert.throws(
    () => buildHackLinks(SQL, { hubs: [{ ...hub, url: "not a url" }] }),
    /hub URL is invalid/u,
  );
});

test("platform names, aliases, slugs, and numeric IDs map to identify platform slugs", () => {
  assert.deepEqual(resolvePlatformSlugs(34), ["nintendo-super-nintendo-entertainment-system"]);
  assert.deepEqual(resolvePlatformSlugs("Wii U"), ["nintendo-wii-u", "nintendo-wii-u-digital"]);
  assert.deepEqual(resolvePlatformSlugs("Sega Mega Drive"), ["sega-mega-drive-genesis"]);
  assert.deepEqual(resolvePlatformSlugs("nintendo-game-boy-advance"), ["nintendo-game-boy-advance"]);
  for (const unknown of [999, "not a platform", "", null, undefined]) {
    assert.deepEqual(resolvePlatformSlugs(unknown), []);
  }
});

test("ROMhack Plaza JSON snapshots and API entries parse and merge by canonical game URL", () => {
  const parsed = parseRomhackPlazaSnapshot({
    entries: [
      {
        game: { id: 84, name: "Star Fox" },
        platform: { id: 34, name: "Super Nintendo" },
        type: "romhack",
      },
      {
        game: { id: 84, name: "Starwing" },
        platform: { id: 34, name: "Super Nintendo" },
        type: "translation",
      },
      {
        title: "Aquanaut&#039;s Holiday 2",
        url: "https://romhackplaza.org/database?platforms%5B0%5D=1&games%5B0%5D=2977",
        hasTranslations: true,
      },
      {
        game: { id: 99, name: "PC Only" },
        platform: { id: 36, name: "PC (Windows)" },
        type: "romhack",
      },
    ],
  });
  assert.deepEqual(parsed, [
    {
      url: "https://romhackplaza.org/database?platforms%5B0%5D=1&games%5B0%5D=2977",
      platforms: ["sony-playstation"],
      titles: ["Aquanaut's Holiday 2"],
      hasTranslations: true,
    },
    {
      url: "https://romhackplaza.org/database?platforms%5B0%5D=34&games%5B0%5D=84",
      platforms: ["nintendo-super-nintendo-entertainment-system"],
      titles: ["Star Fox", "Starwing"],
      hasHacks: true,
      hasTranslations: true,
    },
  ]);

  assert.throws(
    () =>
      parseRomhackPlazaSnapshot([
        { title: "Bad", platform: "SNES", url: "https://romhackpatcher.com/games/1" },
      ]),
    /ROMhack Plaza URL is not allowed/u,
  );
  assert.throws(
    () =>
      parseRomhackPlazaSnapshot([
        { title: "Wrong Host", platform: "SNES", url: "https://example.com/games/1" },
      ]),
    /ROMhack Plaza URL host is not allowed/u,
  );
  assert.throws(
    () =>
      parseRomhackPlazaSnapshot([
        { title: "Insecure", platform: "SNES", url: "http://romhackplaza.org/games/x-snes" },
      ]),
    /ROMhack Plaza URL is not allowed/u,
  );
  assert.throws(
    () =>
      parseRomhackPlazaSnapshot([
        { title: "Invalid", platform: "SNES", url: "not a url" },
      ]),
    /ROMhack Plaza URL is invalid/u,
  );
});

test("ROMhack Plaza snapshots accept flat arrays, JSON strings, and wrapper keys", () => {
  const record = {
    game: { id: 7, name: "Wrapper Game" },
    platform: { id: 34, name: "Super Nintendo" },
    type: "romhack",
  };
  const expected = [
    {
      url: "https://romhackplaza.org/database?platforms%5B0%5D=34&games%5B0%5D=7",
      platforms: ["nintendo-super-nintendo-entertainment-system"],
      titles: ["Wrapper Game"],
      hasHacks: true,
    },
  ];
  assert.deepEqual(parseRomhackPlazaSnapshot([record]), expected);
  assert.deepEqual(parseRomhackPlazaSnapshot(JSON.stringify({ games: [record] })), expected);
  assert.deepEqual(parseRomhackPlazaSnapshot({ romhackPlaza: [record] }), expected);
  assert.deepEqual(parseRomhackPlazaSnapshot({ data: [record] }), expected);
  assert.deepEqual(parseRomhackPlazaSnapshot("   "), []);
  assert.throws(
    () => parseRomhackPlazaSnapshot({ other: [] }),
    /no `games`, `entries`, or `data` list/u,
  );

  const stringPlatform = {
    title: "String Platform",
    platform: "SNES",
    url: "https://romhackplaza.org/games/snes/string-platform",
  };
  assert.deepEqual(parseRomhackPlazaSnapshot([stringPlatform]), [
    {
      url: "https://romhackplaza.org/games/snes/string-platform",
      platforms: ["nintendo-super-nintendo-entertainment-system"],
      titles: ["String Platform"],
    },
  ]);
});

test("ROMhack Plaza XML sitemaps parse game routes and skip individual hack/utility entries", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://romhackplaza.org/romhacks/star-fox-unleashed-super-nintendo-romhack</loc></url>
  <url><loc>https://romhackplaza.org/utilities/lunar-magic-utility</loc></url>
  <url><loc>https://romhackplaza.org/games/super-nintendo/super-mario-world</loc></url>
  <url><loc>https://romhackplaza.org/games/chrono-trigger-snes</loc></url>
  <url><loc>https://romhackplaza.org/games/unknown-platform-tag</loc></url>
  <url><loc>https://romhackplaza.org/games/snes/too/many/segments</loc></url>
</urlset>`;
  assert.deepEqual(parseRomhackPlazaSnapshot(xml), [
    {
      url: "https://romhackplaza.org/games/chrono-trigger-snes",
      platforms: ["nintendo-super-nintendo-entertainment-system"],
      titles: ["chrono trigger"],
    },
    {
      url: "https://romhackplaza.org/games/super-nintendo/super-mario-world",
      platforms: ["nintendo-super-nintendo-entertainment-system"],
      titles: ["super mario world"],
    },
  ]);
  assert.throws(
    () =>
      parseRomhackPlazaSnapshot(
        "<urlset><url><loc>https://romhackpatcher.com/games/foo-snes</loc></url></urlset>",
      ),
    /ROMhack Plaza URL is not allowed/u,
  );
  assert.throws(
    () =>
      parseRomhackPlazaSnapshot(
        "<urlset><url><loc>http://romhackplaza.org/games/foo-snes</loc></url></urlset>",
      ),
    /ROMhack Plaza URL is not allowed/u,
  );
});

test("ROMhack Plaza API v1 fetcher paginates with Bearer auth and surfaces anti-bot blocks", async () => {
  const seenAuth = [];
  const pages = {
    1: {
      ok: true,
      data: [
        {
          game: { id: 84, name: "Star Fox" },
          platform: { id: 34, name: "Super Nintendo" },
          type: "romhack",
        },
      ],
      meta: { last_page: 2 },
    },
    2: {
      ok: true,
      data: [
        {
          game: { id: 300, name: "Mortal Kombat II" },
          platform: { id: 34, name: "Super Nintendo" },
          type: "translation",
        },
      ],
      meta: { last_page: 2 },
    },
  };
  const entries = await fetchRomhackPlazaApi({
    token: "secret-token",
    fetchImpl: async (url, init) => {
      seenAuth.push(init.headers.authorization);
      const page = Number(new URL(url).searchParams.get("page"));
      return jsonResponse(pages[page]);
    },
  });
  assert.deepEqual(seenAuth, ["Bearer secret-token", "Bearer secret-token"]);
  assert.equal(entries.length, 2);

  let forbiddenAttempts = 0;
  await assert.rejects(
    () =>
      fetchRomhackPlazaApi({
        token: "secret-token",
        fetchImpl: async () => {
          forbiddenAttempts += 1;
          return jsonResponse("<html><title>Just a moment...</title></html>", 403);
        },
      }),
    /HTTP 403/u,
  );
  assert.equal(forbiddenAttempts, 1);
  await assert.rejects(() => fetchRomhackPlazaApi({}), /requires an API token/u);
  await assert.rejects(
    () =>
      fetchRomhackPlazaApi({
        token: "secret-token",
        fetchImpl: async () => jsonResponse({ ok: false, message: "token expired" }),
      }),
    /token expired/u,
  );
});

test("GameBanana mapping resolves explicit tags, Romhacking.net matches, and unambiguous console packs", () => {
  const raw = parseGamebananaSnapshot({
    _aRecords: [
      {
        _idRow: 5866,
        _sName: "The Legend of Zelda: Breath of the Wild (WiiU)",
        _sProfileUrl: "https://gamebanana.com/games/5866",
        _dsReleaseDate: "2017-03-03",
        _sInitialVisibility: "show",
      },
      {
        _idRow: 6386,
        _sName: "The Legend of Zelda: Breath of the Wild (Switch)",
        _sProfileUrl: "https://gamebanana.com/games/6386",
        _sInitialVisibility: "show",
      },
      {
        _idRow: 26022,
        _sName: "Kingdom Hearts: 358/2 Days(DS)",
        _sProfileUrl: "https://gamebanana.com/games/26022",
      },
      {
        _idRow: 6449,
        _sName: "Super Mario World",
        _sProfileUrl: "https://gamebanana.com/games/6449",
      },
      {
        _idRow: 14425,
        _sName: "Pokemon Emerald",
        _sProfileUrl: "https://gamebanana.com/games/14425",
      },
      {
        _idRow: 9999,
        _sName: "Multi Platform Title",
        _sProfileUrl: "https://gamebanana.com/games/9999",
      },
      {
        _idRow: 6460,
        _sName: "Celeste",
        _sProfileUrl: "https://gamebanana.com/games/6460",
        _dsReleaseDate: "2018-01-25",
      },
      {
        _idRow: 9790,
        _sName: "Super Mario 64 PC Port",
        _sProfileUrl: "https://gamebanana.com/games/9790",
      },
      {
        _idRow: 18647,
        _sName: "Super Mario RPG (2023)",
        _sProfileUrl: "https://gamebanana.com/games/18647",
      },
      {
        _idRow: 1111,
        _sName: "Hidden Game (NES)",
        _sProfileUrl: "https://gamebanana.com/games/1111",
        _sInitialVisibility: "hide",
      },
      { _idRow: 7000, _sName: "Snapshot Hidden (NES)", visibility: "hide" },
      { _idRow: 7001, _sName: "Trashed Game (NES)", _bIsTrashed: true },
      { _idRow: 7002, _sName: "Withheld Game (NES)", _bIsWithheld: true },
      { _idRow: 7003, _sName: "Private Game (NES)", _bIsPrivate: true },
      { _idRow: 7004, _sName: "Unknown Modern Game" },
      { _idRow: 7005, _sName: "Only Unl Game" },
      { _idRow: 7006, _sName: "Retro Racer", _dsReleaseDate: "2015-01-01" },
      { _sName: "No Id (NES)" },
      { _idRow: 7008 },
      {
        id: 7009,
        name: "Pre Mapped Adventure",
        url: "https://gamebanana.com/games/7009",
        platforms: ["nintendo-game-boy-advance"],
        titles: ["Pre Mapped Adventure"],
      },
      { _idRow: 7010, _sName: "Merge Me (NES)" },
      { _idRow: 7010, _sName: "Merge Me (SNES)" },
    ],
  });

  const rhdnGames = [
    {
      id: 714,
      platforms: ["nintendo-super-nintendo-entertainment-system"],
      titles: ["Super Mario World"],
    },
    {
      id: 2599,
      platforms: ["nintendo-nintendo-entertainment-system"],
      titles: ["Super Mario World (Unl)"],
    },
    {
      id: 2597,
      platforms: ["nintendo-game-boy-advance"],
      titles: ["Retro Racer"],
    },
    {
      id: 2598,
      platforms: ["nintendo-nintendo-entertainment-system"],
      titles: ["Only Unl Game (Unl)"],
    },
  ];
  const identifyCatalog = new Map([
    ["pokemonemerald", new Set(["nintendo-game-boy-advance"])],
    ["multiplatformtitle", new Set(["nintendo-wii", "sony-playstation-2"])],
    ["celeste", new Set(["nintendo-game-boy"])],
  ]);

  assert.deepEqual(mapGamebananaGames(raw, { identifyCatalog, rhdnGames }), [
    {
      id: 5866,
      platforms: ["nintendo-wii-u", "nintendo-wii-u-digital"],
      titles: ["The Legend of Zelda: Breath of the Wild"],
    },
    {
      id: 6449,
      platforms: ["nintendo-super-nintendo-entertainment-system"],
      titles: ["Super Mario World"],
    },
    {
      id: 7009,
      platforms: ["nintendo-game-boy-advance"],
      titles: ["Pre Mapped Adventure"],
    },
    {
      id: 7010,
      platforms: [
        "nintendo-nintendo-entertainment-system",
        "nintendo-super-nintendo-entertainment-system",
      ],
      titles: ["Merge Me"],
    },
    {
      id: 14425,
      platforms: ["nintendo-game-boy-advance"],
      titles: ["Pokemon Emerald"],
    },
    {
      id: 26022,
      platforms: ["nintendo-nintendo-ds"],
      titles: ["Kingdom Hearts: 358/2 Days"],
    },
  ]);

  assert.throws(
    () =>
      mapGamebananaGames([
        { _idRow: 1, _sName: "Bad (NES)", _sProfileUrl: "https://romhackpatcher.com/games/1" },
      ]),
    /GameBanana URL is not allowed/u,
  );
  assert.throws(
    () =>
      mapGamebananaGames([
        { _idRow: 2, _sName: "Bad (NES)", _sProfileUrl: "https://example.com/games/2" },
      ]),
    /GameBanana URL host is not allowed/u,
  );
  assert.throws(
    () =>
      mapGamebananaGames([
        { _idRow: 3, _sName: "Bad (NES)", _sProfileUrl: "http://gamebanana.com/games/3" },
      ]),
    /GameBanana URL is not allowed/u,
  );
  assert.throws(
    () =>
      mapGamebananaGames([{ _idRow: 4, _sName: "Bad (NES)", _sProfileUrl: "not a url" }]),
    /GameBanana URL is invalid/u,
  );
});

test("GameBanana snapshots accept flat arrays, page wrappers, and named lists", () => {
  const record = { _idRow: 1, _sName: "Game (NES)" };
  assert.deepEqual(parseGamebananaSnapshot([record]), [record]);
  assert.deepEqual(parseGamebananaSnapshot(JSON.stringify([{ _aRecords: [record] }])), [record]);
  assert.deepEqual(parseGamebananaSnapshot({ gamebanana: [record] }), [record]);
  assert.deepEqual(parseGamebananaSnapshot({ games: [record] }), [record]);
  assert.throws(() => parseGamebananaSnapshot({ other: [] }), /no `_aRecords` or `games` list/u);
});

test("identify catalog reads retail pack titles and falls back to a title index", () => {
  const dir = mkdtempSync(join(tmpdir(), "rw-hack-catalog-"));
  try {
    writeFileSync(
      join(dir, "nintendo-game-boy-advance.pack"),
      encodePack([
        { name: "Retail Classic (USA)" },
        { name: "Retail Classic (Europe)" },
        { name: "Unlicensed Game (USA) (Unl)" },
        { name: "Addon Game (World) (4E4D0855) (Addon)" },
        { name: "Theme Game (USA) (Theme)" },
        { name: "Legacy Game (World)", legacy: true },
        { name: "Component Tagged (USA)", component: "Component Tagged (USA) (DLC).gba" },
      ]),
    );
    const gamebanana = [
      "Retail Classic",
      "Unlicensed Game",
      "Addon Game",
      "Theme Game",
      "Legacy Game",
      "Component Tagged",
    ].map((name, index) => ({ _idRow: index + 1, _sName: name }));
    assert.equal(loadIdentifyCatalog(join(dir, "missing")).size, 0);
    assert.deepEqual(
      mapGamebananaGames(gamebanana, { identifyCatalog: loadIdentifyCatalog(dir) }),
      [
        {
          id: 1,
          platforms: ["nintendo-game-boy-advance"],
          titles: ["Retail Classic"],
        },
      ],
    );

    const indexDir = mkdtempSync(join(tmpdir(), "rw-hack-title-index-"));
    try {
      writeFileSync(
        join(indexDir, "title-index.json"),
        JSON.stringify({
          format: TITLE_INDEX_FORMAT,
          packs: ["nintendo-game-boy-advance", "amstrad-cpc"],
          titles: [
            ["Indexed Classic", [0]],
            ["Computer Only", [1]],
          ],
        }),
      );
      const indexed = mapGamebananaGames(
        [
          { _idRow: 1, _sName: "Indexed Classic" },
          { _idRow: 2, _sName: "Computer Only" },
        ],
        { identifyCatalog: loadIdentifyCatalog(indexDir) },
      );
      assert.deepEqual(indexed, [
        {
          id: 1,
          platforms: ["nintendo-game-boy-advance"],
          titles: ["Indexed Classic"],
        },
      ]);
    } finally {
      rmSync(indexDir, { force: true, recursive: true });
    }
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

test("GameBanana apiv11 fetcher paginates and retries transient server errors", async () => {
  let page2Attempts = 0;
  const records = await fetchGamebananaGames({
    concurrency: 2,
    fetchImpl: async (url) => {
      const page = Number(new URL(url).searchParams.get("_nPage"));
      if (page === 1) {
        return jsonResponse({
          _aMetadata: { _bIsComplete: false, _nPerpage: 2, _nRecordCount: 3 },
          _aRecords: [
            { _idRow: 10, _sName: "Game A (NES)" },
            { _idRow: 11, _sName: "Game B (SNES)" },
          ],
        });
      }
      page2Attempts += 1;
      if (page2Attempts === 1) return jsonResponse("busy", 503);
      return jsonResponse({
        _aMetadata: { _bIsComplete: true, _nPerpage: 2, _nRecordCount: 3 },
        _aRecords: [{ _idRow: 12, _sName: "Game C (GBA)" }],
      });
    },
  });
  assert.equal(page2Attempts, 2);
  assert.deepEqual(
    records.map((record) => record._idRow),
    [10, 11, 12],
  );

  let completeCalls = 0;
  const complete = await fetchGamebananaGames({
    fetchImpl: async () => {
      completeCalls += 1;
      return jsonResponse({
        _aMetadata: { _bIsComplete: true },
        _aRecords: [{ _idRow: 20, _sName: "Complete (NES)" }],
      });
    },
  });
  assert.equal(completeCalls, 1);
  assert.deepEqual(complete.map((record) => record._idRow), [20]);

  await assert.rejects(
    () => fetchGamebananaGames({ fetchImpl: async () => jsonResponse("<html>gate</html>") }),
    /non-JSON response/u,
  );
});

test("main merges snapshots offline and preserves existing sources when remote fetches fail", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rw-hack-links-"));
  try {
    const paths = writeMainFixture(dir);
    const first = await main(mainSnapshotArgs(paths));
    assert.equal(first.games.length, 2);
    assert.equal(first.romhackPlaza.length, 1);
    assert.equal(first.gamebanana.length, 1);
    assert.equal(first.gamebanana[0].id, 6449);

    // Rerunning without --romhacking while remote GameBanana fails warns and preserves all existing entries.
    const warnings = [];
    const second = await main(mainBaseArgs(paths), {
      fetchImpl: async () => {
        throw remoteFailure();
      },
      warn: (line) => warnings.push(line),
    });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /GameBanana fetch failed/u);
    assert.deepEqual(second, first);
    assert.deepEqual(JSON.parse(readFileSync(paths.output, "utf8")), first);

    await assert.rejects(
      () =>
        main([...mainBaseArgs(paths), "--strict-remote"], {
          fetchImpl: async () => {
            throw remoteFailure();
          },
        }),
      /network unreachable/u,
    );
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

test("main preserves existing sources offline and honors source-disable and strict flags", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rw-hack-links-"));
  try {
    const paths = writeMainFixture(dir);
    const first = await main(mainSnapshotArgs(paths));
    let fetchCalls = 0;
    const noFetch = async () => {
      fetchCalls += 1;
      throw remoteFailure();
    };
    const warnings = [];
    const offline = await main([...mainBaseArgs(paths), "--offline"], {
      fetchImpl: noFetch,
      warn: (line) => warnings.push(line),
    });
    assert.deepEqual(offline, first);
    const disabled = await main(
      [...mainBaseArgs(paths), "--no-gamebanana", "--no-romhackplaza"],
      { fetchImpl: noFetch, warn: (line) => warnings.push(line) },
    );
    assert.deepEqual(disabled, first);
    assert.equal(fetchCalls, 0);
    assert.deepEqual(warnings, []);

    const rhpWarnings = [];
    const rhpFailed = await main(
      [...mainBaseArgs(paths), "--no-gamebanana", "--romhackplaza-token", "secret-token"],
      { fetchImpl: noFetch, warn: (line) => rhpWarnings.push(line) },
    );
    assert.deepEqual(rhpFailed, first);
    assert.equal(rhpWarnings.length, 1);
    assert.match(rhpWarnings[0], /ROMhack Plaza fetch failed/u);
    assert.equal(fetchCalls, 1);

    await assert.rejects(
      () =>
        main(
          [
            ...mainBaseArgs(paths),
            "--no-gamebanana",
            "--romhackplaza-token",
            "secret-token",
            "--strict-remote",
          ],
          { fetchImpl: noFetch },
        ),
      /network unreachable/u,
    );
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

test("main reads ROMHACKPLAZA_API_TOKEN from the environment", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rw-hack-links-"));
  const previousToken = process.env.ROMHACKPLAZA_API_TOKEN;
  try {
    const paths = writeMainFixture(dir);
    const first = await main(mainSnapshotArgs(paths));
    process.env.ROMHACKPLAZA_API_TOKEN = "env-token";
    const seenAuth = [];
    const links = await main([...mainBaseArgs(paths), "--no-gamebanana"], {
      fetchImpl: async (url, init) => {
        seenAuth.push(init.headers.authorization);
        assert.equal(url, "https://romhackplaza.org/api/v1/entries/search?page=1");
        return jsonResponse({
          ok: true,
          data: [
            {
              game: { id: 99, name: "Env Game" },
              platform: { id: 34, name: "Super Nintendo" },
              type: "romhack",
            },
          ],
          meta: { last_page: 1 },
        });
      },
    });
    assert.deepEqual(seenAuth, ["Bearer env-token"]);
    assert.deepEqual(links.romhackPlaza, [
      {
        url: "https://romhackplaza.org/database?platforms%5B0%5D=34&games%5B0%5D=99",
        platforms: ["nintendo-super-nintendo-entertainment-system"],
        titles: ["Env Game"],
        hasHacks: true,
      },
    ]);
    assert.deepEqual(links.games, first.games);
    assert.deepEqual(links.gamebanana, first.gamebanana);
  } finally {
    if (previousToken === undefined) {
      delete process.env.ROMHACKPLAZA_API_TOKEN;
    } else {
      process.env.ROMHACKPLAZA_API_TOKEN = previousToken;
    }
    rmSync(dir, { force: true, recursive: true });
  }
});

test("CLI arguments and missing input are rejected with usage errors", async () => {
  assert.throws(() => parseCliArgs(["--gamebanana"]), /requires a value/u);
  assert.throws(() => parseCliArgs(["--unknown"]), /unexpected argument/u);
  assert.throws(() => parseCliArgs(["one.sql", "two.sql"]), /unexpected argument/u);
  const options = parseCliArgs(["dump.sql", "--romhackplaza-token", "secret", "--offline"]);
  assert.ok(options.romhacking.endsWith("dump.sql"));
  assert.equal(options.romhackplazaToken, "secret");
  assert.equal(options.offline, true);
  const dir = mkdtempSync(join(tmpdir(), "rw-hack-empty-"));
  try {
    await assert.rejects(
      () => main(["--output", join(dir, "links.json")]),
      /no Romhacking.net dump/u,
    );
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

test("the committed links carry the committed seed and GameBanana links", () => {
  assert.ok(existsSync(HACK_LINKS_SOURCE));
  const links = JSON.parse(readFileSync(HACK_LINKS_SOURCE, "utf8"));
  assert.deepEqual(links.hubs, JSON.parse(readFileSync(SEED_FILE, "utf8")).hubs);
  assert.ok(Array.isArray(links.romhackPlaza));
  assert.ok(Array.isArray(links.gamebanana) && links.gamebanana.length > 0);
});
