import { Check, Trash2, TriangleAlert, X } from "lucide-react";
import { type ReactNode, useId, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { getOverlayPortalTarget } from "../../../../presentation/react/overlay-portal.ts";
import { join } from "./cx.ts";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  "iframe",
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(",");

const getFocusableElements = (root: HTMLElement): HTMLElement[] =>
  Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((element) => {
    if (element.tabIndex === -1 || element.matches(":disabled") || element.closest('[aria-hidden="true"]'))
      return false;
    if (element.hidden || element.closest("[hidden]")) return false;
    const style = getComputedStyle(element);
    return style.display !== "none" && style.visibility !== "hidden";
  });

/** Where Tab goes instead of its default. Null when the default stays inside the dialog. */
const getTabWrapTarget = (dialog: HTMLElement, focusable: HTMLElement[], backward: boolean): HTMLElement | null => {
  const active = document.activeElement;
  const first = focusable[0];
  const last = focusable.at(-1);
  if (first === undefined || last === undefined) return null;
  const wrapped = backward ? last : first;
  if (!dialog.contains(active)) return wrapped;
  const edge = backward ? first : last;
  return active === edge || active === dialog ? wrapped : null;
};

/** Makes the dialog's siblings inert. Returns a call that restores each one's previous state. */
const inertSiblings = (dialog: HTMLElement): (() => void) => {
  const previousInert = new Map<HTMLElement, boolean>();
  for (const sibling of Array.from(dialog.parentElement?.children ?? [])) {
    if (sibling === dialog || !(sibling instanceof HTMLElement)) continue;
    previousInert.set(sibling, sibling.inert);
    sibling.inert = true;
  }
  return () => {
    for (const [sibling, inert] of previousInert) sibling.inert = inert;
  };
};

const ModalShell = ({
  open,
  onBackdrop,
  variant,
  card,
  labelledBy,
  children,
}: {
  open: boolean;
  onBackdrop?: () => void;
  variant?: string;
  card?: string;
  labelledBy?: string;
  children: ReactNode;
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!(open && onBackdrop)) return undefined;
    const handle = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || dialogRef.current?.inert) return;
      // Consume Escape here so it cannot also cancel the containing native dialog.
      event.preventDefault();
      onBackdrop();
    };
    document.addEventListener("keydown", handle);
    return () => document.removeEventListener("keydown", handle);
  }, [open, onBackdrop]);
  // Android Back skips the key handler above. It would close the host <dialog> with this overlay inside.
  useLayoutEffect(() => {
    const { CloseWatcher } = window as { CloseWatcher?: new () => { destroy(): void; onclose: (() => void) | null } };
    if (!(open && onBackdrop && CloseWatcher && dialogRef.current?.closest("dialog"))) return undefined;
    const watcher = new CloseWatcher();
    watcher.onclose = onBackdrop;
    return () => watcher.destroy();
  }, [open, onBackdrop]);
  useLayoutEffect(() => {
    if (!open) return undefined;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    const nativeDialog = dialog.closest("dialog:modal");
    const restoreSiblings = inertSiblings(dialog);
    const keepFocusInside = (event: FocusEvent) => {
      if (dialog.inert) return;
      if (event.target instanceof Node && dialog.contains(event.target)) return;
      dialog.focus();
    };
    const wrapTabFocus = (event: KeyboardEvent) => {
      if (dialog.inert || event.key !== "Tab") return;
      const focusable = getFocusableElements(dialog);
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const target = getTabWrapTarget(dialog, focusable, event.shiftKey);
      if (!target) return;
      event.preventDefault();
      target.focus();
    };
    document.addEventListener("focusin", keepFocusInside);
    document.addEventListener("keydown", wrapTabFocus);
    dialog.focus();
    return () => {
      document.removeEventListener("focusin", keepFocusInside);
      document.removeEventListener("keydown", wrapTabFocus);
      restoreSiblings();
      previousFocus?.focus();
      // History traversal can leave focus outside the still-open Settings dialog.
      if (
        nativeDialog instanceof HTMLElement &&
        nativeDialog.matches(":modal") &&
        !nativeDialog.contains(document.activeElement)
      ) {
        nativeDialog.focus();
      }
    };
  }, [open]);
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div
      aria-labelledby={labelledBy}
      aria-modal="true"
      className={join("rw-modal", variant)}
      ref={dialogRef}
      role="dialog"
      tabIndex={-1}
    >
      <button aria-label="Close" className="rw-modal-backdrop" onClick={onBackdrop} tabIndex={-1} type="button" />
      <div className={join("rw-modal-card", card)}>{children}</div>
    </div>,
    getOverlayPortalTarget(),
  );
};

/** Generic titled overlay with a close button, optional header actions, and a scrollable body. */
const Modal = ({
  open,
  onClose,
  title,
  subtitle,
  headerActions,
  showCloseButton = true,
  variant,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  headerActions?: ReactNode;
  showCloseButton?: boolean;
  variant?: string;
  children: ReactNode;
}) => {
  const titleId = useId();
  return (
    <ModalShell labelledBy={title ? titleId : undefined} onBackdrop={onClose} open={open} variant={variant}>
      {title ? (
        <div className="modal-head">
          <div>
            <div className="modal-title" id={titleId}>
              {title}
            </div>
            {subtitle ? <div className="modal-sub">{subtitle}</div> : null}
          </div>
          {headerActions ? <span className="mh-sp" /> : null}
          {headerActions}
          {showCloseButton ? (
            <button aria-label="Close" className="dlg-x" onClick={onClose} type="button">
              <X aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="modal-body">{children}</div>
    </ModalShell>
  );
};

/**
 * Confirmation dialog with a warning title, body copy, and cancel/confirm actions. Set `danger` (red,
 * with a bin, unlike Save) when confirming loses work, or `leaving` when it goes elsewhere instead.
 */
const ConfirmDialog = ({
  open,
  title,
  body,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger,
  leaving,
  extraAction,
  stackActions,
  confirmDisabled,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: ReactNode;
  body: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  leaving?: boolean;
  /** A third button between Cancel and confirm. It leaves the dialog open. */
  extraAction?: ReactNode;
  /** Stack the buttons full width on a phone, main action first. */
  stackActions?: boolean;
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) => {
  const titleId = useId();
  const ConfirmIcon = danger ? Trash2 : Check;
  return (
    <ModalShell card="confirm-card" labelledBy={titleId} onBackdrop={onCancel} open={open}>
      <div className="c-title" id={titleId}>
        <TriangleAlert aria-hidden="true" />
        {title}
      </div>
      <div className="c-body">{body}</div>
      <div className={join("c-actions", stackActions && "is-stacked")}>
        <button className="btn ghost" onClick={onCancel} type="button">
          <X aria-hidden="true" />
          {cancelLabel}
        </button>
        {extraAction}
        <button
          className={join("btn", danger ? "danger" : "primary")}
          disabled={confirmDisabled}
          onClick={onConfirm}
          type="button"
        >
          {leaving ? null : <ConfirmIcon aria-hidden="true" />}
          {confirmLabel}
        </button>
      </div>
    </ModalShell>
  );
};

/**
 * Informational dialog: one warning the user should read, one dismiss action. Unlike
 * ConfirmDialog it never gates anything - closing it (button, Esc, backdrop) changes nothing.
 */
const InfoDialog = ({
  open,
  title,
  body,
  dismissLabel = "Got it",
  onDismiss,
}: {
  open: boolean;
  title: ReactNode;
  body: ReactNode;
  dismissLabel?: string;
  onDismiss: () => void;
}) => {
  const titleId = useId();
  return (
    <ModalShell card="confirm-card" labelledBy={titleId} onBackdrop={onDismiss} open={open}>
      <div className="c-title" id={titleId}>
        <TriangleAlert aria-hidden="true" />
        {title}
      </div>
      <div className="c-body">{body}</div>
      <div className="c-actions">
        <button className="btn primary" onClick={onDismiss} type="button">
          <Check aria-hidden="true" />
          {dismissLabel}
        </button>
      </div>
    </ModalShell>
  );
};

export { ConfirmDialog, InfoDialog, Modal, ModalShell };
