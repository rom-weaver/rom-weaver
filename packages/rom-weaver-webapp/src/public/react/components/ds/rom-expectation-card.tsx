import { Search } from "lucide-react";
import { createContext, Fragment, type ReactNode, useContext, useRef } from "react";
import { identifyMatchCountLabel } from "../../../../presentation/identify-status.ts";
import { uniqueIdentifyDisplayNames } from "../../../../presentation/identify-title.ts";
import type { ParsedWeaveChecks } from "../../../../types/weave.ts";
import { matchedDiscs, type RomDisc, withoutDiscMarker } from "../../../../lib/identify/disc-set.ts";
import { identifyRecordChecks } from "../../../../lib/identify/identify-record-checks.ts";
import { displayTitle } from "../../../../lib/identify/title-index.mjs";
import type { ParsedIdentifyExpectedComponent, ParsedIdentifyResolution } from "../../../../types/identify.ts";
import { IdentifyDrawer } from "../../../../webapp/components/identify-drawer.tsx";
import { useRomWeaverSettings, useUiLocalizer } from "../../settings-context.tsx";
import type { useRomLookup } from "../../use-rom-lookup.ts";
import { type FindScope, requestFind } from "../../../../webapp/find-scope.ts";
import { ChecksumList, ChecksumRow } from "./checksum-list.tsx";
import { ExtractName } from "./extraction-tree.tsx";
import { FileCard } from "./file-card.tsx";
import { RomIdentificationReadouts } from "./rom-identification-readouts.tsx";
import { CHECKSUM_LABELS, EXPECTED_ROM_CHECK_ORDER, releaseComponentName } from "./rom-search-result-summary.tsx";

const expectedCheckLabel = (algorithm: string) => CHECKSUM_LABELS[algorithm] || algorithm.toUpperCase();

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
   with the Properties drawer; this only subtracts what the check already asserts,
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
  /** Further card sections, under Properties. */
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

/** Set on the Weave page, whose search takes Apply's scope but names itself on the chip. */
const WeaveSearchContext = createContext(false);

/**
 * The button that opens Find for this run's ROM, with this page's chip, and feeds `lookup`.
 * Variants: `hero` for empty input steps, `section` beside the empty ROM prompt, and `compact` to
 * refine an expectation.
 */
const RomSearchButton = ({
  idPrefix = "rom-weaver-rom",
  lookup,
  localizer,
  sampleChecksum,
  scope,
  variant = "hero",
}: {
  /** Owner-scoped id prefix: the apply and identify panels stay mounted side by side. */
  idPrefix?: string;
  lookup: Pick<ReturnType<typeof useRomLookup>, "selectResult">;
  localizer: ReturnType<typeof useUiLocalizer>;
  sampleChecksum?: string;
  scope: FindScope;
  variant?: "compact" | "hero" | "section";
}) => {
  const buttonId = `${idPrefix}-search`;
  const questionId = `${buttonId}-question`;
  const openRef = useRef<HTMLButtonElement>(null);
  const onWeave = useContext(WeaveSearchContext);
  const openFind = (query?: string) => {
    const trigger = openRef.current;
    if (!trigger) return;
    requestFind({
      deliver: lookup.selectResult,
      scope,
      trigger,
      ...(query ? { query } : {}),
      ...(onWeave && scope === "apply" ? { label: "ui.nav.short.weave" as const } : {}),
    });
  };
  const compact = variant === "compact";
  return (
    <div className={`identify-search identify-search--${variant}`} id={`${buttonId}-form`}>
      {compact ? (
        <span className="identify-search-question" id={questionId}>
          {localizer.message("ui.identify.searchRefine")}
        </span>
      ) : null}
      <button
        aria-describedby={compact ? questionId : undefined}
        aria-haspopup="dialog"
        className="btn identify-search-open"
        id={buttonId}
        onClick={() => openFind()}
        ref={openRef}
        type="button"
      >
        <Search aria-hidden="true" />
        {localizer.message("ui.identify.searchOpen")}
      </button>
      {sampleChecksum ? (
        <button
          className="sample-tutorial-start-chip identify-search-sample"
          onClick={() => openFind(sampleChecksum)}
          type="button"
        >
          <span aria-hidden="true" className="sample-tutorial-start-knot" />
          {localizer.message("ui.identify.trySample")}
        </button>
      ) : null}
    </div>
  );
};

export {
  WeaveSearchContext,
  compareRomExpectation,
  discSetProps,
  expectedChecksFor,
  databaseOnlyChecks,
  RomExpectationCard,
  romLookupSource,
  RomSearchButton,
  type RomExpectation,
};
