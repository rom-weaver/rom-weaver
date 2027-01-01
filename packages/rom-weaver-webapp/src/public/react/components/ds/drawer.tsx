import { ChevronRight } from "lucide-react";
import { type ReactNode, type RefObject, useId, useState } from "react";
import { join } from "./cx.ts";

/**
 * Loom collapsible drawer - the "summary-first" card section: a quiet chevron,
 * the label, then the section's key values as recessed readout chips on the
 * right. The body collapses via the CSS grid-rows trick (`.cks` rules); this
 * component only flips `is-open` + aria-expanded. Replaces the old
 * `<details>`-based sections so the open/close animates everywhere.
 */

/**
 * Recessed readout chip for a drawer header (counts, sizes, timings). Pass
 * `label` to name the value inside the chip, so the reading survives without
 * opening the drawer.
 */
const DrawerReadout = ({
  children,
  className,
  label,
  muted,
  time,
}: {
  children: ReactNode;
  className?: string;
  label?: ReactNode;
  muted?: boolean;
  time?: boolean;
}) => (
  <span className={join("rb mono", muted && "muted", time && "time", className)}>
    {label ? <span className="k">{label}</span> : null}
    {label ? <span className="t">{children}</span> : children}
  </span>
);

/** Pass/fail mark riding beside the readout chips (bare icon, not a pill). */
const DrawerMark = ({
  ok,
  title,
  className,
  children,
}: {
  ok: boolean;
  title?: string;
  className?: string;
  children: ReactNode;
}) => (
  <span className={join("rb-mark", ok ? "ok" : "bad", className)} title={title}>
    {children}
  </span>
);

const Drawer = ({
  action,
  label,
  labelIcon,
  readouts,
  closedReadout,
  defaultOpen = false,
  open,
  onToggle,
  className,
  bodyClassName = "ckrows",
  headingRef,
  integrated = false,
  children,
}: {
  /** Independent trailing control, rendered beside rather than inside the drawer toggle. */
  action?: ReactNode;
  label: ReactNode;
  /** Optional icon inside the label (e.g. the options "tune" glyph). */
  labelIcon?: ReactNode;
  /** Right-edge readout chips / marks ({@link DrawerReadout}, {@link DrawerMark}). */
  readouts?: ReactNode;
  /** A last readout for the closed drawer only: a value that the open body lists itself. */
  closedReadout?: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  className?: string;
  /** Class of the wrapper inside the drawer body (`ckrows`, `trackrows`, `optsbody`, …). */
  bodyClassName?: string;
  headingRef?: RefObject<HTMLButtonElement | null>;
  /** Render as a flush section of the enclosing card instead of a nested well. */
  integrated?: boolean;
  children: ReactNode;
}) => {
  const bodyId = useId();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isOpen = open ?? uncontrolledOpen;
  const lastReadout = isOpen ? null : closedReadout;
  const toggle = () => {
    const next = !isOpen;
    if (open === undefined) setUncontrolledOpen(next);
    onToggle?.(next);
  };
  return (
    <div className={join("cks", className, integrated && "is-integrated", isOpen && "is-open")}>
      <button
        aria-controls={bodyId}
        aria-expanded={isOpen}
        className="cks-head"
        onClick={toggle}
        ref={headingRef}
        type="button"
      >
        <ChevronRight aria-hidden="true" className="chev" />
        <span className={join("lab", labelIcon ? "opts-lab" : false)}>
          {labelIcon}
          {label}
        </span>
        {readouts || lastReadout ? (
          <span className="readouts">
            {readouts}
            {lastReadout}
          </span>
        ) : null}
      </button>
      {action ? <span className="drawer-action">{action}</span> : null}
      <div className="cks-body" id={bodyId} inert={!isOpen} aria-hidden={!isOpen}>
        <div className="cks-inner">
          <div className={bodyClassName}>{children}</div>
        </div>
      </div>
    </div>
  );
};

export { Drawer, DrawerMark, DrawerReadout };
