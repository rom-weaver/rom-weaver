import { Check, ChevronRight, X } from "lucide-react";
import { Fragment, type ReactNode, useState } from "react";
import { InfoToggle } from "../../../../presentation/react/info-toggle.tsx";
import { formatByteSize } from "../../../../presentation/workflow-presentation.ts";
import type { Localizer } from "../../../../presentation/localization/index.ts";
import type { IdentifyRecordChecks } from "../../../../lib/identify/identify-record-checks.ts";
import type { ChecksumVariant, ExtractTiming } from "../../../../types/checksum.ts";
import { useUiLocalizer } from "../../settings-context.tsx";
import { ChecksumList, type ChecksumPendingGroup, ChecksumRow, PendingChecks } from "./checksum-list.tsx";
import { FileProgress } from "./feedback.tsx";

type TrimFixDetails = {
  detected?: boolean;
  mode?: string;
  preservedDownloadPlayCert?: boolean;
  trimmedInputBytes?: number;
};

const getTrimFixLabel = (trim: TrimFixDetails | null | undefined, localizer: Localizer) => {
  if (!trim?.detected) return "";
  const details = [
    typeof trim.trimmedInputBytes === "number" ? formatByteSize(trim.trimmedInputBytes) : "",
    trim.mode ? localizer.message("ui.sourceInfo.trimMode", { mode: trim.mode }) : "",
    trim.preservedDownloadPlayCert ? localizer.message("ui.sourceInfo.trimCert") : "",
  ].filter(Boolean);
  return details.length
    ? localizer.message("ui.sourceInfo.trimDetectedDetails", { details: details.join(" · ") })
    : localizer.message("ui.sourceInfo.trimDetected");
};

/* Trim padding detail (bytes/mode/cert), shown as a labeled sub-group inside the
   Properties drawer only when trim padding was actually detected. */
const TrimFixGroup = ({ trim }: { trim?: TrimFixDetails | null }) => {
  const localizer = useUiLocalizer();
  if (!trim?.detected) return null;
  return (
    <div className="ck-group">
      <div className="ck-group-head">{localizer.message("ui.sourceInfo.trim")}</div>
      <ChecksumRow label="TRIM" value={getTrimFixLabel(trim, localizer)} />
    </div>
  );
};

const formatExtractTimingMs = (ms?: number): string | undefined =>
  typeof ms === "number" && Number.isFinite(ms) ? `${Math.round(ms)}ms` : undefined;

/* Decode/checksum/overlap split for the extract that produced this file, shown as a
   labeled sub-group inside the same Properties drawer as the checksums. */
const ExtractTimingGroup = ({ timing }: { timing?: ExtractTiming }) => {
  const localizer = useUiLocalizer();
  if (!timing) return null;
  const decode = formatExtractTimingMs(timing.decodeMs);
  const checksum = formatExtractTimingMs(timing.checksumMs);
  const overlap = formatExtractTimingMs(timing.overlapMs);
  const total = formatExtractTimingMs(timing.totalMs);
  if (!(decode || checksum || overlap)) return null;
  const head =
    timing.threaded && timing.workers
      ? localizer.message("ui.sourceInfo.extractTimingThreads", { workers: timing.workers })
      : localizer.message("ui.sourceInfo.extractTiming");
  return (
    <div className="ck-group">
      <div className="ck-group-head">{head}</div>
      {decode ? <ChecksumRow label={localizer.message("ui.sourceInfo.decode")} value={decode} /> : null}
      {checksum ? <ChecksumRow label={localizer.message("ui.sourceInfo.checksum")} value={checksum} /> : null}
      {overlap ? <ChecksumRow label={localizer.message("ui.sourceInfo.overlap")} value={overlap} /> : null}
      {total ? <ChecksumRow label={localizer.message("ui.sourceInfo.total")} value={total} /> : null}
    </div>
  );
};

type SourceInfoChecksums = {
  crc32?: string;
  md5?: string;
  sha1?: string;
};

/** What a weave expects this file to be (its rom/chain-input checks). */
type SourceInfoExpectedChecks = {
  checksums?: Record<string, string>;
  name?: string;
  size?: number;
  /**
   * Checksums the identify database supplies for the same record, for
   * algorithms the check itself does not assert. Informational only: they never
   * carry a match mark and never decide the mismatch verdict, because nobody
   * authored them as an expectation.
   */
  databaseChecksums?: Record<string, string>;
};

const EXPECTED_CHECK_LABELS: Record<string, string> = { crc32: "CRC32", md5: "MD5", sha1: "SHA-1" };

/** The checksums a drawer holds, by name, such as "CRC32 · MD5 · SHA-1". The closed header shows them, and each dot
 * stays with the name after it, so a name that wraps out of sight takes its dot along. */
const checksumNames = (has: (algorithm: string, label: string) => boolean): string | undefined =>
  Object.entries(EXPECTED_CHECK_LABELS)
    .filter(([algorithm, label]) => has(algorithm, label))
    .map(([, label]) => label)
    .join(" ·\u00a0") || undefined;

const expectedRowMark = (expected: string, computed: string | undefined): "bad" | "ok" | undefined => {
  const actual = (computed || "").trim().toLowerCase();
  if (!actual) return undefined;
  return actual === expected.trim().toLowerCase() ? "ok" : "bad";
};

const expectedSizeMark = (expectedSize: string, computedBytes: string): "bad" | "ok" | undefined => {
  if (!computedBytes) return undefined;
  return computedBytes === expectedSize ? "ok" : "bad";
};

/* At least one strict expected field was actually compared and disagreed - the
   header-level "this is not the expected ROM" signal. */
const hasExpectedMismatch = (
  expected: SourceInfoExpectedChecks,
  checksums: SourceInfoChecksums | null | undefined,
  computedBytes: string,
): boolean => {
  for (const [algorithm, value] of Object.entries(expected.checksums || {})) {
    if (!value) continue;
    const actual = checksums?.[algorithm as keyof SourceInfoChecksums];
    if (actual && actual.trim().toLowerCase() !== value.trim().toLowerCase()) return true;
  }
  return typeof expected.size === "number" && !!computedBytes && computedBytes !== String(expected.size);
};

/** Drawer-header ✗ for a failed expectation - click for what it means. */
const ExpectedMismatchInfo = () => {
  const localizer = useUiLocalizer();
  const title = localizer.message("ui.sourceInfo.expectedMismatch");
  return (
    <InfoToggle
      ariaLabel={title}
      className="expected-mismatch-info"
      icon={<X aria-hidden="true" />}
      panelClassName="dry-apply-pop"
      portalPanel
      title={title}
    >
      <strong>{title}</strong>
      <p>{localizer.message("ui.sourceInfo.expectedMismatchDetails")}</p>
      <p>{localizer.message("ui.sourceInfo.expectedMismatchContinue")}</p>
    </InfoToggle>
  );
};

/** One computed hash set the expectation can match: the base checksums or a
 * transform variant's. */
type ComputedCheckSet = { byteValue: string; checksums?: SourceInfoChecksums | null; id: string; label: string };

/* Strict checksum/size expectations select a computed set independently of
   the advisory file name, which gets its own mark. */
const matchesExpected = (expected: SourceInfoExpectedChecks, set: ComputedCheckSet): boolean => {
  let compared = 0;
  for (const [algorithm, value] of Object.entries(expected.checksums || {})) {
    if (!value) continue;
    const actual = set.checksums?.[algorithm as keyof SourceInfoChecksums];
    if (!actual) continue;
    compared += 1;
    if (actual.trim().toLowerCase() !== value.trim().toLowerCase()) return false;
  }
  if (typeof expected.size === "number" && set.byteValue) {
    compared += 1;
    if (set.byteValue !== String(expected.size)) return false;
  }
  return compared > 0;
};

/* When the expectation matches, the drawer collapses to this ONE group: the
   expected values with their verified marks, filled out with the matched set's
   remaining hashes - no duplicate Computed group, no other variants. The
   database's own values are omitted here on purpose: a matched set already
   supplies every hash, measured from the real bytes. */
const MatchedExpectedGroup = ({
  expected,
  matched,
}: {
  expected: SourceInfoExpectedChecks;
  matched: ComputedCheckSet;
}) => {
  const localizer = useUiLocalizer();
  const expectedChecksums = expected.checksums || {};
  const expectedSize = typeof expected.size === "number" ? String(expected.size) : "";
  const rowValue = (algorithm: keyof SourceInfoChecksums) =>
    expectedChecksums[algorithm] || matched.checksums?.[algorithm] || "";
  const rowMark = (algorithm: string) => (expectedChecksums[algorithm] ? "ok" : undefined);
  const byteValue = expectedSize || matched.byteValue;
  return (
    <div className="ck-group" id="rom-weaver-rom-expected-checks">
      <div className="ck-group-head">
        {matched.label}
        <span className="ck-mark ok" title={localizer.message("ui.sourceInfo.expectedMatch")}>
          <Check aria-hidden="true" />
          <span className="sr-only">{localizer.message("ui.checks.matches")}</span>
        </span>
        <span className="ck-head-note">{localizer.message("ui.sourceInfo.expected")}</span>
      </div>
      {rowValue("crc32") ? <ChecksumRow label="CRC32" mark={rowMark("crc32")} value={rowValue("crc32")} /> : null}
      {byteValue ? (
        <ChecksumRow copyValue={byteValue} label="BYTES" mark={expectedSize ? "ok" : undefined} value={byteValue} />
      ) : null}
      {rowValue("md5") ? <ChecksumRow label="MD5" mark={rowMark("md5")} value={rowValue("md5")} /> : null}
      {rowValue("sha1") ? <ChecksumRow label="SHA-1" mark={rowMark("sha1")} value={rowValue("sha1")} /> : null}
    </div>
  );
};

/* After a satisfied expectation, the remaining computed sets (the base rows
   and the other transform variants) stay available but fold behind a quiet
   disclosure - the match already answered the question they exist for. */
const CollapsedVariantGroups = ({
  baseLabel,
  baseRows,
  bytes,
  database,
  databaseVariantId,
  variants,
}: {
  baseLabel?: string;
  baseRows?: ReactNode;
  bytes?: number;
  database?: DatabaseFill;
  databaseVariantId?: string;
  variants: ChecksumVariant[];
}) => {
  const localizer = useUiLocalizer();
  const [open, setOpen] = useState(false);
  const count = (baseRows ? 1 : 0) + variants.length;
  if (!count) return null;
  return (
    <>
      <button aria-expanded={open} className="ck-more" onClick={() => setOpen(!open)} type="button">
        <ChevronRight aria-hidden="true" className="chev-i" />
        {localizer.messageCount(open ? "ui.sourceInfo.hideVariants" : "ui.sourceInfo.showVariants", count)}
      </button>
      {open ? (
        <>
          {baseRows ? (
            <div className="ck-group">
              <div className="ck-group-head">{baseLabel}</div>
              {baseRows}
            </div>
          ) : null}
          <VariantGroups bytes={bytes} database={database} databaseVariantId={databaseVariantId} variants={variants} />
        </>
      ) : null}
    </>
  );
};

/* Checksums the identify database knows for the same record but the check does
   not assert. They answer "what else is this ROM supposed to be" without
   pretending to be an authored expectation, so they carry no match mark. */
const DatabaseCheckRows = ({ checksums }: { checksums?: Record<string, string> }) => {
  const localizer = useUiLocalizer();
  const algorithms = Object.keys(checksums || {}).sort();
  if (!algorithms.length) return null;
  return (
    <>
      {algorithms.map((algorithm) => (
        <ChecksumRow
          key={algorithm}
          label={`${EXPECTED_CHECK_LABELS[algorithm] || algorithm.toUpperCase()} (${localizer.message("ui.sourceInfo.database")})`}
          value={checksums?.[algorithm] || ""}
        />
      ))}
    </>
  );
};

const wholeByteValue = (bytes: number | undefined): string =>
  typeof bytes === "number" && Number.isFinite(bytes) ? String(Math.floor(bytes)) : "";

/* The weave's expected-ROM rows inside the same Properties drawer, each carrying a
   per-row match/mismatch mark against the computed checksums - so the
   expectation survives the ghost card once the real ROM is staged. */
const ExpectedChecksGroup = ({
  bytes,
  checksums,
  expected,
  mismatch,
}: {
  bytes?: number;
  checksums?: SourceInfoChecksums | null;
  expected?: SourceInfoExpectedChecks;
  /** A compared field disagreed: the head carries the ✗ / "No match" verdict. */
  mismatch?: boolean;
}) => {
  const localizer = useUiLocalizer();
  const expectedChecksums = expected?.checksums || {};
  const expectedSize = typeof expected?.size === "number" ? String(expected.size) : "";
  if (!(Object.keys(expectedChecksums).length || expectedSize)) return null;
  const computedBytes = wholeByteValue(bytes);
  // CRC32 then BYTES first so the two short ck-half rows pair on one grid row.
  const orderedAlgorithms = ["crc32", "md5", "sha1", ...Object.keys(expectedChecksums).sort()].filter(
    (algorithm, index, all) => expectedChecksums[algorithm] && all.indexOf(algorithm) === index,
  );
  return (
    <div className="ck-group" id="rom-weaver-rom-expected-checks">
      <div className="ck-group-head">
        {localizer.message("ui.sourceInfo.expected")}
        {mismatch ? (
          <>
            <span className="ck-mark bad" title={localizer.message("ui.sourceInfo.expectedMismatch")}>
              <X aria-hidden="true" />
            </span>
            <span className="ck-head-note">{localizer.message("ui.sourceInfo.noMatch")}</span>
          </>
        ) : null}
      </div>
      {orderedAlgorithms.map((algorithm) => (
        <Fragment key={algorithm}>
          <ChecksumRow
            label={EXPECTED_CHECK_LABELS[algorithm] || algorithm.toUpperCase()}
            mark={expectedRowMark(
              expectedChecksums[algorithm] || "",
              checksums?.[algorithm as keyof SourceInfoChecksums],
            )}
            value={expectedChecksums[algorithm] || ""}
          />
          {algorithm === "crc32" && expectedSize ? (
            <ChecksumRow
              copyValue={expectedSize}
              label="BYTES"
              mark={expectedSizeMark(expectedSize, computedBytes)}
              value={expectedSize}
            />
          ) : null}
        </Fragment>
      ))}
      {!expectedChecksums.crc32 && expectedSize ? (
        <ChecksumRow
          copyValue={expectedSize}
          label="BYTES"
          mark={expectedSizeMark(expectedSize, computedBytes)}
          value={expectedSize}
        />
      ) : null}
      <DatabaseCheckRows checksums={expected?.databaseChecksums} />
    </div>
  );
};

/* The staging skeleton has to reserve what the resolved drawer below will render, so the two layout
   rules live together:

   - the base rows are bare only while they stand ALONE; a variant group or an "Expected" group
     promotes them to a labeled `ck-group`, which costs a head line;
   - "Expected" is not a hash result - it is what the weave declares - so it is known before the
     checksums land and renders for real, not as shimmer. It is given no computed values here: the
     per-row match marks are exactly the part that has to wait.

   Ordering matches the resolved branch: base group, Expected, then the transform variants. */
const buildStagingGroups = (
  pending: ChecksumPendingGroup[],
  expected: SourceInfoExpectedChecks | undefined,
  hasExpected: boolean,
  localizer: Localizer,
): ChecksumPendingGroup[] => {
  const variantCount = pending.filter((group) => group.id !== "raw").length;
  const baseLabel = localizer.message(variantCount ? "ui.sourceInfo.unchanged" : "ui.sourceInfo.computed");
  const groups = pending.map((group) =>
    group.id === "raw" && (variantCount || hasExpected) ? { ...group, label: baseLabel } : group,
  );
  if (!hasExpected) return groups;
  const baseIndex = groups.findIndex((group) => group.id === "raw");
  const expectedGroup = { content: <ExpectedChecksGroup expected={expected} />, id: "expected" };
  return groups.toSpliced(baseIndex < 0 ? groups.length : baseIndex + 1, 0, expectedGroup);
};

type SourceInfoProgress = Parameters<typeof FileProgress>[0];

const CHECKSUM_VARIANT_ALGORITHMS = [
  ["crc32", "CRC32"],
  ["md5", "MD5"],
  ["sha1", "SHA-1"],
] as const;

const getVariantStrippedBytes = (variant: ChecksumVariant): number => {
  const removeHeader = (variant.transforms as { removeHeader?: { strippedBytes?: unknown } } | undefined)?.removeHeader;
  const stripped = removeHeader?.strippedBytes;
  return typeof stripped === "number" && Number.isFinite(stripped) ? stripped : 0;
};

// remove-header drops the leading header bytes; the other transforms keep the
// byte count, so the variant's size is the source size minus any stripped header.
const getVariantBytes = (variant: ChecksumVariant, sourceBytes: number | undefined): string => {
  if (typeof sourceBytes !== "number" || !Number.isFinite(sourceBytes)) return "";
  const stripped = variant.id === "remove-header" ? getVariantStrippedBytes(variant) : 0;
  return String(Math.max(0, Math.floor(sourceBytes) - stripped));
};

/** The identify record's checks for the one group they describe. */
type DatabaseFill = { checksums: Record<string, string>; size?: number };

/* One check row that falls back to the identification database when the run
   produced no value of its own - a bare-checksum lookup computes one digest,
   and the record knows the rest. A fallback value is a claim, not a
   measurement, so it carries `ck-db` and says so to a screen reader. */
const FilledCheckRow = ({
  computed,
  databaseValue,
  label,
}: {
  computed: string;
  databaseValue?: string;
  label: string;
}) => {
  const localizer = useUiLocalizer();
  const fromDatabase = !computed && !!databaseValue;
  const value = computed || databaseValue || "";
  if (!value) return <ChecksumRow label={label} value="" />;
  return (
    <ChecksumRow
      ariaLabel={
        fromDatabase
          ? localizer.message("ui.sourceInfo.copyDatabase", { label, value })
          : localizer.message("ui.checks.copy", { label, value })
      }
      className={fromDatabase ? "ck-db" : undefined}
      copyValue={value}
      label={label}
      value={value}
    />
  );
};

const databaseByteValue = (database?: DatabaseFill): string => wholeByteValue(database?.size);

/* Variant ids that ARE the base group rather than a transform of it: `raw` is
   the untransformed file, and `manual` is the identify hash path's echo of the
   digest the user pasted. Neither earns its own group - they would repeat the
   base rows verbatim. */
const isBaseVariantId = (id: string): boolean => id === "raw" || id === "manual";

type ChecksumGroupData = {
  id: string;
  label: ReactNode;
  byteValue?: string;
  checksums?: SourceInfoChecksums | null;
  /** Record values filling the rows this group has no computed value for. */
  database?: DatabaseFill;
  progress?: SourceInfoProgress | null;
};

/* Every labeled checksum set uses this same group anatomy. Transform variants
   and disc tracks differ in where their values come from, not how they read in
   the Properties drawer. */
const ChecksumGroup = ({ group }: { group: ChecksumGroupData }) => {
  const { byteValue = "", checksums, database } = group;
  const bytesRow =
    byteValue || databaseByteValue(database) ? (
      <FilledCheckRow computed={byteValue} databaseValue={databaseByteValue(database)} label="BYTES" />
    ) : null;
  const hasCrc32 = !!(checksums?.crc32 || database?.checksums.crc32);
  return (
    <div className="ck-group">
      <div className="ck-group-head">{group.label}</div>
      {group.progress ? <FileProgress {...group.progress} /> : null}
      {CHECKSUM_VARIANT_ALGORITHMS.map(([algorithm, algorithmLabel]) => {
        const value = checksums?.[algorithm] || "";
        const databaseValue = database?.checksums[algorithm] || "";
        if (!(value || databaseValue)) return null;
        return (
          <Fragment key={algorithm}>
            <FilledCheckRow computed={value} databaseValue={databaseValue} label={algorithmLabel} />
            {/* BYTES pairs with CRC32 on one wide-drawer grid row */}
            {algorithm === "crc32" ? bytesRow : null}
          </Fragment>
        );
      })}
      {hasCrc32 ? null : bytesRow}
    </div>
  );
};

/* Checksum variants (headerless, auto-trimmed…) render as labeled sub-groups
   inside the same Properties drawer as the raw checksums. */
const VariantGroups = ({
  bytes,
  database,
  databaseVariantId,
  variants,
}: {
  bytes?: number;
  /** Record checks for the one variant `databaseVariantId` names. */
  database?: DatabaseFill;
  databaseVariantId?: string;
  variants?: ChecksumVariant[];
}) => {
  const rows = (variants || []).filter((variant) => !isBaseVariantId(variant.id));
  if (!rows.length) return null;
  return (
    <>
      {rows.map((variant) => (
        <ChecksumGroup
          group={{
            byteValue: getVariantBytes(variant, bytes),
            checksums: variant.checksums,
            ...(database && variant.id === databaseVariantId ? { database } : {}),
            id: variant.id,
            label: variant.label,
          }}
          key={variant.id}
        />
      ))}
    </>
  );
};

const hasExpectedChecks = (expected: SourceInfoExpectedChecks | undefined): boolean =>
  !!(Object.keys(expected?.checksums || {}).length || typeof expected?.size === "number");

/** The computed set the expectation describes. That is the file's own checks, else the first fitting variant. */
const findExpectedMatch = (
  expected: SourceInfoExpectedChecks,
  base: ComputedCheckSet,
  variants: ChecksumVariant[],
  bytes: number | undefined,
): ComputedCheckSet | undefined =>
  [
    base,
    ...variants.map((variant) => ({
      byteValue: getVariantBytes(variant, bytes),
      checksums: variant.checksums,
      id: variant.id,
      label: variant.label,
    })),
  ].find((set) => matchesExpected(expected, set));

/* BYTES rides directly after CRC32 - the two short rows pair onto one grid
   row in wide drawers, so they stay adjacent in the DOM. */
const BaseCheckRows = ({
  byteValue,
  checksums,
  database,
  hideEmptyRows,
}: {
  byteValue: string;
  checksums?: SourceInfoChecksums | null;
  database?: DatabaseFill;
  hideEmptyRows?: boolean;
}) => {
  const rows = [
    { computed: checksums?.crc32 || "", databaseValue: database?.checksums.crc32, label: "CRC32" },
    { computed: byteValue, databaseValue: databaseByteValue(database), label: "BYTES" },
    { computed: checksums?.md5 || "", databaseValue: database?.checksums.md5, label: "MD5" },
    { computed: checksums?.sha1 || "", databaseValue: database?.checksums.sha1, label: "SHA-1" },
  ];
  return rows
    .filter(({ computed, databaseValue }) => !hideEmptyRows || computed || databaseValue)
    .map((row) => <FilledCheckRow {...row} key={row.label} />);
};

/** Every computed group plus the expected one, for a file that fails an expectation. */
const UnmatchedCheckGroups = ({
  baseGroupLabel,
  baseRows,
  bytes,
  checksums,
  checksumVariants,
  database,
  databaseVariantId,
  expected,
  expectedMismatch,
  grouped,
}: {
  baseGroupLabel: string;
  baseRows: ReactNode;
  bytes?: number;
  checksums?: SourceInfoChecksums | null;
  checksumVariants?: ChecksumVariant[];
  database?: DatabaseFill;
  databaseVariantId?: string;
  expected?: SourceInfoExpectedChecks;
  expectedMismatch: boolean;
  /** Give the base rows their own labeled group, to match the groups after them. */
  grouped: boolean;
}) => (
  <>
    {grouped ? (
      <div className="ck-group">
        <div className="ck-group-head">{baseGroupLabel}</div>
        {baseRows}
      </div>
    ) : (
      baseRows
    )}
    {expected ? (
      <ExpectedChecksGroup bytes={bytes} checksums={checksums} expected={expected} mismatch={expectedMismatch} />
    ) : null}
    <VariantGroups
      bytes={bytes}
      database={database}
      databaseVariantId={databaseVariantId}
      variants={checksumVariants}
    />
  </>
);

/** Splits the record's checks by the group they complete: the file's own, or one variant's. */
const assignDatabaseChecks = (
  database: IdentifyRecordChecks | undefined,
): { baseDatabase?: IdentifyRecordChecks; variantDatabase?: IdentifyRecordChecks } => {
  if (!database) return {};
  return isBaseVariantId(database.variantId) ? { baseDatabase: database } : { variantDatabase: database };
};

/** The verified group for a satisfied expectation, with every other computed set folded away. */
const SatisfiedCheckGroups = ({
  baseGroupLabel,
  baseRows,
  bytes,
  database,
  databaseVariantId,
  expected,
  matched,
  variants,
}: {
  baseGroupLabel: string;
  baseRows: ReactNode;
  bytes?: number;
  database?: DatabaseFill;
  databaseVariantId?: string;
  expected: SourceInfoExpectedChecks;
  matched: ComputedCheckSet;
  variants: ChecksumVariant[];
}) => {
  const baseMatched = matched.id === "base";
  return (
    <>
      <MatchedExpectedGroup expected={expected} matched={matched} />
      <CollapsedVariantGroups
        baseLabel={baseMatched ? undefined : baseGroupLabel}
        baseRows={baseMatched ? undefined : baseRows}
        bytes={bytes}
        database={database}
        databaseVariantId={databaseVariantId}
        variants={variants.filter((variant) => variant.id !== matched.id)}
      />
    </>
  );
};

const SourceInfoList = ({
  bytes,
  checksums,
  checksumVariants,
  database,
  defaultOpen = false,
  expected,
  extractTiming,
  hideEmptyRows,
  integrated,
  label,
  lead,
  onToggle,
  open,
  pending,
  progress,
  summary,
  timing,
  trim,
}: {
  bytes?: number;
  checksums?: SourceInfoChecksums | null;
  checksumVariants?: ChecksumVariant[];
  /** Checks the identification database knows for this exact ROM. They fill the
   * rows the run computed no value for, in the one group the record describes -
   * a record matched through a transform speaks for that variant, not the file. */
  database?: IdentifyRecordChecks;
  defaultOpen?: boolean;
  /** Weave-expected checks for this file, rendered as an "Expected" group with
   * per-row match marks against the computed values. */
  expected?: SourceInfoExpectedChecks;
  extractTiming?: ExtractTiming;
  /** Leave out the checksums that neither the run nor the database supplies. */
  hideEmptyRows?: boolean;
  integrated?: boolean;
  /** Section heading; defaults to "Properties". Disc cards pass the track filename. */
  label?: string;
  lead?: ReactNode;
  onToggle?: (open: boolean) => void;
  open?: boolean;
  /** When set, the file is still staging: render shimmer placeholders for these
   * planned groups/rows (reserving the resolved height) instead of any value. */
  pending?: ChecksumPendingGroup[];
  progress?: SourceInfoProgress | null;
  summary?: ReactNode;
  timing?: ReactNode;
  /** Trim-padding probe; surfaces a "Trim" group only when padding is detected. */
  trim?: TrimFixDetails | null;
}) => {
  const localizer = useUiLocalizer();
  const assertedChecks = hasExpectedChecks(expected) ? expected : undefined;
  if (pending?.length) {
    return (
      <PendingChecks
        contents={checksumNames((_, label) => pending.some((group) => group.rows?.some((row) => row.label === label)))}
        defaultOpen={defaultOpen}
        groups={buildStagingGroups(pending, expected, !!assertedChecks, localizer)}
        integrated={integrated}
        label={label ?? localizer.message("ui.checks.title")}
        onToggle={onToggle}
        open={open}
        summary={summary}
      />
    );
  }
  const byteValue = wholeByteValue(bytes);
  const content = [byteValue, checksums, database, assertedChecks, lead, progress, trim?.detected];
  if (!content.some(Boolean)) return null;
  // When transform variants (headerless, auto-trimmed…) are present - or the
  // weave contributes an "Expected" group - the base checksums become one of
  // several groups, so they get their own labeled head ("Unchanged"/"Computed")
  // to match - an unlabeled block alongside labeled groups reads as if it
  // belonged to the first one.
  const variantRows = (checksumVariants || []).filter((variant) => !isBaseVariantId(variant.id));
  const baseGroupLabel = localizer.message(variantRows.length ? "ui.sourceInfo.unchanged" : "ui.sourceInfo.computed");
  // A record matched through `raw`/`manual` describes the file itself, so its
  // values complete the base rows; any other variant id sends them to that
  // variant's group instead, where the bytes they describe actually live.
  const { baseDatabase, variantDatabase } = assignDatabaseChecks(database);
  // A satisfied expectation collapses the drawer to a single verified group -
  // repeating the same hashes as "Computed" (and listing the other transform
  // variants) would only restate what the match already settled.
  const expectedMatch = assertedChecks
    ? findExpectedMatch(assertedChecks, { byteValue, checksums, id: "base", label: baseGroupLabel }, variantRows, bytes)
    : undefined;
  const expectedMismatch =
    !!assertedChecks && !expectedMatch && hasExpectedMismatch(assertedChecks, checksums, byteValue);
  const baseRows = (
    <BaseCheckRows byteValue={byteValue} checksums={checksums} database={baseDatabase} hideEmptyRows={hideEmptyRows} />
  );
  const listedChecksums: Array<Record<string, string | undefined> | null | undefined> = [
    checksums,
    database?.checksums,
    assertedChecks?.checksums,
    ...variantRows.map((variant) => variant.checksums),
  ];
  return (
    <ChecksumList
      action={expectedMismatch ? <ExpectedMismatchInfo /> : undefined}
      contents={checksumNames((algorithm) => listedChecksums.some((listed) => listed?.[algorithm]))}
      defaultOpen={defaultOpen}
      integrated={integrated}
      label={label ?? localizer.message("ui.checks.title")}
      lead={progress ? <FileProgress {...progress} /> : lead}
      onToggle={onToggle}
      open={open}
      summary={summary}
      timing={timing}
    >
      {assertedChecks && expectedMatch ? (
        <SatisfiedCheckGroups
          baseGroupLabel={baseGroupLabel}
          baseRows={baseRows}
          bytes={bytes}
          database={variantDatabase}
          databaseVariantId={database?.variantId}
          expected={assertedChecks}
          matched={expectedMatch}
          variants={variantRows}
        />
      ) : (
        <UnmatchedCheckGroups
          baseGroupLabel={baseGroupLabel}
          baseRows={baseRows}
          bytes={bytes}
          checksums={checksums}
          checksumVariants={checksumVariants}
          database={variantDatabase}
          databaseVariantId={database?.variantId}
          expected={assertedChecks}
          expectedMismatch={expectedMismatch}
          grouped={!!(variantRows.length || assertedChecks)}
        />
      )}
      <TrimFixGroup trim={trim} />
      <ExtractTimingGroup timing={extractTiming} />
    </ChecksumList>
  );
};

/** One track's data inside a disc's unified Properties section. */
type DiscTrackPanelInfo = {
  id: string;
  label: string;
  bytes?: number;
  checksums?: SourceInfoChecksums | null;
  progress?: SourceInfoProgress | null;
};

/** A multi-track disc's per-bin checksums under the same Properties drawer used by
 * single-file checksum variants. Each track is one labeled checksum group. */
const DiscTracksPanel = ({
  integrated,
  tracks,
  lead,
  open,
  onToggle,
  timing,
  summary,
}: {
  integrated?: boolean;
  tracks: DiscTrackPanelInfo[];
  lead?: ReactNode;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  timing?: ReactNode;
  summary?: ReactNode;
}) => {
  const localizer = useUiLocalizer();
  if (!tracks.length) return null;
  return (
    <ChecksumList
      contents={checksumNames((algorithm) =>
        tracks.some((track) => track.checksums?.[algorithm as keyof SourceInfoChecksums]),
      )}
      defaultOpen={false}
      integrated={integrated}
      label={localizer.message("ui.checks.title")}
      onToggle={onToggle}
      open={open}
      summary={summary}
      timing={timing}
      lead={lead}
    >
      {tracks.map((track) => {
        const hasBytes = typeof track.bytes === "number" && Number.isFinite(track.bytes);
        return (
          <ChecksumGroup
            group={{
              byteValue: hasBytes ? String(Math.floor(track.bytes as number)) : "",
              checksums: track.checksums,
              id: track.id,
              label: track.label,
              progress: track.progress,
            }}
            key={track.id}
          />
        );
      })}
    </ChecksumList>
  );
};

export {
  type ChecksumPendingGroup,
  type DiscTrackPanelInfo,
  DiscTracksPanel,
  type SourceInfoChecksums,
  type SourceInfoExpectedChecks,
  SourceInfoList,
  type SourceInfoProgress,
  type TrimFixDetails,
};
