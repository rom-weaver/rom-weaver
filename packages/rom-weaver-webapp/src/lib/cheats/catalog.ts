import { type IdentifyCatalog, normalizePlatformAlias, resolveCatalogPlatform } from "../identify/identify-catalog.ts";
import {
  type CheatManualOnlySystem,
  type ClassifiedCheatRecord,
  type CheatDatabaseEntry,
  type CheatDatabaseIndex,
  type CheatDatabaseRecord,
  type CheatGameMatch,
  type CheatGameRecord,
  type CheatRomIdentity,
  type CheatSystemShard,
} from "./model.ts";

const GAME_BOY_SLUG = "nintendo-game-boy";
const GAME_BOY_COLOR_SLUG = "nintendo-game-boy-color";
const MASTER_SYSTEM_SLUG = "sega-master-system-mark-iii";
const GAME_GEAR_SLUG = "sega-game-gear";
const MEGA_DRIVE_SLUG = "sega-mega-drive-genesis";
const SEGA_32X_SLUG = "sega-32x";

/** Cartridge extensions that name a platform when ingest reported no tag. */
const SLUG_BY_EXTENSION: Record<string, string> = {
  gb: GAME_BOY_SLUG,
  gba: "nintendo-game-boy-advance",
  gbc: GAME_BOY_COLOR_SLUG,
  sms: MASTER_SYSTEM_SLUG,
  gg: GAME_GEAR_SLUG,
  "32x": SEGA_32X_SLUG,
};

/**
 * Consoles that share a ROM header with another console, so ingest reports one
 * platform tag for both. The file extension is the one signal that separates
 * them, and the narrower shard is used only when the index carries it.
 */
const EXTENSION_OVERRIDES: Array<{ from: string; extension: string; to: string }> = [
  { from: GAME_BOY_SLUG, extension: "gbc", to: GAME_BOY_COLOR_SLUG },
  { from: MASTER_SYSTEM_SLUG, extension: "gg", to: GAME_GEAR_SLUG },
  { from: MEGA_DRIVE_SLUG, extension: "32x", to: SEGA_32X_SLUG },
];

const extensionOf = (fileName: string | undefined): string =>
  (fileName ?? "").slice((fileName ?? "").lastIndexOf(".") + 1).toLocaleLowerCase("en-US");

/**
 * Pick the shard for a ROM's platform tag. The identify catalog owns the alias
 * rules, so whatever name ingest reported resolves to the same pack slug the
 * identify run uses; a deployment without a catalog falls back to comparing
 * normalized platform names against the index rows.
 */
export const resolveCheatDatabaseEntry = (
  index: CheatDatabaseIndex | undefined,
  catalog: IdentifyCatalog | undefined,
  identity: Pick<CheatRomIdentity, "platform" | "fileName"> | null,
): CheatDatabaseEntry | undefined => {
  if (!(index && identity)) return undefined;
  const platform = identity.platform;
  let slug = platform ? resolveCatalogPlatform(catalog, platform)?.packSlug : undefined;
  if (!slug && platform) {
    const normalized = normalizePlatformAlias(platform);
    slug = index.entries.find((entry) => normalizePlatformAlias(entry.platform) === normalized)?.slug;
  }
  if (!(slug || platform)) slug = SLUG_BY_EXTENSION[extensionOf(identity.fileName)];
  const extension = extensionOf(identity.fileName);
  const override = EXTENSION_OVERRIDES.find((rule) => rule.from === slug && rule.extension === extension);
  if (override && index.entries.some((entry) => entry.slug === override.to)) slug = override.to;
  return index.entries.find((entry) => entry.slug === slug);
};

/**
 * Platform aliases for the systems the code decoder handles but no cheat shard
 * covers. They mirror the identify catalog's alias list, so a deployment that
 * ships no catalog resolves the same names.
 */
const MANUAL_ONLY_PLATFORM_ALIASES: Record<CheatManualOnlySystem, string[]> = {
  playstation: ["sony playstation", "playstation", "psx", "ps1"],
};

/**
 * The manual-only cheat system for a ROM, or `undefined`. Callers MUST use this
 * only when `resolveCheatDatabaseEntry` found no shard: a system with a shard
 * is never manual-only.
 */
export const resolveManualOnlyCheatSystem = (
  catalog: IdentifyCatalog | undefined,
  identity: Pick<CheatRomIdentity, "platform"> | null,
): CheatManualOnlySystem | undefined => {
  const platform = identity?.platform;
  if (!platform) return undefined;
  const names = [platform, resolveCatalogPlatform(catalog, platform)?.canonicalPlatform ?? ""]
    .filter(Boolean)
    .map(normalizePlatformAlias);
  const found = Object.entries(MANUAL_ONLY_PLATFORM_ALIASES).find(([, aliases]) =>
    aliases.some((alias) => names.includes(alias)),
  );
  return found ? (found[0] as CheatManualOnlySystem) : undefined;
};

/**
 * True when the ROM names a platform that neither a cheat shard nor the code
 * decoder covers. A ROM without a platform tag is never unsupported: the user
 * can still pick its system by hand. Without the catalog, header names such as
 * "Nintendo Entertainment System" miss their shard, so no verdict is given.
 */
export const isUnsupportedCheatSystem = (
  index: CheatDatabaseIndex | undefined,
  catalog: IdentifyCatalog | undefined,
  identity: Pick<CheatRomIdentity, "platform" | "fileName"> | null,
): boolean =>
  !!(index && catalog && identity?.platform) &&
  !resolveCheatDatabaseEntry(index, catalog, identity) &&
  !resolveManualOnlyCheatSystem(catalog, identity);

/** Accent-fold and lower-case only, so free text keeps bracketed words and raw codes. */
const foldCheatSearchText = (value: string): string =>
  value
    .normalize("NFKD")
    .toLocaleLowerCase("en-US")
    .replace(/\p{M}+/gu, "");

const normalizeCheatSearchText = (value: string): string =>
  foldCheatSearchText(value)
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();

/**
 * Fold a title, file name, or search query into its comparison form: accents
 * folded to their base letter, lower-case, extension dropped, bracketed
 * region/revision tags dropped (nested brackets included), and every run of
 * non-alphanumerics collapsed to one space. Mirrors Rust `normalize_text` in
 * `cheat_database.rs`; both run the cases in
 * `crates/rom-weaver-cli/tests/fixtures/cheat-title-normalization.json`. That
 * Rust module is native-only, so the browser keeps this copy.
 */
export const normalizeCheatText = (value: string): string => {
  const folded = foldCheatSearchText(value).replace(/\.[a-z0-9]{1,8}$/u, "");
  let depth = 0;
  let stripped = "";
  for (const character of folded) {
    if (character === "(" || character === "[") depth += 1;
    else if (character === ")" || character === "]") {
      depth = Math.max(0, depth - 1);
      stripped += " ";
    } else if (depth === 0) stripped += character;
  }
  return stripped.replace(/[^a-z0-9]+/gu, " ").trim();
};

const checksumValues = (game: CheatGameRecord): Array<[string, string]> =>
  game.checksums.flatMap((release) =>
    (["crc32", "md5", "sha1"] as const).flatMap((algorithm) => {
      const value = release[algorithm];
      return value ? [[algorithm, value] as const] : [];
    }),
  );

export const matchCheatGame = (
  identity: CheatRomIdentity | null,
  entry: CheatDatabaseEntry | undefined,
  shard?: CheatSystemShard,
): CheatGameMatch => {
  if (!identity) return { kind: "no-rom" };
  if (!entry) return { kind: "unsupported-system", platform: identity.platform };
  if (!shard) return { kind: "none" };

  const checksums = new Map(
    Object.entries(identity.checksums ?? {}).map(([algorithm, value]) => [
      algorithm.toLocaleLowerCase("en-US"),
      (Array.isArray(value) ? value : [value]).map((item) => item.toLocaleLowerCase("en-US")),
    ]),
  );
  const exact = shard.games.find((game) =>
    checksumValues(game).some(([algorithm, value]) =>
      checksums.get(algorithm)?.includes(value.toLocaleLowerCase("en-US")),
    ),
  );
  if (exact) return { kind: "exact", game: exact };

  const title = normalizeCheatText(identity.title || identity.fileName || "");
  if (!title) return { kind: "none" };
  const probable = shard.games.find((game) =>
    [game.title, game.normalizedTitle].some((candidate) => normalizeCheatText(candidate) === title),
  );
  return probable ? { kind: "title", game: probable } : { kind: "none" };
};

export const selectManualGame = (shard: CheatSystemShard | undefined, gameId: string): CheatGameMatch => {
  const game = shard?.games.find((candidate) => candidate.id === gameId);
  return game ? { kind: "manual", game } : { kind: "none" };
};

const matchesCheatSearch = (
  { description, rawCode }: Pick<CheatDatabaseRecord, "description" | "rawCode">,
  needle: string,
): boolean => normalizeCheatSearchText(`${description} ${rawCode ?? ""}`).includes(needle);

export const searchCheatRecords = <T extends CheatDatabaseRecord>(
  records: readonly T[],
  query: string,
): readonly T[] => {
  const needle = normalizeCheatSearchText(query);
  return needle ? records.filter((record) => matchesCheatSearch(record, needle)) : records;
};

export const filterCheats = (cheats: ClassifiedCheatRecord[], query: string): ClassifiedCheatRecord[] => {
  const needle = normalizeCheatSearchText(query);
  if (!needle) return cheats;
  return cheats.filter((cheat) => matchesCheatSearch(cheat.record, needle));
};

export const reconcileSelectedCheatIds = (
  selectedIds: ReadonlySet<string>,
  records: ClassifiedCheatRecord[],
): Set<string> => {
  const available = new Set(records.map(({ record }) => record.id));
  return new Set([...selectedIds].filter((id) => available.has(id)));
};
