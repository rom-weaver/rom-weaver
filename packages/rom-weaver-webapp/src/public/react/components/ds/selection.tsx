import { Check, Minus } from "lucide-react";
import { Fragment, type ReactNode, useState } from "react";
import { useUiLocalizer } from "../../settings-context.tsx";
import { join } from "./cx.ts";

/**
 * Candidate-selection tree. Presentational list of files found inside an
 * archive; selectable rows invoke `onSelect`, non-selectable rows render dimmed
 * with an explanatory note. Used inside the selection modal.
 */

type SelectionItem = {
  id: string;
  name: ReactNode;
  sizeLabel?: ReactNode;
  note?: ReactNode;
  /** Archive-nesting path of the entry (e.g. "B_disc1.zip"), rendered as a sub-line for context. */
  breadcrumb?: string;
  /** Full source archive the entry came from, rendered as a sub-heading under the name. */
  subheading?: string;
  matches?: boolean;
  /** Leading glyph, drawn in a tile before the row's text. */
  icon?: ReactNode;
  /** Checked when the multi-select picker first opens. */
  defaultSelected?: boolean;
  /** Rows from the same archive are listed together under it. `parent` is the path holding it. */
  group?: { name: string; parent: string };
  selectable: boolean;
};

/* The picker row: crumb + name share the row with the size (long names wrap
   instead of forcing the dialog wider than the screen) and tags ride a meta
   line underneath. */
const SelectionRowBody = ({ item }: { item: SelectionItem }) => (
  <>
    <span className="pick-main">
      {item.breadcrumb ? <span className="pick-crumb mono">{item.breadcrumb} ›</span> : null}
      <span className="pick-name mono">{item.name}</span>
      {item.subheading || item.matches || item.note ? (
        <span className="pick-meta">
          {item.subheading ? <span className="pick-archive mono">{item.subheading}</span> : null}
          {item.matches ? <span className="tag fmt matches">matches patch</span> : null}
          {item.note ? <span className="pick-note">{item.note}</span> : null}
        </span>
      ) : null}
    </span>
    {item.sizeLabel ? <span className="pick-size mono">{item.sizeLabel}</span> : null}
  </>
);

/** The drawn tick box. The real control beside it carries the state for keyboard + SR. */
const PickBox = ({ state }: { state: "all" | "none" | "some" }) => (
  <span aria-hidden="true" className="pick-box" data-state={state}>
    {state === "all" ? <Check /> : null}
    {state === "some" ? <Minus /> : null}
  </span>
);

/** Display order only: selection and submit keep the order of `items`. */
const groupItems = (items: SelectionItem[]) => {
  const groups = new Map<string, SelectionItem[]>();
  for (const item of items) {
    const key = item.group ? `${item.group.parent}\n${item.group.name}` : "";
    const rows = groups.get(key);
    if (rows) rows.push(item);
    else groups.set(key, [item]);
  }
  return [...groups];
};

const getAllState = (selected: number, total: number) => {
  if (!selected) return "none";
  return selected === total ? "all" : "some";
};

/** Names an archive above its rows. Its checkbox picks or clears only those rows. */
const GroupHeading = ({
  disabled,
  group,
  onToggle,
  rows,
  selected,
}: {
  disabled: boolean;
  group: NonNullable<SelectionItem["group"]>;
  onToggle: (ids: string[], select: boolean) => void;
  rows: SelectionItem[];
  selected: Set<string>;
}) => {
  const localizer = useUiLocalizer();
  const ids = rows.filter((item) => item.selectable).map((item) => item.id);
  const state = getAllState(ids.filter((id) => selected.has(id)).length, ids.length);
  return (
    <label className={join("pick-group", (disabled || !ids.length) && "skip")}>
      <input
        checked={state === "all"}
        className="pick-input"
        disabled={disabled || !ids.length}
        onChange={() => onToggle(ids, state !== "all")}
        ref={(input) => {
          if (input) input.indeterminate = state === "some";
        }}
        type="checkbox"
      />
      <PickBox state={state} />
      <span className="pick-group-main mono">
        <span className="pick-group-name">{group.name}</span>
        {group.parent ? <span className="pick-group-parent">{group.parent}</span> : null}
      </span>
      <span className="pick-group-count">{localizer.message("ui.patch.fileCount", { count: rows.length })}</span>
    </label>
  );
};

const SelectionTree = ({ items, onSelect }: { items: SelectionItem[]; onSelect: (id: string) => void }) => (
  // Selectable entries are real buttons (native keyboard + focus); the rest are
  // inert dimmed rows.
  <div className="seltree picklist">
    {items.map((item) =>
      item.selectable ? (
        <button
          className={join("selnode", "selrow", "pick-row")}
          key={item.id}
          onClick={() => onSelect(item.id)}
          type="button"
        >
          {item.icon ? <span className="pick-icon">{item.icon}</span> : null}
          <SelectionRowBody item={item} />
        </button>
      ) : (
        <div className={join("selnode", "selrow", "pick-row", "skip", "off")} key={item.id}>
          <SelectionRowBody item={item} />
        </div>
      ),
    )}
  </div>
);

/**
 * Multi-select candidate list: selectable rows are checkboxes (selection order is preserved) and a
 * confirm button submits the chosen ids. Used when a source exposes several patches that may each be
 * added to the patch stack.
 */
/** Off-by-default switch that replaces the picked entries with the whole source. */
type KeepSourceOption = { label: string; onSubmit: () => void; submitLabel: string };

const SelectionCheckList = ({
  disabled,
  items,
  keepSource,
  onCancel,
  onSelectionChange,
  onSubmit,
  renderSubmit,
  submitLabel,
}: {
  disabled?: boolean;
  items: SelectionItem[];
  keepSource?: KeepSourceOption;
  onCancel?: () => void;
  /** Runs with the new ids each time the user changes the selection. */
  onSelectionChange?: (ids: string[]) => void;
  onSubmit: (ids: string[]) => void;
  /** Places the submit button in the caller's own layout, below the list. */
  renderSubmit?: (submit: ReactNode, selectedIds: string[]) => ReactNode;
  submitLabel?: (count: number) => string;
}) => {
  const [keeping, setKeeping] = useState(false);
  const selectableItems = items.filter((item) => item.selectable);
  const selectableIds = selectableItems.map((item) => item.id);
  const localizer = useUiLocalizer();
  const defaultIds = selectableItems.filter((item) => item.defaultSelected).map((item) => item.id);
  const initialSelectedIds = defaultIds;
  // `items` is a fresh array on every parent render, and the hosting form re-renders on every
  // background progress tick, so keying the reset on identity wiped the user's unchecks the instant
  // anything else moved. The candidate set's CONTENT is what decides whether this is a new picker.
  const candidateKey = selectableItems.map((item) => `${item.defaultSelected ? "*" : ""}${item.id}`).join("|");
  const [selection, setSelection] = useState({ ids: initialSelectedIds, key: candidateKey });
  // Documented React "adjust state when props change" pattern: re-seed during render (not in an
  // effect) so a genuinely new candidate set never paints one frame with the old selection.
  if (selection.key !== candidateKey) setSelection({ ids: initialSelectedIds, key: candidateKey });
  const selectedIds = selection.key === candidateKey ? selection.ids : initialSelectedIds;
  // An archive can list tens of thousands of files. A row MUST NOT scan the id list itself.
  const selected = new Set(selectedIds);
  const allSelected = selectableIds.length > 0 && selectableIds.every((id) => selected.has(id));
  const setSelectedIds = (ids: string[]) => {
    setSelection({ ids, key: candidateKey });
    onSelectionChange?.(ids);
  };
  const setRowsSelected = (ids: string[], select: boolean) => {
    const rows = new Set(ids);
    setSelectedIds(
      select
        ? [...selectedIds, ...ids.filter((id) => !selected.has(id))]
        : selectedIds.filter((value) => !rows.has(value)),
    );
  };
  const toggleAll = () => setSelectedIds(allSelected ? [] : selectableIds);
  const submit = (
    <button
      className="btn primary selconfirm"
      disabled={disabled || !selectedIds.length}
      onClick={() => onSubmit(selectedIds)}
      type="button"
    >
      {submitLabel
        ? submitLabel(selectedIds.length)
        : localizer.messageCount("ui.selection.addSelected", selectedIds.length)}
    </button>
  );
  return (
    <div className="selcheckwrap">
      {selectableItems.length > 1 ? (
        <div className="selhead">
          <button className="selall" disabled={keeping} onClick={toggleAll} type="button">
            <PickBox state={getAllState(selectedIds.length, selectableItems.length)} />
            {localizer.message(allSelected ? "ui.selection.clearAll" : "ui.selection.selectAll")}
          </button>
          <span className="selcount">
            {localizer.message("ui.selection.count", { selected: selectedIds.length, total: selectableItems.length })}
          </span>
        </div>
      ) : null}
      <div className="seltree picklist">
        {groupItems(items).map(([key, rows]) => {
          const group = rows[0]?.group;
          return (
            <Fragment key={key}>
              {group ? (
                <GroupHeading
                  disabled={keeping}
                  group={group}
                  onToggle={setRowsSelected}
                  rows={rows}
                  selected={selected}
                />
              ) : null}
              <div className={group ? "pick-group-rows" : "pick-rows"}>
                {rows.map((item) =>
                  item.selectable ? (
                    // The checkbox stays real but visually hidden (.pick-input) for
                    // keyboard + SR; the drawn box shows its state.
                    <label
                      className={join("selnode", "selrow", "selcheck", "pick-row", keeping && "skip")}
                      key={item.id}
                    >
                      <input
                        checked={selected.has(item.id)}
                        className="pick-input"
                        disabled={keeping}
                        onChange={() => setRowsSelected([item.id], !selected.has(item.id))}
                        type="checkbox"
                      />
                      <PickBox state={selected.has(item.id) ? "all" : "none"} />
                      <SelectionRowBody item={item} />
                    </label>
                  ) : (
                    <div className={join("selnode", "selrow", "pick-row", "skip", "off")} key={item.id}>
                      <SelectionRowBody item={item} />
                    </div>
                  ),
                )}
              </div>
            </Fragment>
          );
        })}
      </div>
      {keepSource ? (
        <label className="selkeep">
          <input
            aria-checked={keeping}
            checked={keeping}
            onChange={(event) => setKeeping(event.currentTarget.checked)}
            role="switch"
            type="checkbox"
          />
          <span>{keepSource.label}</span>
        </label>
      ) : null}
      <div className="selfoot">
        {onCancel ? (
          <button className="btn ghost" onClick={onCancel} type="button">
            {localizer.message("ui.common.cancel")}
          </button>
        ) : null}
        {keeping && keepSource ? (
          <button className="btn primary selconfirm" disabled={disabled} onClick={keepSource.onSubmit} type="button">
            {keepSource.submitLabel}
          </button>
        ) : renderSubmit ? null : (
          submit
        )}
      </div>
      {renderSubmit?.(submit, selectedIds)}
    </div>
  );
};

export { SelectionCheckList, type SelectionItem, SelectionTree };
