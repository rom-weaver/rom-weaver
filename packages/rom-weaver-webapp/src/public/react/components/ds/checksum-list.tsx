import { Check, Copy, ListChecks, X } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { useRomWeaverSettings, useUiLocalizer } from "../../settings-context.tsx";
import { join } from "./cx.ts";
import { Drawer, DrawerMark, DrawerReadout } from "./drawer.tsx";
import { useClipboardCopy } from "./use-clipboard-copy.ts";

/**
 * Checksum drawer + rows in the loom readout language. The whole row IS the
 * copy control (role=button), with the copy glyph as decoration - no nested
 * interactive elements. Shared by ROM inputs, patch info, and create-output
 * verification so the copy behaviour lives in one place.
 */

/* Values at least this long (md5, sha1) get the ck-fit marker: on narrow row
   lists the stylesheet hands them the full row width so the hash holds ONE
   line at the table's unified value size instead of wrapping. */
const FIT_VALUE_MIN_CHARS = 16;

/* The two short rows (crc32 + byte count) carry the ck-half marker so wide
   drawers can pair them onto one grid row; the two long hashes (md5 + sha-1)
   carry ck-hash, which only pairs once the drawer is wide enough for a
   40-character value to stay legible at half width. Every other label keeps the
   full row. Derived from the label so real and pending rows agree. */
const pairMarkerClass = (label: ReactNode): string | false => {
  if (label === "CRC32" || label === "BYTES") return "ck-half";
  if (label === "MD5" || label === "SHA-1") return "ck-hash";
  return false;
};

const stringOr = (node: ReactNode, fallback: string): string => (typeof node === "string" ? node : fallback);

/** A row's verified/mismatch verdict. */
const ChecksumMark = ({ mark }: { mark: "bad" | "ok" }) => {
  const localizer = useUiLocalizer();
  return (
    <span
      className={join("ck-mark", mark)}
      title={mark === "ok" ? localizer.message("ui.checks.matchesRom") : localizer.message("ui.checks.mismatchesRom")}
    >
      {mark === "ok" ? <Check aria-hidden="true" /> : <X aria-hidden="true" />}
      <span className="sr-only">
        {mark === "ok" ? localizer.message("ui.checks.matches") : localizer.message("ui.checks.mismatch")}
      </span>
    </span>
  );
};

/** A single value row. Click (or Enter/Space) copies `copyValue`.
 * `label` is optional for value-only rows. `mark` renders a per-row
 * verified/mismatch verdict (expected-vs-computed rows). */
const ChecksumRow = ({
  ariaLabel,
  className,
  label,
  value,
  copyValue,
  bad,
  mark,
}: {
  ariaLabel?: string;
  className?: string;
  label?: ReactNode;
  value: ReactNode;
  copyValue?: string;
  bad?: boolean;
  mark?: "bad" | "ok";
}) => {
  const localizer = useUiLocalizer();
  const text = copyValue ?? stringOr(value, "");
  const { copied, copy } = useClipboardCopy(text);
  const fit = typeof value === "string" && value.length >= FIT_VALUE_MIN_CHARS;
  const hasLabel = label !== undefined && label !== null;
  // The name carries the visible value too: speech users target a control by
  // what it shows (WCAG 2.5.3, axe label-content-name-mismatch).
  const visibleValue = stringOr(value, text);

  return (
    <button
      aria-label={
        ariaLabel ??
        localizer.message("ui.checks.copy", {
          label: stringOr(label, localizer.message("ui.checks.value")),
          value: visibleValue,
        })
      }
      className={join(
        "ck mono",
        className,
        !hasLabel && "ck-value-only",
        (bad || mark === "bad") && "bad",
        pairMarkerClass(label),
      )}
      onClick={copy}
      type="button"
    >
      {hasLabel ? <span className="ck-k">{label}</span> : null}
      {/* Whitespace between the spans keeps label and value separate words for
          text extraction (axe joins sibling text verbatim); the grid drops it. */}
      {hasLabel ? " " : null}
      <span className={join("ck-v", fit && "ck-fit", copied && "copied")}>{value}</span>
      {mark ? <ChecksumMark mark={mark} /> : null}
      <span aria-hidden="true" className={join("copy", copied && "copied")}>
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </span>
    </button>
  );
};

/**
 * Staging placeholder for a {@link ChecksumRow}: the real label with a shimmering
 * bar in the value slot, sized to the eventual value's character length so the
 * row holds the exact height/width the resolved value will occupy (no layout
 * shift when the hash lands). Non-interactive.
 */
const PendingChecksumRow = ({ className, label, length }: { className?: string; label: ReactNode; length: number }) => (
  <div className={join("ck mono pending", className, pairMarkerClass(label))}>
    <span className="ck-k">{label}</span>
    <span className={join("ck-v", length >= FIT_VALUE_MIN_CHARS && "ck-fit")}>
      <span className="pend">{"0".repeat(Math.max(1, length))}</span>
    </span>
    <span aria-hidden="true" className="copy">
      <Copy aria-hidden="true" />
    </span>
  </div>
);

type ChecksumMatch = { ok: boolean; label: ReactNode };

/** The verdict chip in the drawer header. */
const ChecksumMatchMark = ({ match }: { match: ChecksumMatch }) => (
  <DrawerMark
    className={match.ok ? "cks-match" : "cks-match bad"}
    ok={match.ok}
    title={match.ok ? "Verified" : "Verification failed"}
  >
    {match.ok ? <Check aria-hidden="true" /> : <X aria-hidden="true" />}
    {match.label ? <span className="sr-only">{match.label}</span> : null}
  </DrawerMark>
);

/** The checksum drawer's header readouts. */
const ChecksumReadouts = ({
  match,
  sublabel,
  summary,
  timing,
  verifying,
}: {
  match?: ChecksumMatch;
  sublabel?: ReactNode;
  summary?: ReactNode;
  timing?: ReactNode;
  verifying?: boolean;
}) => (
  <>
    {summary}
    {sublabel ? <DrawerReadout muted>{sublabel}</DrawerReadout> : null}
    {verifying ? (
      <DrawerReadout muted>Checking…</DrawerReadout>
    ) : (
      <>
        {timing ? <DrawerReadout time>{timing}</DrawerReadout> : null}
        {match ? <ChecksumMatchMark match={match} /> : null}
      </>
    )}
  </>
);

/** Collapsible container for checksum rows with a summary label, timing, and optional verdict. */
const ChecksumList = ({
  action,
  contents,
  label,
  timing,
  match,
  verifying,
  sublabel,
  summary,
  defaultOpen,
  open,
  onToggle,
  lead,
  bodyClassName,
  className,
  integrated,
  children,
}: {
  action?: ReactNode;
  /** See {@link Drawer}: the closed header names the checksums inside. */
  contents?: string;
  label: ReactNode;
  timing?: ReactNode;
  match?: ChecksumMatch;
  /** A deferred verification is still running: show a subtle "Checking…" readout in place of the
   * verdict chip (the card's verify-bar carries the motion; the body stays fully visible). */
  verifying?: boolean;
  sublabel?: ReactNode;
  summary?: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  lead?: ReactNode;
  bodyClassName?: string;
  className?: string;
  integrated?: boolean;
  children: ReactNode;
}) => {
  // Timings are diagnostic; only the detailed view shows them.
  const { detailedViewEnabled = false } = useRomWeaverSettings();
  const shownTiming = detailedViewEnabled ? timing : undefined;
  return (
    <Drawer
      action={action}
      bodyClassName={bodyClassName}
      className={className}
      contents={contents}
      defaultOpen={defaultOpen}
      integrated={integrated}
      label={label}
      labelIcon={<ListChecks aria-hidden="true" />}
      onToggle={onToggle}
      open={open}
      readouts={
        summary || sublabel || shownTiming || match || verifying ? (
          <ChecksumReadouts
            match={match}
            sublabel={sublabel}
            summary={summary}
            timing={shownTiming}
            verifying={verifying}
          />
        ) : undefined
      }
    >
      {lead}
      {children}
    </Drawer>
  );
};

/**
 * The set of checksum groups + rows a still-staging file WILL produce, surfaced
 * early (from the streamed plan, or an always-present base group) so the Properties
 * drawer reserves their exact height with shimmer placeholders. A group with no
 * `label` renders its rows bare (matching a no-variant resolved layout).
 */
type ChecksumPendingGroup = {
  id: string;
  label?: ReactNode;
  /** A group whose values are already known while the file stages (a weave's "Expected" checks
   * come from the weave, not the hash), rendered as-is in place of shimmer rows. */
  content?: ReactNode;
  rows?: Array<{ id?: string; label: ReactNode; length: number }>;
};

/**
 * Staging form of a Properties drawer: an open {@link ChecksumList} whose rows are
 * {@link PendingChecksumRow} shimmer placeholders for the planned groups. Shared
 * by the ROM card (variant groups) and the patch card (Input/Output sections) so
 * both reserve their resolved height the same way. `groupClassName` matches the
 * resolved group's class so heights line up exactly.
 */
const PendingChecks = ({
  contents,
  groups,
  label,
  groupClassName = "ck-group",
  defaultOpen,
  open,
  onToggle,
  summary,
  integrated,
}: {
  contents?: string;
  groups: ChecksumPendingGroup[];
  label?: ReactNode;
  groupClassName?: string;
  defaultOpen?: boolean;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  summary?: ReactNode;
  integrated?: boolean;
}) => {
  const localizer = useUiLocalizer();
  return (
    <ChecksumList
      contents={contents}
      defaultOpen={defaultOpen}
      integrated={integrated}
      label={label ?? localizer.message("ui.checks.title")}
      onToggle={onToggle}
      open={open}
      summary={summary}
    >
      {groups.map((group) => {
        if (group.content) return <Fragment key={group.id}>{group.content}</Fragment>;
        const rows = (group.rows || []).map((row) => (
          <PendingChecksumRow
            key={`${group.id}:${row.id ?? `${typeof row.label === "string" ? row.label : "row"}:${row.length}`}`}
            label={row.label}
            length={row.length}
          />
        ));
        return group.label ? (
          <div className={groupClassName} key={group.id}>
            <div className="ck-group-head">{group.label}</div>
            {rows}
          </div>
        ) : (
          <Fragment key={group.id}>{rows}</Fragment>
        );
      })}
    </ChecksumList>
  );
};

export { ChecksumList, type ChecksumPendingGroup, ChecksumRow, FIT_VALUE_MIN_CHARS, PendingChecks, PendingChecksumRow };
