// A `.gdi` track line is `num lba type sectorSize filename fileOffset`; the
// filename (5th column) may be quoted. The first non-empty line is the track
// count. Returns the referenced data-file names in order.
const parseGdiFileReferences = (gdiText: string): string[] => {
  const lines = gdiText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const references: string[] = [];
  for (const line of lines.slice(1)) {
    // The sticky flag keeps the match at the start of the line.
    const match = line.match(/\S+\s+\S+\s+\S+\s+\S+\s+(?:"([^"]+)"|(\S+))/y);
    const name = match?.[1] ?? match?.[2];
    if (name) references.push(name);
  }
  return references;
};

/** Name of a matched track entry. The entry regexes always capture either a quoted or a bare name. */
const matchedName = (quoted: string | undefined, bare: string | undefined): string => (quoted ?? bare) as string;

const replaceGdiFileReferences = (gdiText: string, replace: (name: string) => string | undefined): string =>
  gdiText.replace(
    /^([ \t]*\d+[ \t]+\d+[ \t]+\d+[ \t]+\d+[ \t]+)(?:"([^"\r\n]+)"|([^\s"\r\n]+))/gm,
    (line, prefix: string, quoted: string | undefined, bare: string | undefined) => {
      const name = matchedName(quoted, bare);
      const replacement = replace(name);
      return replacement && replacement !== name ? `${prefix}"${replacement}"` : line;
    },
  );

// Mirrors `raw_declaration_edit` in `staging.rs`: only the rebuilt track's `2048` entry becomes `2352`, and the offset column stays.
const declareRawGdiTracks = (gdiText: string, isRawTrack: (name: string) => boolean): string =>
  gdiText.replace(
    /^([ \t]*\d+[ \t]+\d+[ \t]+\d+[ \t]+)2048(?=[ \t]+(?:"([^"\r\n]+)"|([^\s"\r\n]+)))/gm,
    (entry, prefix: string, quoted: string | undefined, bare: string | undefined) =>
      isRawTrack(matchedName(quoted, bare)) ? `${prefix}2352` : entry,
  );

export { declareRawGdiTracks, parseGdiFileReferences, replaceGdiFileReferences };
