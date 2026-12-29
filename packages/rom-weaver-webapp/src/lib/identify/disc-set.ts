/**
 * A multi-disc game is one game. The databases record each disc as its own release,
 * such as `Game (USA) (Disc 1)`. This module puts the discs back together by name.
 */
import type { ParsedIdentifyTitleMatch } from "../../types/identify.ts";

/** `(Disc 1)`, `(Disc 2 of 3)` or `(Disc A)`. */
const DISC_MARKER = /\s*\(Disc (\d+|[A-Z])(?: of \d+)?\)/i;

/** One disc of a set: its number or letter, and its release. */
type RomDisc = { disc: string; match: ParsedIdentifyTitleMatch };

const discParts = (name: string) => {
  const marker = DISC_MARKER.exec(name);
  if (!marker) return undefined;
  return {
    disc: (marker[1] as string).toUpperCase(),
    game: name.slice(0, marker.index).trim().toLowerCase(),
    /** What follows the marker: a revision, a disc title. */
    tags: name
      .slice(marker.index + marker[0].length)
      .trim()
      .toLowerCase(),
  };
};

const withoutDiscMarker = (name: string) => name.replace(DISC_MARKER, "");

const compareDiscs = (left: string, right: string) => left.localeCompare(right, undefined, { numeric: true });

/**
 * Every disc of the game that `chosen` is one disc of, in disc order. Each other disc takes the
 * release with the same tags, such as its revision. Failing that, it takes the untagged release, then the first.
 * Empty when `chosen` names no disc, or no other disc is known.
 */
const discSetOf = (chosen: ParsedIdentifyTitleMatch, releases: readonly ParsedIdentifyTitleMatch[]): RomDisc[] => {
  const wanted = discParts(chosen.name);
  if (!wanted) return [];
  const rank = (tags: string) => (tags === wanted.tags ? 2 : tags ? 0 : 1);
  const discs = new Map<string, { match: ParsedIdentifyTitleMatch; rank: number }>([
    [wanted.disc, { match: chosen, rank: Number.POSITIVE_INFINITY }],
  ]);
  for (const match of releases) {
    const parts = discParts(match.name);
    if (parts?.game !== wanted.game || match.platform !== chosen.platform) continue;
    const held = discs.get(parts.disc);
    if (!held || rank(parts.tags) > held.rank) discs.set(parts.disc, { match, rank: rank(parts.tags) });
  }
  if (discs.size < 2) return [];
  return [...discs]
    .map(([disc, { match }]) => ({ disc, match }))
    .sort((left, right) => compareDiscs(left.disc, right.disc));
};

/**
 * Each row is one release of a game, with all its discs.
 * Releases that differ in anything but the disc number stay apart.
 */
const groupDiscReleases = (releases: readonly ParsedIdentifyTitleMatch[]): ParsedIdentifyTitleMatch[][] => {
  const groups: ParsedIdentifyTitleMatch[][] = [];
  const open = new Map<string, { discs: Set<string>; releases: ParsedIdentifyTitleMatch[] }>();
  for (const match of releases) {
    const parts = discParts(match.name);
    if (!parts) {
      groups.push([match]);
      continue;
    }
    const key = [match.database, match.platform, match.variant, match.region, withoutDiscMarker(match.name)].join("/");
    const group = open.get(key);
    if (group && !group.discs.has(parts.disc)) {
      group.discs.add(parts.disc);
      group.releases.push(match);
      continue;
    }
    const started = { discs: new Set([parts.disc]), releases: [match] };
    open.set(key, started);
    groups.push(started.releases);
  }
  for (const group of groups) {
    group.sort((left, right) => compareDiscs(discParts(left.name)?.disc ?? "", discParts(right.name)?.disc ?? ""));
  }
  return groups;
};

const releaseNames = (match: ParsedIdentifyTitleMatch) => [match.name, ...(match.alternateNames ?? [])];

/**
 * The discs that the search itself named, by checksum or game ID. Empty when it named the whole
 * game, which leaves no one disc to point at.
 */
const matchedDiscs = (discs: readonly RomDisc[], matched: readonly string[] | undefined): Set<string> => {
  const names = new Set(matched);
  const found = discs.filter((entry) => releaseNames(entry.match).some((name) => names.has(name)));
  return new Set(found.length < discs.length ? found.map((entry) => entry.disc) : []);
};

export { discParts, discSetOf, groupDiscReleases, matchedDiscs, type RomDisc, withoutDiscMarker };
