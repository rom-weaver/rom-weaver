/**
 * Cross-platform game ID index: the disc serials and cartridge game codes the
 * databases record, each pointing at the releases that carry it. A name search
 * reads it so `SLUS-00594` or `BPEE` finds a game without a ROM or a platform.
 *
 * Shared by the data builder (`scripts/build-identify-index.mjs`) and the
 * browser (`platform/browser/identify-packs.ts`). It MUST stay free of Node
 * and DOM APIs.
 */

const SERIAL_INDEX_FORMAT = "rom-weaver-identify-serial-index-v1";

/** Shorter text matches too many codes by accident; real IDs start at 4 characters. */
const MIN_ID_LENGTH = 4;
const MAX_ID_LENGTH = 32;

/** @typedef {{ name: string; serial: string; slug: string }} SerialHit */
/** @typedef {{ packs: string[]; releases: Map<string, SerialHit[]> }} SerialIndex */

/**
 * Case and punctuation differ between a box, a disc, and a database: `SLUS_005.94` is `SLUS-00594`.
 *
 * @param {unknown} value
 * @returns {string}
 */
const normalizeSerial = (value) =>
  String(value ?? "")
    .toUpperCase()
    .replaceAll(/[^A-Z0-9]/gu, "");

/** The four-character code inside a Nintendo serial such as `DL-DOL-GALE-USA` or `CTR-P-BP4J`. */
const NINTENDO_CODE = /^(?:DL-DOL|RVL|CTR-[A-Z]|CGB|DMG|AGB|NTR|TWL|NUS)-([A-Z0-9]{4})(?:-|$)/u;
/** Redump appends a disc number to some PlayStation serials, such as `SLUS-80594-0`. */
const PLAYSTATION_DISC_SUFFIX = /^([A-Z]{4}-\d{5})-\d{1,2}$/u;

/**
 * Every normalized spelling a stored serial answers to.
 *
 * @param {unknown} serial
 * @returns {string[]}
 */
const serialKeys = (serial) => {
  const text = String(serial ?? "")
    .trim()
    .toUpperCase();
  const keys = [text, NINTENDO_CODE.exec(text)?.[1], PLAYSTATION_DISC_SUFFIX.exec(text)?.[1]];
  return [...new Set(keys.map(normalizeSerial).filter((key) => key.length >= MIN_ID_LENGTH))];
};

/**
 * The spellings to try for a typed ID, most exact first.
 *
 * @param {string} query
 * @returns {string[]}
 */
const queryKeys = (query) => {
  const text = String(query ?? "")
    .trim()
    .toUpperCase();
  const full = normalizeSerial(text);
  const code = NINTENDO_CODE.exec(text.replaceAll(/\s+/gu, "-"))?.[1];
  // A six-character disc ID (`GALE01`) is the game code plus the publisher.
  const discId = /^([A-Z][A-Z0-9]{3})\d{2}$/u.exec(full)?.[1];
  return [full, code, discId].flatMap((key) =>
    key && key.length >= MIN_ID_LENGTH && key.length <= MAX_ID_LENGTH ? [key] : [],
  );
};

/**
 * True for text that could be a game ID: one with a digit or a Nintendo prefix, or a single four-character code.
 *
 * @param {string} query
 * @returns {boolean}
 */
const looksLikeSerial = (query) => {
  const text = String(query ?? "").trim();
  if (text.length > MAX_ID_LENGTH) return false;
  const full = normalizeSerial(text);
  if (full.length < MIN_ID_LENGTH) return false;
  if (/^[A-Za-z0-9]{4}$/u.test(text) || NINTENDO_CODE.test(text.toUpperCase())) return true;
  return /\d/u.test(full) && /^[A-Za-z0-9 ._()-]+$/u.test(text);
};

/**
 * @param {string} left
 * @param {string} right
 */
const compare = (left, right) => (left < right ? -1 : left > right ? 1 : 0);

/**
 * The serials of each release name, without the values no query could match.
 *
 * @param {Array<{ name: string; serials: string[] }>} releases
 * @returns {Map<string, Set<string>>}
 */
const serialsByName = (releases) => {
  /** @type {Map<string, Set<string>>} */
  const byName = new Map();
  for (const { name, serials } of releases) {
    const known = byName.get(name) ?? new Set();
    for (const serial of serials) {
      const text = String(serial ?? "").trim();
      if (serialKeys(text).length) known.add(text);
    }
    if (known.size) byName.set(name, known);
  }
  return byName;
};

/**
 * Serialize one entry per pack: `[slug, [[releaseName, serial, ...], ...]]`.
 * Sorted by code point so a rebuild of the same data is byte-identical.
 *
 * @param {Iterable<{ slug: string; releases: Array<{ name: string; serials: string[] }> }>} packs
 * @returns {string}
 */
const encodeSerialIndex = (packs) => {
  /** @type {Array<[string, string[][]]>} */
  const encoded = [];
  for (const { slug, releases } of [...packs].sort((left, right) => compare(left.slug, right.slug))) {
    const byName = [...serialsByName(releases)].sort(([left], [right]) => compare(left, right));
    if (byName.length) encoded.push([slug, byName.map(([name, serials]) => [name, ...[...serials].sort()])]);
  }
  return `${JSON.stringify({ format: SERIAL_INDEX_FORMAT, packs: encoded })}\n`;
};

/**
 * File one release under every spelling of its serial.
 *
 * @param {Map<string, SerialHit[]>} releases
 * @param {SerialHit} hit
 */
const addHit = (releases, hit) => {
  for (const key of serialKeys(hit.serial)) {
    const hits = releases.get(key);
    if (hits) hits.push(hit);
    else releases.set(key, [hit]);
  }
};

/**
 * Parse the file into a lookup map from normalized ID to the releases that carry it.
 *
 * @param {string} text
 * @returns {SerialIndex}
 */
const parseSerialIndex = (text) => {
  const data = JSON.parse(text);
  if (data?.format !== SERIAL_INDEX_FORMAT) throw new Error(`serial index has format ${data?.format}`);
  if (!Array.isArray(data.packs)) throw new Error("serial index has no packs");
  /** @type {string[]} */
  const packs = [];
  /** @type {Map<string, SerialHit[]>} */
  const releases = new Map();
  for (const [slug, entries] of data.packs) {
    packs.push(slug);
    for (const [name, ...serials] of entries) {
      for (const serial of serials) addHit(releases, { name, serial, slug });
    }
  }
  return { packs, releases };
};

/**
 * The releases a typed ID names, from the most exact spelling that has any.
 *
 * @param {SerialIndex} index
 * @param {string} query
 * @returns {SerialHit[]}
 */
const lookupSerial = (index, query) => {
  for (const key of queryKeys(query)) {
    const hits = index.releases.get(key);
    if (hits) return hits;
  }
  return [];
};

export { encodeSerialIndex, looksLikeSerial, lookupSerial, parseSerialIndex, SERIAL_INDEX_FORMAT };
