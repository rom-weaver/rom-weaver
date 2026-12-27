#!/usr/bin/env node

// Builds data/rom-hack-links.json from the Romhacking.net metadata dump and the
// curated seed. The dump is not in the repository, so the result is committed.

import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { HACK_LINKS_FORMAT, HACK_LINKS_SOURCE, slugifyPlatform } from "./build-identify-index.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const defaultSeed = join(repoRoot, "data", "rom-hack-links-seed.json");
const DUMP_ENTRY = "romhacking.sql";
const MAX_DUMP_BYTES = 256 * 1024 * 1024;

// Patch and hack sites only. romhackpatcher.com is excluded by policy (#2128).
const EXCLUDED_HOSTS = new Set(["romhackpatcher.com", "www.romhackpatcher.com"]);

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

const SQL_ESCAPES = { 0: "\0", b: "\b", n: "\n", r: "\r", t: "\t", Z: "\x1a" };
const unescapeSql = (text) =>
  text.replace(/\\([\s\S])|''/gu, (match, escaped) =>
    escaped === undefined ? "'" : (SQL_ESCAPES[escaped] ?? escaped),
  );

const HTML_ENTITIES = { amp: "&", gt: ">", lt: "<", nbsp: " ", quot: '"' };
const decodeHtml = (text) =>
  text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/giu, (entity, decimal, hex, name) => {
    if (decimal) return String.fromCodePoint(Number(decimal));
    if (hex) return String.fromCodePoint(Number.parseInt(hex, 16));
    return HTML_ENTITIES[name.toLowerCase()] ?? entity;
  });

// A quoted string, a bare value, or punctuation, after any whitespace.
const SQL_TOKEN = /\s*(?:'((?:[^'\\]|\\[\s\S]|'')*)'|([^\s,()';]+)|([(),;]))/uy;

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
    const url = new URL(hub.url);
    if (url.protocol !== "https:" || EXCLUDED_HOSTS.has(url.hostname)) {
      throw new Error(`hub URL is not allowed: ${hub.url}`);
    }
    if (!(hub.site && hub.label && hub.platforms?.length && hub.titles?.length)) {
      throw new Error(`hub is incomplete: ${hub.url}`);
    }
  }
  return hubs;
}

export function buildHackLinks(sql, seed) {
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
    if (!knownConsoles.has(row.platformid))
      throw new Error(`game ${row.gamekey} names an unknown console`);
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
  return { format: HACK_LINKS_FORMAT, games, hubs: validateHubs(seed.hubs) };
}

/** One game per line, so an update shows as a readable diff. */
export const encodeHackLinks = ({ format, games, hubs }) =>
  [
    `{"format":${JSON.stringify(format)},"hubs":[`,
    hubs.map((hub) => JSON.stringify(hub)).join(",\n"),
    `],"games":[`,
    games.map((game) => JSON.stringify(game)).join(",\n"),
    "]}\n",
  ].join("\n");

function readDump(file) {
  if (!file.endsWith(".zip")) return readFileSync(file, "utf8");
  const result = spawnSync("unzip", ["-p", file, DUMP_ENTRY], { maxBuffer: MAX_DUMP_BYTES });
  if (result.error) throw new Error(`cannot run unzip: ${result.error.message}`);
  if (result.status !== 0)
    throw new Error(`cannot read ${file}: ${result.stderr.toString().trim()}`);
  return result.stdout.toString("utf8");
}

export function main(argv = process.argv.slice(2)) {
  if (argv.length !== 1 || argv[0].startsWith("-")) {
    throw new Error("usage: import-rom-hack-links.mjs <romhacking.sql.zip>");
  }
  const links = buildHackLinks(
    readDump(resolve(argv[0])),
    JSON.parse(readFileSync(defaultSeed, "utf8")),
  );
  writeFileSync(HACK_LINKS_SOURCE, encodeHackLinks(links));
  const hashed = links.games.filter((game) => game.crc32 || game.sha1).length;
  console.log(
    `wrote ${links.games.length} games (${hashed} with hashes) and ${links.hubs.length} hubs`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(`error: ${error.message}`);
    process.exitCode = 1;
  }
}
