// Find's results use this row. The app shell includes Find, so this file MUST NOT import the ROM card modules.
import { identifyDumpTagLabel } from "../../../../presentation/identify-status.ts";
import type { ExpectedRomTitle } from "../../../../lib/apply/expected-rom-lookup.ts";
import { withoutDiscMarker } from "../../../../lib/identify/disc-set.ts";
import { displayTitle } from "../../../../lib/identify/title-index.mjs";
import type { ParsedIdentifyExpectedComponent, ParsedIdentifyTitleMatch } from "../../../../types/identify.ts";
import { useUiLocalizer } from "../../settings-context.tsx";
import { PlatformName } from "./platform-name.tsx";

const EXPECTED_ROM_CHECK_ORDER = ["crc32", "md5", "sha1", "sha256"] as const;

const releaseComponentName = (component: ParsedIdentifyExpectedComponent) => {
  if (component.filename) return component.filename;
  if (component.track !== undefined) return `Track ${component.track}`;
  if (component.role) return component.role.replaceAll("_", " ");
  return `Component ${component.ordinal + 1}`;
};

const CHECKSUM_LABELS: Record<string, string> = { crc32: "CRC32", md5: "MD5", sha1: "SHA-1", sha256: "SHA-256" };

/** A checksum somebody searched for, shown on the release it found. */
type SearchedChecksum = { algorithm: (typeof EXPECTED_ROM_CHECK_ORDER)[number]; value: string };

/** Text with every query word marked, so readers see why the result matched. */
const MarkedWords = ({ query, text }: { query: string; text: string }) => {
  const words = query
    .trim()
    .split(/\s+/u)
    .filter(Boolean)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"));
  if (!words.length) return text;
  // Splitting on a capture group puts the matches at the odd indexes.
  let start = 0;
  return text.split(new RegExp(`(${words.join("|")})`, "giu")).map((part, index) => {
    const key = start;
    start += part.length;
    if (index % 2 === 0) return part;
    return (
      <mark className="find-match" key={key}>
        {part}
      </mark>
    );
  });
};

/** Names a release's components. NES (Nintendo Entertainment System) header variants are named by what they are,
 * not by file extension. */
const useComponentName = (components: ParsedIdentifyExpectedComponent[]) => {
  const localizer = useUiLocalizer();
  const hasUnheaderedNes = components.some((component) => /\.unh$/iu.test(component.filename || ""));
  return (component: ParsedIdentifyExpectedComponent) => {
    if (/\.unh$/iu.test(component.filename || "")) return localizer.message("ui.identify.unheaderedRom");
    if (hasUnheaderedNes && /\.nes$/iu.test(component.filename || ""))
      return localizer.message("ui.identify.headeredRom");
    return components.length > 1 || hasUnheaderedNes ? releaseComponentName(component) : "";
  };
};

const hasChecksum = (component: ParsedIdentifyExpectedComponent) =>
  EXPECTED_ROM_CHECK_ORDER.some((algorithm) => component[algorithm]);

const ReleaseComponents = ({ components }: { components: ParsedIdentifyExpectedComponent[] }) => {
  const available = components.filter(hasChecksum);
  const componentName = useComponentName(available);
  const named = available.filter((component) => componentName(component));
  if (!named.length) return null;
  return (
    <span className="identify-search-result-components">
      {named.map((component) => (
        <span
          className="identify-search-result-component"
          key={`${component.ordinal}/${component.filename || component.role}`}
        >
          <span className="identify-search-result-component-name">{componentName(component)}</span>
        </span>
      ))}
    </span>
  );
};

/** Only the searched checksum, and the variant of the release that carries it. */
const MatchedChecksum = ({
  checksum,
  components,
}: {
  checksum: SearchedChecksum;
  components: ParsedIdentifyExpectedComponent[];
}) => {
  const componentName = useComponentName(components);
  const matched = components.find((component) => component[checksum.algorithm]?.toLowerCase() === checksum.value);
  const variant = matched ? componentName(matched) : "";
  return (
    <span className="identify-search-result-components">
      {variant ? <span className="identify-search-result-component-name">{variant}</span> : null}
      <span className="identify-search-result-checksum">
        <span className="identify-search-result-checksum-label">{CHECKSUM_LABELS[checksum.algorithm]}</span>{" "}
        <mark className="find-match mono">{checksum.value}</mark>
      </span>
    </span>
  );
};

type VersionRow = {
  match: ParsedIdentifyTitleMatch;
  /** Numbers the discs the row stands for, when it stands for more than one. */
  discs?: string[];
  checksum?: SearchedChecksum;
};

const TitleSummary = ({ query, title }: { query: string; title: ExpectedRomTitle }) => (
  <>
    <span className="identify-search-result-name">
      <MarkedWords query={query} text={title.name} />
    </span>
    <span className="identify-search-result-meta">
      <PlatformName name={title.platform} />
      {title.serial ? (
        <>
          {" · "}
          <MarkedWords query={query} text={title.serial} />
        </>
      ) : null}
    </span>
  </>
);

const VersionSummary = ({ checksum, discs, match, query }: VersionRow & { query: string }) => {
  const localizer = useUiLocalizer();
  const dumpKinds = (match.dumpTags || []).filter((tag) => tag.trim()).map(identifyDumpTagLabel);
  const discList = discs ? `${localizer.message("ui.apply.disc")} ${discs.join(", ")}` : undefined;
  const details = [match.region, match.revision, ...dumpKinds, discList].filter(Boolean);
  const components = match.expectedComponents || [];
  return (
    <>
      <span className="identify-search-result-name">
        <MarkedWords query={query} text={displayTitle(discs ? withoutDiscMarker(match.name) : match.name)} />
      </span>
      <span className="identify-search-result-meta">
        <PlatformName name={match.platform} />
        {details.length ? ` · ${details.join(" · ")}` : null}
      </span>
      {checksum ? <MatchedChecksum checksum={checksum} components={components} /> : null}
      {checksum || discs ? null : <ReleaseComponents components={components} />}
    </>
  );
};

const RomSearchResultSummary = (
  props: { query?: string } & ({ kind: "title"; title: ExpectedRomTitle } | ({ kind: "version" } & VersionRow)),
) => {
  const query = props.query ?? "";
  if (props.kind === "title") return <TitleSummary query={query} title={props.title} />;
  return <VersionSummary {...props} query={query} />;
};

export { CHECKSUM_LABELS, EXPECTED_ROM_CHECK_ORDER, releaseComponentName, RomSearchResultSummary };
export type { SearchedChecksum };
