import type { ReactNode } from "react";
import { sanitizeTypedOutputName } from "../../lib/path-utils.ts";
import { WorkflowOutputStep } from "../../public/react/components/ds/workflow-output-step.tsx";
import { StartOverButton } from "../../public/react/components/ds/start-over.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import { ROM_WEAVER_SAVE_FILE_EXTENSIONS } from "../../wasm/generated/rom-weaver-format-metadata.ts";
import { editedSaveLayouts, layoutExtension, type SaveConvertChoices } from "../save-convert-options.ts";
import type { SaveCompression } from "../use-save-download.ts";
import { SaveRunRow } from "./save-editor-parts.tsx";
import { SaveLayoutOptions } from "./save-layout-options.tsx";

const SAVE_CONTAINER_EXTENSIONS = ROM_WEAVER_SAVE_FILE_EXTENSIONS.containers.flatMap((container) => [
  ...container.extensions,
]);

/** Prefixes a format choice that converts the edited save, so it never reads as a plain extension. */
const LAYOUT_CHOICE = "layout:";
// A wrapped save (.sps/.xps/.gsv) stays wrapped on output, so the edited file
// keeps the source extension instead of forcing .sav.
const saveExtensionOf = (name: string) => /\.([^.]+)$/.exec(name)?.[1] ?? "sav";
/** Drops a trailing save extension the user typed, so the chosen format is not appended twice. */
const stripSaveExtension = (name: string, chosenExtension: string): string => {
  const known = new Set<string>([
    chosenExtension,
    ...ROM_WEAVER_SAVE_FILE_EXTENSIONS.raw,
    ...SAVE_CONTAINER_EXTENSIONS,
  ]);
  const typed = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase();
  return typed && known.has(typed) ? name.slice(0, -(typed.length + 1)) : name;
};
const defaultSaveBase = (name: string) => `${name.replace(/\.[^.]+$/, "")}-edited`;

/** The names and formats the edited save can take: its own extension, or a layout it is converted to. */
const resolveSaveNaming = ({
  containerKind,
  outputBase,
  outputExtension,
  pickedLayoutId,
  platform,
  sourceName,
  writtenExtension,
}: {
  containerKind: string | undefined;
  outputBase: string | null;
  outputExtension: string | null;
  pickedLayoutId: string | null;
  platform: string | undefined;
  sourceName: string | undefined;
  writtenExtension: string | undefined;
}) => {
  const defaultBase = sourceName === undefined ? "" : defaultSaveBase(sourceName);
  const sourceExtension = writtenExtension ?? (sourceName === undefined ? "sav" : saveExtensionOf(sourceName));
  const layouts =
    platform === undefined
      ? []
      : editedSaveLayouts(platform, containerKind).filter((layout) => layout.extension !== sourceExtension);
  const layout = layouts.find((option) => option.id === pickedLayoutId);
  /** The edited save's own extension. A chosen layout converts that file. */
  const writeExtension = outputExtension ?? sourceExtension;
  const extension = layout ? layoutExtension(layout, sourceName ?? "", null) : writeExtension;
  const outputName = stripSaveExtension(sanitizeTypedOutputName(outputBase ?? defaultBase), extension) || defaultBase;
  return {
    extension,
    /** The name as typed, for the name box. */
    fileName: outputBase ?? defaultBase,
    layout,
    layouts,
    outputName,
    saveName: `${outputName}.${writeExtension}`,
    sourceExtension,
    writeExtension,
  };
};

/** Step 3: the save's name and format, with the buttons that write, test and download it. */
const SaveOutputStep = ({
  busy,
  children,
  compression,
  containerName,
  downloadReady,
  keptName,
  layoutChoices,
  naming,
  notice,
  onCompressionChange,
  onDownload,
  onFormatChange,
  onLayoutChoicesChange,
  onNameChange,
  onWrite,
  output,
  test,
  writeDisabled,
}: {
  busy: boolean;
  /** The actions on the edits, under the format options. */
  children: ReactNode;
  compression: SaveCompression;
  containerName: string | undefined;
  downloadReady: boolean;
  keptName: string | undefined;
  layoutChoices: SaveConvertChoices;
  naming: ReturnType<typeof resolveSaveNaming>;
  notice: ReactNode;
  onCompressionChange: (compression: SaveCompression) => void;
  onDownload: () => void;
  onFormatChange: (choice: { extension: string | null; layoutId: string | null }) => void;
  onLayoutChoicesChange: (update: Partial<SaveConvertChoices>) => void;
  onNameChange: (name: string) => void;
  onWrite: () => void;
  output: PublicOutput | null;
  test: { canTest: boolean; disabled: boolean; hasTab: boolean; onTest: () => void };
  writeDisabled: boolean;
}) => {
  const localizer = useUiLocalizer();
  const { extension, layout, layouts, outputName, sourceExtension, writeExtension } = naming;
  /** A wrapped save keeps its container extension; a raw save may take any raw save extension. */
  const extensionChoices = containerName
    ? [sourceExtension]
    : [...new Set([sourceExtension, ...ROM_WEAVER_SAVE_FILE_EXTENSIONS.raw])];
  return (
    <WorkflowOutputStep
      action={
        <SaveRunRow
          busy={busy}
          canTest={test.canTest}
          downloadReady={Boolean(output && downloadReady)}
          hasTestTab={test.hasTab}
          onDownload={onDownload}
          onTest={test.onTest}
          onWrite={onWrite}
          testDisabled={test.disabled}
          writeDisabled={writeDisabled}
        />
      }
      compress={{
        children: null,
        formatId: "save-editor-compression",
        formatLabel: localizer.message("ui.settings.section.compression"),
        formatOptions: [
          { label: localizer.message("ui.settings.option.defaultCompression.none"), value: "none" },
          { label: "ZIP", value: "zip" },
          { label: "7z", value: "7z" },
        ],
        formatValue: compression,
        onFormatChange: (value) => onCompressionChange(value as SaveCompression),
      }}
      disabled={busy}
      fileName={naming.fileName}
      fileNameId="save-editor-output-name"
      format={layout ? `${LAYOUT_CHOICE}${layout.id}` : writeExtension}
      formatOptions={[
        ...extensionChoices.map((value) => ({ label: `.${value}`, value })),
        ...layouts.map(({ id, labelId }) => ({
          label: localizer.message(labelId),
          value: `${LAYOUT_CHOICE}${id}`,
        })),
      ]}
      notice={notice}
      meta={
        <span className="mono">{keptName ?? `${outputName}.${compression === "none" ? extension : compression}`}</span>
      }
      num="3"
      onFileNameChange={onNameChange}
      onFormatChange={(value) => {
        const isLayout = value.startsWith(LAYOUT_CHOICE);
        onFormatChange({
          extension: isLayout ? null : value,
          layoutId: isLayout ? value.slice(LAYOUT_CHOICE.length) : null,
        });
      }}
      outputExtensions={[extension]}
      secondary={
        <>
          {layout ? (
            <div className="weave-job-fields">
              <SaveLayoutOptions
                choices={layoutChoices}
                disabled={busy}
                idPrefix="save-editor"
                layout={layout}
                onChange={onLayoutChoicesChange}
              />
            </div>
          ) : null}
          {children}
          <StartOverButton disabled={busy} show={!!output} />
        </>
      }
      title={localizer.message("ui.cheats.write")}
      woven={!!output}
    />
  );
};

export { resolveSaveNaming, SaveOutputStep };
