import { useAnyFileAccept } from "./use-any-file-accept.ts";
import { useId, useRef } from "react";
import { areAlphaToolsEnabled } from "../../lib/alpha-tools.ts";
import { DropdownSelect } from "./components/ds/dropdown-select.tsx";
import { InfoPopover } from "./components/ds/layout.tsx";
import { holdToPressProps } from "./emulator-hold-to-press.ts";
import type { MenuRow, MenuTab } from "./emulator-menu-features.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import { useServerAddFiles } from "./use-server-add-files.tsx";

/** Takes a save or a save state from this device. With alpha tools on, a server that is set up offers its files too. */
const FileButton = ({ text, disabled, onFile }: { text: string; disabled: boolean; onFile: (file: File) => void }) => {
  const accept = useAnyFileAccept();
  const inputRef = useRef<HTMLInputElement>(null);
  const server = useServerAddFiles(inputRef, {
    multiple: false,
    onPick: ([file]) => {
      if (file) onFile(file);
    },
  });
  return (
    <>
      <label className="btn slim emulator-menu-file" data-disabled={disabled || undefined}>
        <span>{text}</span>
        <input
          accept={accept}
          className="sr-only"
          disabled={disabled}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            // The same file can be picked again.
            event.currentTarget.value = "";
            if (file) onFile(file);
          }}
          onClick={(event) => {
            if (areAlphaToolsEnabled()) server.onClick(event);
          }}
          ref={inputRef}
          type="file"
        />
      </label>
      {server.dialog}
    </>
  );
};

const RowControl = ({
  row,
  id,
  disabled,
  onOpenTab,
}: {
  row: MenuRow;
  id: string;
  disabled: boolean;
  onOpenTab: (tab: MenuTab) => void;
}) => {
  const localizer = useUiLocalizer();
  const { control } = row;
  switch (control.kind) {
    case "toggle":
      // The app's switch is smaller than a touch target. Its label takes the press around it.
      return (
        <label className="emulator-switch">
          <input
            aria-checked={control.checked}
            checked={control.checked}
            disabled={disabled}
            id={id}
            onChange={(event) => control.onChange(event.currentTarget.checked)}
            role="switch"
            type="checkbox"
          />
        </label>
      );
    case "select":
      return (
        <DropdownSelect
          className="select"
          disabled={disabled}
          id={id}
          onChange={(event) => control.onChange(event.currentTarget.value)}
          value={control.value}
        >
          {control.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </DropdownSelect>
      );
    case "range":
      return (
        <input
          disabled={disabled}
          id={id}
          max="100"
          min="0"
          onChange={(event) => control.onChange(Number(event.currentTarget.value))}
          type="range"
          value={control.value}
        />
      );
    case "hold":
      return (
        <button
          className="btn slim emulator-hold"
          disabled={disabled}
          {...holdToPressProps(control.onHold)}
          type="button"
        >
          {control.text}
        </button>
      );
    case "file":
      return <FileButton disabled={disabled} onFile={control.onFile} text={control.text} />;
    case "open":
      return (
        <button className="btn slim" onClick={() => onOpenTab(control.tab)} type="button">
          {localizer.message("ui.player.open")}
        </button>
      );
    default:
      return (
        <button
          className="btn slim"
          disabled={disabled}
          onClick={(event) => control.onClick(event.detail > 0)}
          type="button"
        >
          {control.text}
        </button>
      );
  }
};

/** These controls take their name from the row's label. */
const FIELD_KINDS = new Set(["toggle", "select", "range"]);

const MenuRowView = ({
  row,
  stopped,
  onOpenTab,
}: {
  row: MenuRow;
  stopped: boolean;
  onOpenTab: (tab: MenuTab) => void;
}) => {
  const localizer = useUiLocalizer();
  const id = useId();
  const name = (
    <>
      {row.label}
      {row.note ? <small>{row.note}</small> : null}
    </>
  );
  return (
    <div className="emulator-menu-row" data-kind={row.control.kind}>
      <span className="emulator-menu-name">
        {FIELD_KINDS.has(row.control.kind) ? <label htmlFor={id}>{name}</label> : <span>{name}</span>}
        {row.info ? (
          <InfoPopover title={localizer.message("ui.settings.aboutField", { label: row.label })}>
            {row.info}
          </InfoPopover>
        ) : null}
      </span>
      <RowControl disabled={stopped && row.needsGame === true} id={id} onOpenTab={onOpenTab} row={row} />
    </div>
  );
};

/** Rows under their headings, in the order given. */
const MenuRows = ({
  rows,
  stopped,
  onOpenTab,
}: {
  rows: readonly MenuRow[];
  stopped: boolean;
  onOpenTab: (tab: MenuTab) => void;
}) => {
  const groups = [...new Set(rows.map((row) => row.group ?? ""))];
  return groups.map((group) => (
    <div key={group}>
      {group ? <h4>{group}</h4> : null}
      {rows
        .filter((row) => (row.group ?? "") === group)
        .map((row) => (
          <MenuRowView key={row.key} onOpenTab={onOpenTab} row={row} stopped={stopped} />
        ))}
    </div>
  ));
};

export { MenuRows };
