import {
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { identifyMatchCountLabel } from "../../../../presentation/identify-status.ts";
import { uniqueIdentifyDisplayNames } from "../../../../presentation/identify-title.ts";
import type { ParsedWeaveChecks } from "../../../../types/weave.ts";
import type { ExpectedRomTitle } from "../../../../lib/apply/expected-rom-lookup.ts";
import {
  discParts,
  groupDiscReleases,
  matchedDiscs,
  type RomDisc,
  withoutDiscMarker,
} from "../../../../lib/identify/disc-set.ts";
import { identifyRecordChecks } from "../../../../lib/identify/identify-record-checks.ts";
import { displayTitle } from "../../../../lib/identify/title-index.mjs";
import type {
  ParsedIdentifyExpectedComponent,
  ParsedIdentifyResolution,
  ParsedIdentifyTitleMatch,
} from "../../../../types/identify.ts";
import { IdentifyDrawer } from "../../../../webapp/components/identify-drawer.tsx";
import { useRomWeaverSettings, useUiLocalizer } from "../../settings-context.tsx";
import { useKeepInputVisible } from "../../use-keep-input-visible.ts";
import type { RomLookupMessages, useRomLookup } from "../../use-rom-lookup.ts";
import { ChecksumList, ChecksumRow } from "./checksum-list.tsx";
import { ExtractName } from "./extraction-tree.tsx";
import { FileCard } from "./file-card.tsx";
import { RomIdentificationReadouts } from "./rom-identification-readouts.tsx";
import {
  EXPECTED_ROM_CHECK_ORDER,
  releaseComponentName,
  RomSearchResultSummary,
} from "./rom-search-result-summary.tsx";

const EXPECTED_ROM_CHECK_LABELS: Record<string, string> = {
  crc32: "CRC32",
  md5: "MD5",
  sha1: "SHA-1",
  sha256: "SHA-256",
};

const expectedCheckLabel = (algorithm: string) => EXPECTED_ROM_CHECK_LABELS[algorithm] || algorithm.toUpperCase();

const orderExpectedAlgorithms = (checksums: Record<string, string>) =>
  [...EXPECTED_ROM_CHECK_ORDER, ...Object.keys(checksums).sort()].filter(
    (algorithm, index, all) => checksums[algorithm] && all.indexOf(algorithm) === index,
  );

/* Rows for one checksum set. BYTES rides directly after CRC32: the two short
   ck-half rows must sit adjacent for the ckrows grid to pair them, matching the
   resolved ROM card. */
const ExpectedCheckRows = ({ checksums, size }: { checksums: Record<string, string>; size?: number }) => {
  const byteValue = typeof size === "number" && Number.isFinite(size) ? String(Math.floor(size)) : "";
  const algorithms = orderExpectedAlgorithms(checksums);
  const bytesRow = byteValue ? <ChecksumRow copyValue={byteValue} label="BYTES" value={byteValue} /> : null;
  return (
    <>
      {algorithms.map((algorithm) => (
        <Fragment key={algorithm}>
          <ChecksumRow label={expectedCheckLabel(algorithm)} value={checksums[algorithm] || ""} />
          {algorithm === "crc32" ? bytesRow : null}
        </Fragment>
      ))}
      {checksums.crc32 ? null : bytesRow}
    </>
  );
};

const componentChecksums = (component: ParsedIdentifyExpectedComponent): Record<string, string> =>
  Object.fromEntries(
    EXPECTED_ROM_CHECK_ORDER.flatMap((algorithm) => {
      const value = component[algorithm];
      return value ? [[algorithm, value]] : [];
    }),
  );

const headerVariantComponents = (
  identification: ParsedIdentifyResolution | undefined,
): ParsedIdentifyExpectedComponent[] => {
  if (identification?.status !== "matched") return [];
  const components = identification.matches[0]?.expectedComponents || [];
  const hasUnheadered = components.some((component) => /\.unh$/iu.test(component.filename || ""));
  const hasHeadered = components.some((component) => /\.nes$/iu.test(component.filename || ""));
  return hasUnheadered && hasHeadered
    ? components.filter((component) => /\.(?:unh|nes)$/iu.test(component.filename || ""))
    : [];
};

const expectedComponentName = (
  component: ParsedIdentifyExpectedComponent,
  localizer: ReturnType<typeof useUiLocalizer>,
): string => {
  if (/\.unh$/iu.test(component.filename || "")) return localizer.message("ui.identify.unheaderedRom");
  if (/\.nes$/iu.test(component.filename || "")) return localizer.message("ui.identify.headeredRom");
  return releaseComponentName(component);
};

const ExpectedComponentCheckGroups = ({
  components,
  database,
  ownChecks,
  ownSize,
}: {
  components: ParsedIdentifyExpectedComponent[];
  database: string;
  ownChecks: Record<string, string>;
  ownSize?: number;
}) => {
  const localizer = useUiLocalizer();
  return (
    <>
      {components.map((component) => {
        const checksums = componentChecksums(component);
        const ownsComponent = Object.entries(ownChecks).some(
          ([algorithm, value]) => value && checksums[algorithm]?.toLowerCase() === value.toLowerCase(),
        );
        return (
          <div className="ck-group" key={`${component.ordinal}/${component.filename || component.role}`}>
            <div className="ck-group-head">
              {expectedComponentName(component, localizer)}
              <span className="ck-head-note">
                {ownsComponent ? localizer.message("ui.sourceInfo.expected") : database}
              </span>
            </div>
            <ExpectedCheckRows
              checksums={ownsComponent ? { ...checksums, ...ownChecks } : checksums}
              size={ownsComponent ? (ownSize ?? component.size) : component.size}
            />
          </div>
        );
      })}
    </>
  );
};

/* One group per disc of a multi-disc game. The card then shows the whole game. The disc that
   the checksum or game ID named is marked. */
const ExpectedDiscCheckGroups = ({
  chosenName,
  discs,
  matched,
  ownChecks,
  ownSize,
}: {
  chosenName: string | undefined;
  discs: RomDisc[];
  matched: readonly string[] | undefined;
  ownChecks: Record<string, string>;
  ownSize?: number;
}) => {
  const localizer = useUiLocalizer();
  const marked = matchedDiscs(discs, matched);
  return (
    <>
      {discs.map(({ disc, match }) => {
        const components = match.expectedComponents || [];
        const several = components.length > 1;
        const owns = !several && match.name === chosenName;
        return (
          <div className={`ck-group${marked.has(disc) ? " ck-group--matched" : ""}`} key={disc}>
            <div className="ck-group-head">
              {`${localizer.message("ui.apply.disc")} ${disc}`}
              <span className="ck-head-note">
                {marked.has(disc)
                  ? localizer.message("ui.sourceInfo.discMatched")
                  : match.database || localizer.message("ui.sourceInfo.identifyData")}
              </span>
            </div>
            {components.map((component) => (
              <Fragment key={`${component.ordinal}/${component.filename || component.role}`}>
                {several ? <span className="ck-group-title">{expectedComponentName(component, localizer)}</span> : null}
                <ExpectedCheckRows
                  checksums={owns ? { ...componentChecksums(component), ...ownChecks } : componentChecksums(component)}
                  size={owns ? (ownSize ?? component.size) : component.size}
                />
              </Fragment>
            ))}
          </div>
        );
      })}
    </>
  );
};

/* What the identify data adds beyond the check itself. The record is shared
   with the Checks drawer; this only subtracts what the check already asserts,
   so the card never repeats a value it is about to show as its own. */
const databaseOnlyChecks = (
  checks: ParsedWeaveChecks | undefined,
  identification: ParsedIdentifyResolution | undefined,
): { checksums: Record<string, string>; size?: number } | undefined => {
  const record = identifyRecordChecks(identification);
  if (!record) return undefined;
  const own = checks?.checksums || {};
  const checksums: Record<string, string> = {};
  for (const algorithm of EXPECTED_ROM_CHECK_ORDER) {
    const value = record.checksums[algorithm];
    if (value && !own[algorithm]) checksums[algorithm] = value;
  }
  const size = typeof checks?.size === "number" || record.size === undefined ? undefined : record.size;
  if (!(Object.keys(checksums).length || size !== undefined)) return undefined;
  return { checksums, ...(size === undefined ? {} : { size }) };
};

/**
 * Where an expected-ROM check came from; it decides the card's meta line.
 * `manual` is a pasted checksum, `name` a title chosen from a name search.
 */
type RomExpectationSource = "weave" | "manual" | "name" | "patch";

const ROM_EXPECTATION_META: Record<
  RomExpectationSource,
  | "ui.sourceInfo.expectationMetaWeave"
  | "ui.sourceInfo.expectationMetaManual"
  | "ui.sourceInfo.expectationMetaName"
  | "ui.sourceInfo.expectationMetaPatch"
> = {
  weave: "ui.sourceInfo.expectationMetaWeave",
  manual: "ui.sourceInfo.expectationMetaManual",
  name: "ui.sourceInfo.expectationMetaName",
  patch: "ui.sourceInfo.expectationMetaPatch",
};

/* Who asserted the checks, for the merged group's head note. The database name
   follows it, so the note reads "by the weave · No-Intro". */
const ROM_EXPECTATION_AUTHORITY: Record<
  RomExpectationSource,
  | "ui.sourceInfo.expectationAuthorityWeave"
  | "ui.sourceInfo.expectationAuthorityManual"
  | "ui.sourceInfo.expectationAuthorityName"
  | "ui.sourceInfo.expectationAuthorityPatch"
> = {
  weave: "ui.sourceInfo.expectationAuthorityWeave",
  manual: "ui.sourceInfo.expectationAuthorityManual",
  name: "ui.sourceInfo.expectationAuthorityName",
  patch: "ui.sourceInfo.expectationAuthorityPatch",
};

/** The card's disc props for a search result. */
const discSetProps = (result: { discs?: RomDisc[]; matchedReleases?: string[] } | undefined) => ({
  ...(result?.discs?.length ? { discs: result.discs } : {}),
  ...(result?.matchedReleases ? { matchedReleases: result.matchedReleases } : {}),
});

/** The expectation source a search result asserts, by the route that found it. */
const romLookupSource = (foundBy: "checksum" | "name"): RomExpectationSource =>
  foundBy === "name" ? "name" : "manual";

/** What the workflow expects the ROM to be, and where that expectation came from. */
type RomExpectation = {
  checks?: ParsedWeaveChecks;
  /** Other checks that satisfy the expectation: the other discs, when no one disc was named. */
  alternates?: ParsedWeaveChecks[];
  /** Advisory file name; only a weave rom entry carries one. */
  name?: string;
  source: RomExpectationSource;
};

/**
 * Compare an expectation against a staged file's computed checks. `undefined`
 * when nothing could be compared - an expectation nobody measured yet is not a
 * verdict.
 */
const compareChecks = (
  expected: ParsedWeaveChecks | undefined,
  actual: { checksums?: Record<string, string>; size?: number } | undefined,
): "bad" | "ok" | undefined => {
  if (!(expected && actual)) return undefined;
  let compared = 0;
  for (const [algorithm, value] of Object.entries(expected.checksums || {})) {
    const computed = actual.checksums?.[algorithm];
    if (!(value && computed)) continue;
    compared += 1;
    if (computed.trim().toLowerCase() !== value.trim().toLowerCase()) return "bad";
  }
  if (typeof expected.size === "number" && typeof actual.size === "number") {
    compared += 1;
    if (Math.floor(actual.size) !== Math.floor(expected.size)) return "bad";
  }
  return compared ? "ok" : undefined;
};

/** The expected checks for a file: those of its disc, or else the named ones. */
const expectedChecksFor = (
  expectation: RomExpectation | undefined,
  actual: { checksums?: Record<string, string>; size?: number } | undefined,
): ParsedWeaveChecks | undefined =>
  expectation?.alternates?.find((checks) => compareChecks(checks, actual) === "ok") ?? expectation?.checks;

const compareRomExpectation = (
  expectation: RomExpectation | undefined,
  actual: { checksums?: Record<string, string>; size?: number } | undefined,
): "bad" | "ok" | undefined => compareChecks(expectedChecksFor(expectation, actual), actual);

type ExpectationIdentityProps = {
  expectation: RomExpectation;
  identification?: ParsedIdentifyResolution;
  /** Every disc of the identified game, when it has more than one. */
  discs?: RomDisc[];
  /** The releases that the checksum or game ID named. */
  matchedReleases?: string[];
};

const getExpectationTitle = (
  expectation: RomExpectation,
  identification: ParsedIdentifyResolution | undefined,
  localizer: ReturnType<typeof useUiLocalizer>,
): string => {
  const name = (identification && uniqueIdentifyDisplayNames(identification.matches)[0]) || expectation.name;
  if (name) return name;
  return identification?.status === "ambiguous"
    ? identifyMatchCountLabel(identification.matches.length)
    : localizer.message("ui.sourceInfo.expectedRom");
};

/** Components to list one by one, when the release has more than one to check. */
const getComponentGroups = (
  identification: ParsedIdentifyResolution | undefined,
): ParsedIdentifyExpectedComponent[] => {
  const headerVariants = headerVariantComponents(identification);
  if (headerVariants.length > 1) return headerVariants;
  const identified = identification?.status === "matched" ? identification.matches[0] : undefined;
  const expectedComponents = identified?.expectedComponents || [];
  return expectedComponents.length > 1 ? expectedComponents : [];
};

/** The expected checksums and size, one group per component or one for the whole ROM. */
const ExpectedChecks = ({ discs, expectation, identification, matchedReleases }: ExpectationIdentityProps) => {
  const localizer = useUiLocalizer();
  const identified = identification?.status === "matched" ? identification.matches[0] : undefined;
  const own = expectation.checks?.checksums || {};
  const ownSize = expectation.checks?.size;
  if (!identified) return <ExpectedCheckRows checksums={own} size={ownSize} />;
  if (discs?.length) {
    return (
      <ExpectedDiscCheckGroups
        chosenName={identified.name}
        discs={discs}
        matched={matchedReleases}
        ownChecks={own}
        ownSize={ownSize}
      />
    );
  }
  const databaseName = identified.database || localizer.message("ui.sourceInfo.identifyData");
  const componentGroups = getComponentGroups(identification);
  if (componentGroups.length > 1) {
    return (
      <ExpectedComponentCheckGroups
        components={componentGroups}
        database={databaseName}
        ownChecks={own}
        ownSize={ownSize}
      />
    );
  }
  // The check's own values win over the database's: only one of the two was
  // authored as an expectation, and it is the one the run will verify against.
  const database = databaseOnlyChecks(expectation.checks, identification);
  const merged = { ...database?.checksums, ...own };
  const mergedSize = ownSize ?? database?.size;
  return (
    <div className="ck-group">
      {/* The head note says who asserted the checks and which database
          filled in the rest, so nobody reads a hint as a check. */}
      <div className="ck-group-head">
        {localizer.message("ui.sourceInfo.expected")}
        <span className="ck-head-note">
          {localizer.message(ROM_EXPECTATION_AUTHORITY[expectation.source])}
          {` · ${databaseName}`}
        </span>
      </div>
      <ExpectedCheckRows checksums={merged} size={mergedSize} />
    </div>
  );
};

/**
 * "Provide this ROM" card for a rom check with no ROM behind it yet - a
 * patches-only weave, a patch that declares its source ROM, or a checksum the
 * user pasted. Styled like the ROM card it becomes once the input lands; only
 * the meta note marks it expected. When the check identifies against the local
 * data the card is titled with that ROM and its Expected group merges the
 * database's checksums and size into the check's own values. NES records with
 * both header forms show one expected group for each form.
 */
const RomExpectationCard = ({
  children,
  discs,
  expectation,
  id = "rom-weaver-weave-rom-expectation",
  identification,
  matchedReleases,
  onRemove,
  removeLabel,
}: ExpectationIdentityProps & {
  /** Further card sections, under Checks. */
  children?: ReactNode;
  /** Owner-scoped element id: the apply and identify panels stay mounted side by side. */
  id?: string;
  onRemove?: () => void;
  removeLabel?: string;
}) => {
  const localizer = useUiLocalizer();
  const { detailedViewEnabled = false } = useRomWeaverSettings();
  // Several titles share the checksum: the drawer that lists them is the answer,
  // so it opens on arrival instead of hiding behind an untitled card.
  const ambiguous = identification?.status === "ambiguous";
  const named = getExpectationTitle(expectation, identification, localizer);
  // A multi-disc game is titled as the game, not as one of its discs.
  const title = discs?.length ? displayTitle(withoutDiscMarker(named)) : named;
  // An identified title is a display name over the placeholder file name, so
  // the card reads like the ROM card it becomes once the file lands.
  const extractName = identification
    ? { displayName: title, fileName: localizer.message("ui.sourceInfo.expectedRom") }
    : { fileName: title };
  return (
    <div className="cards weave-rom-expectation" id={id}>
      <FileCard
        meta={<span>{localizer.message(ROM_EXPECTATION_META[expectation.source])}</span>}
        name={<ExtractName {...extractName} />}
        {...(onRemove ? { onRemove } : {})}
        {...(removeLabel ? { removeLabel } : {})}
      >
        {detailedViewEnabled && identification ? (
          <IdentifyDrawer defaultOpen={ambiguous} identification={identification} integrated />
        ) : null}
        <ChecksumList
          defaultOpen
          integrated
          label={localizer.message("ui.checks.title")}
          sublabel={localizer.message("ui.sourceInfo.expected")}
          summary={detailedViewEnabled ? undefined : <RomIdentificationReadouts identification={identification} />}
        >
          <ExpectedChecks
            {...(discs ? { discs } : {})}
            expectation={expectation}
            identification={identification}
            {...(matchedReleases ? { matchedReleases } : {})}
          />
        </ChecksumList>
        {children}
      </FileCard>
    </div>
  );
};

/** The shared title/release content used by Identify and shell Find results. */
/* One title from a name search, on one platform. The index holds base titles,
   so the platform is what separates two rows with the same name. */
const RomTitleRow = ({
  buttonRef,
  id,
  onChoose,
  selected,
  title,
}: {
  buttonRef?: (button: HTMLButtonElement | null) => void;
  id?: string;
  onChoose: () => void;
  selected?: boolean;
  title: ExpectedRomTitle;
}) => (
  <div aria-selected={Boolean(selected)} className="identify-search-result" id={id} role="option" tabIndex={-1}>
    <button
      aria-current={selected ? "true" : undefined}
      className={`identify-search-result-btn${selected ? " identify-search-result-btn--selected" : ""}`}
      onClick={onChoose}
      ref={buttonRef}
      type="button"
    >
      <RomSearchResultSummary kind="title" title={title} />
    </button>
  </div>
);

const ReleaseChecksumDetails = ({ components }: { components: ParsedIdentifyExpectedComponent[] | undefined }) => {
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
      checksums: EXPECTED_ROM_CHECK_ORDER.flatMap((algorithm) => {
        const value = component[algorithm];
        return value ? [[expectedCheckLabel(algorithm), value] as const] : [];
      }),
    }))
    .filter(({ checksums }) => checksums.length);
  if (!available.length) return null;
  const hasMultipleComponents = available.length > 1;
  return (
    <div className="identify-search-result-checksum-details">
      {available.map(({ component, checksums }) => (
        <span
          className="identify-search-result-component"
          key={`${component.ordinal}/${component.filename || component.role}`}
        >
          {hasMultipleComponents || hasUnheaderedNes ? (
            <span className="identify-search-result-component-name">{componentName(component)}</span>
          ) : null}
          <span className="identify-search-result-checksum-values">
            {checksums.map(([algorithm, value]) => (
              <span className="identify-search-result-checksum" key={algorithm}>
                <span className="identify-search-result-checksum-label">{algorithm}</span>
                <span className="mono">{value}</span>
              </span>
            ))}
          </span>
        </span>
      ))}
    </div>
  );
};

const RomVersionRow = ({
  buttonRef,
  id,
  onChoose,
  only,
  releases,
  selected,
  showChecksums,
}: {
  buttonRef?: (button: HTMLButtonElement | null) => void;
  id?: string;
  /** The one release found: its row says what pressing it does. */
  only: boolean;
  /** One release, or the same release of each disc of a game. */
  releases: ParsedIdentifyTitleMatch[];
  onChoose: () => void;
  selected?: boolean;
  showChecksums: boolean;
}) => {
  const localizer = useUiLocalizer();
  const match = releases[0] as ParsedIdentifyTitleMatch;
  const discs = releases.length > 1 ? releases.map((release) => discParts(release.name)?.disc ?? "") : undefined;
  return (
    <div aria-selected={Boolean(selected)} className="identify-search-result" id={id} role="option" tabIndex={-1}>
      <button
        aria-current={selected ? "true" : undefined}
        className={`identify-search-result-btn identify-search-result-btn--version${selected ? " identify-search-result-btn--selected" : ""}`}
        onClick={onChoose}
        ref={buttonRef}
        type="button"
      >
        <RomSearchResultSummary kind="version" match={match} {...(discs ? { discs } : {})} />
        {only ? (
          <span className="btn primary identify-search-use">{localizer.message("ui.identify.useGame")}</span>
        ) : null}
      </button>
      {showChecksums
        ? releases.map((release, index) => (
            <Fragment key={release.name}>
              {discs ? (
                <span className="identify-search-result-component-name">{`${localizer.message("ui.apply.disc")} ${discs[index]}`}</span>
              ) : null}
              <ReleaseChecksumDetails components={release.expectedComponents} />
            </Fragment>
          ))
        : null}
    </div>
  );
};

const versionKey = (match: ParsedIdentifyTitleMatch) =>
  `${match.database}/${match.name}/${match.variant}/${match.region || ""}/${match.revision || ""}`;

type RomLookup = ReturnType<typeof useRomLookup>;
type RomResultKind = "none" | "title" | "version";

const getResultKind = (lookup: RomLookup): RomResultKind => {
  if (lookup.versions.length) return "version";
  return !lookup.title && lookup.titles.length ? "title" : "none";
};

const getResultCount = (lookup: RomLookup, kind: RomResultKind, visibleTitleCount: number): number => {
  if (kind === "version") return groupDiscReleases(lookup.versions).length;
  return kind === "title" ? Math.min(lookup.titles.length, visibleTitleCount) : 0;
};

type RomSearchPartProps = { localizer: ReturnType<typeof useUiLocalizer>; lookup: RomLookup };
type RomResultListProps = RomSearchPartProps & {
  /** The buttons by result index, for scrolling the selected one into view. */
  buttonsRef: RefObject<Array<HTMLButtonElement | null>>;
  listId: string;
  /** The keyboard selection. */
  selectedIndex: number;
};

/** What the search is doing, or what is wrong with it. */
const RomSearchStatus = ({ localizer, lookup, searching }: RomSearchPartProps & { searching: boolean }) => (
  <>
    {searching || (lookup.incompleteHash && !lookup.error) ? (
      <p aria-live="polite" className="identify-search-status" role="status">
        {searching
          ? lookup.stage || localizer.message("ui.identify.searching")
          : localizer.message("ui.identify.hashInvalid")}
      </p>
    ) : null}
    {lookup.error ? (
      <p className="identify-search-error" role="alert">
        {lookup.error}
      </p>
    ) : null}
  </>
);

const RomSearchResultsHead = ({ localizer, lookup }: RomSearchPartProps) => {
  const chosen = lookup.title;
  if (chosen) {
    return (
      <div className="identify-search-results-head">
        <p className="identify-search-results-label">
          {localizer.message("ui.identify.versionResults", { platform: chosen.platform, title: chosen.name })}
        </p>
        <button className="btn identify-search-back" onClick={lookup.leaveTitle} type="button">
          {localizer.message("ui.identify.versionsBack")}
        </button>
      </div>
    );
  }
  if (!lookup.titles.length) return null;
  return (
    <div className="identify-search-results-head">
      <p className="identify-search-results-label">{localizer.message("ui.identify.titleResults")}</p>
    </div>
  );
};

/** The releases the search found, with the switch that lists their checksums. */
const RomVersionResults = ({
  buttonsRef,
  listId,
  localizer,
  lookup,
  selectedIndex,
  setShowChecksums,
  showChecksums,
}: RomResultListProps & { setShowChecksums: (show: boolean) => void; showChecksums: boolean }) => {
  const rows = groupDiscReleases(lookup.versions);
  return (
    <>
      <label className="identify-search-checks-option">
        <input
          checked={showChecksums}
          onChange={(event) => setShowChecksums(event.currentTarget.checked)}
          type="checkbox"
        />
        {localizer.message("ui.identify.showChecksums")}
      </label>
      <div
        aria-label={localizer.message("ui.identify.versionResultsList")}
        className="identify-search-results"
        id={listId}
        role="listbox"
      >
        {rows.map((releases, index) => (
          <RomVersionRow
            buttonRef={(button) => {
              buttonsRef.current[index] = button;
            }}
            id={`${listId}-${index}`}
            key={versionKey(releases[0] as ParsedIdentifyTitleMatch)}
            onChoose={() => lookup.choose(releases[0] as ParsedIdentifyTitleMatch)}
            only={rows.length === 1}
            releases={releases}
            selected={selectedIndex === index}
            showChecksums={showChecksums}
          />
        ))}
      </div>
    </>
  );
};

/** The first `visibleCount` titles the search found, with the button that shows more. */
const RomTitleResults = ({
  buttonsRef,
  listId,
  localizer,
  lookup,
  onShowMore,
  selectedIndex,
  visibleCount,
}: RomResultListProps & { onShowMore: () => void; visibleCount: number }) => (
  <>
    <div
      aria-label={localizer.message("ui.identify.titleResults")}
      className="identify-search-results"
      id={listId}
      role="listbox"
    >
      {lookup.titles.slice(0, visibleCount).map((title, index) => (
        <RomTitleRow
          buttonRef={(button) => {
            buttonsRef.current[index] = button;
          }}
          id={`${listId}-${index}`}
          key={`${title.slug}/${title.name}`}
          onChoose={() => lookup.chooseTitle(title)}
          selected={selectedIndex === index}
          title={title}
        />
      ))}
    </div>
    {lookup.titles.length > visibleCount ? (
      <button className="btn identify-search-more" onClick={onShowMore} type="button">
        {localizer.message("ui.tools.more")} ({visibleCount} / {lookup.titles.length})
      </button>
    ) : null}
  </>
);

/** The releases of the chosen title, or the titles to choose from. */
const RomSearchResults = ({
  onShowMore,
  setShowChecksums,
  showChecksums,
  visibleTitleCount,
  ...list
}: RomResultListProps & {
  onShowMore: () => void;
  setShowChecksums: (show: boolean) => void;
  showChecksums: boolean;
  visibleTitleCount: number;
}) => {
  const { localizer, lookup, selectedIndex } = list;
  const showTitles = !lookup.title && lookup.titles.length > 0;
  return (
    <>
      <RomSearchResultsHead localizer={localizer} lookup={lookup} />
      {lookup.versions.length ? (
        <RomVersionResults {...list} setShowChecksums={setShowChecksums} showChecksums={showChecksums} />
      ) : null}
      {showTitles ? (
        <RomTitleResults
          {...list}
          onShowMore={onShowMore}
          // Releases take the keyboard selection when both lists show.
          selectedIndex={lookup.versions.length ? -1 : selectedIndex}
          visibleCount={visibleTitleCount}
        />
      ) : null}
    </>
  );
};

/** One release alone stays under the row on a phone too, so it carries its own class. */
const searchClassName = (variant: string, resultKind: ReturnType<typeof getResultKind>, resultCount: number) => {
  const single = resultKind === "version" && resultCount === 1;
  return `identify-search identify-search--${variant}${single ? " identify-search--single" : ""}`;
};

/**
 * Find the ROM this run needs without having the file: paste a checksum or
 * type a game name into the one box. Shared by the apply and identify pages -
 * one lookup, one wording - so the only difference is where its answer lands.
 * The `hero` variant belongs to empty input steps. The `section` variant is
 * the island beside the empty ROM prompt. The `compact` variant refines an
 * existing expectation. A name search lists titles, then the releases of the
 * chosen title, under the row - above it on a phone, where the keyboard would
 * cover a list below (phone-dock.css). One release, the usual answer to a
 * checksum, is short enough to stay under the row everywhere.
 */
const RomSearch = ({
  idPrefix = "rom-weaver-rom",
  lookup,
  localizer,
  sampleChecksum,
  variant = "hero",
}: {
  /** Owner-scoped id prefix: the apply and identify panels stay mounted side by side. */
  idPrefix?: string;
  lookup: RomLookup;
  localizer: ReturnType<typeof useUiLocalizer>;
  sampleChecksum?: string;
  variant?: "compact" | "hero" | "section";
}) => {
  const [titlePage, setTitlePage] = useState({ titles: lookup.titles, count: 50 });
  const [showChecksums, setShowChecksums] = useState(false);
  const [resultsDismissed, setResultsDismissed] = useState(false);
  const visibleTitleCount = titlePage.titles === lookup.titles ? titlePage.count : 50;
  const inputId = `${idPrefix}-search`;
  const resultListId = `${inputId}-results`;
  const compact = variant === "compact";
  const searching = lookup.busy || lookup.pending;
  const inputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const resultButtonsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const sampleRef = useRef<HTMLButtonElement>(null);
  const sampleLabel = sampleChecksum && !lookup.text ? localizer.message("ui.identify.trySample") : "";
  // The sample button sits inside the empty box; reserve its measured width so
  // the placeholder ellipsizes before it instead of running underneath.
  useLayoutEffect(() => {
    const input = inputRef.current;
    const sample = sampleRef.current;
    if (!input) return;
    if (!(sampleLabel && sample)) {
      input.style.paddingInlineEnd = "";
      return;
    }
    // Measured from the box's end edge, so the CSS inset is included and the
    // placeholder keeps a 6px gap before the button.
    const reserve = () => {
      const box = input.getBoundingClientRect();
      const button = sample.getBoundingClientRect();
      const span = getComputedStyle(input).direction === "rtl" ? button.right - box.left : box.right - button.left;
      // On a phone the button wraps under the box, so there is nothing to clear.
      const sitsBelowBox = button.top >= box.bottom;
      input.style.paddingInlineEnd = sitsBelowBox ? "" : `${Math.ceil(span) + 6}px`;
    };
    reserve();
    // A late web font or a locale change resizes the label after first paint;
    // a viewport change moves the button under or over the box.
    const observer = new ResizeObserver(reserve);
    observer.observe(sample);
    observer.observe(input);
    return () => observer.disconnect();
  }, [sampleLabel]);
  const resultKind = getResultKind(lookup);
  const resultCount = getResultCount(lookup, resultKind, visibleTitleCount);
  const [selectedResult, setSelectedResult] = useState(0);
  const resultsExpanded = !resultsDismissed && resultCount > 0;
  const boundedSelectedResult = resultCount ? Math.min(selectedResult, resultCount - 1) : 0;
  useEffect(() => {
    setSelectedResult((index) => (resultCount ? Math.min(index, resultCount - 1) : 0));
  }, [resultCount]);
  useEffect(() => {
    if (!resultsExpanded) return;
    resultButtonsRef.current[boundedSelectedResult]?.scrollIntoView?.({ block: "nearest" });
  }, [boundedSelectedResult, resultsExpanded]);
  const chooseSelectedResult = () => {
    if (resultKind === "version") {
      const match = groupDiscReleases(lookup.versions)[boundedSelectedResult]?.[0];
      if (match) lookup.choose(match);
      return;
    }
    const title = lookup.titles[boundedSelectedResult];
    if (title) void lookup.chooseTitle(title);
  };
  const handleResultKey = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setResultsDismissed(false);
      setSelectedResult((index) => (resultsExpanded ? (index + 1) % resultCount : 0));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setResultsDismissed(false);
      setSelectedResult((index) => (!resultsExpanded || index <= 0 ? resultCount - 1 : index - 1));
    } else if (event.key === "Enter" && resultsExpanded) {
      event.preventDefault();
      chooseSelectedResult();
    }
  };
  const setSearchText = (text: string, composing?: boolean) => {
    setResultsDismissed(false);
    lookup.setText(text, composing);
  };
  useKeepInputVisible(inputRef, formRef);
  return (
    <form
      aria-busy={lookup.busy || undefined}
      className={searchClassName(variant, resultKind, resultCount)}
      id={`${inputId}-form`}
      onSubmit={(event) => {
        event.preventDefault();
        if (lookup.busy) return;
        setResultsDismissed(false);
        void lookup.search();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && (resultsExpanded || searching)) {
          event.preventDefault();
          event.stopPropagation();
          inputRef.current?.focus();
          setResultsDismissed(true);
          return;
        }
        if (event.target !== inputRef.current) return;
        if (searching || !resultCount) return;
        handleResultKey(event);
      }}
      ref={formRef}
    >
      <label className="identify-search-label" htmlFor={inputId}>
        {localizer.message(compact ? "ui.identify.searchRefine" : "ui.identify.searchDisclosure")}
      </label>
      <div className="identify-search-row">
        <input
          aria-activedescendant={resultsExpanded ? `${resultListId}-${boundedSelectedResult}` : undefined}
          aria-autocomplete="list"
          aria-controls={resultsExpanded ? resultListId : undefined}
          aria-expanded={resultsExpanded}
          aria-invalid={lookup.error ? "true" : undefined}
          autoComplete="off"
          className="input identify-search-input"
          id={inputId}
          onChange={(event) => setSearchText(event.currentTarget.value, (event.nativeEvent as InputEvent).isComposing)}
          onClick={() => setResultsDismissed(false)}
          onCompositionEnd={(event) => setSearchText(event.currentTarget.value, false)}
          onCompositionStart={(event) => setSearchText(event.currentTarget.value, true)}
          onFocus={() => {
            setResultsDismissed(false);
            if (!(searching || resultCount)) void lookup.search();
          }}
          enterKeyHint="search"
          placeholder={localizer.message("ui.identify.searchPlaceholder")}
          ref={inputRef}
          role="combobox"
          spellCheck={false}
          type="text"
          value={lookup.text}
        />
        {sampleChecksum && sampleLabel ? (
          <button
            className="sample-tutorial-start-chip identify-search-sample"
            disabled={searching}
            onClick={() => {
              inputRef.current?.focus();
              setSearchText(sampleChecksum);
            }}
            ref={sampleRef}
            type="button"
          >
            <span aria-hidden="true" className="sample-tutorial-start-knot" />
            {sampleLabel}
          </button>
        ) : null}
      </div>
      <RomSearchStatus localizer={localizer} lookup={lookup} searching={searching} />
      {resultsDismissed ? null : (
        <RomSearchResults
          buttonsRef={resultButtonsRef}
          listId={resultListId}
          localizer={localizer}
          lookup={lookup}
          onShowMore={() => setTitlePage({ titles: lookup.titles, count: visibleTitleCount + 50 })}
          selectedIndex={boundedSelectedResult}
          setShowChecksums={setShowChecksums}
          showChecksums={showChecksums}
          visibleTitleCount={visibleTitleCount}
        />
      )}
    </form>
  );
};

/* Every message the lookup reports - one catalog entry per wording, so the
   apply and identify pages cannot drift apart. */
const ROM_LOOKUP_MESSAGES = (localizer: ReturnType<typeof useUiLocalizer>): RomLookupMessages => ({
  failed: localizer.message("ui.identify.searchFailed"),
  hashInvalid: localizer.message("ui.identify.hashInvalid"),
  hashNoMatch: localizer.message("ui.identify.hashNoMatch"),
  hashUnavailable: localizer.message("ui.identify.hashUnavailable"),
  nameNoMatch: localizer.message("ui.identify.nameNoMatch"),
  nameUnavailable: localizer.message("ui.identify.nameUnavailable"),
  tooShort: localizer.message("ui.identify.nameTooShort"),
  versionsNoMatch: localizer.message("ui.identify.versionsNoMatch"),
});

export {
  compareRomExpectation,
  discSetProps,
  expectedChecksFor,
  databaseOnlyChecks,
  ROM_LOOKUP_MESSAGES,
  RomExpectationCard,
  romLookupSource,
  RomSearch,
  type RomExpectation,
};
