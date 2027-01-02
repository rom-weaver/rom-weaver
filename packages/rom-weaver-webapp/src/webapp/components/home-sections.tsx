import { ArrowRight, Code, ShieldCheck, WifiOff } from "lucide-react";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import type { WorkflowGuide } from "../../public/react/components/ds/unified-drop-zone.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import {
  COMPRESS_FORMAT_GUIDES,
  CONVERT_FORMAT_GUIDES,
  EXTRACT_FORMAT_GUIDES,
  guideLink,
  localizeGuides,
} from "../../public/react/workflow-guides.ts";
import {
  ROM_WEAVER_CHECKSUM_ALGORITHMS,
  ROM_WEAVER_CONTAINER_FORMATS,
  ROM_WEAVER_CREATE_PATCH_FORMAT_POLICY,
  ROM_WEAVER_PATCH_FORMATS,
} from "../../wasm/generated/rom-weaver-format-metadata.ts";
import { TOOL_LABEL_IDS } from "../tool-label-ids.ts";
import { NAV_GROUP_TITLES, type NavGroup } from "./shell-nav.tsx";

/**
 * The home page below the hero. Each section points somewhere else: the file
 * router to a workflow, the format lists to the reference tables, the FAQ to
 * the docs. Nothing here is interactive beyond links and native disclosure.
 * Sections marked `home-rail` put their heading beside the content on wide
 * screens.
 */

type CapabilityFormat = {
  capabilities: { apply?: boolean; create?: boolean; extract?: boolean };
  extensions: readonly string[];
};

/** Every extension the formats accept, in registry order, without repeats. */
const uniqueExtensions = (formats: readonly CapabilityFormat[]): readonly string[] => [
  ...new Set(formats.flatMap((format) => format.extensions)),
];
/** The extension a format is named by in prose. */
const leadExtension = (format: CapabilityFormat): string => format.extensions[0] ?? "";

const APPLY_FORMATS = ROM_WEAVER_PATCH_FORMATS.filter((format) => format.capabilities.apply);
const EXTRACT_FORMATS = ROM_WEAVER_CONTAINER_FORMATS.filter((format) => format.capabilities.extract);
/** Matches the algorithm list in docs/reference/formats.md#checksum-support. */
const CHECKSUM_ALGORITHMS = ROM_WEAVER_CHECKSUM_ALGORITHMS.map((algorithm) => algorithm.id);
/** Each extract guide beside its compress counterpart, in the shared guides' order. The Convert guides come last. */
const DISC_GUIDES = [
  ...EXTRACT_FORMAT_GUIDES.flatMap((extract, index) => {
    const compress = COMPRESS_FORMAT_GUIDES[index];
    return compress ? [extract, compress] : [extract];
  }),
  ...CONVERT_FORMAT_GUIDES,
];

type HomeTool = {
  beta?: boolean;
  body: MessageId;
  slug: keyof typeof TOOL_LABEL_IDS;
  /** The `home-swatch-*` dye the tile shares with the loom. */
  swatch: string;
};

/**
 * Every tool, under the menu's group headings and in the menu's order. Each tile
 * has the name its tool has in the menu and in Find. `webapp-root.test.tsx`
 * compares this list with the rendered sidebar.
 */
const HOME_TOOL_GROUPS: readonly { group: Exclude<NavGroup, "project">; tools: readonly HomeTool[] }[] = [
  {
    group: "patches",
    tools: [
      { body: "ui.home.routePatchBody", slug: "apply-rom-patches", swatch: "weft-1" },
      { body: "ui.home.routeEditedBody", slug: "create-rom-patch", swatch: "weft-2" },
      { body: "ui.home.routeWeaveBody", slug: "weave-rom-patches", swatch: "wefts" },
      { body: "ui.home.routePpfUndoBody", slug: "ppf-undo", swatch: "seam" },
    ],
  },
  {
    group: "cheats",
    tools: [
      { body: "ui.home.routeCheatsBody", slug: "apply-cheats", swatch: "weft-3" },
      { body: "ui.home.routeCheatPatchBody", slug: "create-rom-cheat-patch", swatch: "weft-2" },
    ],
  },
  {
    group: "roms",
    tools: [
      { body: "ui.home.routeUnknownBody", slug: "identify-rom", swatch: "muted" },
      { body: "ui.home.routeTrimBody", slug: "trim-rom", swatch: "seam" },
      { body: "ui.home.routePlaylistBody", slug: "create-m3u-playlist", swatch: "weft-3" },
      { body: "ui.home.routeTestBody", slug: "rom-emulator", swatch: "verified" },
      // The Save Editor is generally available with a Beta chip (BETA_WORKFLOW_VIEWS). The alpha setting never gates it.
      { beta: true, body: "ui.home.routeSaveBody", slug: "rom-save-editor", swatch: "weft-1" },
    ],
  },
  {
    group: "files",
    tools: [
      { body: "ui.home.routeChecksumBody", slug: "file-checksum", swatch: "seam" },
      { body: "ui.home.routeCompressBody", slug: "compress-files", swatch: "muted" },
      { body: "ui.home.routeConvertBody", slug: "convert-files", swatch: "muted" },
      { body: "ui.home.routeConvertSaveBody", slug: "convert-save", swatch: "weft-1" },
      { body: "ui.home.routeExtractBody", slug: "extract-files", swatch: "muted" },
    ],
  },
];

/** How-to pages for the tools above, grouped by task. */
const HOME_GUIDE_GROUPS: readonly { guides: readonly WorkflowGuide[]; title: MessageId }[] = [
  {
    guides: [
      { label: "ui.home.guideBps", path: "docs/apply-bps-patch" },
      { label: "ui.home.guideIps", path: "docs/apply-ips-patch" },
      { label: "ui.home.guideUps", path: "docs/apply-ups-patch" },
      { label: "ui.home.guideXdelta", path: "docs/apply-xdelta-patch" },
      { label: "ui.hero.applyPpfGuide", path: "docs/apply-ppf-patch" },
      { label: "ui.hero.patchGbaGuide", path: "docs/patch-gba-roms" },
      { label: "ui.hero.patchSnesGuide", path: "docs/patch-snes-roms" },
      { label: "ui.hero.patchNesGuide", path: "docs/patch-nes-roms" },
      { label: "ui.hero.patchDsGuide", path: "docs/patch-ds-roms" },
      { label: "ui.hero.patchPs1Guide", path: "docs/patch-ps1-games" },
      { label: "ui.hero.patchPs2Guide", path: "docs/patch-ps2-games" },
      { label: "ui.hero.patchGcWiiGuide", path: "docs/patch-gamecube-wii-games" },
      { label: "ui.hero.patch3dsGuide", path: "docs/patch-3ds-roms" },
      { label: "ui.home.guideComparisons", path: "docs/comparisons" },
    ],
    title: "ui.home.guidesPatching",
  },
  {
    guides: [
      ...DISC_GUIDES,
      { label: "ui.hero.convertWbfsGuide", path: "docs/convert-wbfs-to-iso" },
      { label: "ui.hero.convertCsoGuide", path: "docs/convert-cso-to-iso" },
      { label: "ui.hero.convertEcmGuide", path: "docs/convert-ecm-to-bin" },
      { label: "ui.hero.extractPbpGuide", path: "docs/extract-pbp" },
      { label: "ui.hero.mergeBinCueGuide", path: "docs/merge-bin-cue" },
    ],
    title: "ui.home.guidesConverting",
  },
  {
    guides: [
      { label: "ui.home.guideChecksum", path: "docs/checksum-roms-browser" },
      { label: "ui.home.guideSearchChecksum", path: "docs/search-rom-checksums" },
      { label: "ui.home.guideFixChecksum", path: "docs/fix-checksum-errors" },
      { label: "ui.hero.editHeadersGuide", path: "docs/edit-rom-headers" },
      { label: "ui.hero.raHashGuide", path: "docs/retroachievements-hash" },
    ],
    title: "ui.home.guidesChecksums",
  },
  {
    guides: [
      { label: "ui.hero.savePokemonGuide", path: "docs/pokemon-save-editor" },
      { label: "ui.hero.saveZeldaGuide", path: "docs/zelda-save-editor" },
      { label: "ui.hero.saveGbaGuide", path: "docs/gba-save-editor" },
      { label: "ui.hero.saveMarioGuide", path: "docs/mario-save-editor" },
      { label: "ui.hero.savePs1Guide", path: "docs/ps1-save-editor" },
      { label: "ui.hero.saveGamecubeGuide", path: "docs/gamecube-save-editor" },
      { label: "ui.hero.saveDsGuide", path: "docs/ds-save-editor" },
      { label: "ui.hero.saveN64Guide", path: "docs/n64-save-editor" },
      { label: "ui.hero.savePs2Guide", path: "docs/ps2-save-editor" },
      { label: "ui.hero.saveSnesGuide", path: "docs/snes-save-editor" },
      { label: "ui.hero.convertGameSavesGuide", path: "docs/convert-game-saves-browser" },
    ],
    title: "ui.home.guidesSaves",
  },
  {
    guides: [
      { label: "ui.home.guidePlayRoms", path: "docs/play-roms" },
      { label: "ui.hero.emulatorSupportGuide", path: "docs/emulator-support" },
      { label: "ui.hero.playPs2Guide", path: "docs/play-ps2-games" },
      { label: "ui.hero.playGcWiiGuide", path: "docs/play-gamecube-wii-games" },
      { label: "ui.hero.play3dsGuide", path: "docs/play-3ds-roms" },
      { label: "ui.hero.emulatorSavesGuide", path: "docs/emulator-saves" },
    ],
    title: "ui.home.guidesEmulating",
  },
];

const HomeAbout = (): React.ReactElement => {
  const localizer = useUiLocalizer();
  return (
    <section aria-labelledby="home-about-title" className="home-wrap home-section home-rail home-about">
      <h2 id="home-about-title">{localizer.message("ui.home.aboutTitle")}</h2>
      <div className="home-section-head">
        <p className="home-blurb">{localizer.message("ui.home.aboutBody")}</p>
        <p className="home-blurb">{localizer.message("ui.home.aboutAudience")}</p>
      </div>
    </section>
  );
};

type HomeRoutesProps = {
  featuresHref: string;
  route: (slug: string) => string;
};

const HomeRoutes = ({ featuresHref, route }: HomeRoutesProps): React.ReactElement => {
  const localizer = useUiLocalizer();
  return (
    <section aria-labelledby="home-routes-title" className="home-wrap home-section home-routes" id="home-routes">
      <h2 id="home-routes-title">{localizer.message("ui.home.routesTitle")}</h2>
      <p className="home-blurb">
        {localizer.message("ui.home.routesDescription")}{" "}
        <a href={featuresHref}>{localizer.message("ui.home.formatsEyebrow")}</a>
      </p>
      <div className="home-tool-groups">
        {HOME_TOOL_GROUPS.map(({ group, tools }) => (
          <div key={group}>
            <h3 id={`home-tools-${group}`}>{localizer.message(NAV_GROUP_TITLES[group])}</h3>
            <ul aria-labelledby={`home-tools-${group}`} className="home-tile-list">
              {tools.map((tool) => (
                <li key={tool.slug}>
                  <a className="home-tile" href={route(tool.slug)}>
                    <span className="home-tile-head">
                      <i aria-hidden="true" className={`home-swatch home-swatch-${tool.swatch}`} />
                      {localizer.message(TOOL_LABEL_IDS[tool.slug])}
                      {tool.beta ? <span className="home-tile-beta">{localizer.message("ui.tools.beta")}</span> : null}
                      <ArrowRight aria-hidden="true" />
                    </span>
                    <span className="home-tile-body">{localizer.message(tool.body)}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="home-guides">
        {HOME_GUIDE_GROUPS.map((group) => (
          <div key={group.title}>
            <h3>{localizer.message(group.title)}</h3>
            <ul>
              {localizeGuides(group.guides, localizer.locale).map((guide) => {
                const { hrefLang, text } = guideLink(guide.path, localizer.message(guide.label), localizer);
                return (
                  <li key={guide.path}>
                    <a href={route(guide.path)} hrefLang={hrefLang}>
                      {text}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
};

type HomeFormatsProps = {
  docsHref: string;
};

type FormatGroup = {
  chips: readonly string[];
  count: number;
  note?: string;
  title: MessageId;
};

/** The notes under the patch and container groups: what browser Create and Compress can write. */
const useFormatNotes = (): { compress: string | null; create: string } => {
  const localizer = useUiLocalizer();
  // The create policy names MOD by its `.pmsr` extension, so match on extensions.
  const browserCreateExtensions = new Set(
    ROM_WEAVER_CREATE_PATCH_FORMAT_POLICY.supportedCreateFormats.map((name) => `.${name}`),
  );
  const creatable = APPLY_FORMATS.filter((format) => format.extensions.some((ext) => browserCreateExtensions.has(ext)));
  // A format without output defaults, such as WBFS, can be written by the CLI only.
  const compressible = EXTRACT_FORMATS.filter((format) => format.capabilities.create && format.defaultOutput);
  return {
    compress:
      compressible.length > 0 && compressible.length < EXTRACT_FORMATS.length
        ? localizer.message("ui.home.containerCompressNote", {
            formats: localizer.formatList(compressible.map(leadExtension)),
          })
        : null,
    create:
      creatable.length < APPLY_FORMATS.length
        ? localizer.message("ui.home.patchCreateSome", {
            count: creatable.length,
            formats: localizer.formatList(creatable.map(leadExtension)),
          })
        : localizer.message("ui.home.patchCreateAll"),
  };
};

const HomeFormats = ({ docsHref }: HomeFormatsProps): React.ReactElement => {
  const localizer = useUiLocalizer();
  const notes = useFormatNotes();
  const groups: readonly FormatGroup[] = [
    {
      chips: uniqueExtensions(APPLY_FORMATS),
      count: APPLY_FORMATS.length,
      note: notes.create,
      title: "ui.home.patchFormats",
    },
    {
      chips: uniqueExtensions(EXTRACT_FORMATS),
      count: EXTRACT_FORMATS.length,
      note: notes.compress ?? undefined,
      title: "ui.home.containerFormats",
    },
    { chips: CHECKSUM_ALGORITHMS, count: CHECKSUM_ALGORITHMS.length, title: "ui.home.checksumTypes" },
  ];
  return (
    <section aria-labelledby="home-formats-title" className="home-wrap home-section home-rail home-formats">
      <div className="home-section-head">
        <h2 id="home-formats-title">{localizer.message("ui.home.formatsHeading")}</h2>
        <p className="home-blurb">
          {localizer.message("ui.home.formatsTitle")} <a href={docsHref}>{localizer.message("ui.home.formatsLink")}</a>
        </p>
      </div>
      <div className="home-format-groups">
        {groups.map((group) => (
          <div className="home-format-group" key={group.title}>
            <h3>{localizer.message(group.title, { count: group.count })}</h3>
            <ul className="home-chips">
              {group.chips.map((chip) => (
                <li key={chip}>{chip}</li>
              ))}
            </ul>
            {group.note ? <p className="home-format-note">{group.note}</p> : null}
          </div>
        ))}
      </div>
    </section>
  );
};

type HomeTrustProps = {
  selfHostingHref: string;
  offlineHref: string;
};

const HomeTrust = ({ selfHostingHref, offlineHref }: HomeTrustProps): React.ReactElement => {
  const localizer = useUiLocalizer();
  return (
    <section aria-labelledby="home-trust-title" className="home-band home-trust">
      <div className="home-wrap home-section">
        <h2 id="home-trust-title">{localizer.message("ui.home.trustTitle")}</h2>
        <p className="home-blurb">{localizer.message("ui.home.filesStayDescription")}</p>
        <ul className="home-trust-list">
          <li>
            <span aria-hidden="true" className="home-trust-icon">
              <WifiOff />
            </span>
            <h3>{localizer.message("ui.home.factOffline")}</h3>
            <p>
              {localizer.message("ui.home.webappItem2")}{" "}
              <a href={offlineHref}>{localizer.message("ui.home.prepareOffline")}</a>
            </p>
          </li>
          <li>
            <span aria-hidden="true" className="home-trust-icon">
              <ShieldCheck />
            </span>
            <h3>{localizer.message("ui.home.trustOriginals")}</h3>
            <p>{localizer.message("ui.home.trustOriginalsBody")}</p>
          </li>
          <li>
            <span aria-hidden="true" className="home-trust-icon">
              <Code />
            </span>
            <h3>{localizer.message("ui.home.openSource")}</h3>
            <p>
              {localizer.message("ui.home.openSourceDescription")}{" "}
              <a href={selfHostingHref}>{localizer.message("ui.home.selfHostingGuide")}</a>
            </p>
          </li>
        </ul>
      </div>
    </section>
  );
};

const FAQ: readonly { answer: MessageId; question: MessageId }[] = [
  { answer: "ui.home.faqFormatsAnswer", question: "ui.home.faqFormatsQuestion" },
  { answer: "ui.home.faqCreateAnswer", question: "ui.home.faqCreateQuestion" },
  { answer: "ui.home.faqDiscAnswer", question: "ui.home.faqDiscQuestion" },
  { answer: "ui.home.faqFreeAnswer", question: "ui.home.faqFreeQuestion" },
  { answer: "ui.home.faqUploadAnswer", question: "ui.home.faqUploadQuestion" },
  { answer: "ui.home.faqGamesAnswer", question: "ui.home.faqGamesQuestion" },
  { answer: "ui.home.faqArchiveAnswer", question: "ui.home.faqArchiveQuestion" },
  { answer: "ui.home.faqOriginalAnswer", question: "ui.home.faqOriginalQuestion" },
];

type HomeFaqProps = {
  faqHref: string;
};

const HomeFaq = ({ faqHref }: HomeFaqProps): React.ReactElement => {
  const localizer = useUiLocalizer();
  return (
    <section aria-labelledby="home-faq-title" className="home-wrap home-section home-rail home-faq">
      <div className="home-section-head">
        <h2 id="home-faq-title">{localizer.message("ui.home.faqTitle")}</h2>
        <a className="home-faq-more" href={faqHref}>
          {localizer.message("ui.home.faqMore")}
        </a>
      </div>
      <div>
        {FAQ.map((item) => (
          <details key={item.question}>
            <summary>{localizer.message(item.question)}</summary>
            <p>{localizer.message(item.answer)}</p>
          </details>
        ))}
      </div>
    </section>
  );
};

export { HomeAbout, HomeFaq, HomeFormats, HomeRoutes, HomeTrust };
