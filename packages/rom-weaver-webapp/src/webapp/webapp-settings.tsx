import { useEffect, useState, type ReactNode } from "react";
import { isCompressionCodecFieldKey } from "../lib/compression/codec-fields.ts";
import type { MessageId } from "../presentation/localization/catalog.ts";
import type { Localizer } from "../presentation/localization/index.ts";
import { CodecCombobox } from "../public/react/components/ds/codec-combobox.tsx";
import { CompressInfoContent } from "../public/react/components/ds/compress-panel.tsx";
import { RemoteServerSettings } from "../public/react/remote-server-settings.tsx";
import { DropdownSelect } from "../public/react/components/ds/dropdown-select.tsx";
import { COMPRESSION_PROFILE_FIELD_INFO } from "../public/react/compress-options.ts";
import { ACCENTS } from "./accent.ts";
import { useAdvancedSettings } from "./advanced-settings.ts";
import { runAppearanceTransition } from "./appearance-transition.ts";
import { EmulatorSettingsSection } from "./components/emulator-settings.tsx";
import { InfoToggle } from "./components/info-toggle.tsx";
import { THEME_CHOICES } from "./components/menu-tools.tsx";
import { useUiLocalizer } from "../public/react/settings-context.tsx";
import type { IdentifyPackGroupState } from "../platform/browser/identify-packs.ts";
import { useTheme, type ThemePreference } from "./theme.ts";
import type {
  SettingsChoiceOption,
  SettingsDraftState,
  SettingsFieldKey,
  SettingsUiState,
} from "./settings/settings-state.ts";
import {
  ADVANCED_SETTINGS_FIELDS,
  getDefaultThreads,
  getSettingsFieldDefaultValue,
  getSettingsFieldMax,
  getSettingsFieldMin,
  getSettingsChoiceLabel,
  getSettingsFieldLabel,
  getSettingsFieldPlaceholder,
  getSettingsFieldSuggestion,
  getSettingsUiState,
  isSettingsFieldDisabled,
  SETTINGS_FIELD_ID_TO_KEY,
  SETTINGS_FIELD_METADATA,
  SETTINGS_PANEL_SECTIONS,
  SETTINGS_PANEL_FIELD_ORDER,
  settingsGroupId,
} from "./settings/settings-state.ts";
import type { ValidationState } from "./webapp-state-types.ts";

/**
 * The settings panel uses shared field metadata to render grouped controls and validation feedback.
 */

type SettingsFieldShared = {
  draftSettings: SettingsDraftState;
  uiState: SettingsUiState;
  validation: ValidationState;
  onDraftChange: (field: SettingsFieldKey, value: string | boolean) => void;
};

type SettingsPanelProps = Omit<SettingsFieldShared, "uiState"> & {
  // Derived from `draftSettings` when omitted: keeping the derivation in here is
  // what lets the panel's whole metadata graph stay off the shared entry chunk.
  uiState?: SettingsUiState;
};

type FieldRenderProps = SettingsFieldShared & {
  fieldKey: SettingsFieldKey;
};

const DEFAULT_PLACEHOLDER_KINDS = new Set(["number", "text"]);
const TOGGLE_KINDS = new Set(["checkbox", "choice-checkbox"]);

const isInvalid = (validation: ValidationState, id: string) =>
  validation.invalidFields.includes(id) ? { "aria-invalid": true as const } : {};

const getDefaultValueString = (fieldKey: SettingsFieldKey): string => {
  const defaultValue = getSettingsFieldDefaultValue(fieldKey);
  return defaultValue === undefined || defaultValue === null ? "" : String(defaultValue);
};

/** Fields where empty is a choice of its own, so a server's default shows as an editable value. */
const EMPTY_IS_A_CHOICE: ReadonlySet<SettingsFieldKey> = new Set<SettingsFieldKey>(["fileNameReplaceChar"]);
const shouldRenderDefaultAsPlaceholder = (fieldKey: SettingsFieldKey): boolean =>
  DEFAULT_PLACEHOLDER_KINDS.has(SETTINGS_FIELD_METADATA[fieldKey].kind) &&
  !EMPTY_IS_A_CHOICE.has(fieldKey) &&
  getDefaultValueString(fieldKey) !== "";

const cleanDefaultOptionLabel = (label: string): string => label.replace(/\s*\([^)]*default[^)]*\)\s*/i, "").trim();
const formatDefaultLabel = (label: string, localizer: Localizer): string =>
  localizer.message("ui.settings.defaultOption", { label: cleanDefaultOptionLabel(label) || label });

const getDefaultPlaceholderValue = (fieldKey: SettingsFieldKey, localizer: Localizer): string => {
  if (fieldKey === "threads") return `auto (${getDefaultThreads()})`;
  const field = SETTINGS_FIELD_METADATA[fieldKey];
  const defaultValue = getDefaultValueString(fieldKey);
  const option = field.options?.find((candidate) => candidate.value === defaultValue);
  return formatDefaultLabel(option ? getSettingsChoiceLabel(option, localizer) : defaultValue, localizer);
};

const getSelectOptionLabel = (
  fieldKey: SettingsFieldKey,
  option: SettingsChoiceOption,
  localizer: Localizer,
): string => {
  const label = getSettingsChoiceLabel(option, localizer);
  return option.value === getDefaultValueString(fieldKey) ? formatDefaultLabel(label, localizer) : label;
};

const getFieldPlaceholder = (
  fieldKey: SettingsFieldKey,
  draftSettings: SettingsDraftState,
  uiState: SettingsUiState,
  localizer: Localizer,
): string | undefined =>
  shouldRenderDefaultAsPlaceholder(fieldKey)
    ? getDefaultPlaceholderValue(fieldKey, localizer)
    : getSettingsFieldPlaceholder(fieldKey, draftSettings, uiState);

const handleSettingsEvent = (
  target: HTMLInputElement | HTMLSelectElement,
  onDraftChange: SettingsPanelProps["onDraftChange"],
) => {
  const fieldKey = SETTINGS_FIELD_ID_TO_KEY[target.id];
  if (!fieldKey) return;
  const field = SETTINGS_FIELD_METADATA[fieldKey];
  if (field.kind === "checkbox") {
    onDraftChange(fieldKey, (target as HTMLInputElement).checked);
    return;
  }
  if (field.kind === "choice-checkbox") {
    const checked = (target as HTMLInputElement).checked;
    onDraftChange(fieldKey, checked ? field.checkedValue || "" : field.uncheckedValue || "");
    return;
  }
  if (target.value === "" && shouldRenderDefaultAsPlaceholder(fieldKey)) {
    onDraftChange(fieldKey, getDefaultValueString(fieldKey));
    return;
  }
  onDraftChange(fieldKey, target.value);
};

const getResolvedFieldValue = (fieldKey: SettingsFieldKey, draftSettings: SettingsDraftState): string => {
  const value = draftSettings[fieldKey];
  if (value === undefined || value === null) return getDefaultValueString(fieldKey);
  return String(value);
};

const getFieldValue = (fieldKey: SettingsFieldKey, draftSettings: SettingsDraftState): string => {
  const value = getResolvedFieldValue(fieldKey, draftSettings);
  return shouldRenderDefaultAsPlaceholder(fieldKey) && value === getDefaultValueString(fieldKey) ? "" : value;
};

const getCheckboxValue = (fieldKey: SettingsFieldKey, draftSettings: SettingsDraftState): boolean => {
  const value = draftSettings[fieldKey];
  if (typeof value === "boolean") return value;
  return Boolean(getSettingsFieldDefaultValue(fieldKey));
};

const getChoiceCheckboxValue = (fieldKey: SettingsFieldKey, draftSettings: SettingsDraftState): string => {
  const value = draftSettings[fieldKey];
  if (typeof value === "string") return value;
  return String(getSettingsFieldDefaultValue(fieldKey));
};

const renderFieldInfo = (
  fieldKey: SettingsFieldKey,
  draftSettings: SettingsDraftState,
  uiState: SettingsUiState,
  localizer: Localizer,
) => {
  const suggestion = getSettingsFieldSuggestion(fieldKey, draftSettings, uiState, localizer);
  if (!suggestion) return null;
  const label = getSettingsFieldLabel(fieldKey, localizer);
  const content =
    fieldKey === "compressionProfile" ? <CompressInfoContent info={COMPRESSION_PROFILE_FIELD_INFO} /> : suggestion;
  return (
    <InfoToggle
      ariaLabel={localizer.message("ui.settings.aboutField", { label })}
      portalPanel
      title={localizer.message("ui.settings.aboutField", { label })}
    >
      {content}
    </InfoToggle>
  );
};

/**
 * Radio swatches show every accent color without depending on native select-option styling.
 * The first radio carries the field ID so the row label targets it.
 */
const AccentPicker = ({ fieldKey, draftSettings, uiState, onDraftChange }: FieldRenderProps) => {
  const localizer = useUiLocalizer();
  const field = SETTINGS_FIELD_METADATA[fieldKey];
  const disabled = isSettingsFieldDisabled(fieldKey, draftSettings, uiState);
  const value = getFieldValue(fieldKey, draftSettings) || getDefaultValueString(fieldKey);
  const selected = ACCENTS.find((accent) => accent.value === value);
  return (
    <span aria-label={getSettingsFieldLabel(fieldKey, localizer)} className="accent-picker" role="radiogroup">
      {ACCENTS.map((accent, index) => (
        <label className="accent-chip" key={accent.value} title={accent.label}>
          <input
            aria-label={accent.label}
            checked={value === accent.value}
            disabled={disabled}
            id={index === 0 ? field.id : undefined}
            name={field.id}
            onChange={() => onDraftChange(fieldKey, accent.value)}
            type="radio"
            value={accent.value}
          />
          <span aria-hidden="true" className="accent-chip-dot" style={{ background: accent.swatch }} />
        </label>
      ))}
      <span className="accent-name">{selected ? getSelectOptionLabel(fieldKey, selected, localizer) : value}</span>
    </span>
  );
};

const ThemeSetting = () => {
  const localizer = useUiLocalizer();
  const { preference, setPreference, theme } = useTheme();
  const selected = THEME_CHOICES.find((choice) => choice.value === preference);
  /* The same three marks as the top bar's theme menu, so Match system reads
     as the badged icon in both places. It commits at once, like the menu. */
  return (
    <div className="setrow">
      <span className="slabel">
        <span id="settings-theme-label">{localizer.message("settings.theme")}</span>
      </span>
      <span className="sctl">
        <span className="theme-picker">
          <fieldset aria-labelledby="settings-theme-label" className="seg seg-fit" id="settings-theme">
            {THEME_CHOICES.map((choice) => {
              const name = localizer.message(choice.label);
              return (
                <button
                  aria-label={name}
                  aria-pressed={choice.value === preference}
                  className="seg-btn"
                  data-theme-choice={choice.value}
                  key={choice.value}
                  onClick={(event) => {
                    const next: ThemePreference = choice.value;
                    runAppearanceTransition(() => setPreference(next), "theme", event.currentTarget);
                  }}
                  title={name}
                  type="button"
                >
                  {choice.icon(localizer, theme)}
                </button>
              );
            })}
          </fieldset>
          <span className="theme-picker-name">{selected ? localizer.message(selected.label) : null}</span>
        </span>
      </span>
    </div>
  );
};

type FieldControlParts = { disabled: boolean; localizer: ReturnType<typeof useUiLocalizer>; props: FieldRenderProps };

const renderSelectControl = ({ disabled, localizer, props }: FieldControlParts) => {
  const { fieldKey, draftSettings, uiState, validation, onDraftChange } = props;
  const field = SETTINGS_FIELD_METADATA[fieldKey];
  const placeholder = getFieldPlaceholder(fieldKey, draftSettings, uiState, localizer);
  const value = getFieldValue(fieldKey, draftSettings);
  return (
    <DropdownSelect
      className={value === "" && placeholder ? "select settings-placeholder-value" : "select"}
      disabled={disabled}
      id={field.id}
      onChange={(event) => handleSettingsEvent(event.currentTarget, onDraftChange)}
      value={value}
      {...isInvalid(validation, field.id)}
    >
      {placeholder ? <option value="">{placeholder}</option> : null}
      {(field.options || []).map((option) => (
        <option key={`${field.id}-${option.value}`} value={option.value}>
          {getSelectOptionLabel(fieldKey, option, localizer)}
        </option>
      ))}
    </DropdownSelect>
  );
};

const renderInputControl = ({ disabled, localizer, props }: FieldControlParts) => {
  const { fieldKey, draftSettings, uiState, validation, onDraftChange } = props;
  const field = SETTINGS_FIELD_METADATA[fieldKey];
  const inputType = field.kind === "number" && fieldKey !== "threads" ? "number" : "text";
  const placeholder = getFieldPlaceholder(fieldKey, draftSettings, uiState, localizer);
  const value = getFieldValue(fieldKey, draftSettings);
  const className = value === "" && placeholder ? "input mono settings-placeholder-value" : "input mono";
  if (field.kind === "text" && isCompressionCodecFieldKey(fieldKey)) {
    return (
      <CodecCombobox
        disabled={disabled}
        forceInvalid={validation.invalidFields.includes(field.id)}
        id={field.id}
        inputClassName={className}
        label={getSettingsFieldLabel(fieldKey, localizer)}
        multiple={fieldKey === "chdCreateCdCodecs" || fieldKey === "chdCreateDvdCodecs"}
        onChange={(nextValue) => onDraftChange(fieldKey, nextValue)}
        options={field.codecOptions || []}
        placeholder={placeholder}
        suggestions={field.codecSuggestions}
        value={value}
      />
    );
  }
  return (
    <input
      className={className}
      disabled={disabled}
      id={field.id}
      max={inputType === "number" ? getSettingsFieldMax(fieldKey, draftSettings, uiState) : undefined}
      min={inputType === "number" ? getSettingsFieldMin(fieldKey, draftSettings, uiState) : undefined}
      onChange={(event) => handleSettingsEvent(event.currentTarget, onDraftChange)}
      placeholder={placeholder}
      step={inputType === "number" ? field.step : undefined}
      type={inputType}
      value={value}
      {...isInvalid(validation, field.id)}
    />
  );
};

/** The control element (select / text / number input) for a non-toggle field. */
const FieldControl = (props: FieldRenderProps) => {
  const { fieldKey, draftSettings, uiState, validation, onDraftChange } = props;
  const localizer = useUiLocalizer();
  const disabled = isSettingsFieldDisabled(fieldKey, draftSettings, uiState);
  if (fieldKey === "accent") {
    return (
      <AccentPicker
        draftSettings={draftSettings}
        fieldKey={fieldKey}
        onDraftChange={onDraftChange}
        uiState={uiState}
        validation={validation}
      />
    );
  }
  const parts = { disabled, localizer, props };
  return SETTINGS_FIELD_METADATA[fieldKey].kind === "select" ? renderSelectControl(parts) : renderInputControl(parts);
};

const SettingsRow = (props: FieldRenderProps) => {
  const localizer = useUiLocalizer();
  const field = SETTINGS_FIELD_METADATA[props.fieldKey];
  return (
    <div className="setrow">
      <span className="slabel">
        <label htmlFor={field.id}>{getSettingsFieldLabel(props.fieldKey, localizer)}</label>
        {renderFieldInfo(props.fieldKey, props.draftSettings, props.uiState, localizer)}
      </span>
      <span className="sctl">
        <FieldControl {...props} />
      </span>
    </div>
  );
};

const SettingsToggle = ({ fieldKey, draftSettings, uiState, onDraftChange }: FieldRenderProps) => {
  const localizer = useUiLocalizer();
  const field = SETTINGS_FIELD_METADATA[fieldKey];
  const disabled = isSettingsFieldDisabled(fieldKey, draftSettings, uiState);
  const checked =
    field.kind === "choice-checkbox"
      ? getChoiceCheckboxValue(fieldKey, draftSettings) === field.checkedValue
      : getCheckboxValue(fieldKey, draftSettings);
  return (
    <div className="slabel">
      <label className="popt opt">
        <input
          checked={checked}
          disabled={disabled}
          id={field.id}
          onChange={(event) => handleSettingsEvent(event.currentTarget, onDraftChange)}
          type="checkbox"
        />
        {getSettingsFieldLabel(fieldKey, localizer)}
      </label>
      {renderFieldInfo(fieldKey, draftSettings, uiState, localizer)}
    </div>
  );
};

const SettingsRange = ({ fieldKey, draftSettings, uiState, validation, onDraftChange }: FieldRenderProps) => {
  const localizer = useUiLocalizer();
  const field = SETTINGS_FIELD_METADATA[fieldKey];
  const scaleLabels = field.scaleLabels || [];
  const current = scaleLabels[uiState.compressionProfileIndex] || "";
  return (
    <div className="srange">
      <div className="srange-head">
        <span className="srange-label">
          <label htmlFor={field.id}>{getSettingsFieldLabel(fieldKey, localizer)}</label>
          {renderFieldInfo(fieldKey, draftSettings, uiState, localizer)}
        </span>
        <span className="v">{current}</span>
      </div>
      <input
        aria-valuetext={current || undefined}
        id={field.id}
        max={getSettingsFieldMax(fieldKey, draftSettings, uiState)}
        min={getSettingsFieldMin(fieldKey, draftSettings, uiState)}
        onChange={(event) => handleSettingsEvent(event.currentTarget, onDraftChange)}
        onInput={(event) => handleSettingsEvent(event.currentTarget, onDraftChange)}
        step={field.step}
        type="range"
        value={uiState.compressionProfileIndex}
        {...isInvalid(validation, field.id)}
      />
      <div aria-hidden="true" className="srange-scale">
        {scaleLabels.map((label) => (
          <span key={`${field.id}-${label}`}>{label}</span>
        ))}
      </div>
    </div>
  );
};

const SettingsGroup = ({
  advanced,
  section,
  draftSettings,
  uiState,
  validation,
  onDraftChange,
}: {
  advanced: boolean;
  section: { fields: SettingsFieldKey[]; title: string; titleId?: MessageId };
} & SettingsFieldShared) => {
  const localizer = useUiLocalizer();
  const shared = { draftSettings, onDraftChange, uiState, validation };
  const fields = section.fields.filter(
    (fieldKey) =>
      SETTINGS_PANEL_FIELD_ORDER.includes(fieldKey) &&
      SETTINGS_FIELD_METADATA[fieldKey].kind !== "hidden" &&
      (advanced || !ADVANCED_SETTINGS_FIELDS.has(fieldKey)),
  );
  if (!fields.length) return null;
  const toggles = fields.filter((fieldKey) => TOGGLE_KINDS.has(SETTINGS_FIELD_METADATA[fieldKey].kind));
  const rows = fields.filter((fieldKey) => !TOGGLE_KINDS.has(SETTINGS_FIELD_METADATA[fieldKey].kind));
  return (
    <div className="setgroup" id={settingsGroupId(section.title)}>
      <div className="gtitle">{section.titleId ? localizer.message(section.titleId) : section.title}</div>
      {section.title === "Webapp" ? <ThemeSetting /> : null}
      {rows.map((fieldKey) =>
        SETTINGS_FIELD_METADATA[fieldKey].kind === "range" ? (
          <SettingsRange fieldKey={fieldKey} key={fieldKey} {...shared} />
        ) : (
          <SettingsRow fieldKey={fieldKey} key={fieldKey} {...shared} />
        ),
      )}
      {toggles.length ? (
        <div className="setchecks">
          {toggles.map((fieldKey) => (
            <SettingsToggle fieldKey={fieldKey} key={fieldKey} {...shared} />
          ))}
        </div>
      ) : null}
    </div>
  );
};

/**
 * Optional ROM databases are opt-in. An unticked group is never downloaded in
 * the background, but an identify run still fetches any single pack it needs on
 * demand - ticking a group only decides what is kept for offline use. Unticking
 * deletes what that group cached.
 */
const IdentifyPackSettings = () => {
  const localizer = useUiLocalizer();
  const [groups, setGroups] = useState<IdentifyPackGroupState[] | null>(null);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void import("../platform/browser/identify-packs.ts")
      .then(({ getIdentifyPackGroupState }) => getIdentifyPackGroupState())
      .then((state) => {
        if (active) setGroups(state);
      })
      .catch(() => {
        if (active) setGroups([]);
      });
    return () => {
      active = false;
    };
  }, []);
  if (!groups?.length) return null;
  // Ticking downloads the group now, at normal priority, because the user is
  // waiting on the choice they just made. Unticking removes it and its bytes.
  const toggle = async (group: IdentifyPackGroupState, wanted: boolean) => {
    setBusy((current) => ({ ...current, [group.id]: true }));
    setError(null);
    try {
      const { getIdentifyPackGroupState, installIdentifyPackGroup, setIdentifyPackGroupWanted } =
        await import("../platform/browser/identify-packs.ts");
      if (wanted) {
        await installIdentifyPackGroup(group.id);
        setGroups(await getIdentifyPackGroupState());
      } else {
        setGroups(await setIdentifyPackGroupWanted(group.id, false));
      }
    } catch {
      setError(localizer.message("ui.settings.identifyPacksFailed", { label: group.label }));
    } finally {
      setBusy((current) => ({ ...current, [group.id]: false }));
    }
  };
  return (
    <div className="setgroup" id={settingsGroupId("ROM databases")}>
      <div className="gtitle">{localizer.message("ui.settings.identifyPacks")}</div>
      <p className="identify-pack-note">{localizer.message("ui.settings.identifyPacksNote")}</p>
      <div className="setchecks">
        {groups.map((group) => (
          <label className="popt opt identify-pack-opt" key={group.id}>
            <input
              checked={group.wanted}
              disabled={busy[group.id] === true}
              onChange={(event) => void toggle(group, event.currentTarget.checked)}
              type="checkbox"
            />
            <span className="identify-pack-label">{group.label}</span>
            <span className="identify-pack-size">{localizer.formatBytes(group.sizeBytes)}</span>
          </label>
        ))}
      </div>
      {error ? <span className="validation bad">{error}</span> : null}
    </div>
  );
};

function SettingsPanel({ draftSettings, uiState, validation, onDraftChange }: SettingsPanelProps): ReactNode {
  const advanced = useAdvancedSettings();
  const shared = {
    advanced,
    draftSettings,
    onDraftChange,
    uiState: uiState ?? getSettingsUiState(draftSettings),
    validation,
  };
  return (
    <div className="settings-panel">
      {SETTINGS_PANEL_SECTIONS.map((section) => (
        <SettingsGroup key={section.title} section={section} {...shared} />
      ))}
      <EmulatorSettingsSection />
      <RemoteServerSettings />
      <IdentifyPackSettings />
      {validation.messages.length ? (
        <div aria-live="polite" className="validation bad" id="settings-validation-message" role="alert">
          {validation.messages.join(" ")}
        </div>
      ) : null}
    </div>
  );
}

export { SettingsPanel };
