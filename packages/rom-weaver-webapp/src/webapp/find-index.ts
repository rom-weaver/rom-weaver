import { appPathHref } from "./app-routes.ts";
import type { Localizer } from "../presentation/localization/index.ts";
import type { MessageId } from "../presentation/localization/catalog.ts";
import { getSettingsLabel } from "../presentation/settings.ts";
import { createLogger } from "../lib/logging.ts";
import type { WorkflowTab } from "./components/shell.tsx";
import type { WorkflowEntryLink } from "./components/shell-nav.tsx";
import { DOC_LANGUAGE_NAMES } from "./docs-routing.mjs";
import { isFlagQuery, searchDocs } from "./docs-search.mjs";
import {
  SETTINGS_FIELD_METADATA,
  SETTINGS_PANEL_SECTIONS,
  STORAGE_TAB_FIELDS,
  settingsGroupId,
} from "./settings/settings-metadata.ts";
import type { ParsedIdentifyTitleMatch } from "../types/identify.ts";
import type { ParsedWeaveChecks } from "../types/weave.ts";
import { groupDiscReleases } from "../lib/identify/disc-set.ts";
import type { ExpectedRomTitle } from "../lib/apply/expected-rom-lookup.ts";
import type { RemoteEntry } from "../lib/remote/remote-directory.ts";
import type { SearchedChecksum } from "../public/react/components/ds/rom-search-result-summary.tsx";
import type { FindScope } from "./find-scope.ts";

const logger = createLogger("find-index");

type FindKind = "tool" | "app" | "setting" | "guide" | "server";

type FindAction =
  | { type: "view"; view: string }
  /** A game title; Find lists its releases. */
  | { type: "title"; title: ExpectedRomTitle }
  /** One release, or the same release of each disc of a game. */
  | { type: "release"; releases: ParsedIdentifyTitleMatch[]; checksum?: SearchedChecksum | undefined }
  | { type: "scope"; scope: FindScope }
  /** Lists ten more games; `nextId` is the first of them. */
  | { type: "more"; nextId: string }
  /** Asks what to do with a file from the visitor's server. */
  | { type: "server-file"; entry: RemoteEntry }
  /** Reads the server's folders; Find stays open to show what matches. */
  | { type: "server-search" }
  | { type: "settings"; fieldId?: string }
  | { type: "status" }
  | { type: "storage" }
  | { type: "logs" }
  | { type: "changelog" }
  | { type: "support" }
  /** A page the entry's own `href` opens through soft navigation. */
  | { type: "link" }
  | { type: "external"; href: string };

/**
 * One destination Find can reach. `href` is set where the destination is a
 * real URL (tools and guides) so a modified click still opens it normally;
 * `action` is what the palette dispatches for a plain activation.
 */
type FindEntry = {
  action: FindAction;
  /** A guide result's matching text, so similar results can be told apart. */
  excerpt?: string;
  /** Short context shown beside the label: a settings section, a guide's title. */
  hint: string;
  href?: string;
  id: string;
  keywords: string;
  kind: FindKind;
  label: string;
};

/** `exact` marks a result whose text holds the query as written. */
type FindResult = {
  entry: FindEntry;
  exact?: boolean;
  /** Guides in the reader's language come first (0), then English (1), then other languages (2). */
  languageRank?: number;
  score: number;
};

type FindIndex = {
  /** Where the app is served; guide results from the search resolve against it. */
  baseHref: string;
  /** Shown before the visitor types: every tool, then the app's own surfaces. */
  browse: readonly FindEntry[];
  /** The static entries: tools, settings, app surfaces, project links. */
  entries: readonly FindEntry[];
  /** Guide routes with their prebuilt text, in the shape searchDocs reads. */
  guides: readonly GuideRoute[];
  /** The UI language, which guide results prefer. */
  locale: string;
};

type GuideRoute = Parameters<typeof searchDocs>[0][number] & { englishSlug?: string; locale?: string };
type GuideMatch = ReturnType<typeof searchDocs>[number];

type FindSources = {
  baseHref?: string;
  /** Pages that open a workflow at their own URL, such as Apply cheats. */
  entryLinks?: readonly Pick<WorkflowEntryLink, "href" | "id" | "label">[];
  githubHref?: string;
  localizer: Localizer;
  supportHref?: string;
  tabs: readonly WorkflowTab[];
};

const versionKey = (match: ParsedIdentifyTitleMatch) =>
  `${match.database}/${match.name}/${match.variant}/${match.region || ""}/${match.revision || ""}`;

/** The rows of a game search: a checksum's or a chosen title's releases, else the titles found. */
const gameEntries = (
  {
    checksum,
    title,
    titles,
    versions,
  }: {
    checksum?: ParsedWeaveChecks | undefined;
    title?: ExpectedRomTitle | undefined;
    titles: readonly ExpectedRomTitle[];
    versions: readonly ParsedIdentifyTitleMatch[];
  },
  identifyLabel: string,
): FindEntry[] => {
  const base = { hint: identifyLabel, keywords: "", kind: "tool" } as const;
  if (versions.length) {
    const [algorithm, value] = Object.entries(checksum?.checksums ?? {})[0] ?? [];
    const searched = value ? { algorithm: algorithm as SearchedChecksum["algorithm"], value } : undefined;
    return groupDiscReleases(versions).map((releases) => {
      const match = releases[0] as ParsedIdentifyTitleMatch;
      return {
        ...base,
        action: { checksum: searched, releases, type: "release" },
        id: `game:release:${versionKey(match)}`,
        label: match.name,
      };
    });
  }
  if (title) return [];
  return titles.map((found) => ({
    ...base,
    action: { title: found, type: "title" },
    id: `game:title:${found.slug}:${found.name}`,
    label: found.name,
  }));
};

const KIND_ORDER: Record<FindKind, number> = { server: 0, tool: 0, app: 1, setting: 1, guide: 2 };
const KIND_LIMIT: Record<FindKind, number> = { server: 4, tool: 4, app: 4, setting: 4, guide: 5 };
// A guide can match once per language. Read enough matches to fill the list after the others drop.
const GUIDE_SEARCH_LIMIT = KIND_LIMIT.guide * Object.keys(DOC_LANGUAGE_NAMES).length;

// These terms mirror the browser workflows and the CLI spellings. Keep a CLI-
// only command on its guide instead of sending it to a similar browser tool.
const TOOL_FIND_DETAILS: Record<string, { flags?: string; hint: MessageId; keywords: string }> = {
  "apply-cheats": {
    hint: "ui.hero.applyCheatsDescription",
    keywords: "apply cheat cheats code codes Game Genie GameShark Pro Action Replay",
  },
  "convert-save": {
    hint: "ui.hero.saveConvertDescription",
    keywords: "convert save saves savegame .dsv .sav .srm .sps DeSmuME flashcart emulator format",
  },
  "create-rom-cheat-patch": {
    hint: "ui.hero.createCheatsDescription",
    keywords: "create make cheat cheats code codes patch Game Genie GameShark Pro Action Replay",
  },
  checksum: {
    flags: "--expect-in, --expect-out",
    hint: "ui.hero.checksumDescription",
    keywords: "checksum hash verify CRC32 MD5 SHA-1 SHA1 SHA-256 SHA256 BLAKE3 CRC32C CRC16 Adler-32",
  },
  compress: {
    hint: "ui.hero.compressDescription",
    keywords: "compress convert pack archive disc image CHD RVZ Z3DS ZIP 7z",
  },
  convert: {
    hint: "ui.hero.convertDescription",
    keywords: "convert decompress extract raw disc image CHD RVZ Z3DS ISO BIN CUE save saves SAV SRM DSV flashcart",
  },
  creator: {
    hint: "ui.hero.createDescription",
    keywords: "create patch patch create make build xdelta xdelta3 vcdiff bdf bsdiff bsdiff40",
  },
  extract: {
    hint: "ui.hero.extractDescription",
    keywords: "extract unzip unpack open decompress archive disc image zip rar 7z CHD RVZ Z3DS ISO BIN CUE GDI",
  },
  identify: { hint: "ui.hero.identifyDescription", keywords: "identify ROM checksum hash" },
  patcher: {
    hint: "ui.hero.applyDescription",
    keywords:
      "apply translation patch translate romhack rom hack fan mod apply xdelta xdelta3 vcdiff bdf bsdiff bsdiff40",
  },
  playlist: {
    hint: "ui.hero.playlistDescription",
    keywords: "make m3u playlist multi-disc multidisc multiple discs disc swap change disk",
  },
  "ppf-undo": {
    hint: "ui.hero.toolsDescription",
    keywords: "undo PPF PPF3 patch remove revert restore unpatch original",
  },
  weave: { hint: "ui.find.weaveHint", keywords: "weave bundle apply saved patch sequence" },
  "save-editor": { hint: "ui.hero.saveDescription", keywords: "save editor saves savegame sram edit generate" },
  test: { hint: "ui.hero.testDescription", keywords: "test ROM play emulator" },
  trim: { hint: "ui.hero.trimDescription", keywords: "trim ROM padding" },
};

type CliGuide = { command: string; hint: MessageId; href: string; keywords: string };

const CLI_GUIDES: readonly CliGuide[] = [
  {
    command: "probe / inspect",
    hint: "ui.find.cliIdentifyAndHashHint",
    href: "/docs/identify-and-hash-files",
    keywords: "CLI probe inspect file format platform header",
  },
  {
    command: "checksum",
    hint: "ui.find.cliIdentifyAndHashHint",
    href: "/docs/identify-and-hash-files",
    keywords: "CLI checksum hash algorithm",
  },
  {
    command: "extract",
    hint: "ui.find.cliArchiveHint",
    href: "/docs/work-with-archives",
    keywords: "CLI extract unpack archive",
  },
  {
    command: "compress",
    hint: "ui.find.cliArchiveHint",
    href: "/docs/work-with-archives",
    keywords: "CLI compress convert pack archive CHD RVZ ZIP 7z",
  },
  { command: "setup", hint: "ui.find.cliSetupHint", href: "/docs/install", keywords: "CLI setup install database" },
  {
    command: "patch validate",
    hint: "ui.find.cliPatchHint",
    href: "/docs/cli-apply",
    keywords: "CLI patch validate check",
  },
  {
    command: "weave parse",
    hint: "ui.find.cliPatchHint",
    href: "/docs/cli-bundles",
    keywords: "CLI weave parse",
  },
  {
    command: "trim --untrim / --restore",
    hint: "ui.find.cliTrimRevertHint",
    href: "/docs/cli-trim",
    keywords: "CLI trim untrim restore revert padding",
  },
  {
    command: "command reference",
    hint: "ui.find.cliReferenceHint",
    href: "/docs/cli",
    keywords: "CLI ingest tools plan-extract-batch completions man formats",
  },
];

const createEmulatorSettingsEntries = (message: (id: MessageId) => string): FindEntry[] => {
  const section = message("ui.settings.section.emulator");
  const hint = `${message("ui.settings.title")} · ${section}`;
  const entry = (id: string, fieldId: string, label: string, keywords: string): FindEntry => ({
    action: { fieldId, type: "settings" },
    hint,
    id: `setting:${id}`,
    keywords,
    kind: "setting",
    label,
  });
  return [
    entry(
      "emulator",
      settingsGroupId("Emulator"),
      `${section} ${message("ui.settings.title").toLowerCase()}`,
      "emulator settings preferences shaders aspect ratio rewind fast forward slow motion fps vsync rotation audio volume mute controls gamepad keyboard on-screen pad core options cheats",
    ),
    entry(
      "emulator-video",
      "settings-emulator-video",
      `${section} · ${message("ui.settings.emulator.groupVideoSpeed")}`,
      "emulator shaders shader aspect ratio rewind fast forward slow motion fps frame rate vsync rotation ps2 save interval video speed",
    ),
    entry(
      "emulator-controls",
      "settings-emulator-controls",
      `${section} · ${message("ui.settings.emulator.groupControls")}`,
      "emulator controls bindings keyboard gamepad on-screen pad touch saves kept picture size player",
    ),
    entry(
      "emulator-core-options",
      "settings-emulator-core-options",
      `${section} · ${message("ui.settings.emulator.groupCoreOptions")}`,
      "emulator core options per-core cheats",
    ),
  ];
};

const createStaticEntries = ({
  baseHref,
  entryLinks = [],
  githubHref,
  localizer,
  supportHref,
  tabs,
}: FindSources): FindEntry[] => {
  const message = (id: MessageId) => localizer.message(id);
  const tools: FindEntry[] = tabs.map((tab) => {
    const details = TOOL_FIND_DETAILS[tab.id];
    return {
      action: { type: "view", view: tab.id },
      excerpt: details?.flags,
      hint: details ? message(details.hint) : tab.alpha ? message("ui.tools.alpha") : "",
      href: tab.href,
      id: `tool:${tab.id}`,
      keywords: `${tab.label} ${tab.id} ${tab.href} ${details?.keywords ?? ""}`,
      kind: "tool",
      label: tab.id === "weave" ? message("ui.find.weavesApplyPatch") : tab.label,
    };
  });
  for (const link of entryLinks) {
    const details = TOOL_FIND_DETAILS[link.id];
    tools.push({
      action: { type: "link" },
      hint: details ? message(details.hint) : "",
      href: link.href,
      id: `tool:${link.id}`,
      keywords: `${link.label} ${link.id} ${details?.keywords ?? ""}`,
      kind: "tool",
      label: link.label,
    });
  }
  const cliGuides: FindEntry[] = CLI_GUIDES.map(({ command, hint, href, keywords }) => {
    const destination = appPathHref(href, baseHref || "/");
    return {
      action: { type: "view", view: "docs" },
      hint: message(hint),
      href: destination,
      id: `guide:cli-${command.replaceAll(" ", "-").replaceAll("/", "")}`,
      keywords,
      kind: "guide",
      label: `rom-weaver ${command}`,
    };
  });
  const app: FindEntry[] = [
    {
      action: { type: "settings" },
      hint: "",
      id: "app:settings",
      keywords: "settings preferences options",
      kind: "app",
      label: message("ui.settings.title"),
    },
    {
      action: { type: "status" },
      hint: message("ui.settings.title"),
      id: "app:status",
      keywords: `${message("ui.status.offline")} diagnostics status offline install cache service worker version build environment threads`,
      kind: "app",
      label: message("ui.console.offline"),
    },
    {
      action: { type: "storage" },
      hint: message("ui.settings.title"),
      id: "app:storage",
      keywords: `${message("ui.log.tabStorage")} diagnostics storage disk space cached files saves opfs quota`,
      kind: "app",
      label: message("ui.console.storage"),
    },
    {
      action: { type: "logs" },
      hint: message("ui.settings.title"),
      id: "app:logs",
      keywords: "diagnostics logs trace debug console errors",
      kind: "app",
      label: message("ui.log.tabLogs"),
    },
    {
      action: { type: "changelog" },
      hint: message("ui.tools.project"),
      id: "app:changelog",
      keywords: "changelog release notes version whats new update",
      kind: "app",
      label: message("ui.update.whatsNew"),
    },
  ];
  if (githubHref)
    app.push({
      action: { type: "external", href: githubHref },
      hint: message("ui.tools.project"),
      href: githubHref,
      id: "app:github",
      keywords: "github source code repository issues",
      kind: "app",
      label: message("ui.tools.github"),
    });
  if (supportHref)
    app.push({
      action: { type: "support" },
      hint: message("ui.tools.project"),
      href: supportHref,
      id: "app:donate",
      keywords: "support donate sponsor tip coffee ko-fi github sponsors",
      kind: "app",
      label: message("ui.footer.donate"),
    });
  const settings: FindEntry[] = [
    ...SETTINGS_PANEL_SECTIONS,
    { fields: [...STORAGE_TAB_FIELDS], title: "Storage", titleId: "ui.console.storage" as const },
  ].flatMap((section) =>
    section.fields.map((key) => ({
      action: { type: "settings" as const, fieldId: SETTINGS_FIELD_METADATA[key].id },
      hint: `${message("ui.settings.title")} · ${section.titleId ? message(section.titleId) : section.title}`,
      id: `setting:${key}`,
      keywords: `${getSettingsLabel(key, localizer)} ${key} ${section.title} ${section.titleId ? message(section.titleId) : section.title}`,
      kind: "setting" as const,
      label: getSettingsLabel(key, localizer),
    })),
  );
  return [...tools, ...app, ...settings, ...createEmulatorSettingsEntries(message), ...cliGuides];
};

/** Static entries as pseudo-routes, so one scorer ranks tools, settings and guides alike. */
const toRoute = (entry: FindEntry): GuideRoute => ({
  description: entry.hint,
  label: entry.kind,
  searchEntries: [{ id: null, label: entry.label, text: entry.keywords }],
  sections: [],
  slug: entry.id,
  title: entry.label,
});

let guidesPromise: Promise<readonly GuideRoute[]> | null = null;

/** The guide routes and their prebuilt search text load on the first search. */
const loadGuideRoutes = (): Promise<readonly GuideRoute[]> => {
  guidesPromise ??= Promise.all([import("virtual:rom-weaver-docs"), import("virtual:rom-weaver-docs-search")]).then(
    ([{ DOC_ROUTES }, { SEARCH_ENTRIES }]) =>
      DOC_ROUTES.map((route) => ({ ...route, searchEntries: SEARCH_ENTRIES[route.slug] ?? [] })),
    (error) => {
      guidesPromise = null;
      logger.warn("Find guide index failed to load", {
        message: error instanceof Error ? error.message : String(error || ""),
      });
      return [];
    },
  );
  return guidesPromise;
};

const createFindIndex = (sources: FindSources, guides: readonly GuideRoute[] = []): FindIndex => {
  const entries = createStaticEntries(sources);
  const browse = entries
    .filter((entry) => entry.kind === "tool" || entry.kind === "app")
    // A tool's CLI flags only help someone who typed one.
    .map((entry) => ({ ...entry, excerpt: undefined }));
  return { baseHref: sources.baseHref || "/", browse, entries, guides, locale: sources.localizer.locale };
};

const baseLanguage = (locale: string) => locale.toLowerCase().split("-")[0];

/** How far a guide's language is from the reader's: 0 theirs, 1 English, 2 another. */
const languageRankOf = (route: GuideRoute, locale: string) => {
  const language = baseLanguage(route.locale ?? "en");
  if (language === baseLanguage(locale)) return 0;
  return language === "en" ? 1 : 2;
};

/** Keep each guide in one language: the reader's when that version matched, else English, else the best match. */
const oneLanguagePerGuide = (matches: readonly GuideMatch[], locale: string): GuideMatch[] => {
  const kept = new Map<string, GuideRoute>();
  for (const { route } of matches as readonly { route: GuideRoute }[]) {
    const key = route.englishSlug ?? route.slug;
    const current = kept.get(key);
    if (!current || languageRankOf(route, locale) < languageRankOf(current, locale)) kept.set(key, route);
  }
  const slugs = new Set([...kept.values()].map((route) => route.slug));
  return matches.filter((match) => slugs.has(match.route.slug));
};

/**
 * A guide match opens the closest heading above the matching text, and shows that text.
 * That can be an `<h3>` option list inside a long reference section.
 */
const guideResult = (match: GuideMatch, query: string, { baseHref, locale }: FindIndex): FindResult => {
  const highlight = new URLSearchParams({ highlight: query.trim() });
  const targetId = match.heading?.id ?? match.entry.id;
  const anchor = targetId ? `#${targetId}` : "";
  const label = match.heading?.label ?? match.entry.label;
  const route: GuideRoute = match.route;
  const languageRank = languageRankOf(route, locale);
  const languageName = DOC_LANGUAGE_NAMES[(route.locale ?? "en") as keyof typeof DOC_LANGUAGE_NAMES];
  // A page-level match already shows the guide's title as its label.
  const hint = [label === route.title ? "" : route.title, languageRank === 0 ? "" : languageName];
  return {
    entry: {
      action: { type: "view", view: "docs" },
      excerpt: match.snippet,
      hint: hint.filter(Boolean).join(" · "),
      href: appPathHref(`${match.route.slug}?${highlight}${anchor}`, baseHref),
      id: `guide:${match.route.slug}${anchor}`,
      keywords: "",
      kind: "guide",
      label,
    },
    exact: match.exact,
    languageRank,
    score: match.score,
  };
};

/**
 * Rank by kind first - tools, then the app's own surfaces and settings, then
 * guides - and by score inside each kind, capped per kind so a common word
 * in forty guides cannot bury the one tool that matches. A CLI flag query puts
 * its exact matches ahead of every kind.
 */
const searchFind = (index: FindIndex, query: string): FindResult[] => {
  if (!query.trim()) return index.browse.map((entry) => ({ entry, score: 1 }));
  const byId = new Map(index.entries.map((entry) => [entry.id, entry]));
  const exactFirst = isFlagQuery(query);
  const staticMatches: FindResult[] = searchDocs(index.entries.map(toRoute), query, 32).flatMap((match) => {
    const entry = byId.get(match.route.slug);
    if (!entry) return [];
    const resolved = entry.excerpt && !exactFirst ? { ...entry, excerpt: undefined } : entry;
    return [{ entry: resolved, exact: match.exact, score: match.score }];
  });
  const guideMatches = oneLanguagePerGuide(searchDocs(index.guides, query, GUIDE_SEARCH_LIMIT), index.locale).map(
    (match) => guideResult(match, query, index),
  );
  const counts: Record<FindKind, number> = { app: 0, guide: 0, server: 0, setting: 0, tool: 0 };
  // A flag such as `--expect-in` is looked up to find its documentation. So a result that
  // holds it as written outranks one that only shares its words.
  const exactRank = (result: FindResult) => (exactFirst && result.exact ? 0 : 1);
  return [...staticMatches, ...guideMatches]
    .sort(
      (left, right) =>
        exactRank(left) - exactRank(right) ||
        KIND_ORDER[left.entry.kind] - KIND_ORDER[right.entry.kind] ||
        (left.languageRank ?? 0) - (right.languageRank ?? 0) ||
        right.score - left.score,
    )
    .filter((result) => {
      const kind = result.entry.kind === "setting" ? "app" : result.entry.kind;
      counts[kind] += 1;
      return counts[kind] <= KIND_LIMIT[kind];
    });
};

export type { FindAction, FindEntry, FindIndex, FindKind, FindResult, FindSources };
export { createFindIndex, gameEntries, loadGuideRoutes, searchFind };
