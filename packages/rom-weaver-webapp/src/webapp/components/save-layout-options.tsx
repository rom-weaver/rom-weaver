import { FileUp } from "lucide-react";
import { useRef } from "react";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { DropdownSelect } from "../../public/react/components/ds/dropdown-select.tsx";
import { OutputField } from "../../public/react/components/ds/output-card.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import {
  isRomSystem,
  SAVE_SIZES,
  SAVE_SYSTEMS,
  takesSwapWords,
  takesTemplate,
  type SaveConvertChoices,
  type SaveLayoutOption,
} from "../save-convert-options.ts";

/** Picks one companion file, such as the ROM a GameShark SP save names. */
const CompanionField = ({
  accept,
  disabled,
  file,
  id,
  label,
  onChange,
}: {
  accept?: string;
  disabled: boolean;
  file: File | null;
  id: string;
  label: string;
  onChange: (file: File | null) => void;
}) => {
  const localizer = useUiLocalizer();
  const inputRef = useRef<HTMLInputElement | null>(null);
  return (
    <OutputField label={label}>
      <div className="msu1-pick">
        <button
          aria-label={file ? `${label}: ${file.name}` : label}
          className="btn slim ghost"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          type="button"
        >
          <FileUp aria-hidden="true" />
          {file ? <span className="mono">{file.name}</span> : localizer.message("ui.saves.convert.chooseFile")}
        </button>
      </div>
      <input
        accept={accept}
        aria-hidden="true"
        className="sr-only"
        hidden
        id={id}
        onChange={(event) => {
          onChange(event.currentTarget.files?.[0] ?? null);
          event.currentTarget.value = "";
        }}
        ref={inputRef}
        tabIndex={-1}
        type="file"
      />
    </OutputField>
  );
};

const CheckOption = ({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  disabled: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) => (
  <label className="checkrow">
    <input
      checked={checked}
      disabled={disabled}
      onChange={(event) => onChange(event.currentTarget.checked)}
      type="checkbox"
    />
    <span>{label}</span>
  </label>
);

type ChoiceFieldProps = {
  choices: SaveConvertChoices;
  disabled: boolean;
  onChange: (update: Partial<SaveConvertChoices>) => void;
};

const SystemField = ({ choices, disabled, onChange }: ChoiceFieldProps) => {
  const localizer = useUiLocalizer();
  const systemLabel = localizer.message("ui.saves.convert.system");
  return (
    <OutputField label={systemLabel}>
      <DropdownSelect
        aria-label={systemLabel}
        className="select"
        disabled={disabled}
        // A companion file belongs to one system.
        onChange={(event) =>
          onChange({
            rom: null,
            system: SAVE_SYSTEMS.find((option) => option.id === event.currentTarget.value)?.id ?? null,
            template: null,
          })
        }
        value={choices.system ?? ""}
      >
        <option value="">{localizer.message("ui.saves.convert.chooseSystem")}</option>
        {SAVE_SYSTEMS.map((option) => (
          <option key={option.id} value={option.id}>
            {localizer.message(option.labelId)}
          </option>
        ))}
      </DropdownSelect>
    </OutputField>
  );
};

const SizeField = ({ choices, disabled, onChange }: ChoiceFieldProps) => {
  const localizer = useUiLocalizer();
  const sizeLabel = localizer.message("ui.saves.convert.size");
  return (
    <OutputField label={sizeLabel}>
      <DropdownSelect
        aria-label={sizeLabel}
        className="select"
        disabled={disabled}
        onChange={(event) => onChange({ size: Number(event.currentTarget.value) || null })}
        value={choices.size ?? ""}
      >
        <option value="">{localizer.message("ui.saves.convert.keepSize")}</option>
        {SAVE_SIZES.map((size) => (
          <option key={size} value={size}>
            {formatByteSize(size, "binary")}
          </option>
        ))}
      </DropdownSelect>
    </OutputField>
  );
};

/** The options the chosen layout takes, shared by the converter and the editor's output step. */
export const SaveLayoutOptions = ({
  choices,
  disabled,
  idPrefix,
  layout,
  onChange,
}: ChoiceFieldProps & {
  /** Tells the file inputs of two mounted forms apart. */
  idPrefix: string;
  layout: SaveLayoutOption;
}) => {
  const localizer = useUiLocalizer();
  const system = layout.system ? choices.system : null;
  return (
    <>
      {layout.system ? <SystemField choices={choices} disabled={disabled} onChange={onChange} /> : null}
      {layout.size ? <SizeField choices={choices} disabled={disabled} onChange={onChange} /> : null}
      {layout.size && choices.size !== null ? (
        <CheckOption
          checked={choices.truncate}
          disabled={disabled}
          label={localizer.message("ui.saves.convert.truncate")}
          onChange={(truncate) => onChange({ truncate })}
        />
      ) : null}
      {layout.rom ? (
        <CompanionField
          accept=".gba,.agb,application/octet-stream"
          disabled={disabled}
          file={choices.rom}
          id={`${idPrefix}-rom`}
          label={localizer.message("ui.saves.convert.rom")}
          onChange={(rom) => onChange({ rom })}
        />
      ) : null}
      {isRomSystem(system) ? (
        <CompanionField
          accept=".md,.gen,.smd,.bin,.32x,application/octet-stream"
          disabled={disabled}
          file={choices.rom}
          id={`${idPrefix}-system-rom`}
          label={localizer.message("ui.saves.convert.genesisRom")}
          onChange={(rom) => onChange({ rom })}
        />
      ) : null}
      {takesTemplate(layout, system) ? (
        <CompanionField
          disabled={disabled}
          file={choices.template}
          id={`${idPrefix}-template`}
          label={localizer.message(
            layout.template === "required" ? "ui.saves.convert.template" : "ui.saves.convert.templateOptional",
          )}
          onChange={(template) => onChange({ template })}
        />
      ) : null}
      {takesSwapWords(layout, system) ? (
        <CheckOption
          checked={choices.swapWords}
          disabled={disabled}
          label={localizer.message("ui.saves.convert.swapWords")}
          onChange={(swapWords) => onChange({ swapWords })}
        />
      ) : null}
      {layout.splitPaks ? (
        <CheckOption
          checked={choices.splitPaks}
          disabled={disabled}
          label={localizer.message("ui.saves.convert.splitPaks")}
          onChange={(splitPaks) => onChange({ splitPaks })}
        />
      ) : null}
    </>
  );
};
