import { RotateCcw, Search } from "lucide-react";
import type { ChangeEvent, InputHTMLAttributes } from "react";
import { saveValueToText, type SaveField, type SaveValue } from "../../lib/runtime/save-editor-result.ts";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import { join } from "../../public/react/components/ds/cx.ts";
import { Notice } from "../../public/react/components/ds/feedback.tsx";
import { StepSection } from "../../public/react/components/ds/layout.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { displayValue, GroupBulkActions } from "./save-editor-parts.tsx";
import { SaveNumberField } from "./save-number-field.tsx";

type FieldErrors = Record<string, string>;
type FieldGroup = { id: string; title: string; fields: SaveField[] };
type FieldSlot = { id: string; title: string; groups: FieldGroup[] };

/** Up to this many choices read as one segmented row; longer lists collapse to a dropdown. */
const MAX_SEGMENT_CHOICES = 4;
/* Titles for the id segments the Rust handlers emit; anything else is capitalized. */
const GROUP_TITLES: Record<string, string> = {
  equipment: "Equipment",
  hearts: "Health",
  inventory: "Inventory",
  player: "Player",
  progress: "Progress",
  resources: "Resources",
  trainer: "Trainer",
};
const titleFor = (segment: string) =>
  GROUP_TITLES[segment] ?? segment.charAt(0).toUpperCase() + segment.slice(1).replaceAll("_", " ");
const isReadOnly = (field: SaveField) => !field.editable || field.kind.startsWith("read_only");
/** The short field id is worth showing only when it adds something the label does not already say. */
const toggleIdHint = (field: SaveField): string => {
  const hint = field.id.split(".").at(-1) ?? "";
  const labelSlug = field.label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  return hint === labelSlug ? "" : hint;
};

/** A flag in a group reads as a checklist; a lone yes/no field reads as a switch. */
const isFlag = (field: SaveField) => field.kind === "bitfield_boolean";
const groupCount = (editable: number, total: number, localizer: Localizer) =>
  total > editable
    ? localizer.message("ui.saves.editor.countMixed", { editable, readOnly: total - editable })
    : localizer.message("ui.saves.editor.countEditable", { editable });
/** A value as the field box shows it: integer fields get the locale's grouping, everything else reads as stored. */
const shownValue = (field: SaveField, value: SaveValue, localizer: Localizer) => {
  const text = displayValue(value, localizer);
  const integer = field.kind === "unsigned_integer" || field.kind === "signed_integer";
  return integer && /^-?\d+$/.test(text) ? Number(text).toLocaleString(localizer.locale) : text;
};
/** Display title for a group; ids without a catalog entry keep the capitalized segment. */
const groupTitle = (group: FieldGroup, localizer: Localizer) =>
  Object.hasOwn(GROUP_TITLES, group.id)
    ? localizer.message(`ui.saves.editor.group.${group.id}` as MessageId)
    : group.title;
const slotTitle = (slot: FieldSlot, localizer: Localizer) => {
  const match = /^(Slot|File) (\d+)$/.exec(slot.title);
  if (!match) return slot.title;
  return localizer.message(match[1] === "Slot" ? "ui.saves.editor.slot" : "ui.saves.editor.file", { n: match[2] });
};

/** Field labels say "Slot 1" or "File 1", depending on the game. The title uses the same word. */
const englishSlotTitle = (slotId: string, fields: readonly SaveField[]) => {
  const number = /^slot_(\d+)$/.exec(slotId)?.[1];
  if (!number) return slotId;
  const slotLabel = new RegExp(`^Slot ${number}(?!\\d)`);
  return fields.some((field) => slotLabel.test(field.label)) ? `Slot ${number}` : `File ${number}`;
};

/**
 * Group fields by their id prefix. A `slot_N.group.name` id (Zelda's three
 * files) yields one slot per file with groups inside; `group.name` ids (the
 * Pokémon trainer block) yield a single unnamed slot.
 */
const groupFields = (fields: readonly SaveField[]): FieldSlot[] => {
  const slots = new Map<string, Map<string, SaveField[]>>();
  for (const field of fields) {
    const parts = field.id.split(".");
    const hasSlot = /^slot_\d+$/.test(parts[0] ?? "");
    const slotId = hasSlot ? (parts[0] ?? "") : "";
    const groupId = hasSlot ? (parts[1] ?? "") : (parts[0] ?? "");
    const groups = slots.get(slotId) ?? new Map<string, SaveField[]>();
    const members = groups.get(groupId) ?? [];
    members.push(field);
    groups.set(groupId, members);
    slots.set(slotId, groups);
  }
  return Array.from(slots, ([slotId, groups]) => ({
    groups: Array.from(groups, ([id, members]) => ({ fields: members, id, title: titleFor(id) })),
    id: slotId,
    title: englishSlotTitle(slotId, [...groups.values()].flat()),
  }));
};

const integerFieldError = (field: SaveField, text: string, localizer: Localizer): string => {
  const minimum = field.constraints.min ?? (field.kind === "signed_integer" ? -Number.MAX_SAFE_INTEGER : 0);
  const rangeMessage = () =>
    field.constraints.max === null || field.constraints.max === undefined
      ? localizer.message("ui.saves.editor.invalidInteger")
      : localizer.message("ui.saves.editor.invalidIntegerRange", {
          max: Number(field.constraints.max).toLocaleString(localizer.locale),
          min: Number(minimum).toLocaleString(localizer.locale),
        });
  if (!text.trim()) return rangeMessage();
  /* Plain digits only: Number() would also accept `0x10`, `1e3` and `1.0`. */
  const number = /^-?\d+$/.test(text.trim()) ? Number(text) : Number.NaN;
  if (
    !Number.isSafeInteger(number) ||
    number < minimum ||
    number > (field.constraints.max ?? Number.MAX_SAFE_INTEGER)
  ) {
    return rangeMessage();
  }
  return "";
};

/** A yes/no field. The text-free label around it carries the touch halo, which an input cannot draw. */
const SaveSwitch = ({
  checked,
  inputProps,
  onChange,
}: {
  checked: boolean;
  inputProps: Omit<InputHTMLAttributes<HTMLInputElement>, "onChange">;
  onChange: (checked: boolean) => void;
}) => (
  <label className="save-editor-switch-hit">
    <input
      {...inputProps}
      aria-checked={checked}
      checked={checked}
      className="save-editor-switch"
      onChange={(event) => onChange(event.currentTarget.checked)}
      role="switch"
      type="checkbox"
    />
  </label>
);

const SaveFieldControl = ({
  field,
  value,
  error,
  disabled,
  localizer,
  onChange,
}: {
  localizer: Localizer;
  field: SaveField;
  value: SaveValue;
  error?: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) => {
  const errorId = `save-field-error-${field.id}`;
  const descriptionId = `save-field-description-${field.id}`;
  const describedBy =
    [field.description ? descriptionId : "", error ? errorId : ""].filter(Boolean).join(" ") || undefined;
  const text = saveValueToText(value);
  const common = {
    "aria-describedby": describedBy,
    "aria-invalid": error ? ("true" as const) : undefined,
    disabled,
    id: `save-field-${field.id}`,
    onChange: (event: ChangeEvent<HTMLInputElement>) => onChange(event.currentTarget.value),
  };
  if (field.kind === "boolean") {
    return (
      <SaveSwitch checked={text === "true"} inputProps={common} onChange={(checked) => onChange(String(checked))} />
    );
  }
  const choices = field.constraints.choices ?? [];
  if (choices.length > MAX_SEGMENT_CHOICES) {
    return (
      <select
        {...common}
        className="select save-editor-control"
        onChange={(event) => onChange(event.currentTarget.value)}
        value={text}
      >
        {choices.map((choice) => (
          <option key={choice} value={choice}>
            {choice}
          </option>
        ))}
      </select>
    );
  }
  if (choices.length) {
    return (
      <div aria-label={field.label} className="save-editor-segment" role="radiogroup">
        {field.constraints.choices.map((choice) => (
          <label className={join("save-editor-segment-option", text === choice && "is-on")} key={choice}>
            <input
              checked={text === choice}
              disabled={disabled}
              name={`save-field-${field.id}`}
              onChange={() => onChange(choice)}
              type="radio"
              value={choice}
            />
            <span>{choice}</span>
          </label>
        ))}
      </div>
    );
  }
  if (field.kind === "text") {
    return (
      <span className="save-editor-text">
        <input
          {...common}
          className="input save-editor-control mono"
          maxLength={field.constraints.max_length ?? undefined}
          type="text"
          value={text}
        />
        {field.constraints.max_length === null ? null : (
          <span className="save-editor-range mono">
            {text.length}/{field.constraints.max_length}
          </span>
        )}
      </span>
    );
  }
  return (
    <SaveNumberField
      describedBy={describedBy}
      disabled={disabled}
      error={error}
      field={field}
      id={common.id}
      localizer={localizer}
      onChange={onChange}
      text={text}
    />
  );
};

const validateSaveField = (field: SaveField, text: string, localizer: Localizer): string => {
  if (field.kind === "unsigned_integer" || field.kind === "signed_integer") {
    const integerError = integerFieldError(field, text, localizer);
    if (integerError) return integerError;
  }
  if (field.constraints.max_length !== null && text.length > field.constraints.max_length)
    return localizer.message("ui.saves.editor.tooLong");
  if (field.constraints.choices?.length && !field.constraints.choices.includes(text))
    return localizer.message("ui.saves.editor.chooseListed");
  return "";
};

const slotName = (slot: FieldSlot, title = slot.title) => {
  const name = slot.groups.flatMap((group) => group.fields).find((field) => field.id.endsWith(".player.name"));
  const text = name ? saveValueToText(name.value).trim() : "";
  return text ? `${title} · ${text}` : title;
};

/** The slot's groups, keeping only fields that match the search. Groups with no match are left out. */
const filterGroups = (slot: FieldSlot, fieldQuery: string, localizer: Localizer): FieldGroup[] => {
  const query = fieldQuery.trim().toLowerCase();
  return slot.groups
    .map((group) => ({
      ...group,
      fields: group.fields.filter((field) =>
        `${group.title} ${groupTitle(group, localizer)} ${field.label} ${field.id} ${field.description}`
          .toLowerCase()
          .includes(query),
      ),
    }))
    .filter((group) => group.fields.length > 0);
};

/** The edited values and what the field rows can do with them. */
type SaveFieldEditing = {
  busy: boolean;
  detailed: boolean;
  downloaded: boolean;
  errors: FieldErrors;
  isChanged: (field: SaveField) => boolean;
  onChange: (field: SaveField, text: string) => void;
  onReset: (field: SaveField) => void;
  originalValues: Record<string, SaveValue>;
  values: Record<string, SaveValue>;
};
type SaveFieldProps = { editing: SaveFieldEditing; field: SaveField };

/* An editable field always renders Reset, hidden until an edit or error. On a phone the hidden button keeps its column so the label never re-wraps; on desktop it is not displayed, and top-aligned rows keep the control in place. */
const SaveFieldReset = ({ changed, editing, field, idle }: SaveFieldProps & { changed: boolean; idle: boolean }) => {
  const localizer = useUiLocalizer();
  return (
    <span className={join("save-editor-field-foot", idle && "is-idle")}>
      {changed ? (
        <span className="save-editor-was">
          {localizer.message(editing.downloaded ? "ui.saves.editor.wasWritten" : "ui.saves.editor.was", {
            value: shownValue(field, editing.originalValues[field.id] ?? field.value, localizer),
          })}
        </span>
      ) : null}
      <button
        aria-hidden={idle || undefined}
        aria-label={localizer.message("ui.saves.editor.resetField", { label: field.label })}
        className="btn slim ghost save-editor-reset"
        disabled={editing.busy || idle}
        onClick={() => editing.onReset(field)}
        type="button"
      >
        <RotateCcw aria-hidden="true" /> {localizer.message("ui.settings.reset")}
      </button>
    </span>
  );
};

const SaveFieldValue = ({ editing, field }: SaveFieldProps) => {
  const localizer = useUiLocalizer();
  const controlId = `save-field-${field.id}`;
  if (isReadOnly(field)) {
    return (
      <span className="save-editor-readonly">
        <output className="mono" id={controlId}>
          {saveValueToText(field.value)}
        </output>
        <span className="save-editor-tag">{localizer.message("ui.saves.editor.readOnly")}</span>
      </span>
    );
  }
  return (
    <SaveFieldControl
      disabled={editing.busy}
      error={editing.errors[field.id]}
      field={field}
      localizer={localizer}
      onChange={(value) => editing.onChange(field, value)}
      value={editing.values[field.id] || field.value}
    />
  );
};

const SaveFieldRow = ({ editing, field }: SaveFieldProps) => {
  const errorText = editing.errors[field.id];
  const changed = editing.isChanged(field);
  const readOnly = isReadOnly(field);
  const controlId = `save-field-${field.id}`;
  return (
    <div className={join("save-editor-field", changed && "is-changed", changed && editing.downloaded && "is-written")}>
      <div className="save-editor-field-head">
        <label htmlFor={controlId}>{field.label}</label>
        {field.description ? (
          <span className="save-editor-description" id={`save-field-description-${field.id}`}>
            {field.description}
          </span>
        ) : null}
        {readOnly ? null : (
          <SaveFieldReset changed={changed} editing={editing} field={field} idle={!(changed || errorText)} />
        )}
      </div>
      <SaveFieldValue editing={editing} field={field} />
      {field.warnings.length ? <span className="save-editor-warning">{field.warnings.join(" ")}</span> : null}
      {errorText ? (
        <span className="save-editor-field-error" id={`save-field-error-${field.id}`} role="alert">
          {errorText}
        </span>
      ) : null}
    </div>
  );
};

const SaveToggle = ({ editing, field }: SaveFieldProps) => {
  const changed = editing.isChanged(field);
  const readOnly = isReadOnly(field);
  const on = saveValueToText(editing.values[field.id] || field.value) === "true";
  const idHint = editing.detailed ? toggleIdHint(field) : "";
  return (
    <label
      className={join(
        "save-editor-toggle",
        on && "is-on",
        changed && "is-changed",
        changed && editing.downloaded && "is-written",
      )}
      title={field.description || undefined}
    >
      <input
        checked={on}
        disabled={editing.busy || readOnly}
        onChange={(event) => editing.onChange(field, String(event.currentTarget.checked))}
        type="checkbox"
      />
      <span aria-hidden="true" className="save-editor-toggle-mark" />
      <span className="save-editor-toggle-label">{field.label}</span>
      {idHint ? <span className="save-editor-toggle-id mono">{idHint}</span> : null}
    </label>
  );
};

const SaveFieldGroup = ({ editing, group }: { editing: SaveFieldEditing; group: FieldGroup }) => {
  const localizer = useUiLocalizer();
  const toggles = group.fields.filter(isFlag);
  const editableToggles = toggles.filter((field) => !isReadOnly(field));
  const rows = group.fields.filter((field) => !isFlag(field));
  const editable = group.fields.filter((field) => !isReadOnly(field)).length;
  const on = toggles.filter((field) => saveValueToText(editing.values[field.id] || field.value) === "true").length;
  return (
    <fieldset aria-label={group.id} className="save-editor-group">
      <legend className="save-editor-group-head">
        <span className="save-editor-group-title">{groupTitle(group, localizer)}</span>
        <span className="save-editor-group-count mono">
          {toggles.length && !rows.length
            ? `${on} / ${toggles.length}`
            : groupCount(editable, group.fields.length, localizer)}
        </span>
        {editableToggles.length > 1 ? (
          <GroupBulkActions
            allOn={on === toggles.length}
            busy={editing.busy}
            noneOn={on === 0}
            onSetAll={(next) => {
              for (const field of editableToggles) editing.onChange(field, String(next));
            }}
          />
        ) : null}
      </legend>
      {rows.length ? (
        <div className="save-editor-rows">
          {rows.map((field) => (
            <SaveFieldRow editing={editing} field={field} key={field.id} />
          ))}
        </div>
      ) : null}
      {toggles.length ? (
        <div className="save-editor-toggles">
          {toggles.map((field) => (
            <SaveToggle editing={editing} field={field} key={field.id} />
          ))}
        </div>
      ) : null}
    </fieldset>
  );
};

const SaveSlotTabs = ({
  activeSlot,
  editing,
  onSelectSlot,
  slots,
}: {
  activeSlot: FieldSlot;
  editing: SaveFieldEditing;
  onSelectSlot: (id: string) => void;
  slots: FieldSlot[];
}) => {
  const localizer = useUiLocalizer();
  return (
    <div aria-label={localizer.message("ui.saves.editor.saveFiles")} className="save-editor-slots" role="tablist">
      {slots.map((slot) => (
        <button
          aria-selected={slot.id === activeSlot.id}
          className="save-editor-slot"
          key={slot.id}
          onClick={() => onSelectSlot(slot.id)}
          role="tab"
          type="button"
        >
          {slotName(slot, slotTitle(slot, localizer))}
          {slot.groups.some((group) => group.fields.some(editing.isChanged)) ? (
            <span className="save-editor-slot-edited">
              <span className="sr-only">{localizer.message("ui.saves.editor.slotEdited")}</span>
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
};

/** The search box, the slot tabs, and the groups of the slot that match the search. */
const SaveFieldList = ({
  activeSlot,
  editing,
  fieldQuery,
  onFieldQueryChange,
  onSelectSlot,
  slots,
}: {
  activeSlot: FieldSlot;
  editing: SaveFieldEditing;
  fieldQuery: string;
  onFieldQueryChange: (query: string) => void;
  onSelectSlot: (id: string) => void;
  slots: FieldSlot[];
}) => {
  const localizer = useUiLocalizer();
  const visibleGroups = filterGroups(activeSlot, fieldQuery, localizer);
  return (
    <div className="save-editor-fields">
      <div className="save-editor-toolbar">
        {slots.length > 1 ? (
          <SaveSlotTabs activeSlot={activeSlot} editing={editing} onSelectSlot={onSelectSlot} slots={slots} />
        ) : null}
        <label className="save-editor-search">
          <Search aria-hidden="true" />
          <input
            aria-label={localizer.message("ui.saves.editor.findProperty")}
            className="input"
            onChange={(event) => onFieldQueryChange(event.currentTarget.value)}
            placeholder={localizer.message("ui.saves.editor.findProperty")}
            type="search"
            value={fieldQuery}
          />
        </label>
      </div>
      {visibleGroups.length ? (
        visibleGroups.map((group) => <SaveFieldGroup editing={editing} group={group} key={group.id} />)
      ) : (
        <p className="save-editor-empty" role="status">
          {localizer.message("ui.saves.editor.noMatch")}
        </p>
      )}
    </div>
  );
};

/** Step 2: the open slot's fields, by group, with a search over them. */
const SaveFieldsStep = ({
  activeSlot,
  busy,
  editing,
  error,
  errorIsFailure,
  fieldQuery,
  onDismissError,
  onFieldQueryChange,
  onSelectSlot,
  pendingCount,
  slots,
}: {
  activeSlot: FieldSlot | undefined;
  busy: boolean;
  editing: SaveFieldEditing;
  error: string;
  errorIsFailure: boolean;
  fieldQuery: string;
  onDismissError: () => void;
  onFieldQueryChange: (query: string) => void;
  onSelectSlot: (id: string) => void;
  pendingCount: number;
  slots: FieldSlot[];
}) => {
  const localizer = useUiLocalizer();
  return (
    <StepSection
      fault={!!error}
      meta={pendingCount ? localizer.message("ui.saves.editor.pending", { count: pendingCount }) : undefined}
      num="2"
      title={localizer.message("ui.saves.editor.step.fields")}
      woven={pendingCount > 0}
    >
      {activeSlot ? (
        <SaveFieldList
          activeSlot={activeSlot}
          editing={editing}
          fieldQuery={fieldQuery}
          onFieldQueryChange={onFieldQueryChange}
          onSelectSlot={onSelectSlot}
          slots={slots}
        />
      ) : (
        <p className="save-editor-empty">
          {busy ? localizer.message("ui.saves.editor.reading") : localizer.message("ui.saves.editor.chooseSupported")}
        </p>
      )}
      {error ? (
        <Notice copyDetails={errorIsFailure} level="error" onDismiss={onDismissError}>
          {error}
        </Notice>
      ) : null}
    </StepSection>
  );
};

export { groupFields, isReadOnly, SaveFieldsStep, slotName, validateSaveField };
export type { FieldErrors, FieldSlot };
