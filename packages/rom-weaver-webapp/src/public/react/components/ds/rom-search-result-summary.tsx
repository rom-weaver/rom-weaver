// Find's results use this row, and Find is part of the app shell, so this file MUST NOT import the ROM card modules.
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

const ReleaseChecksums = ({ components }: { components: ParsedIdentifyExpectedComponent[] | undefined }) => {
  const localizer = useUiLocalizer();
  const hasUnheaderedNes = components?.some((component) => /\.unh$/iu.test(component.filename || ""));
  const componentName = (component: ParsedIdentifyExpectedComponent) => {
    if (/\.unh$/iu.test(component.filename || "")) return localizer.message("ui.identify.unheaderedRom");
    if (hasUnheaderedNes && /\.nes$/iu.test(component.filename || ""))
      return localizer.message("ui.identify.headeredRom");
    return releaseComponentName(component);
  };
  const available = (components || [])
    .map((component) => ({
      component,
      hasChecksums: EXPECTED_ROM_CHECK_ORDER.some((algorithm) => component[algorithm]),
    }))
    .filter(({ hasChecksums }) => hasChecksums);
  if (!available.length) return null;
  const hasMultipleComponents = available.length > 1;
  if (!(hasMultipleComponents || hasUnheaderedNes)) return null;
  return (
    <span className="identify-search-result-components">
      {available.map(({ component }) => (
        <span
          className="identify-search-result-component"
          key={`${component.ordinal}/${component.filename || component.role}`}
        >
          {hasMultipleComponents || hasUnheaderedNes ? (
            <span className="identify-search-result-component-name">{componentName(component)}</span>
          ) : null}
        </span>
      ))}
    </span>
  );
};

const RomSearchResultSummary = (
  props:
    | { kind: "title"; title: ExpectedRomTitle }
    /** `discs` numbers the discs the row stands for, when it stands for more than one. */
    | { kind: "version"; match: ParsedIdentifyTitleMatch; discs?: string[] },
) => {
  const localizer = useUiLocalizer();
  if (props.kind === "title")
    return (
      <>
        <span className="identify-search-result-name">{props.title.name}</span>
        <span className="identify-search-result-meta">
          <PlatformName name={props.title.platform} />
          {props.title.serial ? ` · ${props.title.serial}` : null}
        </span>
      </>
    );
  const { discs, match } = props;
  const dumpKinds = (match.dumpTags || []).filter((tag) => tag.trim()).map(identifyDumpTagLabel);
  const discList = discs ? `${localizer.message("ui.apply.disc")} ${discs.join(", ")}` : undefined;
  const details = [match.region, match.revision, ...dumpKinds, discList].filter(Boolean);
  return (
    <>
      <span className="identify-search-result-name">
        {displayTitle(discs ? withoutDiscMarker(match.name) : match.name)}
      </span>
      <span className="identify-search-result-meta">
        <PlatformName name={match.platform} />
        {details.length ? ` · ${details.join(" · ")}` : null}
      </span>
      {discs ? null : <ReleaseChecksums components={match.expectedComponents} />}
    </>
  );
};

export { EXPECTED_ROM_CHECK_ORDER, releaseComponentName, RomSearchResultSummary };
