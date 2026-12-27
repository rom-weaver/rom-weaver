import { Check, X } from "lucide-react";
import { useRef, useState } from "react";
import { CHECK_LABELS, type CheckField, isHalfRowField, isHashRowField } from "./components/ds/check-fields.ts";
import { FIT_VALUE_MIN_CHARS } from "./components/ds/checksum-list.tsx";
import { join } from "./components/ds/cx.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import { checkErrorMessage } from "./apply-patch-input-checks.ts";

/** Whether the committed value matches the real ROM. */
const CheckMark = ({ mark }: { mark?: "bad" | "ok" }) => {
  const localizer = useUiLocalizer();
  if (!mark) return null;
  const text = localizer.message(mark === "ok" ? "ui.patch.matchesRom" : "ui.patch.doesNotMatchRom");
  return (
    <span className={`ck-mark ${mark}`} title={text}>
      {mark === "ok" ? <Check aria-hidden="true" /> : <X aria-hidden="true" />}
      <span className="sr-only">{text}</span>
    </span>
  );
};

/** The value at rest: plain text that opens the real field when pressed. */
const CheckValueButton = ({
  describedBy,
  error,
  id,
  label,
  onOpen,
  value,
}: {
  describedBy?: string;
  error?: string;
  id: string;
  label: string;
  onOpen: () => void;
  value: string;
}) => {
  const localizer = useUiLocalizer();
  return (
    <button
      aria-describedby={describedBy}
      // The name ends with the shown value so it holds the button's visible text.
      aria-label={`${localizer.message("ui.patch.editCheck", { check: label })}${value ? `: ${value}` : ""}`}
      className="ck-open mono"
      /* Derived from the field's own id so either state of the row is addressable. */
      id={`${id}-open`}
      onClick={onOpen}
      title={error ?? value}
      type="button"
    >
      <span className={join("ck-v", value.length >= FIT_VALUE_MIN_CHARS && "ck-fit")}>{value}</span>
    </button>
  );
};

/** The row's message: a blocking error, or a note that leaves the value usable. */
const CheckNote = ({
  error,
  errorId,
  warnId,
  warning,
}: {
  error?: string;
  errorId: string;
  warnId: string;
  warning?: string;
}) => {
  if (error !== undefined) {
    return (
      <p className="ck-err" id={errorId}>
        {error}
      </p>
    );
  }
  return warning ? (
    <p className="ck-warn" id={warnId}>
      {warning}
    </p>
  ) : null;
};

/** Moves focus into the field when it mounts for an "Add check" or because the user opened it. */
const useFieldFocusHandoff = (focusOnMount: boolean | undefined) => {
  /* The ref callback is a fresh identity every render, so React detaches and
     reattaches it each time. Without this latch the handoff would re-focus on
     every render, and two freshly added rows would then trade focus forever -
     each steal blurs the other, and the blur commits, which renders again. */
  const handedOff = useRef(false);
  if (!focusOnMount) handedOff.current = false;
  /* One-shot: the field mounted because the user just opened it, so it takes focus
     once. Separate from the `focusOnMount` latch above so opening a row by hand
     never re-arms the add-a-check handoff. */
  const openedByUserRef = useRef(false);
  const fieldRef = (element: HTMLInputElement | null) => {
    if (!element) return;
    if (openedByUserRef.current) {
      openedByUserRef.current = false;
      element.focus();
      return;
    }
    if (!focusOnMount || handedOff.current) return;
    handedOff.current = true;
    element.focus();
  };
  return { fieldRef, openedByUserRef };
};

/** An editable expected-check field (user-specified, not built into the patch):
 * commits on blur, removable via the trailing X. A malformed value shows an
 * inline error; a well-formed value that was compared to the real ROM shows a
 * match/mismatch mark.
 *
 * Edit-in-place, and the indirection is load-bearing on iOS: a text field whose
 * text is under 16px makes Safari zoom the page in when it takes focus, and no
 * phone is wide enough to show a 40-character SHA-1 at 16px. At rest the value is
 * therefore a button holding plain text at a read-only row's size and typeface
 * (it keeps the user-check colour, so a user value still reads apart from an
 * embedded one), and tapping it mounts the real field at the 16px floor before
 * focus lands - so the field is never focused while it is small. Sizing the field
 * on `:focus` cannot work: Safari decides whether to zoom as focus arrives, before
 * that style applies. */
const EditableCheckRow = ({
  focusOnMount,
  field,
  id,
  invalid,
  mark,
  onCommit,
  onDraftChange,
  onOpen,
  onRemove,
  value,
  warning,
}: {
  /** A field just opened via "Add check": move focus into it (a user-gesture
   * focus handoff, not a page-load autofocus). */
  focusOnMount?: boolean;
  field: CheckField;
  id: string;
  invalid: boolean;
  /** Verdict of comparing this (valid) value to the real ROM value; undefined
   * when there is nothing to compare against yet. */
  mark?: "bad" | "ok";
  onCommit: (raw: string) => void;
  onDraftChange?: (raw: string) => void;
  /** The user opened the at-rest value for editing. */
  onOpen?: () => void;
  onRemove: () => void;
  value: string;
  /** A non-blocking note under the row, e.g. the value differs from the patch's own check. */
  warning?: string;
}) => {
  const localizer = useUiLocalizer();
  const errorId = `${id}-err`;
  const warnId = `${id}-warn`;
  const warnedId = warning ? warnId : undefined;
  const describedBy = invalid ? errorId : warnedId;
  const { fieldRef, openedByUserRef } = useFieldFocusHandoff(focusOnMount);
  /* An empty row has no value to display, so it opens as a field either way. */
  const [editing, setEditing] = useState(!!focusOnMount || !value);
  /* A malformed value keeps its field no matter what: collapsing to text would hide
     both the `aria-invalid` state and the only means of correcting it. */
  const showField = editing || invalid;
  const label = CHECK_LABELS[field];
  const error = invalid ? checkErrorMessage(field, localizer) : undefined;
  return (
    <div
      className={join(
        "verification-row",
        showField && "is-editing",
        invalid && "bad",
        isHalfRowField(field) && "ck-half",
        isHashRowField(field) && "ck-hash",
      )}
    >
      {showField ? (
        <label className="ofld-l" htmlFor={id}>
          {label}
        </label>
      ) : (
        <span className="ofld-l">{label}</span>
      )}
      {showField ? (
        <input
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          className="input mono popt-input"
          defaultValue={value}
          id={id}
          onChange={(event) => {
            setEditing(true);
            onDraftChange?.(event.currentTarget.value);
          }}
          onBlur={(event) => {
            const raw = event.currentTarget.value;
            /* Keep an unfillable row open rather than collapsing to a blank button. */
            if (raw) setEditing(false);
            onCommit(raw);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
          ref={fieldRef}
          spellCheck={false}
          title={error ?? (value || undefined)}
          type="text"
        />
      ) : (
        <CheckValueButton
          describedBy={describedBy}
          error={error}
          id={id}
          label={label}
          onOpen={() => {
            openedByUserRef.current = true;
            setEditing(true);
            onOpen?.();
          }}
          value={value}
        />
      )}
      <span className="vrow-tail">
        {invalid ? null : <CheckMark mark={mark} />}
        <button
          aria-label={localizer.message("ui.patch.removeCheck", { check: CHECK_LABELS[field] })}
          className="ck-remove"
          onClick={onRemove}
          type="button"
        >
          <X aria-hidden="true" />
        </button>
      </span>
      <CheckNote error={error} errorId={errorId} warnId={warnId} warning={warning} />
    </div>
  );
};

export { EditableCheckRow };
