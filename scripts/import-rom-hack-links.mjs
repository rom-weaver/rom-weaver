#!/usr/bin/env node

// Builds data/rom-hack-links.json from the Romhacking.net metadata dump,
// ROMhack Plaza (snapshot or API v1), GameBanana (apiv11 or snapshot), and the
// curated seed. The result is committed so offline and CI builds stay deterministic.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  baseTitle,
  normalizeTitle,
  parseTitleIndex,
} from "../packages/rom-weaver-webapp/src/lib/identify/title-index.mjs";
import {
  DEFAULT_PACK_PLATFORMS,
  HACK_LINKS_FORMAT,
  HACK_LINKS_SOURCE,
  LIBRETRO_PLATFORM_PATHS,
  OPENGOOD_STANDALONE_PLATFORMS,
  slugifyPlatform,
} from "./build-identify-index.mjs";
import { IDENTIFY_DATA_DIR } from "./ensure-identify-data.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const defaultSeed = join(repoRoot, "data", "rom-hack-links-seed.json");
const defaultIdentifyDir = join(repoRoot, IDENTIFY_DATA_DIR);
const DUMP_ENTRY = "romhacking.sql";
const MAX_DUMP_BYTES = 256 * 1024 * 1024;
const USER_AGENT = "rom-weaver/rom-hack-links-importer";
const FETCH_TIMEOUT_MS = 20_000;
const FETCH_CONCURRENCY = 6;
const FETCH_RETRIES = 2;
const GAMEBANANA_API_BASE = "https://gamebanana.com/apiv11/Game/Index";
const GAMEBANANA_PER_PAGE = 50;
const MAX_GAMEBANANA_PAGES = 500;
const ROMHACK_PLAZA_API_BASE = "https://romhackplaza.org/api/v1";
const MAX_ROMHACK_PLAZA_PAGES = 1_000;

// Patch and hack sites only. romhackpatcher.com is excluded by policy (#2128).
const EXCLUDED_HOSTS = new Set(["romhackpatcher.com", "www.romhackpatcher.com"]);
const ROMHACK_PLAZA_HOSTS = new Set(["romhackplaza.org", "www.romhackplaza.org"]);
const GAMEBANANA_HOSTS = new Set(["gamebanana.com", "www.gamebanana.com"]);
const TITLE_STOP_WORDS = new Set(["the", "a", "an", "and"]);
const UNLICENSED_TAG =
  /\((?:Unl|Pirate|Aftermarket|Homebrew|PD|Demo[^)]*|Proto[^)]*|Beta[^)]*|Sample|Test Program|Program|Byte-Off[^)]*)\)|\[(?:p\d*|h[^\]]*|T[+-][^\]]*)\]/iu;
// Add-on and theme rows share their game's base title and must not resolve as games of their own.
const NON_GAME_PACK_TAG = /\((?:Addon|DLC|[^()]*\bTheme\b[^()]*)\)/iu;
const NON_ROM_TITLE_PATTERN =
  /\b(?:pc port|fan port|recompiled|recomp|remastered|switch edition)\b|\[(?:android|pc|switch)\]/iu;

const KNOWN_IDENTIFY_SLUGS = new Set(
  [...Object.keys(LIBRETRO_PLATFORM_PATHS), ...Object.keys(OPENGOOD_STANDALONE_PLATFORMS)].map(
    slugifyPlatform,
  ),
);

const DEFAULT_CONSOLE_SLUGS = [
  ...DEFAULT_PACK_PLATFORMS.map(slugifyPlatform),
  "nintendo-wii-u-digital",
  "sony-playstation-3-psn",
  "sony-playstation-vita-psn",
  "microsoft-xbox-360",
  "microsoft-xbox-360-digital",
];
const DEFAULT_CONSOLE_SLUG_SET = new Set(DEFAULT_CONSOLE_SLUGS);

// Console generation cutoffs stop modern PC/indie GameBanana entries with an
// explicit release date from colliding with homonymous classic ROM titles.
const CONSOLE_MAX_RELEASE_YEAR = {
  "atari-2600": 1993,
  "atari-5200": 1986,
  "atari-7800": 1993,
  "atari-lynx": 1996,
  "nec-pc-engine-cd-turbografx-cd": 2000,
  "nec-pc-engine-turbografx-16": 1996,
  "nintendo-family-computer-disk-system": 1994,
  "nintendo-game-boy": 2004,
  "nintendo-game-boy-advance": 2009,
  "nintendo-game-boy-color": 2004,
  "nintendo-gamecube": 2008,
  "nintendo-nintendo-64": 2003,
  "nintendo-nintendo-entertainment-system": 1996,
  "nintendo-super-nintendo-entertainment-system": 2001,
  "sega-32x": 1997,
  "sega-dreamcast": 2003,
  "sega-game-gear": 1998,
  "sega-master-system-mark-iii": 1997,
  "sega-mega-cd-sega-cd": 1997,
  "sega-mega-drive-genesis": 1999,
  "sega-saturn": 2001,
  "snk-neo-geo-pocket": 2002,
  "snk-neo-geo-pocket-color": 2002,
  "sony-playstation": 2007,
};

/** Identify platforms by the dump's `console.consoleid`. A console with no identify pack is absent. */
const PLATFORMS_BY_CONSOLE_ID = {
  1: ["Nintendo - Nintendo Entertainment System"],
  3: ["NEC - PC-98"],
  4: ["NEC - PC Engine - TurboGrafx 16"],
  5: ["NEC - PC Engine CD - TurboGrafx-CD"],
  6: ["NEC - PC-FX"],
  7: ["Nintendo - Family Computer Disk System"],
  8: ["Nintendo - Game Boy", "Nintendo - Game Boy Color"],
  9: ["Nintendo - Super Nintendo Entertainment System"],
  10: ["Nintendo - Game Boy Advance"],
  11: ["Sega - Mega Drive - Genesis"],
  12: ["Sega - Game Gear"],
  13: ["Sega - Saturn"],
  14: ["Sega - Dreamcast"],
  15: ["SNK - Neo Geo CD"],
  16: ["SNK - Neo Geo Pocket", "SNK - Neo Geo Pocket Color"],
  17: ["Sony - PlayStation"],
  18: ["Sony - PlayStation 2"],
  19: ["Microsoft - MSX", "Microsoft - MSX2"],
  21: ["Bandai - WonderSwan", "Bandai - WonderSwan Color"],
  22: ["Sega - Master System - Mark III"],
  23: ["Nintendo - Nintendo DS"],
  27: ["Nintendo - Nintendo 64"],
  28: ["Atari - Jaguar", "Atari - Jaguar CD"],
  29: ["Sega - Mega-CD - Sega CD"],
  30: ["Sharp - X68000"],
  31: ["Sega - 32X"],
  32: ["Nintendo - Virtual Boy"],
  33: ["Nintendo - GameCube"],
  34: ["Sega - SG-1000"],
  36: ["Nintendo - Wii"],
  37: ["Atari - 2600"],
  38: ["Microsoft - Xbox"],
  41: ["Nintendo - Pokemon Mini"],
  42: ["Atari - 5200"],
  43: ["Atari - 7800"],
  44: ["Sony - PlayStation Portable"],
  45: ["NEC - PC Engine - TurboGrafx 16"],
  46: ["The 3DO Company - 3DO"],
  47: ["Sony - PlayStation 3", "Sony - PlayStation 3 (PSN)"],
  48: ["Microsoft - Xbox 360", "Microsoft - Xbox 360 (Digital)"],
  49: ["Nintendo - Wii U", "Nintendo - Wii U (Digital)"],
  50: ["Philips - CD-i"],
  51: ["Nintendo - Nintendo 3DS"],
  52: ["Atari - Lynx"],
  53: ["Coleco - ColecoVision"],
  54: ["Sony - PlayStation Vita", "Sony - PlayStation Vita (PSN)"],
  55: ["Mobile - Zeebo"],
};

/** Identify platforms by ROMhack Plaza's numeric platform ID (`/database` filter values). */
const PLATFORMS_BY_ROMHACK_PLAZA_ID = {
  1: ["Sony - PlayStation"],
  2: ["Sony - PlayStation 2"],
  3: ["Sony - PlayStation 3", "Sony - PlayStation 3 (PSN)"],
  5: ["Nintendo - Nintendo 64"],
  6: ["Nintendo - GameCube"],
  7: ["Nintendo - Wii"],
  8: ["Nintendo - Wii U", "Nintendo - Wii U (Digital)"],
  10: ["Sega - Mega Drive - Genesis"],
  11: ["Sega - Saturn"],
  12: ["Sega - Dreamcast"],
  13: ["Sega - Mega-CD - Sega CD"],
  14: ["Sega - 32X"],
  15: ["The 3DO Company - 3DO"],
  17: ["Atari - 2600"],
  18: ["Atari - 5200"],
  19: ["Atari - 7800"],
  20: ["Atari - Jaguar", "Atari - Jaguar CD"],
  21: ["Atari - Lynx"],
  22: ["Coleco - ColecoVision"],
  24: ["Nintendo - Family Computer Disk System"],
  25: ["Nintendo - Game Boy"],
  26: ["Nintendo - Game Boy Advance"],
  27: ["Microsoft - MSX", "Microsoft - MSX2"],
  29: ["SNK - Neo Geo CD"],
  30: ["SNK - Neo Geo Pocket", "SNK - Neo Geo Pocket Color"],
  31: ["Nintendo - Nintendo 3DS"],
  32: ["Nintendo - Nintendo DS"],
  33: ["Nintendo - Nintendo Entertainment System"],
  34: ["Nintendo - Super Nintendo Entertainment System"],
  37: ["NEC - PC Engine - TurboGrafx 16"],
  39: ["NEC - PC-98"],
  40: ["NEC - PC-FX"],
  41: ["Philips - CD-i"],
  43: ["Sony - PlayStation Portable"],
  44: ["Sony - PlayStation Vita", "Sony - PlayStation Vita (PSN)"],
  45: ["Nintendo - Pokemon Mini"],
  46: ["Sega - SG-1000"],
  47: ["Sega - Game Gear"],
  48: ["Sega - Master System - Mark III"],
  49: ["NEC - PC Engine - TurboGrafx 16"],
  50: ["NEC - PC Engine CD - TurboGrafx-CD"],
  51: ["Nintendo - Virtual Boy"],
  52: ["Bandai - WonderSwan", "Bandai - WonderSwan Color"],
  53: ["Sharp - X68000"],
  54: ["Microsoft - Xbox"],
  55: ["Microsoft - Xbox 360", "Microsoft - Xbox 360 (Digital)"],
  58: ["Nintendo - Game Boy Color"],
  59: ["Casio - PV-1000"],
  60: ["Atari - 8-bit Family"],
  63: ["Commodore - VIC-20"],
  65: ["Tangerine - Oric"],
  67: ["Sinclair - ZX Spectrum", "Sinclair - ZX Spectrum +3"],
  68: ["Mobile - Zeebo"],
  70: ["SNK - Neo Geo"],
};

/** Alias -> identify platform slugs, shared by ROMhack Plaza names/sitemaps and GameBanana tags. */
const PLATFORM_ALIAS_GROUPS = [
  [["nes", "famicom", "nintendo entertainment system"], ["Nintendo - Nintendo Entertainment System"]],
  [["fds", "famicom disk system", "family computer disk system"], ["Nintendo - Family Computer Disk System"]],
  [["snes", "sfc", "super nintendo", "super famicom", "super nintendo entertainment system"], ["Nintendo - Super Nintendo Entertainment System"]],
  [["n64", "nintendo 64"], ["Nintendo - Nintendo 64"]],
  [["gc", "gcn", "gamecube", "nintendo gamecube"], ["Nintendo - GameCube"]],
  [["wii", "nintendo wii"], ["Nintendo - Wii"]],
  [["wiiu", "wii u", "nintendo wii u"], ["Nintendo - Wii U", "Nintendo - Wii U (Digital)"]],
  [["gb", "game boy", "gameboy"], ["Nintendo - Game Boy"]],
  [["gbc", "game boy color", "gameboy color"], ["Nintendo - Game Boy Color"]],
  [["gba", "game boy advance", "gameboy advance"], ["Nintendo - Game Boy Advance"]],
  [["ds", "nds", "nintendo ds"], ["Nintendo - Nintendo DS"]],
  [["3ds", "nintendo 3ds"], ["Nintendo - Nintendo 3DS"]],
  [["virtual boy", "vb"], ["Nintendo - Virtual Boy"]],
  [["pokemon mini", "pokémon mini"], ["Nintendo - Pokemon Mini"]],
  [["ps1", "psx", "playstation", "sony playstation"], ["Sony - PlayStation"]],
  [["ps2", "playstation 2", "sony playstation 2"], ["Sony - PlayStation 2"]],
  [["ps3", "playstation 3", "sony playstation 3"], ["Sony - PlayStation 3", "Sony - PlayStation 3 (PSN)"]],
  [["psp", "playstation portable", "sony playstation portable"], ["Sony - PlayStation Portable"]],
  [["vita", "psvita", "ps vita", "playstation vita", "vita3k"], ["Sony - PlayStation Vita", "Sony - PlayStation Vita (PSN)"]],
  [["xbox", "microsoft xbox"], ["Microsoft - Xbox"]],
  [["360", "x360", "xbox 360", "microsoft xbox 360"], ["Microsoft - Xbox 360", "Microsoft - Xbox 360 (Digital)"]],
  [["genesis", "mega drive", "megadrive", "sega genesis", "sega mega drive"], ["Sega - Mega Drive - Genesis"]],
  [["sms", "master system", "sega master system"], ["Sega - Master System - Mark III"]],
  [["gg", "game gear", "sega game gear"], ["Sega - Game Gear"]],
  [["sega cd", "mega cd", "segacd", "megacd"], ["Sega - Mega-CD - Sega CD"]],
  [["32x", "sega 32x"], ["Sega - 32X"]],
  [["saturn", "sega saturn"], ["Sega - Saturn"]],
  [["dc", "dreamcast", "sega dreamcast"], ["Sega - Dreamcast"]],
  [["sg 1000", "sega sg 1000", "sega sg 1000 sc 3000"], ["Sega - SG-1000"]],
  [["tg16", "pce", "pc engine", "turbografx 16", "pc engine supergrafx"], ["NEC - PC Engine - TurboGrafx 16"]],
  [["tgcd", "pce cd", "pc engine cd", "turbografx cd"], ["NEC - PC Engine CD - TurboGrafx-CD"]],
  [["pc 98", "pc98"], ["NEC - PC-98"]],
  [["pc fx", "pcfx"], ["NEC - PC-FX"]],
  [["neo geo", "neogeo"], ["SNK - Neo Geo"]],
  [["neo geo cd", "neogeo cd"], ["SNK - Neo Geo CD"]],
  [["neo geo pocket", "neo geo pocket color", "ngp", "ngpc"], ["SNK - Neo Geo Pocket", "SNK - Neo Geo Pocket Color"]],
  [["wonderswan", "wonderswan color"], ["Bandai - WonderSwan", "Bandai - WonderSwan Color"]],
  [["3do"], ["The 3DO Company - 3DO"]],
  [["atari 2600"], ["Atari - 2600"]],
  [["atari 5200"], ["Atari - 5200"]],
  [["atari 7800"], ["Atari - 7800"]],
  [["atari 800"], ["Atari - 8-bit Family"]],
  [["atari jaguar", "jaguar"], ["Atari - Jaguar", "Atari - Jaguar CD"]],
  [["atari lynx", "lynx"], ["Atari - Lynx"]],
  [["colecovision"], ["Coleco - ColecoVision"]],
  [["msx", "msx2"], ["Microsoft - MSX", "Microsoft - MSX2"]],
  [["cd i", "philips cd i", "cdi"], ["Philips - CD-i"]],
  [["x68000", "sharp x68000"], ["Sharp - X68000"]],
  [["casio pv 1000"], ["Casio - PV-1000"]],
  [["vic 20"], ["Commodore - VIC-20"]],
  [["oric 1", "oric"], ["Tangerine - Oric"]],
  [["zx spectrum"], ["Sinclair - ZX Spectrum", "Sinclair - ZX Spectrum +3"]],
  [["zeebo"], ["Mobile - Zeebo"]],
];

const PLATFORM_SLUGS_BY_ALIAS = new Map();
for (const [aliases, platforms] of PLATFORM_ALIAS_GROUPS) {
  const slugs = platforms.map(slugifyPlatform);
  for (const alias of aliases) {
    PLATFORM_SLUGS_BY_ALIAS.set(normalizeTitle(alias), slugs);
  }
}

const SITEMAP_PLATFORM_SUFFIXES = [...PLATFORM_SLUGS_BY_ALIAS.entries()]
  .map(([alias, slugs]) => [alias.replaceAll(" ", "-"), slugs])
  .sort((left, right) => right[0].length - left[0].length);

const SQL_ESCAPES = { 0: "\0", b: "\b", n: "\n", r: "\r", t: "\t", Z: "\x1a" };
const unescapeSql = (text) =>
  text.replace(/\\([\s\S])|''/gu, (match, escaped) =>
    escaped === undefined ? "'" : (SQL_ESCAPES[escaped] ?? escaped),
  );

const HTML_ENTITIES = { amp: "&", apos: "'", gt: ">", lt: "<", nbsp: " ", quot: '"' };
const decodeHtml = (text) =>
  text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/giu, (entity, decimal, hex, name) => {
    if (decimal) return String.fromCodePoint(Number(decimal));
    if (hex) return String.fromCodePoint(Number.parseInt(hex, 16));
    return HTML_ENTITIES[name.toLowerCase()] ?? entity;
  });

// A quoted string, a bare value, or punctuation, after any whitespace.
const SQL_TOKEN = /\s*(?:'((?:[^'\\]|\\[\s\S]|'')*)'|([^\s,()';]+)|([(),;]))/uy;

/** Comparison key matching `title_key` in `crates/rom-weaver-cli/src/identify_hack_links.rs`. */
export function titleKey(name) {
  const base = String(name ?? "").split(/[([]/u)[0].trim();
  return normalizeTitle(base)
    .split(" ")
    .filter((word) => word && !TITLE_STOP_WORDS.has(word))
    .join("");
}

function fullTitleKey(name) {
  return normalizeTitle(String(name ?? ""))
    .split(" ")
    .filter((word) => word && !TITLE_STOP_WORDS.has(word))
    .join("");
}

function compareStrings(left, right) {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function assertAllowedUrl(rawUrl, allowedHosts, label) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`${label} URL is invalid: ${rawUrl}`);
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || EXCLUDED_HOSTS.has(host)) {
    throw new Error(`${label} URL is not allowed: ${rawUrl}`);
  }
  if (allowedHosts && !allowedHosts.has(host)) {
    throw new Error(`${label} URL host is not allowed: ${rawUrl}`);
  }
  return url.toString();
}

/** Resolve a platform name, numeric ROMhack Plaza ID, or identify slug to identify platform slugs. */
export function resolvePlatformSlugs(value) {
  if (value === null || value === undefined || value === "") return [];
  if (typeof value === "number" || /^\d+$/u.test(String(value).trim())) {
    const platforms = PLATFORMS_BY_ROMHACK_PLAZA_ID[Number(value)];
    return platforms ? platforms.map(slugifyPlatform) : [];
  }
  const text = decodeHtml(String(value)).trim();
  if (!text) return [];
  if (KNOWN_IDENTIFY_SLUGS.has(text)) return [text];
  const normalized = normalizeTitle(text);
  const direct = PLATFORM_SLUGS_BY_ALIAS.get(normalized);
  if (direct) return direct;
  const slug = slugifyPlatform(text);
  return KNOWN_IDENTIFY_SLUGS.has(slug) ? [slug] : [];
}

/** The tokens of one INSERT's value list, from `start` through its closing semicolon. */
function* sqlTokens(sql, table, start) {
  let position = start;
  for (;;) {
    SQL_TOKEN.lastIndex = position;
    const match = SQL_TOKEN.exec(sql);
    if (!match) throw new Error(`invalid SQL in table ${table} at offset ${position}`);
    position = SQL_TOKEN.lastIndex;
    const [, text, bare, punctuation] = match;
    yield { bare, punctuation, text };
    if (punctuation === ";") return;
  }
}

function toSqlRow(columns, values, table) {
  if (values.length !== columns.length) {
    throw new Error(
      `table ${table} has a row of ${values.length} values for ${columns.length} columns`,
    );
  }
  return Object.fromEntries(columns.map((column, index) => [column, values[index]]));
}

function parseInsertRows(sql, table, { columns, start }) {
  const rows = [];
  let values = [];
  for (const { bare, punctuation, text } of sqlTokens(sql, table, start)) {
    if (punctuation === "(") values = [];
    else if (punctuation === ")") rows.push(toSqlRow(columns, values, table));
    else if (text !== undefined) values.push(unescapeSql(text));
    else if (bare !== undefined) values.push(bare === "NULL" ? null : bare);
  }
  return rows;
}

/** Every row that the dump's INSERT statements give for `table`, as objects of string or null values. */
export function parseSqlRows(sql, table) {
  const insert = new RegExp(`^INSERT INTO \`${table}\` \\(([^)]*)\\) VALUES`, "gimu");
  return [...sql.matchAll(insert)].flatMap((header) => {
    const columns = header[1].split(",").map((column) => column.trim().replaceAll("`", ""));
    return parseInsertRows(sql, table, { columns, start: header.index + header[0].length });
  });
}

/** The labelled CRC32 and SHA-1 values in one free-text `rominfo` field, in lowercase. */
export function parseRomInfoHashes(rominfo) {
  const collect = (pattern) =>
    [...rominfo.matchAll(pattern)].map((match) => match[1].replaceAll(/\s/gu, "").toLowerCase());
  return {
    crc32: collect(/\bCRC-?(?:32)?\b[^:=\n]*[:=]\s*(?:0x)?([0-9a-f]{8})\b/giu),
    sha1: collect(/\bSHA-?1\b[^:=\n]*[:=]\s*((?:[0-9a-f]{8} ?){5})(?![0-9a-f])/giu),
  };
}

// A hash that two or more games share identifies none of them, so it is dropped.
function hashesByGame(entries) {
  const owners = { crc32: new Map(), sha1: new Map() };
  for (const entry of entries) {
    const hashes = parseRomInfoHashes(decodeHtml(entry.rominfo ?? ""));
    for (const algorithm of ["crc32", "sha1"]) {
      for (const hash of hashes[algorithm]) {
        const games = owners[algorithm].get(hash) ?? new Set();
        owners[algorithm].set(hash, games.add(entry.gamekey));
      }
    }
  }
  const byGame = new Map();
  for (const algorithm of ["crc32", "sha1"]) {
    for (const [hash, games] of owners[algorithm]) {
      if (games.size > 1) continue;
      const [game] = games;
      const record = byGame.get(game) ?? { crc32: [], sha1: [] };
      record[algorithm].push(hash);
      byGame.set(game, record);
    }
  }
  return byGame;
}

function validateHubs(hubs) {
  if (!Array.isArray(hubs)) throw new Error("the seed has no `hubs` list");
  for (const hub of hubs) {
    assertAllowedUrl(hub.url, null, "hub");
    if (!(hub.site && hub.label && hub.platforms?.length && hub.titles?.length)) {
      throw new Error(`hub is incomplete: ${hub.url}`);
    }
  }
  return hubs;
}

function parseRomhackingGames(sql) {
  const hacks = parseSqlRows(sql, "Hacks");
  const translations = parseSqlRows(sql, "transdata");
  const hackGames = new Set(hacks.map((entry) => entry.gamekey));
  const translationGames = new Set(translations.map((entry) => entry.gamekey));
  const hashes = hashesByGame([...hacks, ...translations]);
  const knownConsoles = new Set(parseSqlRows(sql, "console").map((row) => row.consoleid));
  const games = [];
  for (const row of parseSqlRows(sql, "gamedata")) {
    const platforms = PLATFORMS_BY_CONSOLE_ID[row.platformid];
    if (!platforms) continue;
    if (!knownConsoles.has(row.platformid)) {
      throw new Error(`game ${row.gamekey} names an unknown console`);
    }
    const titles = [row.gametitle, row.japtitle]
      .map((title) => decodeHtml(title ?? "").trim())
      .filter(Boolean);
    const { crc32 = [], sha1 = [] } = hashes.get(row.gamekey) ?? {};
    games.push({
      id: Number(row.gamekey),
      platforms: platforms.map(slugifyPlatform),
      titles: [...new Set(titles)],
      ...(hackGames.has(row.gamekey) ? { hasHacks: true } : {}),
      ...(translationGames.has(row.gamekey) ? { hasTranslations: true } : {}),
      ...(crc32.length ? { crc32: crc32.sort() } : {}),
      ...(sha1.length ? { sha1: sha1.sort() } : {}),
    });
  }
  if (!games.length) throw new Error("the dump lists no games");
  games.sort((left, right) => left.id - right.id);
  return games;
}

function slugToTitle(slug) {
  return decodeURIComponent(slug)
    .replaceAll(/[-_]+/gu, " ")
    .replaceAll(/\s+/gu, " ")
    .trim();
}

function parseRomhackPlazaSitemapUrl(rawUrl) {
  const url = assertAllowedUrl(rawUrl, ROMHACK_PLAZA_HOSTS, "ROMhack Plaza");
  const segments = new URL(url).pathname.split("/").filter(Boolean);
  if (segments[0] !== "games") return null;
  if (segments.length === 3) {
    const platforms = resolvePlatformSlugs(slugToTitle(segments[1]));
    const title = slugToTitle(segments[2]);
    return platforms.length && title ? { platforms, titles: [title], url } : null;
  }
  if (segments.length !== 2) return null;
  const slug = segments[1].toLowerCase();
  for (const [suffix, platforms] of SITEMAP_PLATFORM_SUFFIXES) {
    const tail = `-${suffix}`;
    if (!slug.endsWith(tail) || slug.length <= tail.length) continue;
    const title = slugToTitle(segments[1].slice(0, -tail.length));
    if (title) return { platforms, titles: [title], url };
  }
  return null;
}

function romhackPlazaDatabaseUrl(gameId, platformId) {
  const id = Number(gameId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const pid = Number(platformId);
  if (Number.isInteger(pid) && pid > 0) {
    return `https://romhackplaza.org/database?platforms%5B0%5D=${pid}&games%5B0%5D=${id}`;
  }
  return `https://romhackplaza.org/database?games%5B0%5D=${id}`;
}

function extractRomhackPlazaPlatforms(record, rawUrl) {
  const raw = [];
  if (Array.isArray(record.platforms)) raw.push(...record.platforms);
  if (record.platform !== undefined) {
    if (typeof record.platform === "object" && record.platform !== null) {
      raw.push(record.platform.id, record.platform.name);
    } else {
      raw.push(record.platform);
    }
  }
  if (record.platformId !== undefined) raw.push(record.platformId);
  if (record.platform_id !== undefined) raw.push(record.platform_id);
  if (!raw.length && rawUrl) {
    const queryPlatform = new URL(rawUrl).searchParams.get("platforms[0]");
    if (queryPlatform) raw.push(queryPlatform);
  }
  const slugs = new Set();
  for (const item of raw) {
    for (const slug of resolvePlatformSlugs(item)) slugs.add(slug);
  }
  return [...slugs].sort(compareStrings);
}

function extractRomhackPlazaTitles(record) {
  const raw = [];
  if (Array.isArray(record.titles)) raw.push(...record.titles);
  for (const candidate of [record.title, record.name, record.game?.name, record.game?.title]) {
    if (typeof candidate === "string") raw.push(candidate);
  }
  return [...new Set(raw.map((title) => decodeHtml(String(title)).trim()).filter(Boolean))];
}

function normalizeRomhackPlazaRecord(record) {
  if (!record || typeof record !== "object") return null;
  const gameId = record.game?.id ?? record.gameId ?? record.game_id ?? record.id;
  const platformId = record.platform?.id ?? record.platformId ?? record.platform_id;
  const rawUrl = record.url ?? romhackPlazaDatabaseUrl(gameId, platformId);
  if (!rawUrl) return null;
  const url = assertAllowedUrl(rawUrl, ROMHACK_PLAZA_HOSTS, "ROMhack Plaza");
  const platforms = extractRomhackPlazaPlatforms(record, url);
  const titles = extractRomhackPlazaTitles(record);
  if (!platforms.length || !titles.length) return null;
  const entryType = String(record.type ?? "").toLowerCase();
  return {
    url,
    platforms,
    titles,
    hasHacks: Boolean(record.hasHacks || entryType === "romhack" || entryType === "hack"),
    hasTranslations: Boolean(record.hasTranslations || entryType === "translation"),
  };
}

function mergeRomhackPlazaEntries(entries) {
  const byUrl = new Map();
  for (const entry of entries) {
    const existing = byUrl.get(entry.url);
    if (!existing) {
      byUrl.set(entry.url, {
        url: entry.url,
        platforms: new Set(entry.platforms),
        titles: new Set(entry.titles),
        hasHacks: Boolean(entry.hasHacks),
        hasTranslations: Boolean(entry.hasTranslations),
      });
      continue;
    }
    for (const platform of entry.platforms) existing.platforms.add(platform);
    for (const title of entry.titles) existing.titles.add(title);
    existing.hasHacks ||= Boolean(entry.hasHacks);
    existing.hasTranslations ||= Boolean(entry.hasTranslations);
  }
  return [...byUrl.values()]
    .map((item) => ({
      url: item.url,
      platforms: [...item.platforms].sort(compareStrings),
      titles: [...item.titles],
      ...(item.hasHacks ? { hasHacks: true } : {}),
      ...(item.hasTranslations ? { hasTranslations: true } : {}),
    }))
    .sort((left, right) => compareStrings(left.url, right.url));
}

/** Parse a ROMhack Plaza offline snapshot (JSON records/API response or XML sitemap). */
export function parseRomhackPlazaSnapshot(raw) {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("<")) {
      const locs = [...trimmed.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/giu)].map((match) =>
        decodeHtml(match[1]),
      );
      const parsed = locs.map(parseRomhackPlazaSitemapUrl).filter(Boolean);
      return mergeRomhackPlazaEntries(parsed);
    }
    return parseRomhackPlazaSnapshot(JSON.parse(trimmed));
  }
  const records = Array.isArray(raw)
    ? raw
    : (raw?.romhackPlaza ?? raw?.games ?? raw?.entries ?? raw?.data);
  if (!Array.isArray(records)) {
    throw new Error("ROMhack Plaza snapshot has no `games`, `entries`, or `data` list");
  }
  const normalized = records.map(normalizeRomhackPlazaRecord).filter(Boolean);
  return mergeRomhackPlazaEntries(normalized);
}

/** Extract GameBanana game records from a single apiv11 page, page list, or cached record array. */
export function parseGamebananaSnapshot(raw) {
  const data = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (Array.isArray(data)) {
    return data.flatMap((item) => (Array.isArray(item?._aRecords) ? item._aRecords : [item]));
  }
  if (Array.isArray(data?._aRecords)) return data._aRecords;
  if (Array.isArray(data?.gamebanana)) return data.gamebanana;
  if (Array.isArray(data?.games)) return data.games;
  throw new Error("GameBanana snapshot has no `_aRecords` or `games` list");
}

function readUvarint(buffer, offset) {
  let value = 0n;
  let shift = 0n;
  let position = offset;
  for (;;) {
    if (position >= buffer.length) throw new Error("unexpected EOF in RWFP1 varint");
    const byte = buffer[position++];
    value |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return [Number(value), position];
    shift += 7n;
  }
}

function readRwfp1Members(buffer) {
  if (buffer.subarray(0, 8).toString("binary") !== "RWFP1\0\0\0") {
    throw new Error("not an RWFP1 pack");
  }
  let cursor = 8;
  const count = buffer.readUInt32LE(cursor);
  cursor += 4;
  const toc = [];
  for (let index = 0; index < count; index += 1) {
    const nameLen = buffer.readUInt16LE(cursor);
    cursor += 2;
    const byteLen = Number(buffer.readBigUInt64LE(cursor));
    cursor += 8;
    const name = buffer.subarray(cursor, cursor + nameLen).toString("utf8");
    cursor += nameLen;
    toc.push({ name, byteLen });
  }
  const members = new Map();
  for (const { name, byteLen } of toc) {
    members.set(name, buffer.subarray(cursor, cursor + byteLen));
    cursor += byteLen;
  }
  return members;
}

function readPackStrings(buffer) {
  let position = 5;
  let count;
  [count, position] = readUvarint(buffer, position);
  const values = [];
  for (let index = 0; index < count; index += 1) {
    let length;
    [length, position] = readUvarint(buffer, position);
    values.push(buffer.subarray(position, position + length).toString("utf8"));
    position += length;
  }
  return values;
}

function readPackComponentFilenames(buffer, strings) {
  let position = 5;
  let count;
  [count, position] = readUvarint(buffer, position);
  const filenames = [];
  for (let index = 0; index < count; index += 1) {
    [, position] = readUvarint(buffer, position);
    const presence = buffer[position++];
    let filename = "";
    if (presence & 1) {
      let id;
      [id, position] = readUvarint(buffer, position);
      filename = strings[id] ?? "";
    }
    if (presence & 2) [, position] = readUvarint(buffer, position);
    if (presence & 4) [, position] = readUvarint(buffer, position);
    position += 2;
    filenames.push(filename);
  }
  return filenames;
}

function readPackGameRow(buffer, offset) {
  let position = offset;
  let nameId;
  [nameId, position] = readUvarint(buffer, position);
  const presence = buffer[position++];
  for (let bit = 0; bit < 5; bit += 1) {
    if (presence & (1 << bit)) [, position] = readUvarint(buffer, position);
  }
  let componentCount;
  [componentCount, position] = readUvarint(buffer, position);
  [, position] = readUvarint(buffer, position);
  [, position] = readUvarint(buffer, position);
  if (presence & (1 << 5)) [, position] = readUvarint(buffer, position);
  if (presence & (1 << 6)) [, position] = readUvarint(buffer, position);
  return {
    componentCount,
    isLegacyVariant: (presence & (1 << 7)) !== 0,
    nameId,
    nextOffset: position,
  };
}

function isNonRetailPackName(name) {
  return UNLICENSED_TAG.test(name) || NON_GAME_PACK_TAG.test(name);
}

/** Retail-only base titles from one RWFP1 pack (skips OpenGood legacy variants, unlicensed/demo ROMs, and add-ons). */
function readRetailPackTitles(buffer) {
  const members = readRwfp1Members(buffer);
  const strings = readPackStrings(members.get("strings.bin"));
  const componentFilenames = readPackComponentFilenames(members.get("components.bin"), strings);
  const gamesBuffer = members.get("games.bin");
  let position = 5;
  let count;
  [count, position] = readUvarint(gamesBuffer, position);
  const titles = new Set();
  let componentOffset = 0;
  for (let index = 0; index < count; index += 1) {
    const row = readPackGameRow(gamesBuffer, position);
    position = row.nextOffset;
    const name = strings[row.nameId] ?? "";
    let skip = row.isLegacyVariant || isNonRetailPackName(name);
    for (let i = 0; i < row.componentCount; i += 1) {
      if (!skip && isNonRetailPackName(componentFilenames[componentOffset + i])) skip = true;
    }
    componentOffset += row.componentCount;
    if (!skip) titles.add(baseTitle(name));
  }
  return titles;
}

function addCatalogTitle(byKey, title, slug) {
  const key = titleKey(title);
  if (!key) return;
  const platforms = byKey.get(key) ?? new Set();
  platforms.add(slug);
  byKey.set(key, platforms);
}

function loadPackCatalog(identifyDir, byKey) {
  let loadedPacks = 0;
  for (const slug of DEFAULT_CONSOLE_SLUGS) {
    const packPath = join(identifyDir, `${slug}.pack`);
    if (!existsSync(packPath)) continue;
    loadedPacks += 1;
    for (const title of readRetailPackTitles(readFileSync(packPath))) {
      addCatalogTitle(byKey, title, slug);
    }
  }
  return loadedPacks;
}

function loadTitleIndexCatalog(identifyDir, byKey) {
  const titleIndexPath = join(identifyDir, "title-index.json");
  if (!existsSync(titleIndexPath)) return;
  const index = parseTitleIndex(readFileSync(titleIndexPath, "utf8"));
  for (const row of index.titles) {
    for (const packIndex of row.packs) {
      const slug = index.packs[packIndex];
      if (DEFAULT_CONSOLE_SLUG_SET.has(slug)) addCatalogTitle(byKey, row.name, slug);
    }
  }
}

/** Map normalized `titleKey` -> `Set<platformSlug>` from default console packs or a title index. */
export function loadIdentifyCatalog(identifyDir) {
  const byKey = new Map();
  if (!identifyDir || !existsSync(identifyDir)) return byKey;
  if (loadPackCatalog(identifyDir, byKey) === 0) {
    loadTitleIndexCatalog(identifyDir, byKey);
  }
  return byKey;
}

function buildRhdnPlatformIndex(rhdnGames) {
  const byKey = new Map();
  for (const game of rhdnGames) {
    for (const title of game.titles ?? []) {
      if (UNLICENSED_TAG.test(title)) continue;
      const key = titleKey(title);
      if (!key) continue;
      const platforms = byKey.get(key) ?? new Set();
      for (const slug of game.platforms ?? []) platforms.add(slug);
      byKey.set(key, platforms);
    }
  }
  return byKey;
}

function parseExplicitGamebananaName(name) {
  const match = name.match(/^(.*?)\s*\(([^()]+)\)\s*$/u);
  if (!match) return null;
  const base = match[1].trim();
  const tag = match[2].trim();
  if (!base || /^\d{4}$/u.test(tag)) return { excluded: true };
  const parts = tag
    .split(/\s*(?:&|\/|,)\s*/u)
    .map((part) => part.trim())
    .filter(Boolean);
  if (!parts.length) return { excluded: true };
  const slugs = new Set();
  for (const part of parts) {
    const resolved = PLATFORM_SLUGS_BY_ALIAS.get(normalizeTitle(part));
    if (!resolved) return { excluded: true };
    for (const slug of resolved) slugs.add(slug);
  }
  return { excluded: false, platforms: [...slugs].sort(compareStrings), title: base };
}

function filterPlatformsByReleaseYear(slugs, releaseYear) {
  if (!releaseYear || releaseYear <= 1970) return slugs;
  return slugs.filter((slug) => {
    const family = slug.replace(/-(?:digital|psn)$/u, "");
    const cutoff = CONSOLE_MAX_RELEASE_YEAR[family];
    return !cutoff || releaseYear <= cutoff;
  });
}

function singleConsoleFamilySlugs(slugs) {
  const families = new Set(slugs.map((slug) => slug.replace(/-(?:digital|psn)$/u, "")));
  return families.size === 1 ? [...slugs].sort(compareStrings) : [];
}

function extractGamebananaReleaseYear(record) {
  const raw = String(record._dsReleaseDate ?? record.releaseDate ?? "");
  return /^\d{4}/u.test(raw) ? Number(raw.slice(0, 4)) : 0;
}

function isActiveGamebananaRecord(record) {
  if (!record || typeof record !== "object") return false;
  if (record._bIsTrashed || record._bIsWithheld || record._bIsPrivate) return false;
  const visibility = record._sInitialVisibility ?? record.visibility;
  return !visibility || visibility === "show";
}

function resolvePreMappedGamebanana(record, id, rawName) {
  const platforms = [...new Set(record.platforms.flatMap(resolvePlatformSlugs))].sort(compareStrings);
  const titles = Array.isArray(record.titles)
    ? [...new Set(record.titles.map((title) => decodeHtml(String(title)).trim()).filter(Boolean))]
    : [rawName];
  return platforms.length && titles.length ? { id, platforms, titles } : null;
}

function resolveUntaggedGamebanana(rawName, releaseYear, { identifyCatalog, rhdnPlatforms }) {
  if (/[([\]]/u.test(rawName)) return null;
  const key = fullTitleKey(rawName);
  if (!key) return null;
  const rhdnHit = rhdnPlatforms.get(key);
  if (rhdnHit?.size) {
    const platforms = filterPlatformsByReleaseYear([...rhdnHit], releaseYear).sort(compareStrings);
    return platforms.length ? platforms : null;
  }
  const identifyHit = identifyCatalog?.get(key);
  if (!identifyHit?.size) return null;
  const platforms = singleConsoleFamilySlugs(filterPlatformsByReleaseYear([...identifyHit], releaseYear));
  return platforms.length ? platforms : null;
}

function resolveGamebananaEntry(record, context) {
  if (!isActiveGamebananaRecord(record)) return null;
  const id = Number(record._idRow ?? record.id);
  if (!Number.isInteger(id) || id <= 0) return null;
  const profileUrl = record._sProfileUrl ?? record.url;
  if (profileUrl) assertAllowedUrl(profileUrl, GAMEBANANA_HOSTS, "GameBanana");
  const rawName = decodeHtml(String(record._sName ?? record.name ?? record.titles?.[0] ?? "")).trim();
  if (!rawName) return null;
  if (Array.isArray(record.platforms) && record.platforms.length) {
    return resolvePreMappedGamebanana(record, id, rawName);
  }
  if (NON_ROM_TITLE_PATTERN.test(rawName)) return null;
  const explicit = parseExplicitGamebananaName(rawName);
  if (explicit) {
    return explicit.excluded ? null : { id, platforms: explicit.platforms, titles: [explicit.title] };
  }
  const platforms = resolveUntaggedGamebanana(rawName, extractGamebananaReleaseYear(record), context);
  return platforms ? { id, platforms, titles: [rawName] } : null;
}

/** Map GameBanana game records to normalized identify platforms and titles. */
export function mapGamebananaGames(records, { identifyCatalog = new Map(), rhdnGames = [] } = {}) {
  const rhdnPlatforms = buildRhdnPlatformIndex(rhdnGames);
  const byId = new Map();
  for (const record of records) {
    const entry = resolveGamebananaEntry(record, { identifyCatalog, rhdnPlatforms });
    if (!entry) continue;
    const existing = byId.get(entry.id);
    if (!existing) {
      byId.set(entry.id, {
        id: entry.id,
        platforms: new Set(entry.platforms),
        titles: new Set(entry.titles),
      });
      continue;
    }
    for (const platform of entry.platforms) existing.platforms.add(platform);
    for (const title of entry.titles) existing.titles.add(title);
  }
  return [...byId.values()]
    .map((item) => ({
      id: item.id,
      platforms: [...item.platforms].sort(compareStrings),
      titles: [...item.titles],
    }))
    .sort((left, right) => left.id - right.id);
}

async function fetchJsonOnce(url, { fetchImpl, headers }) {
  const response = await fetchImpl(url, {
    headers: { accept: "application/json", "user-agent": USER_AGENT, ...headers },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const text = await response.text();
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status} from ${url}`);
    error.retryable = response.status === 429 || response.status >= 500;
    throw error;
  }
  try {
    return JSON.parse(text);
  } catch {
    const error = new Error(`non-JSON response from ${url} (possible anti-bot gate)`);
    error.retryable = false;
    throw error;
  }
}

async function fetchJsonWithRetry(url, { fetchImpl = fetch, headers = {}, retries = FETCH_RETRIES } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fetchJsonOnce(url, { fetchImpl, headers });
    } catch (error) {
      if (error?.retryable === false || attempt === retries) throw error;
      lastError = error;
    }
    await new Promise((done) => setTimeout(done, 500 * (attempt + 1)));
  }
  throw lastError;
}

async function fetchGamebananaPageRange(pageUrl, { concurrency, endPage, fetchImpl, startPage }) {
  const results = new Map();
  let nextPage = startPage;
  const workerCount = Math.max(1, Math.min(concurrency, endPage - startPage + 1));
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextPage <= endPage) {
        const current = nextPage;
        nextPage += 1;
        results.set(current, await fetchJsonWithRetry(pageUrl(current), { fetchImpl }));
      }
    }),
  );
  return results;
}

const gamebananaPageUrl = (page) =>
  `${GAMEBANANA_API_BASE}?_nPerpage=${GAMEBANANA_PER_PAGE}&_nPage=${page}`;

function appendGamebananaRange(records, pages, endPage) {
  for (let page = 2; page <= endPage; page += 1) {
    const data = pages.get(page);
    const items = data?._aRecords ?? [];
    records.push(...items);
    if (data?._aMetadata?._bIsComplete || !items.length) return true;
  }
  return false;
}

async function appendGamebananaTail(records, { fetchImpl, maxPages, startPage }) {
  for (let page = startPage; page <= maxPages; page += 1) {
    const data = await fetchJsonWithRetry(gamebananaPageUrl(page), { fetchImpl });
    const items = data?._aRecords ?? [];
    records.push(...items);
    if (data?._aMetadata?._bIsComplete || !items.length) return;
  }
}

/** Fetch all pages from GameBanana's public `apiv11/Game/Index` endpoint. */
export async function fetchGamebananaGames({
  concurrency = FETCH_CONCURRENCY,
  fetchImpl = fetch,
  maxPages = MAX_GAMEBANANA_PAGES,
} = {}) {
  const first = await fetchJsonWithRetry(gamebananaPageUrl(1), { fetchImpl });
  const records = [...(first?._aRecords ?? [])];
  if (first?._aMetadata?._bIsComplete || !records.length) return records;
  const totalCount = Number(first?._aMetadata?._nRecordCount ?? 0);
  const perPage = Number(first?._aMetadata?._nPerpage ?? GAMEBANANA_PER_PAGE) || GAMEBANANA_PER_PAGE;
  const estimatedPages = Math.min(maxPages, Math.max(1, Math.ceil(totalCount / perPage)));
  let complete = false;
  if (estimatedPages >= 2) {
    const pages = await fetchGamebananaPageRange(gamebananaPageUrl, {
      concurrency,
      endPage: estimatedPages,
      fetchImpl,
      startPage: 2,
    });
    complete = appendGamebananaRange(records, pages, estimatedPages);
  }
  if (!complete) {
    await appendGamebananaTail(records, {
      fetchImpl,
      maxPages,
      startPage: estimatedPages + 1,
    });
  }
  return records;
}

/** Fetch entries from ROMhack Plaza's authenticated API v1 when a user supplies an API token. */
export async function fetchRomhackPlazaApi({
  fetchImpl = fetch,
  maxPages = MAX_ROMHACK_PLAZA_PAGES,
  token,
} = {}) {
  if (!token) throw new Error("ROMhack Plaza API v1 requires an API token");
  const headers = { authorization: `Bearer ${token}` };
  const entries = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const data = await fetchJsonWithRetry(
      `${ROMHACK_PLAZA_API_BASE}/entries/search?page=${page}`,
      { fetchImpl, headers },
    );
    if (data?.ok === false) {
      throw new Error(`ROMhack Plaza API error: ${data.message ?? "request rejected"}`);
    }
    const items = Array.isArray(data?.data) ? data.data : (data?.data?.data ?? []);
    if (!items.length) break;
    entries.push(...items);
    const lastPage = Number(data?.meta?.last_page ?? data?.data?.last_page ?? 0);
    const nextUrl = data?.links?.next ?? data?.data?.next_page_url;
    if ((lastPage > 0 && page >= lastPage) || (!lastPage && !nextUrl)) break;
  }
  return parseRomhackPlazaSnapshot(entries);
}

/** Merge Romhacking.net, ROMhack Plaza, GameBanana, and seed hubs into the shard document. */
export function buildHackLinks(sql, seed, options = {}) {
  const games = sql ? parseRomhackingGames(sql) : (options.existingGames ?? []);
  if (!games.length) throw new Error("no Romhacking.net games provided or preserved");
  const romhackPlaza = options.romhackPlaza
    ? mergeRomhackPlazaEntries(options.romhackPlaza)
    : [];
  const gamebanana = options.gamebanana
    ? mapGamebananaGames(options.gamebanana, {
        identifyCatalog: options.identifyCatalog,
        rhdnGames: games,
      })
    : [];
  return {
    format: HACK_LINKS_FORMAT,
    hubs: validateHubs(seed.hubs),
    games,
    romhackPlaza,
    gamebanana,
  };
}

/** One entry per line, so an update shows as a readable diff. */
export const encodeHackLinks = ({ format, gamebanana = [], games, hubs, romhackPlaza = [] }) => {
  const list = (items) => items.map((item) => JSON.stringify(item)).join(",\n");
  return [
    `{"format":${JSON.stringify(format)},"hubs":[`,
    list(hubs),
    `],"games":[`,
    list(games),
    `],"romhackPlaza":[`,
    list(romhackPlaza),
    `],"gamebanana":[`,
    list(gamebanana),
    "]}\n",
  ].join("\n");
};

function readDump(file) {
  if (!file.endsWith(".zip")) return readFileSync(file, "utf8");
  const result = spawnSync("unzip", ["-p", file, DUMP_ENTRY], { maxBuffer: MAX_DUMP_BYTES });
  if (result.error) throw new Error(`cannot run unzip: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`cannot read ${file}: ${result.stderr.toString().trim()}`);
  }
  return result.stdout.toString("utf8");
}

function readExistingLinks(file) {
  if (!existsSync(file)) return null;
  const parsed = JSON.parse(readFileSync(file, "utf8"));
  if (parsed?.format !== HACK_LINKS_FORMAT) return null;
  return parsed;
}

function writeAtomic(file, content) {
  const tempPath = `${file}.tmp-${process.pid}-${Date.now()}`;
  try {
    writeFileSync(tempPath, content);
    renameSync(tempPath, file);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
}

const VALUE_FLAGS = new Map([
  ["--romhacking", "romhacking"],
  ["--seed", "seed"],
  ["--romhackplaza", "romhackplaza"],
  ["--romhackplaza-token", "romhackplazaToken"],
  ["--gamebanana", "gamebanana"],
  ["--identify-dir", "identifyDir"],
  ["--output", "output"],
]);

const USAGE =
  "usage: import-rom-hack-links.mjs [romhacking.sql.zip] [--romhacking <file>] [--seed <file>] " +
  "[--romhackplaza <file>] [--romhackplaza-token <token>] [--gamebanana <file>] " +
  "[--identify-dir <dir>] [--output <file>] [--offline] [--no-gamebanana] [--no-romhackplaza] [--strict-remote]";

export function parseCliArgs(argv) {
  const options = {
    gamebanana: null,
    identifyDir: defaultIdentifyDir,
    noGamebanana: false,
    noRomhackplaza: false,
    offline: false,
    output: HACK_LINKS_SOURCE,
    romhacking: null,
    romhackplaza: null,
    romhackplazaToken: null,
    seed: defaultSeed,
    strictRemote: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const key = VALUE_FLAGS.get(arg);
    if (key) {
      const value = argv[index + 1];
      if (!value || value.startsWith("-")) throw new Error(`${arg} requires a value\n${USAGE}`);
      options[key] = key === "romhackplazaToken" ? value : resolve(value);
      index += 1;
    } else if (arg === "--offline") {
      options.offline = true;
    } else if (arg === "--no-gamebanana") {
      options.noGamebanana = true;
    } else if (arg === "--no-romhackplaza") {
      options.noRomhackplaza = true;
    } else if (arg === "--strict-remote") {
      options.strictRemote = true;
    } else if (!arg.startsWith("-") && !options.romhacking) {
      options.romhacking = resolve(arg);
    } else {
      throw new Error(`unexpected argument: ${arg}\n${USAGE}`);
    }
  }
  return options;
}

async function resolveRomhackPlazaEntries(options, existing, { fetchImpl, warn }) {
  const fallback = existing?.romhackPlaza ?? [];
  if (options.noRomhackplaza) return fallback;
  if (options.romhackplaza) {
    return parseRomhackPlazaSnapshot(readFileSync(options.romhackplaza, "utf8"));
  }
  const token = options.romhackplazaToken ?? process.env.ROMHACKPLAZA_API_TOKEN;
  if (!token || options.offline) return fallback;
  try {
    return await fetchRomhackPlazaApi({ fetchImpl, token });
  } catch (error) {
    if (options.strictRemote) throw error;
    warn(`warn: ROMhack Plaza fetch failed (${error.message}); keeping ${fallback.length} existing entries`);
    return fallback;
  }
}

async function resolveGamebananaRecords(options, existing, { fetchImpl, warn }) {
  const fallback = existing?.gamebanana ?? [];
  if (options.noGamebanana) return { preserved: fallback, raw: null };
  if (options.gamebanana) {
    return { preserved: null, raw: parseGamebananaSnapshot(readFileSync(options.gamebanana, "utf8")) };
  }
  if (options.offline) return { preserved: fallback, raw: null };
  try {
    return { preserved: null, raw: await fetchGamebananaGames({ fetchImpl }) };
  } catch (error) {
    if (options.strictRemote) throw error;
    warn(`warn: GameBanana fetch failed (${error.message}); keeping ${fallback.length} existing entries`);
    return { preserved: fallback, raw: null };
  }
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const warn = deps.warn ?? ((line) => console.error(line));
  const options = parseCliArgs(argv);
  const existing = readExistingLinks(options.output);
  if (!options.romhacking && !existing?.games?.length) {
    throw new Error(`no Romhacking.net dump provided and no existing games at ${options.output}\n${USAGE}`);
  }
  const sql = options.romhacking ? readDump(options.romhacking) : null;
  const seed = JSON.parse(readFileSync(options.seed, "utf8"));
  const identifyCatalog = loadIdentifyCatalog(options.identifyDir);
  const romhackPlaza = await resolveRomhackPlazaEntries(options, existing, { fetchImpl, warn });
  const gb = await resolveGamebananaRecords(options, existing, { fetchImpl, warn });
  const links = buildHackLinks(sql, seed, {
    existingGames: existing?.games ?? [],
    gamebanana: gb.raw ?? gb.preserved,
    identifyCatalog,
    romhackPlaza,
  });
  writeAtomic(options.output, encodeHackLinks(links));
  const hashed = links.games.filter((game) => game.crc32 || game.sha1).length;
  console.log(
    `wrote ${links.games.length} Romhacking.net games (${hashed} with hashes), ` +
      `${links.romhackPlaza.length} ROMhack Plaza games, ` +
      `${links.gamebanana.length} GameBanana games, and ${links.hubs.length} hubs`,
  );
  return links;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`error: ${error.message}`);
    process.exitCode = 1;
  });
}
