/**
 * @typedef {{ id: string, label: string, offset: number }} SearchHeading
 * @typedef {{ id: string | null, label: string, text: string, headings?: readonly SearchHeading[] }} SearchEntry
 * @typedef {{ description: string, html: string, label: string, sections: readonly { id: string, label: string }[], slug: string, title: string }} SearchSourceRoute
 * @typedef {{ description: string, label: string, searchEntries: readonly SearchEntry[], sections: readonly { id: string, label: string }[], slug: string, title: string }} SearchRoute
 * @typedef {{ entry: SearchEntry, heading: SearchHeading | null, route: SearchRoute, routeIndex: number, entryIndex: number, score: number, snippet: string }} SearchMatch
 * @typedef {{ flag: boolean, text: string }} SearchLiteral
 * @typedef {{ index: number, score: number, text: string }} SearchTokenMatch
 */

/** @param {string} value */
const normalizeSearchText = (value) =>
  String(value)
    .normalize("NFKD")
    .replace(/\p{Mark}/gu, "")
    .toLowerCase();

/** @param {string} value */
const searchTokens = (value) => normalizeSearchText(value).match(/[\p{Letter}\p{Number}]+/gu) ?? [];

// Words nearly every guide holds. They would let "how to open a rar" match guides that never say "rar".
const STOP_WORDS = new Set(
  "a an and are as at be by can do does for from how i in is it me my of on or the to what where which with you your".split(
    " ",
  ),
);

/** The words a query is scored on: all of them for a flag or when only stop words are left. @param {string} query */
const queryWords = (query) => {
  const tokens = searchTokens(query);
  if (isFlagQuery(query)) return tokens;
  const words = tokens.filter((token) => !STOP_WORDS.has(token));
  return words.length ? words : tokens;
};

// A CLI flag (`--expect-in`, `-o`) or a pasted sentence is also searched as
// written. The tokenizer splits `--expect-in` into words that appear in nearly
// every guide, so only the exact text separates the option's documentation
// from prose that merely says "expect".
const FLAG_QUERY = /(?:^|\s)--?[\p{Letter}\p{Number}]/u;
const LITERAL_EDGE = /[\p{Letter}\p{Number}-]/u;
const LITERAL_PUNCTUATION = /** @type {Record<string, string>} */ ({
  "\u02bc": "'",
  "\u2018": "'",
  "\u2019": "'",
  "\u201c": '"',
  "\u201d": '"',
});

/**
 * Lowercased, accent-free text with whitespace runs collapsed and curly quotes
 * straightened, plus, when asked, the source index of every output character.
 * Normalizing one character at a time keeps the two in step.
 * @param {string} value @param {boolean} [withMap]
 */
const normalizeLiteral = (value, withMap = false) => {
  let text = "";
  /** @type {number[]} */
  const map = [];
  let index = 0;
  for (const character of String(value)) {
    let normalized;
    const code = character.charCodeAt(0);
    if (/\s/u.test(character)) normalized = text.endsWith(" ") ? "" : " ";
    else if (code < 128) normalized = character.toLowerCase();
    else normalized = LITERAL_PUNCTUATION[character] ?? normalizeSearchText(character);
    text += normalized;
    if (withMap) for (let left = normalized.length; left > 0; left -= 1) map.push(index);
    index += character.length;
  }
  return { map, text };
};

/**
 * The query as a phrase to find verbatim, or null for a single plain word,
 * which the token scorer already handles. Trailing sentence punctuation is
 * dropped so a pasted error message still finds the guide that quotes it.
 * @param {string} query @returns {SearchLiteral | null}
 */
const searchLiteral = (query) => {
  const text = normalizeLiteral(query)
    .text.trim()
    .replace(/[.!?:;,]+$/u, "")
    .trim();
  if (!text) return null;
  const flag = FLAG_QUERY.test(text);
  if (!flag && searchTokens(text).length < 2) return null;
  return { flag, text };
};

/**
 * Where the literal stands in normalized text as a whole phrase or, for a
 * flag, at the start of a longer one (`--expect` while typing `--expect-in`).
 * @param {string} normalized @param {SearchLiteral} literal
 * @returns {{ exact: boolean, index: number } | null}
 */
const locateLiteral = (normalized, literal) => {
  let prefix = null;
  let from = 0;
  for (;;) {
    const index = normalized.indexOf(literal.text, from);
    if (index < 0) return prefix;
    const before = normalized.charAt(index - 1);
    const after = normalized.charAt(index + literal.text.length);
    const cleanStart = !(before && LITERAL_EDGE.test(before));
    if (cleanStart && !(after && LITERAL_EDGE.test(after))) return { exact: true, index };
    if (cleanStart && literal.flag && !prefix) prefix = { exact: false, index };
    from = index + 1;
  }
};

/** @param {string} left @param {string} right @param {number} maximum */
const editDistance = (left, right, maximum) => {
  if (Math.abs(left.length - right.length) > maximum) return maximum + 1;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    let minimum = row;
    for (let column = 1; column <= right.length; column += 1) {
      const cost = left.charAt(row - 1) === right.charAt(column - 1) ? 0 : 1;
      const value = Math.min(
        (current[column - 1] ?? maximum + 1) + 1,
        (previous[column] ?? maximum + 1) + 1,
        (previous[column - 1] ?? maximum + 1) + cost,
      );
      current.push(value);
      minimum = Math.min(minimum, value);
    }
    if (minimum > maximum) return maximum + 1;
    previous = current;
  }
  return previous[right.length] ?? maximum + 1;
};

// One wrong letter in a shorter word is usually another word: "m3u" and "msu".
const FUZZY_MIN_WORD = 4;

/** @param {string} query @param {string} candidate */
const tokenMatchScore = (query, candidate) => {
  if (query === candidate) return 1;
  if (candidate.startsWith(query)) return 0.86;
  if (candidate.includes(query)) return 0.72;
  if (query.length < FUZZY_MIN_WORD) return 0;
  return editDistance(query, candidate, 1) === 1 ? 0.58 : 0;
};

/**
 * The source text a literal query matched exactly, for highlighting.
 * @param {string} text @param {SearchLiteral | null} literal @returns {SearchTokenMatch | null}
 */
const findLiteral = (text, literal) => {
  if (!literal) return null;
  const { map, text: normalized } = normalizeLiteral(text, true);
  const found = locateLiteral(normalized, literal);
  if (!found?.exact) return null;
  const start = map[found.index] ?? 0;
  const last = map[found.index + literal.text.length - 1] ?? start;
  const end = last + ((String(text).codePointAt(last) ?? 0) > 0xffff ? 2 : 1);
  return { index: start, score: 2, text: String(text).slice(start, end) };
};

/** @param {string} text @param {string} query @returns {SearchTokenMatch | null} */
const findSearchLiteral = (text, query) => findLiteral(text, searchLiteral(query));

// Query words this long or longer weigh the same when choosing what to highlight.
const LONG_WORD = 6;
// Shorter query words ("a", "the", "to") are not highlighted once the query has a longer one.
const HIGHLIGHT_MIN_WORD = 4;

/** @param {string} text @param {string} query @returns {SearchTokenMatch | null} */
const findSearchToken = (text, query) => {
  const exact = findSearchLiteral(text, query);
  if (exact) return exact;
  const allTokens = searchTokens(query);
  const longTokens = allTokens.filter((token) => token.length >= HIGHLIGHT_MIN_WORD);
  const queryTokens = longTokens.length ? longTokens : allTokens;
  if (!queryTokens.length) return null;
  let best = null;
  let bestWeight = 0;
  for (const match of String(text).matchAll(/[\p{Letter}\p{Number}]+/gu)) {
    const candidate = normalizeSearchText(match[0]);
    let score = 0;
    let weight = 0;
    for (const queryToken of queryTokens) {
      const tokenScore = tokenMatchScore(queryToken, candidate);
      // A longer query word says more than "a" or "the", so it decides where a pasted sentence matched.
      const tokenWeight = tokenScore * Math.min(queryToken.length, LONG_WORD);
      if (tokenWeight > weight) {
        score = tokenScore;
        weight = tokenWeight;
      }
    }
    if (weight > bestWeight) {
      best = { index: match.index ?? 0, score, text: match[0] };
      bestWeight = weight;
    }
  }
  return best;
};

/**
 * @param {string[]} query @param {Array<{ tokens: string[], weight: number }>} fields
 * @param {number} [required] how many query tokens must match; all by default
 */
const scoreEntry = (query, fields, required = query.length) => {
  let score = 0;
  let missing = 0;
  for (const queryToken of query) {
    let best = 0;
    for (const field of fields) {
      for (const candidate of field.tokens) {
        best = Math.max(best, tokenMatchScore(queryToken, candidate) * field.weight);
      }
    }
    if (best === 0) {
      missing += 1;
      if (query.length - missing < required) return 0;
    }
    score += best;
  }
  return score / query.length;
};

// An excerpt shows a little text before the match so it reads as a sentence.
const SNIPPET_LEAD = 40;

/**
 * @param {string} text @param {string} query
 * @param {number} [at] where the match starts in `text`
 * @param {number} [floor] the excerpt does not start before this, such as the matched heading
 */
const createSnippet = (text, query, at, floor = 0) => {
  const clean = String(text).replace(/\s+/g, " ").trim();
  const firstToken = searchTokens(query)[0];
  const known = at !== undefined && clean === text;
  const startAt = known ? at : firstToken ? normalizeSearchText(clean).indexOf(firstToken) : -1;
  let start = startAt > SNIPPET_LEAD ? startAt - SNIPPET_LEAD : 0;
  if (known) {
    start = Math.min(startAt, Math.max(start, floor));
    // Begin on a word rather than partway through one.
    const space = clean.lastIndexOf(" ", start);
    if (start > floor && start < startAt && space >= floor) start = space + 1;
  }
  const end = Math.min(clean.length, start + 140);
  return `${start > 0 ? "…" : ""}${clean.slice(start, end)}${end < clean.length ? "…" : ""}`;
};

/** Entities marked emits in rendered guide HTML; anything unrecognized decays to a space. */
const TEXT_ENTITIES = /** @type {Record<string, string>} */ ({
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  nbsp: " ",
  quot: '"',
});

/** @param {string} value */
const decodeTextEntities = (value) =>
  value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (_match, reference) => {
    const name = String(reference).toLowerCase();
    const named = TEXT_ENTITIES[name];
    if (named !== undefined) return named;
    if (!name.startsWith("#")) return " ";
    const code = name.startsWith("#x") ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : " ";
  });

/** @param {string} html */
const htmlToText = (html) =>
  decodeTextEntities(String(html).replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();

const SUBHEADING = /<h([3-6])\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>/g;
const HEADING_MARK = "\u0001";

/**
 * A section's plain text plus the `<h3>`-`<h6>` headings inside it, each with
 * the offset where its label starts in that text, so a match deep in a long
 * section can link to the nearest heading instead of the top of the section.
 * @param {string} html @returns {{ headings: SearchHeading[], text: string }}
 */
const sectionText = (html) => {
  /** @type {Array<{ id: string, label: string }>} */
  const found = [];
  const marked = String(html).replace(SUBHEADING, (_match, _depth, id, inner) => {
    found.push({ id, label: htmlToText(inner) });
    return ` ${HEADING_MARK} ${inner} `;
  });
  const parts = htmlToText(marked).split(HEADING_MARK);
  let text = parts[0]?.trimEnd() ?? "";
  /** @type {SearchHeading[]} */
  const headings = [];
  parts.slice(1).forEach((part, index) => {
    const body = part.trim();
    if (text && body) text += " ";
    const heading = found[index];
    if (heading) headings.push({ ...heading, offset: text.length });
    text += body;
  });
  return { headings, text };
};

/** @param {SearchEntry} entry @param {SearchHeading[]} headings @returns {SearchEntry} */
const withHeadings = (entry, headings) => (headings.length ? { ...entry, headings } : entry);

// String-based rather than DOM-based so the index can be prebuilt at build
// time (scripts/docs-virtual-module.mjs) and the guides' HTML never has to
// ship a second time just to be searchable. Guide sections are the top-level
// `<h2>` blocks whose IDs appear in `sections`; pages can also contain other
// h2 blocks, such as the FAQ's question-level contents.
/** @param {SearchSourceRoute} route @returns {SearchRoute} */
const indexRoute = ({ description, html, label, sections, slug, title }) => {
  const parts = String(html).split(/(?=<h2[\s>])/);
  const sectionParts = new Map(
    parts.slice(1).flatMap((part) => {
      const id = part.match(/^<h2\b[^>]*\bid="([^"]+)"/)?.[1];
      return id ? [[id, part]] : [];
    }),
  );
  const intro = sectionText((parts[0] ?? "").replace(/<h1\b[^>]*>[\s\S]*?<\/h1>/, ""));
  const introPrefix = `${title} ${description}`.trim();
  const introGap = intro.text ? 1 : 0;
  /** @type {SearchEntry[]} */
  const entries = [
    withHeadings(
      { id: null, label: title, text: `${introPrefix}${introGap ? " " : ""}${intro.text}`.trim() },
      intro.headings.map((heading) => ({ ...heading, offset: heading.offset + introPrefix.length + introGap })),
    ),
  ];
  for (const section of sections) {
    const part = sectionParts.get(section.id);
    if (part === undefined) continue;
    const { headings, text } = sectionText(part);
    entries.push(withHeadings({ id: section.id, label: section.label, text }, headings));
  }
  return { description, label, searchEntries: entries, sections, slug, title };
};

/** @param {readonly SearchSourceRoute[]} routes */
const createDocsSearchIndex = (routes) => routes.map(indexRoute);

/** Normalized entry text, kept per entry so each keystroke does not redo it. */
const literalTextCache = new WeakMap();

/** @param {SearchEntry} entry @returns {string} */
const literalText = (entry) => {
  let text = literalTextCache.get(entry);
  if (text === undefined) {
    text = normalizeLiteral(entry.text).text;
    literalTextCache.set(entry, text);
  }
  return text;
};

// A pasted message rarely matches a guide word for word, so a long query lets a
// quarter of its words go unmatched; short queries still need every word.
const LONG_QUERY_TOKENS = 5;
const LONG_QUERY_COVERAGE = 0.75;
// Bonuses on top of the token score, which is at most 4: an exact phrase in a
// heading or in the text, or a flag's start while it is still being typed.
const LITERAL_LABEL_BONUS = 3;
const LITERAL_TEXT_BONUS = 2;
const LITERAL_PREFIX_BONUS = 3;
// A section that spells a flag out scores above any token match, so it always
// outranks one that only shares the flag's words (`--algo`, "algorithm"). The
// flag's words say nothing more about a section that has the flag itself, so
// among those, a heading naming it and then repeated use decide.
const FLAG_SCORE = 6;
const FLAG_LABEL_BONUS = 1;
const FLAG_REFERENCE_BONUS = 1.5;
const FLAG_REPEAT_BONUS = 0.25;
const FLAG_REPEAT_LIMIT = 4;

/** @param {string} normalized @param {SearchLiteral} literal */
const countLiteral = (normalized, literal) => {
  let count = 0;
  let from = 0;
  while (count < FLAG_REPEAT_LIMIT + 1) {
    const found = locateLiteral(normalized.slice(from), literal);
    if (!found?.exact) break;
    count += 1;
    from += found.index + literal.text.length;
  }
  return count;
};
// A heading whose words carry the query on their own is where the match is.
const HEADING_MATCH_SCORE = 0.85;

/**
 * Where a match sits in its entry's text: the exact literal, else a heading
 * that names the query, else the closest word. A heading match starts its
 * excerpt on the text under the heading, since the result is labeled with it.
 * @param {SearchEntry} entry @param {string} query @param {string[]} queryTokens @param {number} required
 * @param {{ exact: boolean, index: number } | null} literalMatch
 * @returns {{ excerptAt: number | undefined, floor?: number, offset: number | undefined }}
 */
const matchOffset = (entry, query, queryTokens, required, literalMatch) => {
  if (literalMatch) {
    const offset = normalizeLiteral(entry.text, true).map[literalMatch.index] ?? 0;
    const heading = headingAt(entry, offset);
    if (!heading) return { excerptAt: offset, offset };
    // The heading shows as the result's label, so the excerpt never repeats it.
    const floor = Math.min(entry.text.length, heading.offset + heading.label.length + 1);
    return { excerptAt: Math.max(offset, floor), floor, offset };
  }
  let best = null;
  for (const heading of entry.headings ?? []) {
    const score = scoreEntry(queryTokens, [{ tokens: searchTokens(heading.label), weight: 1 }], required);
    if (score >= HEADING_MATCH_SCORE && (!best || score > best.score)) best = { heading, score };
  }
  if (best) {
    const { label, offset } = best.heading;
    const excerptAt = Math.min(entry.text.length, offset + label.length + 1);
    return { excerptAt, floor: excerptAt, offset };
  }
  const offset = findSearchToken(entry.text, query)?.index;
  return { excerptAt: offset, offset };
};

/** @param {SearchEntry} entry @param {number | undefined} offset @returns {SearchHeading | null} */
const headingAt = (entry, offset) => {
  if (offset === undefined) return null;
  let found = null;
  for (const heading of entry.headings ?? []) {
    if (heading.offset > offset) break;
    found = heading;
  }
  return found;
};

/** @param {SearchRoute} route @param {SearchEntry} entry @param {string} headingLabels */
const entrySearchFields = (route, entry, headingLabels) =>
  entry.id === null
    ? [
        { tokens: searchTokens(route.title), weight: 4 },
        { tokens: searchTokens(route.label), weight: 3 },
        { tokens: searchTokens(entry.label), weight: 4 },
        { tokens: searchTokens(route.description), weight: 2 },
        { tokens: searchTokens(headingLabels), weight: 3 },
        { tokens: searchTokens(entry.text), weight: 1 },
      ]
    : [
        { tokens: searchTokens(entry.label), weight: 4 },
        { tokens: searchTokens(headingLabels), weight: 3 },
        { tokens: searchTokens(entry.text), weight: 1 },
      ];

/**
 * The entry's score once an exact match of the literal in its text is counted.
 * @param {number} score the token score
 * @param {{ route: SearchRoute, entry: SearchEntry, headingLabels: string }} match
 * @param {SearchLiteral} literal
 */
const scoreExactLiteral = (score, { route, entry, headingLabels }, literal) => {
  const inLabel = [entry.label, headingLabels].some(
    (label) => locateLiteral(normalizeLiteral(label).text, literal)?.exact,
  );
  if (!literal.flag) return score + (inLabel ? LITERAL_LABEL_BONUS : LITERAL_TEXT_BONUS);
  const repeats = countLiteral(literalText(entry), literal) - 1;
  const inReference = route.slug === "docs/cli" ? FLAG_REFERENCE_BONUS : 0;
  return (
    FLAG_SCORE +
    inReference +
    (inLabel ? FLAG_LABEL_BONUS : 0) +
    FLAG_REPEAT_BONUS * Math.min(repeats, FLAG_REPEAT_LIMIT)
  );
};

/**
 * @param {readonly SearchRoute[]} routes
 * @param {string} query
 * @param {number} [limit]
 * @returns {Array<{ entry: SearchEntry, exact: boolean, heading: SearchHeading | null, route: SearchRoute, score: number, snippet: string }>}
 */
const searchDocs = (routes, query, limit = 8) => {
  const queryTokens = queryWords(query);
  if (!queryTokens.length) return [];
  const required =
    queryTokens.length >= LONG_QUERY_TOKENS ? Math.ceil(queryTokens.length * LONG_QUERY_COVERAGE) : queryTokens.length;
  const literal = searchLiteral(query);

  /** @type {Array<{ entry: SearchEntry, literalMatch: { exact: boolean, index: number } | null, route: SearchRoute, routeIndex: number, entryIndex: number, score: number }>} */
  const matches = [];
  routes.forEach((route, routeIndex) => {
    route.searchEntries.forEach((entry, entryIndex) => {
      const headingLabels = (entry.headings ?? []).map((heading) => heading.label).join(" ");
      let score = scoreEntry(queryTokens, entrySearchFields(route, entry, headingLabels), required);
      if (score === 0) return;
      const literalMatch = literal ? locateLiteral(literalText(entry), literal) : null;
      if (literalMatch?.exact && literal) score = scoreExactLiteral(score, { route, entry, headingLabels }, literal);
      else if (literalMatch) score += LITERAL_PREFIX_BONUS;
      matches.push({ entry, literalMatch, route, routeIndex, entryIndex, score });
    });
  });

  return matches
    .sort(
      (left, right) =>
        right.score - left.score || left.routeIndex - right.routeIndex || left.entryIndex - right.entryIndex,
    )
    .slice(0, limit)
    .map(({ entry, literalMatch, route, score }) => {
      const { excerptAt, floor, offset } = matchOffset(entry, query, queryTokens, required, literalMatch);
      const heading = headingAt(entry, offset);
      // A page's text opens with its title, which labels the result already.
      const titleEnd = entry.id === null && entry.text.startsWith(`${entry.label} `) ? entry.label.length + 1 : 0;
      const start = titleEnd ? Math.max(excerptAt ?? 0, titleEnd) : excerptAt;
      const snippet = createSnippet(entry.text, query, start, Math.max(floor ?? heading?.offset ?? 0, titleEnd));
      return { entry, exact: Boolean(literalMatch?.exact), heading, route, score, snippet };
    });
};

/** Whether the query is a CLI flag, whose exact matches outrank everything else. @param {string} query */
const isFlagQuery = (query) => Boolean(searchLiteral(query)?.flag);

export { createDocsSearchIndex, findSearchLiteral, findSearchToken, isFlagQuery, searchDocs, searchTokens };
