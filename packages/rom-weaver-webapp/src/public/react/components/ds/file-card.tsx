import { Crosshair, Gamepad, X } from "lucide-react";
import type { CSSProperties, ReactNode, Ref } from "react";
import { useUiLocalizer } from "../../settings-context.tsx";
import { join } from "./cx.ts";
import { DropdownArrow } from "./dropdown-select.tsx";

/**
 * Loom file card for every workflow's input rows. The header is two columns:
 * the name and optional metadata on the left and the action buttons (drag
 * handle / remove) on the right; the collapsible drawers (extraction tree,
 * checksums, options) follow as children. Verdict borders (ok / warn / bad)
 * belong to patch checks and ROM identification; Files cards stay plain.
 */

type FileState = "ok" | "bad" | "warn";

/** Clear/remove button in the card's action column. */
const RemoveButton = ({ onClick, label }: { onClick: () => void; label: string }) => (
  <button aria-label={label} className="rm" onClick={onClick} title={label} type="button">
    <X aria-hidden="true" />
  </button>
);

/** "Apply patch into" target group shown on a patch's meta line. */
const FileTargetPill = ({ label, bad, onClick }: { label: ReactNode; bad?: boolean; onClick?: () => void }) => {
  const localizer = useUiLocalizer();
  return (
    <span className={join("target-grp", bad && "bad")}>
      <Crosshair aria-hidden="true" />
      {onClick ? (
        <button
          // The name carries the shown file name too (axe label-content-name-mismatch).
          aria-label={`${localizer.message("ui.file.patchTarget")}${typeof label === "string" ? `: ${label}` : ""}`}
          className="meta-target-select mono ptgt-sel"
          onClick={onClick}
          type="button"
        >
          <span className="ptgt-name">{label}</span>
          <DropdownArrow className="ptgt-chev" />
        </button>
      ) : (
        <span className="meta-target-static mono">{label}</span>
      )}
    </span>
  );
};

const FileCard = ({
  state,
  inputMatch,
  index,
  hideName = false,
  onRemove,
  removeLabel,
  onTest,
  testLabel,
  menu,
  patch = false,
  handle,
  rootRef,
  className,
  style,
  name,
  description,
  meta,
  stageBar,
  verifyBar = false,
  children,
}: {
  state?: FileState;
  inputMatch?: boolean;
  index?: number;
  hideName?: boolean;
  onRemove?: () => void;
  removeLabel?: string;
  /** Opens this ROM in the Test tab, as loaded. */
  onTest?: () => void;
  testLabel?: string;
  /** Optional inline source replacement action for patch cards. */
  /** Card actions menu button, rendered beside the drag handle / remove. */
  menu?: ReactNode;
  /** Mark this as a patch row (reorderable unit). */
  patch?: boolean;
  /** Drag handle button for reorderable rows, rendered in the action column. */
  handle?: ReactNode;
  rootRef?: Ref<HTMLDivElement>;
  className?: string;
  style?: CSSProperties;
  name: ReactNode;
  /** Optional description line rendered directly under the name, above the metadata line. */
  description?: ReactNode;
  /** Optional metadata line under the name (`.card-meta` content). */
  meta?: ReactNode;
  /**
   * Progress bar on the card's top edge while staging: a determinate width
   * (0–100) when the percent is known, or `"indeterminate"` for an animated
   * sliding bar. Omit/null to render no bar - the bar is removed once the work
   * finishes (the meta-line status is what carries completion).
   */
  stageBar?: number | "indeterminate" | null;
  /**
   * The second, verification phase (a patch's deferred dry-run against the ROM):
   * an indeterminate bar on the top edge, shown after staging clears. Same orange
   * accent as the staging bar - it just marks a later phase of the same card.
   */
  verifyBar?: boolean;
  children?: ReactNode;
}) => {
  const localizer = useUiLocalizer();
  const hasActions = Boolean(handle || menu || onRemove || onTest);
  const actions = (
    <div className="card-actions">
      <div className="card-btns">
        {handle}
        {menu}
        {onTest ? (
          <button
            aria-label={testLabel}
            className="btn slim ghost test-original"
            onClick={onTest}
            title={testLabel}
            type="button"
          >
            <Gamepad aria-hidden="true" />
            {localizer.message("ui.file.test")}
          </button>
        ) : null}
        {onRemove ? (
          <RemoveButton label={removeLabel ?? localizer.message("ui.common.remove")} onClick={onRemove} />
        ) : null}
      </div>
    </div>
  );
  return (
    <div
      className={join(
        "card file",
        state,
        inputMatch && "im",
        patch && "grabbable patch",
        (stageBar != null || verifyBar) && "has-stage-bar",
        className,
      )}
      ref={rootRef}
      style={style}
    >
      {stageBar == null ? null : (
        <div
          aria-hidden="true"
          className={join("stage-bar", stageBar === "indeterminate" && "is-indeterminate")}
          style={stageBar === "indeterminate" ? undefined : { width: `${Math.max(0, Math.min(100, stageBar))}%` }}
        />
      )}
      {stageBar == null && verifyBar ? (
        <div aria-hidden="true" className="stage-bar verify-bar is-indeterminate" />
      ) : null}
      {hideName ? (
        onRemove ? (
          <RemoveButton label={removeLabel ?? localizer.message("ui.common.remove")} onClick={onRemove} />
        ) : null
      ) : (
        <div className="card-top">
          {/* Patch cards float the actions on the right and let the name wrap
              under them - the float must precede the text it wraps, so the
              actions render first there. */}
          {patch && hasActions ? actions : null}
          <div className="card-name">
            {typeof index === "number" ? <span className="sr-only">{index}</span> : null}
            {name}
            {/* description sits directly under the name (read and edited there),
                above the metadata line */}
            {description}
            {meta ? <span className="card-meta">{meta}</span> : null}
          </div>
          {patch ? null : actions}
        </div>
      )}
      {children}
    </div>
  );
};

export { FileCard, FileTargetPill, RemoveButton };
