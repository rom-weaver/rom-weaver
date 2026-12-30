import { Globe, MonitorCheck, MonitorDown, MonitorOff, MonitorUp } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Localizer } from "../../presentation/localization/index.ts";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import { type OfflineInstallTail, offlineInstallPercent } from "../pwa/offline-install-percent.ts";
import type { ServiceWorkerStatus } from "../pwa/service-worker-cache-state.ts";
import { join } from "./shell-common.tsx";
import { buildTagVersionText, channelSuffix } from "../build-tag-text.mjs";

/**
 * The prerendered shells ship a placeholder runtime status that the parser-time
 * resolver in `index.html` rewrites before React loads - that is what stops the
 * value visibly changing at hydration. The resolver decides synchronously, from
 * the isolation flag and `navigator.serviceWorker.controller`; the store's
 * status arrives from an async registration and reads "off" until it lands.
 *
 * So the first render has to answer the way the resolver already did, or React
 * hydrates "sw off" against the DOM's "sw", throws, and discards the server
 * HTML for the whole page. The resolver leaves its answer on the root element:
 * the facts behind it can change before React loads. Without that answer,
 * resolve it here, in step with the resolver in `index.html`.
 */
const readResolvedServiceWorkerStatus = (): ServiceWorkerStatus | null => {
  if (typeof document === "undefined" || typeof navigator === "undefined") return null;
  const drawn = document.documentElement.dataset.runtimeState;
  if (drawn === "active" || drawn === "ready") return drawn;
  if (drawn === "disabled") return "off";
  if (drawn === "installing") return null;
  const enabled = document.documentElement.dataset.serviceWorkerEnabled === "true";
  const serviceWorker = navigator.serviceWorker;
  if (!(enabled && serviceWorker)) return "off";
  // A controller alone is not "ready" any more: the offline copy also needs the
  // background warm-up (EmulatorJS + identify packs). The warm-up client
  // persists completion under this key; the resolver in `index.html` reads the
  // same key and MUST stay in step.
  let warmupReady = false;
  try {
    warmupReady = localStorage.getItem("rom-weaver-offline-ready") === "true";
  } catch {
    warmupReady = false;
  }
  if (serviceWorker.controller && warmupReady) return typeof MessageChannel === "function" ? "active" : "ready";
  return null;
};

const useHydratedServiceWorkerStatus = (status: ServiceWorkerStatus | null | undefined) => {
  const [resolved] = useState(readResolvedServiceWorkerStatus);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  return hydrated ? status : resolved;
};

/**
 * The runtime status control and its dialog share these states in display order.
 * A controlling worker or a ready cache does not prove that this document was served from cache.
 */
type RuntimeState = "active" | "ready" | "update" | "installing" | "disabled" | "online";

const RUNTIME_STATES: readonly RuntimeState[] = ["active", "ready", "update", "installing", "online", "disabled"];

const RUNTIME_MESSAGES: Record<RuntimeState, { label: MessageId; description: MessageId }> = {
  active: { description: "ui.runtime.activeDesc", label: "ui.runtime.active" },
  disabled: { description: "ui.runtime.disabledDesc", label: "ui.runtime.disabled" },
  installing: { description: "ui.runtime.installingDesc", label: "ui.runtime.installing" },
  online: { description: "ui.runtime.offlineDisabledDetail", label: "ui.runtime.offlineDisabled" },
  ready: { description: "ui.runtime.readyDesc", label: "ui.runtime.ready" },
  update: { description: "ui.runtime.updateDesc", label: "ui.runtime.update" },
};
const HEADER_RUNTIME_MESSAGES: Record<RuntimeState, MessageId> = {
  active: "ui.runtime.headerReady",
  ready: "ui.runtime.headerReady",
  update: "ui.runtime.headerUpdate",
  installing: "ui.runtime.headerDownloading",
  online: "ui.runtime.headerDisabled",
  disabled: "ui.runtime.headerUnsupported",
};

/** Byte progress of the background offline warm-up, when the page knows it. */
type OfflineWarmupDisplayProgress = {
  cachedBytes: number;
  /** Files already cached (EmulatorJS files and identify packs counted individually). */
  cachedFiles?: number;
  /** Human description of the unit the progress event is about. */
  detail?: { kind: string; name: string } | null;
  /** The percent to show, counted up by `useCountingPercent`; derived from the totals when absent. */
  displayPercent?: number | null;
  fileTail?: OfflineInstallTail;
  partialFiles?: number;
  /**
   * The install stage that emitted these combined precache and warm-up totals.
   */
  phase?: "precache" | "warmup";
  ready: boolean;
  totalBytes: number;
  totalFiles?: number;
  /** Measured encoded bytes transferred for cached offline target files. */
  transferredBytes?: number;
  /** One or more cached target files have no measured encoded size. */
  transferBytesIncomplete?: boolean;
  /** Warm-up unit label, e.g. "emulatorjs:loader.js" or "identify-group:<id>". */
  unit?: string | null;
  /** Bytes of the in-flight unit downloaded so far; null/absent outside a download. */
  unitLoadedBytes?: number | null;
  unitTotalBytes?: number | null;
};

/**
 * Whole percent for an incomplete install; null when no total is known yet.
 * Both install stages report the same combined totals - the app's own
 * precache plus the warm-up set - so one percentage covers the whole install.
 */
const offlineWarmupPercent = (progress: OfflineWarmupDisplayProgress | null): number | null =>
  !progress || progress.ready ? null : (progress.displayPercent ?? offlineInstallPercent(progress));

/**
 * Human wording for a warm-up unit, for the status detail line. Prefers the
 * structured detail (which carries a group's display label); falls back to
 * parsing the internal unit label.
 */
const describeWarmupUnit = (
  localizer: { message: (id: MessageId, values?: Record<string, unknown>) => string },
  progress: Pick<OfflineWarmupDisplayProgress, "detail" | "unit"> | null | undefined,
): string | null => {
  let kind = progress?.detail?.kind;
  let name = progress?.detail?.name;
  if (!(kind && name)) {
    const unit = progress?.unit;
    if (typeof unit !== "string" || !unit) return null;
    const separator = unit.indexOf(":");
    if (separator < 0) return null;
    kind = unit.slice(0, separator);
    name = unit.slice(separator + 1);
  }
  if (!name) return null;
  if (kind === "emulatorjs") return localizer.message("ui.runtime.detailEmulatorFile", { name });
  if (kind === "identify-group") return localizer.message("ui.runtime.detailIdentifyGroup", { name });
  return null;
};

/**
 * A pending update takes priority over cache readiness.
 * Offline readiness also requires EmulatorJS and the required or selected identify groups to finish caching.
 */
const resolveRuntimeState = (
  status: ServiceWorkerStatus | null | undefined,
  updateReady: boolean,
  offlineProgress: OfflineWarmupDisplayProgress | null = null,
  offlineCopyEnabled = true,
): RuntimeState => {
  if (updateReady) return "update";
  if (status === "off") return "disabled";
  if (!offlineCopyEnabled) return "online";
  if ((status === "active" || status === "ready") && !offlineProgress?.ready) return "installing";
  if (status === "active") return "active";
  if (status === "ready") return "ready";
  return "installing";
};

/**
 * The install wording on its own. Callers that print the percent in their own
 * element MUST use this rather than {@link installingRuntimeLabel}, or the page
 * states the same percentage twice.
 */
const installingRuntimeWording = (
  localizer: { message: (id: MessageId, values?: Record<string, unknown>) => string },
  offlineProgress: OfflineWarmupDisplayProgress | null,
) => localizer.message(offlineProgress?.phase === "precache" ? "ui.runtime.installingApp" : "ui.runtime.installing");

/** The install wording with the percent folded in, for a single-string caller. */
const installingRuntimeLabel = (
  localizer: { message: (id: MessageId, values?: Record<string, unknown>) => string },
  offlineProgress: OfflineWarmupDisplayProgress | null,
) => {
  const percent = offlineWarmupPercent(offlineProgress);
  if (percent === null) return installingRuntimeWording(localizer, offlineProgress);
  return localizer.message(
    offlineProgress?.phase === "precache" ? "ui.runtime.installingAppProgress" : "ui.runtime.installingProgress",
    { percent },
  );
};

/* One device family, so every state reads as the same control. The parser-time
   resolver in `index.html` MUST carry the same glyphs. */
const RUNTIME_ICONS = {
  active: MonitorCheck,
  disabled: MonitorOff,
  installing: MonitorDown,
  online: Globe,
  ready: MonitorCheck,
  update: MonitorUp,
} satisfies Record<RuntimeState, typeof MonitorCheck>;

const PROGRESS_RING_RADIUS = 10;
const PROGRESS_RING_CIRCUMFERENCE = 2 * Math.PI * PROGRESS_RING_RADIUS;

/** Determinate ring on the Lucide 24-box: the arc fills clockwise from 12 o'clock. */
const ProgressRingGlyph = ({ percent }: { percent: number }) => {
  const filled = (Math.min(100, Math.max(0, percent)) / 100) * PROGRESS_RING_CIRCUMFERENCE;
  return (
    <svg
      aria-hidden="true"
      className="sw-progress-ring"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      viewBox="0 0 24 24"
    >
      <circle cx="12" cy="12" opacity="0.5" r={PROGRESS_RING_RADIUS} />
      <circle
        cx="12"
        cy="12"
        r={PROGRESS_RING_RADIUS}
        strokeDasharray={`${filled} ${PROGRESS_RING_CIRCUMFERENCE - filled}`}
        strokeDashoffset={PROGRESS_RING_CIRCUMFERENCE / 4}
        strokeLinecap="round"
      />
      <text
        className="sw-progress-ring-text"
        dominantBaseline="central"
        fontFamily="inherit"
        fontSize="8.5"
        fontWeight="800"
        textAnchor="middle"
        x="12"
        y="12"
      >
        {Math.round(percent)}
      </text>
    </svg>
  );
};

// The update nudge plays once per page load, on the first rendered glyph that claims it.
let hasNudged = false;

const claimNudge = (svg: SVGSVGElement | null): boolean => {
  if (hasNudged || !svg || svg.getClientRects().length === 0) return false;
  hasNudged = true;
  return true;
};

/**
 * Cues the update nudge on the first rendered glyph once `isEligible` holds and the tab is visible, so a hidden
 * glyph or background page does not spend it. Callers MUST attach `svgRef` to the animated svg.
 */
const useUpdateNudge = (isEligible: boolean) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const [isCued, setIsCued] = useState(false);
  useEffect(() => {
    if (!isEligible) {
      setIsCued(false);
      return undefined;
    }
    const cue = () => {
      if (claimNudge(svgRef.current)) setIsCued(true);
    };
    if (document.visibilityState === "visible") {
      cue();
      return undefined;
    }
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      cue();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [isEligible]);
  useEffect(() => {
    const svg = svgRef.current;
    if (!(svg && isCued)) return undefined;
    const clearCue = () => setIsCued(false);
    svg.addEventListener("animationend", clearCue);
    svg.addEventListener("animationcancel", clearCue);
    return () => {
      svg.removeEventListener("animationend", clearCue);
      svg.removeEventListener("animationcancel", clearCue);
    };
  }, [isCued]);
  return { isCued, svgRef };
};

/** Only a glyph with `nudge` MAY claim and play the page's one update nudge. */
const RuntimeGlyph = ({
  nudge = false,
  percent = null,
  state,
}: {
  nudge?: boolean;
  percent?: number | null;
  state: RuntimeState;
}) => {
  const { isCued: shouldNudge, svgRef } = useUpdateNudge(nudge && state === "update");
  if (state === "installing" && typeof percent === "number") {
    return <ProgressRingGlyph percent={percent} />;
  }
  const Icon = RUNTIME_ICONS[state];
  return <Icon aria-hidden="true" data-nudge={shouldNudge ? "" : undefined} ref={svgRef} />;
};

const runtimeWordingFor = (localizer: Localizer) =>
  JSON.stringify(
    Object.fromEntries(RUNTIME_STATES.map((state) => [state, localizer.message(RUNTIME_MESSAGES[state].label)])),
  );

const headerRuntimeWordingFor = (localizer: Localizer) =>
  JSON.stringify(
    Object.fromEntries(RUNTIME_STATES.map((state) => [state, localizer.message(HEADER_RUNTIME_MESSAGES[state])])),
  );

/** The parser-time resolver MUST keep the status and text hooks in sync before hydration. */
const StatusChip = ({
  iconOnly = false,
  label,
  localizer,
  onOpenStatus,
  percent,
  state,
  title,
}: {
  iconOnly?: boolean;
  label: string;
  localizer: Localizer;
  onOpenStatus: () => void;
  percent: number | null;
  state: RuntimeState;
  title: string;
}) => (
  <button
    aria-haspopup="dialog"
    aria-label={title}
    className={join("sub-chip sub-status", iconOnly && "tool")}
    data-runtime-short-wording={headerRuntimeWordingFor(localizer)}
    data-runtime-wording={runtimeWordingFor(localizer)}
    data-sw={state}
    onClick={onOpenStatus}
    title={title}
    type="button"
  >
    <RuntimeGlyph nudge percent={percent} state={state} />
    <span className="sub-status-text">{label}</span>
    {percent === null ? null : <span className="sub-status-percent">{`${percent}%`}</span>}
  </button>
);

const guardExternalClick = (
  event: { preventDefault: () => void },
  href: string,
  confirmExternalNavigation?: (href: string) => Promise<boolean>,
) => {
  if (!confirmExternalNavigation) return;
  event.preventDefault();
  void confirmExternalNavigation(href).then((accepted) => {
    if (accepted) window.open(href, "_blank", "noopener,noreferrer");
  });
};

/**
 * Version and channel merge into one build tag: a plain dotted link on stable
 * that opens the changelog, and a compact channel label everywhere else. A PR
 * preview is the exception - the number IS the useful identity, so it links
 * straight to the pull request.
 *
 * Prerendered pages have no build info, so the version text stays empty until hydration.
 */
const CHANNEL_MESSAGES: Record<string, MessageId> = {
  beta: "ui.channel.beta",
  dev: "ui.channel.dev",
  nightly: "ui.channel.nightly",
  preview: "ui.channel.preview",
};

// Hydration happens once per page, so the hydration check needs no subscription.
const subscribeNever = () => () => undefined;

/** Marks a control that leads to What's new while there is unread news. The control's name carries the words. */
const NewsDot = () => <span aria-hidden="true" className="news-dot" />;

type BuildTagLinks = {
  confirmExternalNavigation?: (href: string) => Promise<boolean>;
  githubBaseHref?: string;
  /** Unread news: marks the controls that open What's new and says so in their names. */
  hasNews?: boolean;
  localizer: Localizer;
  onOpenWhatsNew: () => void;
};

const PrBuildTag = ({
  confirmExternalNavigation,
  githubBaseHref,
  localizer,
  prNumber,
  versionText,
}: BuildTagLinks & { prNumber: string; versionText: string }) => {
  const prHref = githubBaseHref ? `${githubBaseHref}pull/${prNumber}` : undefined;
  const prLabel = [localizer.message("ui.channel.prPreview"), `PR #${prNumber}`, versionText]
    .filter(Boolean)
    .join(", ");
  return (
    <span className="build-tag">
      <a
        aria-label={prLabel}
        className="sub-chip channel-badge"
        data-channel="pr"
        href={prHref ?? "#"}
        onClick={(event) => (prHref ? guardExternalClick(event, prHref, confirmExternalNavigation) : undefined)}
        rel="noreferrer"
        target="_blank"
      >
        <span className="tag-pr">{`PR-#${prNumber}`}</span>
        <span className="tag-extra">
          <span aria-hidden="true" className="tag-separator">
            {" / "}
          </span>
          <span className="tag-version">{versionText}</span>
        </span>
      </a>
    </span>
  );
};

const ChannelBuildTag = ({
  channelBadge,
  hasNews,
  localizer,
  onOpenWhatsNew,
  versionText,
}: BuildTagLinks & { channelBadge: string; versionText: string }) => {
  const key = channelBadge.toLowerCase();
  const nameId = CHANNEL_MESSAGES[key];
  const name = nameId ? localizer.message(nameId) : channelBadge;
  const label = versionText ? `${name}, ${versionText}` : name;
  // Channels with a suffix letter show it in the version, so skip the leading letter.
  const hasSuffix = Boolean(channelSuffix(channelBadge));
  return (
    <span className="build-tag">
      <button
        aria-label={hasNews ? localizer.message("ui.update.newSinceLastVisit", { name: label }) : label}
        className="sub-chip channel-badge"
        data-channel={key}
        onClick={onOpenWhatsNew}
        type="button"
      >
        {hasSuffix ? null : (
          <>
            <b className="tag-letter">{channelBadge.slice(0, 1).toUpperCase()}</b>
            <span aria-hidden="true" className="tag-separator">
              {" / "}
            </span>
          </>
        )}
        <span className="tag-version">{versionText}</span>
        {hasNews ? <NewsDot /> : null}
      </button>
    </span>
  );
};

const BuildTag = ({
  channelBadge,
  commitsSinceVersion,
  dirty,
  version,
  versionTitle,
  ...links
}: BuildTagLinks & {
  channelBadge?: string;
  commitsSinceVersion?: number | null;
  dirty?: boolean;
  version: string;
  versionTitle?: string;
}) => {
  const hydrated = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  const versionText = hydrated ? buildTagVersionText({ channelBadge, commitsSinceVersion, dirty, version }) : "";
  const prNumber = channelBadge?.match(/^pr-(\d+)$/i)?.[1];
  if (prNumber) return <PrBuildTag {...links} prNumber={prNumber} versionText={versionText} />;
  if (channelBadge) return <ChannelBuildTag {...links} channelBadge={channelBadge} versionText={versionText} />;
  return (
    <span className="build-tag">
      <button
        aria-label={
          links.hasNews ? links.localizer.message("ui.update.newSinceLastVisit", { name: versionText }) : undefined
        }
        className="sub-chip sub-link"
        onClick={links.onOpenWhatsNew}
        title={hydrated ? versionTitle : undefined}
        type="button"
      >
        {versionText}
        {links.hasNews ? <NewsDot /> : null}
      </button>
    </span>
  );
};

export type { OfflineWarmupDisplayProgress, RuntimeState };
export {
  BuildTag,
  NewsDot,
  HEADER_RUNTIME_MESSAGES,
  RUNTIME_MESSAGES,
  RUNTIME_STATES,
  RuntimeGlyph,
  StatusChip,
  describeWarmupUnit,
  guardExternalClick,
  installingRuntimeLabel,
  installingRuntimeWording,
  offlineWarmupPercent,
  resolveRuntimeState,
  useHydratedServiceWorkerStatus,
};
