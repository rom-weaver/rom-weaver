import { CircleX, Info, TriangleAlert, X } from "lucide-react";
import type { CSSProperties, ReactNode, Ref, RefObject } from "react";
import { useEffect, useRef } from "react";
import { usePressThroughLayoutShift } from "../../../../presentation/react/use-press-through-layout-shift.ts";
import { useUiLocalizer } from "../../settings-context.tsx";
import { CopyDetailsButton } from "./copy-details-button.tsx";
import { join } from "./cx.ts";
import { prefersReducedMotion } from "./flat-transition.ts";
import { StorageFullRecovery } from "../../storage-full-recovery.tsx";

/**
 * Loom feedback primitives: notices, the weave meter, the recessed progress
 * panels, and the run/download button. Pure presentational components used by
 * every workflow so progress and status rendering is never duplicated.
 */

type NoticeLevel = "error" | "info" | "warn";

const Notice = ({
  level,
  id,
  children,
  className,
  copyDetails,
  dismissLabel,
  onDismiss,
  onRetry,
  ref,
}: {
  level: NoticeLevel;
  id?: string;
  children: ReactNode;
  className?: string;
  /** Set where work failed, not where the visitor only has to change an entry. Only an error shows the button. */
  copyDetails?: boolean;
  dismissLabel?: string;
  onDismiss?: () => void;
  onRetry?: () => void;
  ref?: Ref<HTMLDivElement>;
}) => {
  const localizer = useUiLocalizer();
  const resolvedDismissLabel = dismissLabel ?? localizer.message("ui.common.dismiss");
  const Icon = level === "error" ? CircleX : level === "info" ? Info : TriangleAlert;
  return (
    <div className={join("notice", level, className)} id={id} ref={ref} role={level === "error" ? "alert" : "status"}>
      <Icon aria-hidden="true" />
      <span className="body notice-copy">
        {children}
        {level === "error" && typeof children === "string" ? (
          <StorageFullRecovery message={children} onRetry={onRetry} />
        ) : null}
      </span>
      {copyDetails && level === "error" ? <CopyDetailsButton /> : null}
      {onDismiss ? (
        <button
          aria-label={resolvedDismissLabel}
          className="x notice-x"
          onClick={onDismiss}
          title={resolvedDismissLabel}
          type="button"
        >
          <X aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
};

/**
 * The weave meter: a recessed track whose fill carries the moving weave sheen
 * while live. Determinate when `percent` is a number, indeterminate otherwise
 * (a sliver bounces across).
 */
const ProgressTrack = ({
  percent,
  indeterminate,
  className,
}: {
  percent?: number | null;
  indeterminate?: boolean;
  className?: string;
}) => {
  const clamped = typeof percent === "number" && Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : null;
  const isIndeterminate = indeterminate || clamped === null;
  // The fill scales instead of resizing: progress ticks arrive per frame
  // during extraction, and animating width forces layout every tick.
  return (
    <div aria-hidden="true" className={join("meter track live", isIndeterminate && "indet", className)}>
      <div
        className="fill bar"
        // --scale (not an inline transform) so the stylesheet can counter-scale
        // the cloth texture and shuttle inside the scaled fill
        style={isIndeterminate ? undefined : ({ "--scale": (clamped ?? 0) / 100 } as CSSProperties)}
      />
    </div>
  );
};

/**
 * Labeled progress: the stage label above the meter, with the percentage (or
 * status word) as the accented readout at the panel's right edge.
 */
const InlineProgress = ({
  label,
  value,
  percent,
  indeterminate,
  tight,
  id,
  onCancel,
  cancelLabel,
}: {
  label: ReactNode;
  value?: ReactNode;
  percent?: number | null;
  indeterminate?: boolean;
  tight?: boolean;
  id?: string;
  onCancel?: () => void;
  cancelLabel?: string;
}) => {
  const localizer = useUiLocalizer();
  const resolvedCancelLabel = cancelLabel ?? localizer.message("ui.common.cancelOperation");
  const progress = (
    <div className={join("prog", tight && "tight")}>
      <div className="lab">
        <span className="what">{label}</span>
      </div>
      <ProgressTrack indeterminate={indeterminate} percent={percent} />
      <div className="sub mono">
        <span />
        <span className="run-pct">{value ?? ""}</span>
      </div>
    </div>
  );
  if (!onCancel) {
    return (
      <div className="iprog-wrap" id={id}>
        {progress}
      </div>
    );
  }
  return (
    <div className="prog-panel runprog" id={id}>
      {progress}
      <div className="prog-actions">
        <button
          aria-label={resolvedCancelLabel}
          className="cancel"
          onClick={onCancel}
          title={resolvedCancelLabel}
          type="button"
        >
          <X aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

type FileProgressProps = Parameters<typeof InlineProgress>[0];

/**
 * {@link InlineProgress} in the bordered, recessed instrument panel, for in-row
 * file work. `run` swaps the bordered box for the borderless full-width run
 * panel (the apply form's live-run look) so the output-step progress lines up
 * with the card content above it.
 */
const FileProgress = ({ onCancel, cancelLabel, id, run, ...progress }: FileProgressProps & { run?: boolean }) => {
  const localizer = useUiLocalizer();
  const resolvedCancelLabel = cancelLabel ?? localizer.message("ui.common.cancelOperation");
  return (
    <div aria-busy="true" className={join("prog-panel fileprog", run && "runprog")} id={id}>
      <div className="prog">
        <div className="lab">
          <span className="what">{progress.label}</span>
        </div>
        <ProgressTrack indeterminate={progress.indeterminate} percent={progress.percent} />
        <div className="sub mono">
          <span />
          <span className="run-pct">{progress.value ?? "-"}</span>
        </div>
      </div>
      {onCancel ? (
        <div className="prog-actions">
          <button
            aria-label={resolvedCancelLabel}
            className="cancel stage-cancel"
            onClick={onCancel}
            title={resolvedCancelLabel}
            type="button"
          >
            <X aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  );
};

type DownloadMeta = {
  /**
   * Visible action that leads the face, such as "Download again" once the output was
   * saved.
   */
  action?: string;
  format?: string;
  name?: string;
  ratio?: string;
  savedSize?: string;
  size?: string;
  /** Value pushed to the button's right edge, such as the total time or final size. */
  total?: string;
};

const RunButtonDownloadSummary = ({ download }: { download: DownloadMeta }) => {
  const localizer = useUiLocalizer();
  const kind = download.action || download.format;
  return (
    <>
      {download.action ? null : <span className="sr-only dl-verb">{localizer.message("ui.common.download")} </span>}
      {kind ? <span className="dl-kind mono dl-fmt">{kind}</span> : null}
      {download.name ? <span className="dl-delta mono dl-name">{download.name}</span> : null}
      {download.size ? (
        <span className="dl-size mono dl-sz">
          {download.size}
          {download.savedSize ? (
            <> &middot; {localizer.message("ui.output.savedSize", { size: download.savedSize })}</>
          ) : null}
          {download.ratio ? <> &middot; {download.ratio}</> : null}
        </span>
      ) : null}
      {download.total ? (
        <span className="dl-total mono">
          <b>{download.total}</b>
        </span>
      ) : null}
      {/* Shown instead of the name and format in a narrow result card (result-actions.css). */}
      <span className="dl-short">{localizer.message("ui.common.download")}</span>
    </>
  );
};

/**
 * A finished run swaps the progress panel for a shorter result, so the button
 * that carries the download can land below the fold - or behind the phone dock,
 * which is fixed over the end of the column. `nearest` scrolls the least amount
 * that makes it visible, and its scroll margin (buttons.css) is what clears the
 * dock, so a button already in view does not move at all.
 */
const useRevealFinishedDownload = (button: RefObject<HTMLButtonElement | null>, download?: DownloadMeta) => {
  const offered = useRef(Boolean(download));
  useEffect(() => {
    const offering = Boolean(download);
    const wasOffering = offered.current;
    offered.current = offering;
    if (!offering || wasOffering) return;
    button.current?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "nearest" });
  }, [button, download]);
};

/**
 * The primary action button. Renders the uppercase action by default, or the
 * download summary (kind · size · detail) when `download` is provided.
 */
const RunButton = ({
  onClick,
  disabled,
  icon,
  children,
  download,
  ariaLabel,
  id,
  title,
  type = "button",
}: {
  onClick?: () => void;
  disabled?: boolean;
  icon?: ReactNode;
  children?: ReactNode;
  download?: DownloadMeta;
  /** Accessible label (e.g. the full output filename behind a format-only face). */
  ariaLabel?: string;
  id?: string;
  /** Hint shown on hover, such as how to download again. */
  title?: string;
  type?: "button" | "submit";
}) => {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  useRevealFinishedDownload(buttonRef, download);
  const pressThroughLayoutShift = usePressThroughLayoutShift();
  return (
    <button
      aria-label={ariaLabel}
      className={join("btn primary run", download && "download-btn dl")}
      disabled={disabled}
      id={id}
      onClick={onClick}
      onPointerDown={pressThroughLayoutShift}
      ref={buttonRef}
      title={title}
      type={type}
    >
      {icon}
      {download ? <RunButtonDownloadSummary download={download} /> : children}
    </button>
  );
};

export { type DownloadMeta, FileProgress, type FileProgressProps, InlineProgress, Notice, ProgressTrack, RunButton };
