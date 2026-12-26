import { Download, FileUp, Repeat } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { setWorkbenchActivity } from "../../lib/activity-store.ts";
import { sanitizeTypedOutputName } from "../../lib/path-utils.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { DropdownSelect } from "../../public/react/components/ds/dropdown-select.tsx";
import { Notice } from "../../public/react/components/ds/feedback.tsx";
import { FileCard } from "../../public/react/components/ds/file-card.tsx";
import { GhostSteps } from "../../public/react/components/ds/ghost-steps.tsx";
import { StepSection } from "../../public/react/components/ds/layout.tsx";
import { OutputField } from "../../public/react/components/ds/output-card.tsx";
import { StartOverButton } from "../../public/react/components/ds/start-over.tsx";
import { UnifiedDropZone } from "../../public/react/components/ds/unified-drop-zone.tsx";
import { OutputRunAction, WorkflowOutputStep } from "../../public/react/components/ds/workflow-output-step.tsx";
import { WORKFLOW_GUIDES } from "../../public/react/workflow-guides.ts";
import type { PageFileDrop } from "../../public/react/public-types.ts";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import type { SaveLayout } from "../../wasm/generated/rom-weaver-rust-types.d.ts";
import {
  getSaveLayout,
  isMissingFile,
  rawExtension,
  SAVE_LAYOUTS,
  SAVE_SIZES,
  type SaveConvertChoices,
  type SaveLayoutOption,
  saveBaseName,
  suggestSaveLayout,
  toConvertArgs,
} from "../save-convert-options.ts";
import { useSaveConvert } from "../use-save-convert.ts";

type SaveConverterProps = {
  hidden: boolean;
  /** Offers the first files to the file converter. `true` means it took them. */
  onHandOver?: (files: File[]) => boolean;
  onSessionChange: (active: boolean) => void;
  pageDrop?: PageFileDrop | null;
};
type StagedSave = { file: File; id: number };

const ACTIVITY_KEY = "save-converter";

const NO_CHOICES: SaveConvertChoices = {
  rom: null,
  size: null,
  splitPaks: false,
  swapWords: false,
  template: null,
  truncate: false,
};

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

/** The options the chosen layout takes. */
const LayoutOptions = ({
  choices,
  disabled,
  layout,
  onChange,
}: {
  choices: SaveConvertChoices;
  disabled: boolean;
  layout: SaveLayoutOption;
  onChange: (update: Partial<SaveConvertChoices>) => void;
}) => {
  const localizer = useUiLocalizer();
  const sizeLabel = localizer.message("ui.saves.convert.size");
  return (
    <>
      {layout.size ? (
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
      ) : null}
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
          id="save-converter-rom"
          label={localizer.message("ui.saves.convert.rom")}
          onChange={(rom) => onChange({ rom })}
        />
      ) : null}
      {layout.template ? (
        <CompanionField
          disabled={disabled}
          file={choices.template}
          id="save-converter-template"
          label={localizer.message(
            layout.template === "required" ? "ui.saves.convert.template" : "ui.saves.convert.templateOptional",
          )}
          onChange={(template) => onChange({ template })}
        />
      ) : null}
      {layout.swapWords ? (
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

/** Converts saves between emulator and flashcart layouts, for any game. It stays mounted while the file converter shows. */
export const SaveConverter = ({ hidden, onHandOver, onSessionChange, pageDrop }: SaveConverterProps) => {
  const localizer = useUiLocalizer();
  const { busy, clear, download, error, result, run } = useSaveConvert();
  const [staged, setStaged] = useState<StagedSave[]>([]);
  const [pickedLayout, setPickedLayout] = useState<SaveLayout | null>(null);
  const [choices, setChoices] = useState(NO_CHOICES);
  const [typedName, setTypedName] = useState<string | null>(null);
  const nextIdRef = useRef(0);
  const handledDropRef = useRef(0);

  const files = staged.map((entry) => entry.file);
  const layout = getSaveLayout(pickedLayout ?? suggestSaveLayout(files));
  const extension = layout.extension ?? rawExtension(files[0]?.name ?? "");
  const defaultName = saveBaseName(files);
  const baseName = sanitizeTypedOutputName(typedName ?? defaultName) || defaultName;
  const layoutLabel = localizer.message("ui.saves.convert.layout");

  const addFiles = useCallback(
    (added: File[]) => {
      if (!added.length) return;
      if (!staged.length && onHandOver?.(added)) return;
      // Stops a run, so the next one converts the new files too.
      clear();
      setStaged((current) => [...current, ...added.map((file) => ({ file, id: ++nextIdRef.current }))]);
    },
    [clear, onHandOver, staged.length],
  );
  useEffect(() => {
    if (!pageDrop || pageDrop.id === handledDropRef.current) return;
    handledDropRef.current = pageDrop.id;
    addFiles(pageDrop.files);
    pageDrop.onConsumed?.();
  }, [addFiles, pageDrop]);
  useEffect(() => onSessionChange(staged.length > 0), [onSessionChange, staged.length]);
  useEffect(() => {
    const state = busy ? "running" : error ? "failed" : result ? "done" : staged.length ? "ready" : "idle";
    setWorkbenchActivity(ACTIVITY_KEY, { state });
  }, [busy, error, result, staged.length]);
  useEffect(() => () => setWorkbenchActivity(ACTIVITY_KEY, { state: "idle" }), []);

  const startOver = () => {
    clear();
    setStaged([]);
    setPickedLayout(null);
    setChoices(NO_CHOICES);
    setTypedName(null);
  };
  const convert = () =>
    run({ ...toConvertArgs(layout, choices), baseName, fileName: `${baseName}.${extension}`, files });

  return (
    <div hidden={hidden}>
      <UnifiedDropZone
        addLabel={localizer.message("ui.drop.addFiles")}
        afterDropZone={
          staged.length ? (
            <div className="cards">
              {staged.map(({ file, id }) => (
                <FileCard
                  key={id}
                  meta={<span className="fsize mono">{formatByteSize(file.size)}</span>}
                  name={<span className="nm mono">{file.name}</span>}
                  onRemove={
                    busy
                      ? undefined
                      : () => {
                          clear();
                          setStaged((current) => current.filter((entry) => entry.id !== id));
                        }
                  }
                  removeLabel={localizer.message("ui.saves.editor.removeSave")}
                />
              ))}
            </div>
          ) : null
        }
        big={!staged.length}
        disabled={busy}
        guide={WORKFLOW_GUIDES.saveConvert}
        heading={!hidden}
        heroLabel={localizer.message("ui.saves.convert.drop")}
        heroLabelCoarse={localizer.message("ui.saves.convert.tap")}
        info={<p>{localizer.message("ui.saves.convert.info")}</p>}
        inputId="save-converter-input-picker"
        lead={{ line1: "ui.hero.saveConvertThesis", description: "ui.hero.saveConvertDescription" }}
        num="1"
        onFiles={addFiles}
        title={localizer.message("ui.saves.editor.saveFile")}
      />
      {staged.length ? (
        <>
          <StepSection num="2" title={localizer.message("ui.saves.convert.target")}>
            <div className="weave-job-fields">
              <OutputField label={layoutLabel}>
                <DropdownSelect
                  aria-label={layoutLabel}
                  className="select"
                  disabled={busy}
                  onChange={(event) => {
                    clear();
                    setPickedLayout(getSaveLayout(event.currentTarget.value).id);
                    // A template belongs to one layout.
                    setChoices((current) => ({ ...current, template: null }));
                  }}
                  value={layout.id}
                >
                  {SAVE_LAYOUTS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {localizer.message(option.labelId)}
                    </option>
                  ))}
                </DropdownSelect>
              </OutputField>
              <LayoutOptions
                choices={choices}
                disabled={busy}
                layout={layout}
                onChange={(update) => {
                  clear();
                  setChoices((current) => ({ ...current, ...update }));
                }}
              />
            </div>
          </StepSection>
          <WorkflowOutputStep
            action={
              <OutputRunAction
                disabled={busy || isMissingFile(layout, choices)}
                download={
                  result ? { name: result.file.name, size: formatByteSize(result.file.size, "binary") } : undefined
                }
                icon={result ? <Download aria-hidden="true" /> : <Repeat aria-hidden="true" />}
                id="save-converter-run"
                onClick={() => void (result ? download() : convert())}
              >
                {localizer.message("ui.convert.run")}
              </OutputRunAction>
            }
            disabled={busy}
            fileName={typedName ?? defaultName}
            fileNameId="save-converter-output-name"
            format={extension}
            formatOptions={[{ label: `.${extension}`, value: extension }]}
            notice={result?.warnings.map((warning) => (
              <Notice key={warning} level="warn">
                {warning}
              </Notice>
            ))}
            num="3"
            onFileNameChange={(value) => {
              clear();
              setTypedName(value);
            }}
            onFormatChange={() => undefined}
            outputExtensions={[extension]}
            secondary={
              <>
                {error ? <Notice level="error">{error}</Notice> : null}
                <StartOverButton disabled={busy} onStartOver={startOver} show={!!result} />
              </>
            }
            title={localizer.message("ui.apply.outputOptions.output")}
            woven={!!result}
          />
        </>
      ) : (
        <GhostSteps
          steps={[
            { num: "2", title: localizer.message("ui.saves.convert.target") },
            { num: "3", title: localizer.message("ui.apply.outputOptions.output") },
          ]}
        />
      )}
    </div>
  );
};
