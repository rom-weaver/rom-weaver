import { readExtensionlessRoutePath } from "./app-route-path.mjs";

const SITE_NAME = "rom-weaver";
const SITE_ALTERNATE_NAMES = Object.freeze(["RomWeaver", "Rom Weaver", "rom weaver"]);
const ORGANIZATION_ID = "https://rom-weaver.com/#organization";
const CHANGELOG_DATA_SCRIPT_ID = "rom-weaver-changelog-data";

const createOrganizationNode = () => ({
  "@type": "Organization",
  "@id": ORGANIZATION_ID,
  logo: "https://rom-weaver.com/icon-512.png",
  name: SITE_NAME,
  sameAs: ["https://github.com/rom-weaver/rom-weaver", "https://www.npmjs.com/package/rom-weaver"],
  url: "https://rom-weaver.com/",
});

const WORKFLOW_SEO_ROUTES = Object.freeze({
  weave: Object.freeze({
    description:
      "Package multiple ROM patches, their order, and checksums into one weave locally in your browser, then apply with verification. No uploads.",
    slug: "weave-rom-patches",
    title: `Package multiple ROM patches into one weave | ${SITE_NAME}`,
  }),
  creator: Object.freeze({
    description:
      "Create BPS, IPS, IPS32, UPS, xdelta, VCDIFF, PPF, and other ROM patches online from modified ROMs or supported cheat codes. No uploads.",
    slug: "create-rom-patch",
    title: `Create ROM patches online | ${SITE_NAME}`,
  }),
  checksum: Object.freeze({
    description:
      "Calculate CRC32, MD5, SHA-1, SHA-256, and RetroAchievements (RA) hashes locally in your browser. Verify ROMs or files against expected hashes.",
    slug: "file-checksum",
    title: `CRC32, MD5 & SHA checksum calculator online | ${SITE_NAME}`,
  }),
  compress: Object.freeze({
    description:
      "Convert ISO, BIN/CUE, or GDI to CHD, GameCube/Wii ISO to RVZ, and 3DS ROMs to Z3DS/ZCCI locally in your browser, plus ZIP and 7z. No uploads.",
    slug: "compress-files",
    title: `ISO to CHD & RVZ: Compress ROMs online | ${SITE_NAME}`,
  }),
  convert: Object.freeze({
    description:
      "Convert ISO or BIN/CUE to CHD, ISO to RVZ, or CHD, RVZ, Z3DS, and archives back to raw files, plus game saves, locally in your browser. No uploads.",
    slug: "convert-files",
    title: `Convert ROMs online: CHD, RVZ, ISO & Z3DS | ${SITE_NAME}`,
  }),
  extract: Object.freeze({
    description:
      "Extract files from ZIP, 7z, and RAR archives, CHD and RVZ disc images, and Z3DS or ZCCI 3DS ROMs locally in your browser. No uploads.",
    slug: "extract-files",
    title: `RVZ to ISO & CHD to ISO converter online | ${SITE_NAME}`,
  }),
  // The apex. An empty slug is deliberate: the canonical URL is the bare origin.
  home: Object.freeze({
    description:
      "Free online ROM patcher and toolkit: apply BPS, IPS, UPS, and xdelta patches, convert CHD or RVZ to ISO, and identify ROMs locally. No uploads.",
    slug: "",
    title: `${SITE_NAME}: Online ROM Patcher & ROM Toolkit`,
  }),
  identify: Object.freeze({
    description:
      "Identify ROMs or check CRC32, MD5, and SHA-1 hashes against known dumps. Find games, regions, and revisions, then inspect known cheat codes. No uploads.",
    slug: "identify-rom",
    title: `ROM identifier & checksum checker online | ${SITE_NAME}`,
  }),
  patcher: Object.freeze({
    description:
      "Drop a ROM and IPS patch together in your browser without uploads. Try sample files. Add supported cheat codes, or apply BPS, UPS, xdelta, and PPF.",
    slug: "apply-rom-patches",
    title: `ROM Patcher Online: BPS, IPS, UPS, xdelta & PPF | ${SITE_NAME}`,
  }),
  trim: Object.freeze({
    description:
      "Trim unused padding from Nintendo DS, GBA, 3DS, and Xbox XISO ROMs, or restore padding back to full size, locally in your browser. No uploads.",
    slug: "trim-rom",
    title: `Trim ROMs online: NDS, GBA, 3DS & Xbox | ${SITE_NAME}`,
  }),
  "ppf-undo": Object.freeze({
    description:
      "Undo a PPF3 patch using its stored original bytes and download a restored ROM locally in your browser. Requires the exact patch with undo data. No uploads.",
    slug: "ppf-undo",
    title: `Undo PPF patches online | ${SITE_NAME}`,
  }),
  playlist: Object.freeze({
    description:
      "Make an M3U playlist for a multi-disc game locally in your browser. Rename the discs, arrange the files for your frontend, and download a ZIP. No uploads.",
    slug: "create-m3u-playlist",
    title: `Make M3U playlists for multi-disc games | ${SITE_NAME}`,
  }),
  "save-editor": Object.freeze({
    description:
      "Edit supported game saves, including Pokémon, Zelda, and Super Mario World, locally in your browser. Checksums are recalculated on export. No uploads.",
    slug: "rom-save-editor",
    title: `Game Save Editor Online: Pokémon, Zelda & more | ${SITE_NAME}`,
  }),
  test: Object.freeze({
    description:
      "Emulate ROMs with EmulatorJS: NES, SNES, GBA, N64, DS, 3DS, GameCube, Wii, PS1, PS2, PSP, Saturn, Atari, PC Engine, Neo Geo Pocket, and more. No uploads.",
    slug: "rom-emulator",
    title: `ROM Emulator Online: Play and Test ROMs | ${SITE_NAME}`,
  }),
});

const WORKFLOW_ENTRY_ROUTES = Object.freeze({
  "apply-cheats": Object.freeze({
    slug: "apply-cheats",
    view: "patcher",
    title: `Apply cheat codes to ROMs online | ${SITE_NAME}`,
    description:
      "Apply supported cheat codes to ROM files locally in your browser and download the modified ROM. No uploads or account required.",
  }),
  "create-rom-cheat-patch": Object.freeze({
    slug: "create-rom-cheat-patch",
    view: "creator",
    title: `Create ROM patches from cheat codes online | ${SITE_NAME}`,
    description:
      "Create a ROM patch from supported cheat codes locally in your browser. Choose a patch format and download the patch without uploading your ROM.",
  }),
  "convert-save": Object.freeze({
    slug: "convert-save",
    view: "convert",
    title: `Convert game saves online: SAV, SRM, DSV | ${SITE_NAME}`,
    description:
      "Convert game saves between emulator and flashcart formats, such as DSV, SPS, SRM, and SAV, or change a save's size, locally in your browser. No uploads.",
  }),
});

const ROUTE_SOCIAL_CARD_SIZE = Object.freeze({ height: 630, width: 1200 });

/**
 * Home keeps the site-wide card. Notices has no tracked source to read a title from.
 *
 * @param {string} slug
 */
const hasRouteSocialCard = (slug) => slug !== "" && slug !== "docs/notices";

/** @param {string} slug */
const routeSocialCardPath = (slug) => `social/${slug.replaceAll("/", "-")}.png`;

/** @param {string} slug */
const routeSocialImageUrl = (slug) =>
  `https://rom-weaver.com/${hasRouteSocialCard(slug) ? routeSocialCardPath(slug) : "social-preview.png"}`;

/** Describes `social-preview.png`; index.html carries the same text. */
const SITE_SOCIAL_IMAGE_ALT =
  "rom-weaver: Your ROM workflow. One toolkit. Patch, Convert, Compress, Identify, Cheat, Edit saves, Play. rom-weaver.com.";

/**
 * The link-preview image tags of a page, as `[attribute, name, content]`.
 *
 * @param {string} slug
 * @param {string} title
 * @returns {Array<[string, string, string]>}
 */
const createSocialImageMetadata = (slug, title) => {
  const own = hasRouteSocialCard(slug);
  const image = routeSocialImageUrl(slug);
  const alt = own ? title : SITE_SOCIAL_IMAGE_ALT;
  const { height, width } = own ? ROUTE_SOCIAL_CARD_SIZE : { height: 1280, width: 2560 };
  return [
    ["property", "og:image", image],
    ["property", "og:image:width", String(width)],
    ["property", "og:image:height", String(height)],
    ["property", "og:image:alt", alt],
    ["name", "twitter:image", image],
    ["name", "twitter:image:alt", alt],
  ];
};

/**
 * @param {string | undefined} pathname
 * @param {string} [basePath]
 * @returns {keyof typeof WORKFLOW_ENTRY_ROUTES | null}
 */
const readWorkflowEntryFromPathname = (pathname, basePath = "/") => {
  const slug = readExtensionlessRoutePath(pathname, basePath);
  return slug !== null && Object.hasOwn(WORKFLOW_ENTRY_ROUTES, slug)
    ? /** @type {keyof typeof WORKFLOW_ENTRY_ROUTES} */ (slug)
    : null;
};

/**
 * The entry route a page opened on, while that entry's own view is shown; null on any other view.
 * @param {string} view
 * @param {keyof typeof WORKFLOW_ENTRY_ROUTES | null | undefined} workflowEntry
 * @returns {keyof typeof WORKFLOW_ENTRY_ROUTES | null}
 */
const activeWorkflowEntry = (view, workflowEntry) =>
  workflowEntry && WORKFLOW_ENTRY_ROUTES[workflowEntry].view === view ? workflowEntry : null;

/**
 * Alpha views keyed by view id. Each gets a prerendered page marked noindex.
 * It MUST stay out of WORKFLOW_SEO_ROUTES: no sitemap entry, no Markdown twin.
 * app-routes.ts derives ALPHA_WORKFLOW_VIEWS from the keys.
 * @type {Readonly<Record<string, { slug: string, title: string }>>}
 */
const ALPHA_WORKFLOW_ROUTES = Object.freeze({});

// An indexed page outside WORKFLOW_SEO_ROUTES. Its content is fetched release notes, so it has no Markdown twin.
const WHATS_NEW_ROUTE = Object.freeze({
  description: "Release notes for rom-weaver: what changed in each version of the browser app and command-line tool.",
  slug: "whats-new",
  title: `What's new | ${SITE_NAME}`,
});

/**
 * Mark a page title with the build channel (beta, nightly, dev); production has no badge.
 * @param {string} title
 * @param {string} badge
 * @returns {string}
 */
// A replacer function keeps `$` sequences in the badge literal.
const withChannelBadge = (title, badge) => (badge ? title.replace(SITE_NAME, () => `${SITE_NAME} ${badge}`) : title);

const LEGACY_WORKFLOW_ROUTES = {
  apply: "apply-rom-patches",
  "apply-patch": "apply-rom-patches",
  bundle: "weave-rom-patches",
  "bundle-patches": "weave-rom-patches",
  create: "create-rom-patch",
  "create-patch": "create-rom-patch",
  identify: "identify-rom",
  test: "rom-emulator",
  trim: "trim-rom",
  weave: "weave-rom-patches",
  "apply-patches": "apply-rom-patches",
  "weave-patches": "weave-rom-patches",
  "save-editor": "rom-save-editor",
  checksum: "file-checksum",
  compress: "compress-files",
  convert: "convert-files",
  "convert-rom": "convert-files",
  extract: "extract-files",
  "test-rom": "rom-emulator",
  play: "rom-emulator",
  "play-rom": "rom-emulator",
  emulate: "rom-emulator",
  emulator: "rom-emulator",
  tools: "ppf-undo",
};

export {
  createOrganizationNode,
  createSocialImageMetadata,
  CHANGELOG_DATA_SCRIPT_ID,
  hasRouteSocialCard,
  ORGANIZATION_ID,
  ROUTE_SOCIAL_CARD_SIZE,
  routeSocialCardPath,
  routeSocialImageUrl,
  LEGACY_WORKFLOW_ROUTES,
  activeWorkflowEntry,
  WORKFLOW_ENTRY_ROUTES,
  readWorkflowEntryFromPathname,
  ALPHA_WORKFLOW_ROUTES,
  WHATS_NEW_ROUTE,
  withChannelBadge,
  SITE_ALTERNATE_NAMES,
  SITE_NAME,
  WORKFLOW_SEO_ROUTES,
};
