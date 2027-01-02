import { RotateCcw, Stamp } from "lucide-react";
import { memo, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { setWorkbenchActivity, type WorkbenchActivityUpdate } from "../../lib/activity-store.ts";
import { createLogger } from "../../lib/logging.ts";
import {
  IDENTIFY_STATUS_LABEL,
  IDENTIFY_STATUS_MARK,
  identifyMatchCountLabel,
} from "../../presentation/identify-status.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { Notice, RunButton } from "../../public/react/components/ds/feedback.tsx";
import { GhostSteps } from "../../public/react/components/ds/ghost-steps.tsx";
import { StartOverButton } from "../../public/react/components/ds/start-over.tsx";
import { UnifiedDropZone } from "../../public/react/components/ds/unified-drop-zone.tsx";
import { guideLink, IDENTIFY_EXTRA_GUIDES, WORKFLOW_GUIDES } from "../../public/react/workflow-guides.ts";
import { RomInputPanels } from "../../public/react/components/ds/rom-input-panels.tsx";
import { RemoteGameFiles } from "../../public/react/remote-game-files.tsx";
import {
  compareRomExpectation,
  discSetProps,
  expectedChecksFor,
  romLookupSource,
  RomExpectationCard,
  RomSearchButton,
  type RomExpectation,
} from "../../public/react/components/ds/rom-expectation-card.tsx";
import { IdentifyHackLinks } from "./identify-hack-links.tsx";
import {
  WorkflowRomInputStep,
  type WorkflowRomInputStepItem,
} from "../../public/react/components/ds/workflow-rom-input-step.tsx";
import { ResultButton, ResultCard } from "../../public/react/components/ds/result-actions.tsx";
import { UseInApplyButton } from "../../public/react/send-files-button.tsx";
import { IDENTIFY_SUPPORTED_FILES } from "../../public/react/page-supported-files.ts";
import type { PageFileDrop } from "../../public/react/public-types.ts";
import { resolveAssetUrl } from "../../public/react/asset-url.ts";
import { useRomWeaverAssetBaseUrl, useUiLocalizer } from "../../public/react/settings-context.tsx";
import {
  checksForMatch,
  useRomLookup,
  type RomLookupResult,
  type RomLookupResultRequest,
  ROM_LOOKUP_MESSAGES,
} from "../../public/react/use-rom-lookup.ts";
import { matchedDiscs } from "../../lib/identify/disc-set.ts";
import { identifyRecordChecks } from "../../lib/identify/identify-record-checks.ts";
import type { ParsedIdentifyCandidate, ParsedIdentifyResult } from "../../types/identify.ts";
import type { CheatRomIdentity } from "../../lib/cheats/index.ts";
import { describeAgentSource, useAgentWorkflow } from "../agent/workflow-registry.ts";
import { IdentifyCheatInspection } from "./identify-cheat-inspection.tsx";
import { IdentifyLplJob } from "./identify-lpl-job.tsx";
import { IdentifyRomHeaderJob } from "./identify-rom-header-job.tsx";

type IdentifyEntry = {
  busy: boolean;
  error: string;
  file: File;
  id: number;
  percent: number | null;
  result: ParsedIdentifyResult | null;
  stage: string;
};

const IDENTIFY_ACTIVITY_KEY = "identify";

const logger = createLogger("identify-form");

const canStartOverIdentify = (busy: boolean, expectation: unknown, entries: readonly { result?: unknown }[]) =>
  !busy && (!!expectation || entries.some((entry) => !!entry.result));

type IdentifyFormProps = {
  containerId?: string;
  inputId?: string;
  lookupRequest?: RomLookupResultRequest;
  onLookupResultChange?: (result: RomLookupResult | undefined) => void;
  /** The nav's own tab-switch handler, threaded down for the result's related-links strip. */
  onSelectTab?: (id: string) => void;
  pageDrop?: PageFileDrop | null;
};

const CandidateStatusChip = ({ status }: { status: ParsedIdentifyCandidate["status"] }) => {
  const mark = IDENTIFY_STATUS_MARK[status];
  return (
    <span className="rb mono identify-state">
      <span aria-hidden="true" className="identify-state-glyph">
        {mark.glyph}
      </span>
      <span>{mark.label}</span>
    </span>
  );
};

const candidateCheatIdentity = (candidate: ParsedIdentifyCandidate): CheatRomIdentity => {
  const match = candidate.matches[0];
  return {
    key: `identify:${candidate.path}:${candidate.checksums.sha1 || candidate.checksums.md5 || candidate.checksums.crc32 || "unknown"}`,
    checksums: candidate.checksums,
    fileName: candidate.path,
    ...(candidate.detectedPlatform || match?.platform
      ? { platform: candidate.detectedPlatform || match?.platform }
      : {}),
    ...(match?.name ? { title: match.name } : {}),
  };
};

/**
 * One candidate's verdict rendered inside the staged ROM card, apply-style:
 * the Identify and Properties drawers attach to the card instead of separate
 * result cards, both open on arrival.
 */
const CandidateResult = ({
  candidate,
  expected,
  isLone,
  showMemberPath,
}: {
  candidate: ParsedIdentifyCandidate;
  /** A pasted-checksum expectation, so the staged card carries its match marks. */
  expected?: { checksums?: Record<string, string>; size?: number };
  /** The only ROM on the page, whose cheats open from the main buttons instead. */
  isLone: boolean;
  showMemberPath: boolean;
}) => {
  // A matched record completes the drawer: a pasted checksum computes one
  // digest and the record knows the other two plus the exact size.
  const database = identifyRecordChecks(candidate);
  return (
    <>
      {showMemberPath ? <p className="pdesc mono identify-member">ROM: {candidate.path}</p> : null}
      {candidate.status === "ambiguous" ? (
        <p className="pdesc identify-candidate-lead">
          {identifyMatchCountLabel(candidate.matches.length)} share this ROM&rsquo;s checksums. Every candidate is
          listed in the Identify drawer below.
        </p>
      ) : null}
      {candidate.status === "unavailable" ? (
        <p className="pdesc identify-candidate-lead">
          The identification data for this ROM is not available on this device, so it was not classified.
        </p>
      ) : null}
      <RomInputPanels
        identification={candidate}
        identifyDefaultOpen
        info={{
          bytes: candidate.sizeBytes,
          checksums: candidate.checksums,
          checksumVariants: candidate.checksumVariants,
          database,
          defaultOpen: true,
          expected,
        }}
      />
      <IdentifyHackLinks matches={candidate.matches} />
      {isLone || candidate.sizeBytes === 0 ? null : (
        <IdentifyCheatInspection identity={candidateCheatIdentity(candidate)} label={candidate.path} />
      )}
    </>
  );
};

// Progress on one file re-renders the form. The other files' results stay as they are.
const MemoCandidateResult = memo(CandidateResult);

const needsRetry = (entry: IdentifyEntry) =>
  !entry.result ||
  entry.result.status === "unavailable" ||
  entry.result.candidates.some((candidate) => candidate.status === "unavailable");

const getIdentifyActivity = ({
  busyEntry,
  entries,
  error,
  unavailable,
}: {
  busyEntry: IdentifyEntry | undefined;
  entries: IdentifyEntry[];
  error: string;
  unavailable: boolean;
}): WorkbenchActivityUpdate => {
  if (busyEntry) return { stage: busyEntry.stage || "Identify ROM", state: "running" };
  if (error) return { state: "failed" };
  const settled = entries.filter((entry) => entry.result);
  const first = settled[0]?.result;
  if (!first) return { state: entries.length ? "ready" : "idle" };
  return {
    stage: settled.length === 1 ? IDENTIFY_STATUS_LABEL[first.status] : `${settled.length} ROMs identified`,
    state: unavailable ? "failed" : "done",
  };
};

const describeExpectation = (
  lookup: RomLookupResult | undefined,
): { expectation?: RomExpectation; expectationCheatIdentity?: CheatRomIdentity } => {
  if (!lookup) return {};
  const match = lookup.identification.matches[0];
  // A search for the whole game is satisfied by any of its discs.
  const discs = lookup.discs ?? [];
  const alternates = matchedDiscs(discs, lookup.matchedReleases).size
    ? []
    : discs.map((entry) => checksForMatch(entry.match));
  return {
    expectation: {
      checks: lookup.checks,
      source: romLookupSource(lookup.foundBy),
      ...(alternates.length ? { alternates } : {}),
    },
    expectationCheatIdentity: {
      key: `identify:checksum:${Object.entries(lookup.checks.checksums || {})
        .map(([algorithm, value]) => `${algorithm}:${value}`)
        .join(",")}`,
      checksums: lookup.checks.checksums,
      ...(match?.platform ? { platform: match.platform } : {}),
      ...(match?.name ? { title: match.name } : {}),
    },
  };
};

type ExpectationVerdict = ReturnType<typeof compareRomExpectation>;

/* One pasted checksum describes one ROM, so an archive that yields several
   candidates is never compared: nobody knows which member it was meant for. */
const checkExpectation = ({
  expectation,
  only,
  unavailable,
}: {
  expectation: RomExpectation | undefined;
  only: IdentifyEntry | undefined;
  unavailable: boolean;
}): { comparableChecks?: RomExpectation["checks"]; verdict?: ExpectationVerdict } => {
  const candidates = only?.result?.candidates;
  if (!(only && candidates?.length === 1 && expectation?.checks) || unavailable) return {};
  const actual = { checksums: candidates[0]?.checksums, size: only.file.size };
  return {
    comparableChecks: expectedChecksFor(expectation, actual),
    verdict: compareRomExpectation(expectation, actual),
  };
};

const isRomStepWoven = (entries: IdentifyEntry[], verdict: ExpectationVerdict) =>
  verdict
    ? verdict === "ok"
    : entries.length > 0 &&
      entries.every(
        (entry) => entry.result && entry.result.status !== "unavailable" && entry.result.status !== "unknown",
      );

/* An unknown ROM is a result, not a fault: one neutral notice per file. A single file shows it above the
   card; with several files each card carries its own. */
const NoMatchNotice = ({ verdict }: { verdict: ParsedIdentifyResult }) => {
  const localizer = useUiLocalizer();
  const assetBaseUrl = useRomWeaverAssetBaseUrl();
  const conditioned = verdict.condition
    ? verdict
    : (verdict.candidates.find((candidate) => candidate.condition) ?? verdict);
  const condition = conditioned.condition;
  const guide = guideLink(WORKFLOW_GUIDES.identify.path, localizer.message("ui.identify.noMatchLink"), localizer);
  // A structured condition says why the lookup could not answer, so "no match" would be false.
  return condition ? (
    <Notice level="info">
      <b>{localizer.message(`ui.identifyDrawer.condition.${condition}`)}.</b>{" "}
      {conditioned.hint || localizer.message("ui.identifyDrawer.unsupported")}
    </Notice>
  ) : (
    <Notice level="info">
      <b>{localizer.message("ui.identify.noMatchTitle")}</b> {localizer.message("ui.identify.noMatchBody")}{" "}
      <a
        href={resolveAssetUrl(assetBaseUrl, WORKFLOW_GUIDES.identify.path)}
        hrefLang={guide.hrefLang}
        rel="noreferrer"
        target="_blank"
      >
        {guide.text}
      </a>
    </Notice>
  );
};

/* A database that never loaded is not a ROM verdict: say so, keep the
   technical cause in the log, and offer the retry. */
const UnavailableNotice = ({ busy, onRetry }: { busy: boolean; onRetry: () => void }) => (
  <div className="cards">
    <Notice level="warn">
      Identification data could not be loaded. Your ROM was not classified. Check your connection and try again.
    </Notice>
    {/* Retry replays the staged files, so the button MUST NOT look actionable while they run. */}
    <RunButton disabled={busy} icon={<RotateCcw aria-hidden="true" />} onClick={onRetry}>
      Retry identification
    </RunButton>
  </div>
);

const EntryErrors = ({
  entries,
  onDismiss,
  onRetry,
}: {
  entries: IdentifyEntry[];
  onDismiss: (id: number) => void;
  onRetry: (entry: IdentifyEntry) => void;
}) => (
  <>
    {entries.map((entry) =>
      entry.error ? (
        <Notice
          copyDetails
          key={entry.id}
          level="error"
          onDismiss={() => onDismiss(entry.id)}
          onRetry={() => onRetry(entry)}
        >
          {entries.length > 1 ? `${entry.file.name}: ${entry.error}` : entry.error}
        </Notice>
      ) : null,
    )}
  </>
);

const EmptyInputNotices = ({ entries }: { entries: IdentifyEntry[] }) => (
  <>
    {entries.map((entry) =>
      entry.result && entry.result.status !== "unavailable" && !entry.result.candidates.length ? (
        <Notice key={entry.id} level="warn">
          {entries.length > 1 ? `${entry.file.name}: ` : ""}No ROM was found in this input, so nothing could be
          identified.
        </Notice>
      ) : null,
    )}
  </>
);

type ComparableChecks = RomExpectation["checks"] | undefined;

/** What one identified file holds: a verdict per ROM candidate, attached to the file's card. */
const EntryCandidates = ({
  comparableChecks,
  lone,
  result,
}: {
  comparableChecks: ComparableChecks;
  lone: boolean;
  result: ParsedIdentifyResult;
}) => (
  <>
    {!lone && result.status === "unknown" ? <NoMatchNotice verdict={result} /> : null}
    {result.candidates.map((candidate) => (
      <MemoCandidateResult
        candidate={candidate}
        {...(comparableChecks ? { expected: comparableChecks } : {})}
        isLone={lone && result.candidates.length === 1}
        key={candidate.path}
        showMemberPath={!!result.archiveName}
      />
    ))}
  </>
);

type RomStepItemContext = {
  comparableChecks: ComparableChecks;
  onCancelEntry: (id: number) => void;
  onRemoveEntry: (id: number) => void;
  only: IdentifyEntry | undefined;
  verdict: ExpectationVerdict;
};

const toRomStepItem = (entry: IdentifyEntry, index: number, context: RomStepItemContext): WorkflowRomInputStepItem => {
  const { result } = entry;
  const id = index ? `identify-rom-${index + 1}` : "identify-rom";
  if (entry.busy)
    return {
      id,
      progress: {
        cancelLabel: "Cancel identification",
        indeterminate: entry.percent == null,
        label: entry.stage || `Identifying ${entry.file.name}…`,
        onCancel: () => context.onCancelEntry(entry.id),
        percent: entry.percent ?? undefined,
        value: entry.percent == null ? undefined : `${Math.round(entry.percent)}%`,
      },
    };
  const ready = !!result && result.status !== "unavailable";
  const tone = ready ? IDENTIFY_STATUS_MARK[result.status].tone : undefined;
  return {
    card: {
      children: ready ? (
        <EntryCandidates comparableChecks={context.comparableChecks} lone={!!context.only} result={result} />
      ) : undefined,
      displayName: entry.file.name,
      extract: { fileName: entry.file.name, fileSize: entry.file.size },
      meta: (
        <>
          <span className="fsize mono">{formatByteSize(entry.file.size)}</span>
          {ready && result.status !== "unknown" && result.candidates.length ? (
            <CandidateStatusChip status={result.status} />
          ) : null}
        </>
      ),
      onRemove: () => context.onRemoveEntry(entry.id),
      removeLabel: "Remove ROM",
      state: context.verdict ?? tone,
    },
    id,
  };
};

const IdentifyRomStep = ({
  busy,
  comparableChecks,
  entries,
  fault,
  onCancelEntry,
  onDismissError,
  onRemoveEntry,
  onRetry,
  onRunEntry,
  only,
  result,
  unavailable,
  verdict,
}: RomStepItemContext & {
  busy: boolean;
  entries: IdentifyEntry[];
  fault: boolean;
  onDismissError: (id: number) => void;
  onRetry: () => void;
  onRunEntry: (entry: IdentifyEntry) => void;
  result: ReactNode;
  unavailable: boolean;
}) => {
  const localizer = useUiLocalizer();
  const lone = only?.result;
  return (
    <WorkflowRomInputStep
      beforeItems={lone && !unavailable && lone.status === "unknown" ? <NoMatchNotice verdict={lone} /> : null}
      afterItems={
        <>
          <EntryErrors entries={entries} onDismiss={onDismissError} onRetry={onRunEntry} />
          {unavailable ? <UnavailableNotice busy={busy} onRetry={onRetry} /> : null}
          {!(unavailable || busy) && entries.some((entry) => !entry.error && needsRetry(entry)) ? (
            <RunButton icon={<RotateCcw aria-hidden="true" />} onClick={onRetry}>
              Retry identification
            </RunButton>
          ) : null}
          <EmptyInputNotices entries={entries} />
          {result}
        </>
      }
      fault={fault}
      items={entries.map((entry, index) =>
        toRomStepItem(entry, index, { comparableChecks, onCancelEntry, onRemoveEntry, only, verdict }),
      )}
      num="2"
      title={localizer.message("ui.step.rom")}
      woven={isRomStepWoven(entries, verdict)}
    />
  );
};

/* A checksum match is an answer on its own, so the ROM step opens to
   hold it; the ROM that verifies it is added in step 1 like any other
   input. The search stays under the card as the refine row until then. */
const ExpectedRomStep = ({
  containerId,
  expectation,
  lookup,
  result,
}: {
  containerId: string;
  expectation: RomExpectation;
  lookup: ReturnType<typeof useRomLookup>;
  result: ReactNode;
}) => {
  const localizer = useUiLocalizer();
  return (
    <WorkflowRomInputStep
      afterItems={result}
      emptyState={
        <>
          <RomExpectationCard
            {...discSetProps(lookup.result)}
            expectation={expectation}
            id={`${containerId}-expected-rom`}
            identification={lookup.result?.identification}
            onRemove={lookup.clear}
            removeLabel="Clear the expected ROM"
          >
            <IdentifyHackLinks matches={lookup.result?.identification.matches ?? []} />
          </RomExpectationCard>
          {lookup.result ? <RemoteGameFiles lookup={lookup.result} /> : null}
          <RomSearchButton
            idPrefix={containerId}
            localizer={localizer}
            lookup={lookup}
            scope="identify"
            variant="compact"
          />
        </>
      }
      items={[]}
      num="2"
      title={localizer.message("ui.step.rom")}
      woven
    />
  );
};

const isIdentifyAnswered = (expectation: unknown, result: unknown, unavailable: boolean) =>
  !!expectation || (!!result && !unavailable);

/** Takes the answer to Apply. A checksum match has no file, and the app shell carries that match itself. */
const IdentifyNext = ({
  files,
  onSelectTab,
  show,
}: {
  files: File[];
  onSelectTab?: (id: string) => void;
  show: boolean;
}) => {
  const localizer = useUiLocalizer();
  if (!show) return null;
  if (files.length) {
    return <UseInApplyButton files={files} note={{ full: localizer.message("ui.related.hintCarriesSelection") }} />;
  }
  if (!onSelectTab) return null;
  return (
    <ResultButton
      className="go"
      icon={<Stamp aria-hidden="true" />}
      label={{
        full: localizer.message("ui.related.useRomInApply"),
        short: localizer.message("ui.result.useInApply"),
      }}
      note={{ full: localizer.message("ui.related.hintCarriesSelection") }}
      onClick={() => onSelectTab("patcher")}
    />
  );
};

/** The one ROM the page answers for: the lone file's only candidate, or the checksum match. */
const getLoneCheatIdentity = (
  only: IdentifyEntry | undefined,
  hasFiles: boolean,
  expectationIdentity: CheatRomIdentity | undefined,
) => {
  if (!hasFiles) return expectationIdentity;
  const candidates = only?.result?.candidates;
  const candidate = candidates?.length === 1 ? candidates[0] : undefined;
  return candidate && candidate.sizeBytes !== 0 ? candidateCheatIdentity(candidate) : undefined;
};

const LoneCheatInspection = ({ identity }: { identity: CheatRomIdentity | undefined }) =>
  identity ? <IdentifyCheatInspection identity={identity} key={identity.key} /> : null;

const getAddLabel = (hasFiles: boolean, hasExpectation: boolean) => {
  if (hasFiles) return "Replace the ROMs";
  return hasExpectation ? "Add the ROM to verify it" : "Add a ROM to identify it";
};

const IdentifyForm = ({
  containerId = "identify-container",
  inputId = "identify-input-picker",
  lookupRequest,
  onLookupResultChange,
  onSelectTab,
  pageDrop,
}: IdentifyFormProps) => {
  const localizer = useUiLocalizer();
  const romLookup = useRomLookup(ROM_LOOKUP_MESSAGES(localizer), { includeHackLinks: true });
  const applyLookupRef = useRef(romLookup.selectResult);
  applyLookupRef.current = romLookup.selectResult;
  useEffect(() => {
    if (lookupRequest?.result) applyLookupRef.current(lookupRequest.result);
  }, [lookupRequest]);
  // Only changes are reported: the empty result at mount would clear the game picked on Apply.
  const reportedResultRef = useRef(romLookup.result);
  useEffect(() => {
    if (reportedResultRef.current === romLookup.result) return;
    reportedResultRef.current = romLookup.result;
    onLookupResultChange?.(romLookup.result);
  }, [onLookupResultChange, romLookup.result]);
  const [entries, setEntries] = useState<IdentifyEntry[]>([]);
  const handledDropRef = useRef(0);
  /* Every state write is gated on the entry's abort controller. A run that was
     replaced, removed, or unmounted MUST NOT repopulate the form when it
     finally resolves. Files run side by side: the runner's scheduler decides
     how many are admitted at once and queues the rest, as for every workflow. */
  const runsRef = useRef(new Map<number, AbortController>());
  const nextEntryIdRef = useRef(0);

  const updateEntry = useCallback((id: number, patch: Partial<IdentifyEntry>) => {
    setEntries((previous) => previous.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)));
  }, []);

  const cancelEntry = useCallback(
    (id: number) => {
      runsRef.current.get(id)?.abort();
      runsRef.current.delete(id);
      updateEntry(id, { busy: false, percent: null, stage: "" });
    },
    [updateEntry],
  );

  const cancelRun = useCallback(() => {
    for (const id of runsRef.current.keys()) cancelEntry(id);
  }, [cancelEntry]);

  const runEntry = useCallback(
    async (id: number, next: File) => {
      runsRef.current.get(id)?.abort();
      const abort = new AbortController();
      runsRef.current.set(id, abort);
      const live = () => runsRef.current.get(id) === abort;
      updateEntry(id, { busy: true, error: "", percent: null, result: null, stage: "" });
      try {
        const { identifyRom } = await import("../../platform/browser/browser-api.ts");
        const identified = await identifyRom(next, next.name, {
          includeHackLinks: true,
          onProgress: (progress) => {
            if (live())
              updateEntry(id, { percent: progress.percent ?? null, stage: progress.message || progress.label || "" });
          },
          signal: abort.signal,
        });
        if (live()) updateEntry(id, { result: identified });
      } catch (cause) {
        if (live() && !abort.signal.aborted)
          updateEntry(id, { error: cause instanceof Error ? cause.message : String(cause) });
      } finally {
        if (live()) {
          runsRef.current.delete(id);
          updateEntry(id, { busy: false, percent: null, stage: "" });
        }
      }
    },
    [updateEntry],
  );

  /* Adding ROMs identifies them right away - no separate run click - and every
     file gets its own result, like `sha256sum a b c`. A new drop replaces the
     staged set. A checksum expectation found before the drop is kept: a single
     staged ROM is then checked against it. */
  const selectFiles = useCallback(
    (next: File[]) => {
      if (!next.length) return;
      cancelRun();
      const staged = next.map((file) => {
        nextEntryIdRef.current += 1;
        return { busy: true, error: "", file, id: nextEntryIdRef.current, percent: null, result: null, stage: "" };
      });
      setEntries(staged);
      for (const entry of staged) void runEntry(entry.id, entry.file);
    },
    [cancelRun, runEntry],
  );

  useEffect(() => {
    if (!(pageDrop && pageDrop.id !== handledDropRef.current)) return;
    handledDropRef.current = pageDrop.id;
    selectFiles(pageDrop.files);
    pageDrop.onConsumed?.();
  }, [pageDrop, selectFiles]);

  const busy = entries.some((entry) => entry.busy);
  const busyEntry = entries.find((entry) => entry.busy);
  const error = entries.find((entry) => entry.error)?.error ?? "";
  const only = entries.length === 1 ? entries[0] : undefined;
  const hasFiles = entries.length > 0;
  const result = only?.result ?? null;
  const unavailable = entries.some((entry) => entry.result?.status === "unavailable");
  useEffect(() => {
    setWorkbenchActivity(IDENTIFY_ACTIVITY_KEY, {
      ...getIdentifyActivity({ busyEntry, entries, error, unavailable }),
      tool: "identify",
    });
  }, [busyEntry, entries, error, unavailable]);

  useEffect(
    () => () => {
      cancelRun();
      setWorkbenchActivity(IDENTIFY_ACTIVITY_KEY, { state: "idle" });
    },
    [cancelRun],
  );

  /* The unavailable notice only renders for a staged file; the checksum search
     reports its own failures inline. Retry replays every file that did not get
     a verdict, including an archive where only some ROMs could not be classified. */
  const retry = () => {
    if (busy) return;
    for (const entry of entries) if (needsRetry(entry)) void runEntry(entry.id, entry.file);
  };

  const removeEntry = (id: number) => {
    cancelEntry(id);
    setEntries((previous) => previous.filter((entry) => entry.id !== id));
  };

  /* A pasted checksum that the local data recognized is an expectation: it says
     which ROM this run is about before any file exists, and the staged ROM is
     then compared against it. */
  const { expectation, expectationCheatIdentity } = describeExpectation(romLookup.result);
  const expectationChecks = expectation?.checks;
  const hadExpectationRef = useRef(false);
  useEffect(() => {
    if (expectationChecks) {
      hadExpectationRef.current = true;
      logger.debug("expected ROM set from a checksum lookup", { checks: expectationChecks });
      return;
    }
    if (!hadExpectationRef.current) return;
    hadExpectationRef.current = false;
    logger.debug("expected ROM cleared");
  }, [expectationChecks]);
  /* The hero stands until something answers step 2 - a file, or a checksum the
     data recognized. Typing, a search in flight, or a failed one all leave it
     in place: nothing flips for a non-answer. */
  const heroShown = !(hasFiles || expectation);

  const { comparableChecks, verdict: expectationVerdict } = checkExpectation({ expectation, only, unavailable });
  const romStepFault = !!error || expectationVerdict === "bad";

  const agentResults = entries.map(({ result: r }) =>
    r
      ? {
          status: r.status,
          archiveName: r.archiveName,
          condition: r.condition,
          hint: r.hint,
          unavailableReason: r.unavailableReason,
          candidates: r.candidates.map((candidate) => ({
            path: candidate.path,
            size: candidate.sizeBytes,
            status: candidate.status,
            condition: candidate.condition,
            hint: candidate.hint,
            checksums: candidate.checksums,
            matches: candidate.matches,
          })),
        }
      : null,
  );

  useAgentWorkflow("identify", {
    getState: () => ({
      // `source`, `progress`, and `result` describe the staged file when there is exactly one; with several,
      // read `files`, which carries one entry per file.
      source: only ? describeAgentSource(only.file) : null,
      busy,
      progress: busyEntry
        ? { label: busyEntry.stage || `Identifying ${busyEntry.file.name}…`, percent: busyEntry.percent }
        : null,
      error: error || null,
      result: only ? agentResults[0] : null,
      files: entries.map((entry, index) => ({
        name: entry.file.name,
        error: entry.error || null,
        result: agentResults[index],
      })),
      lookup: romLookup.result ? { checks: romLookup.result.checks, foundBy: romLookup.result.foundBy } : null,
    }),
    actions: {
      retry: {
        description: "Identify the staged files that failed or could not be classified again.",
        enabled: hasFiles && !busy,
        execute: retry,
      },
      cancel: {
        description: "Cancel identification.",
        enabled: busy,
        execute: cancelRun,
      },
    },
  });

  const canUseInApply = !busy && isIdentifyAnswered(expectation, result, unavailable);
  const resultCard = (
    <ResultCard
      jobs={
        hasFiles ? (
          <>
            <IdentifyRomHeaderJob files={entries} />
            <IdentifyLplJob files={entries} />
          </>
        ) : null
      }
      next={
        <>
          <IdentifyNext files={entries.map((entry) => entry.file)} onSelectTab={onSelectTab} show={canUseInApply} />
          <LoneCheatInspection identity={getLoneCheatIdentity(only, hasFiles, expectationCheatIdentity)} />
        </>
      }
      startOver={<StartOverButton disabled={busy} show={canStartOverIdentify(busy, expectation, entries)} />}
    />
  );

  return (
    <section className="panel identify-panel" id={containerId}>
      <UnifiedDropZone
        addLabel={getAddLabel(hasFiles, !!expectation)}
        big={heroShown}
        disabled={busy}
        {...(!hasFiles && expectation ? { hint: "Optional - the match above stands on its own" } : {})}
        extraGuides={IDENTIFY_EXTRA_GUIDES}
        guide={WORKFLOW_GUIDES.identify}
        heroLabel={localizer.message("ui.identify.drop")}
        heroLabelCoarse={localizer.message("ui.identify.tap")}
        inputId={inputId}
        lead={{
          line1: "ui.hero.identifyThesis",
          description: "ui.hero.identifyDescription",
        }}
        onFiles={selectFiles}
        supported={IDENTIFY_SUPPORTED_FILES}
        afterDropZone={
          heroShown ? (
            <RomSearchButton
              idPrefix={containerId}
              localizer={localizer}
              lookup={romLookup}
              sampleChecksum="46df91ad"
              scope="identify"
            />
          ) : null
        }
      />
      {hasFiles ? (
        <IdentifyRomStep
          busy={busy}
          comparableChecks={comparableChecks}
          entries={entries}
          fault={romStepFault}
          onCancelEntry={cancelEntry}
          onDismissError={(id) => updateEntry(id, { error: "" })}
          onRemoveEntry={removeEntry}
          onRetry={retry}
          onRunEntry={(entry) => void runEntry(entry.id, entry.file)}
          only={only}
          result={resultCard}
          unavailable={unavailable}
          verdict={expectationVerdict}
        />
      ) : expectation ? (
        <ExpectedRomStep containerId={containerId} expectation={expectation} lookup={romLookup} result={resultCard} />
      ) : (
        <GhostSteps steps={[{ num: "2", title: localizer.message("ui.step.rom") }]} />
      )}
    </section>
  );
};

export { IdentifyForm };
export type { IdentifyFormProps };
