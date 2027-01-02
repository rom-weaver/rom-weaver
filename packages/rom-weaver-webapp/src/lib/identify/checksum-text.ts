/** The algorithm a readme or database names before the digest, and the mark after it: `CRC32: `. */
const CHECKSUM_LABEL = /^(?:crc-?32|crc|md5|sha-?1|sha-?256)(?![0-9a-z])(?:\s*(?:hash|checksum|sum))?[\s:=]*/u;

/** Shortest digest. Shorter hex text such as "dead" or "cafe" is a plausible game name. */
const MIN_CHECKSUM_LENGTH = 8;

/** Digests long enough that hex groups adding up to one cannot be a name. CRC32 is not: "Deca 2000". */
const GROUPED_LENGTHS = new Set([32, 40]);

/**
 * The lower-case digest in a pasted checksum, without its label, `0x` prefix or spaces. `undefined`
 * when the text reads as a name. The digest's length MUST still be checked.
 */
const readChecksumText = (text: string): string | undefined => {
  const typed = text.trim().toLowerCase();
  const unlabelled = typed.replace(CHECKSUM_LABEL, "").replace(/^0x/u, "");
  const digest = unlabelled.replace(/\s+/gu, "");
  if (digest.length < MIN_CHECKSUM_LENGTH || !/^[0-9a-f]+$/u.test(digest)) return undefined;
  const isMarked = unlabelled !== typed;
  const isGrouped = digest !== unlabelled;
  return isMarked || !isGrouped || GROUPED_LENGTHS.has(digest.length) ? digest : undefined;
};

export { readChecksumText };
