import { ScanSearch, SlidersHorizontal, TriangleAlert } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { detectMismatchedExtension, detectOutputLikeExtension } from "../../../../lib/output/output-name-validation.ts";
import { stripLeadingExtensionDot } from "../../../../lib/path-utils.ts";
import { useUiLocalizer } from "../../settings-context.tsx";
import { join } from "./cx.ts";
import { Drawer } from "./drawer.tsx";
import { DropdownSelect } from "./dropdown-select.tsx";
import { OutputDetailsDrawer, type OutputDetailsPanel } from "./output-details.tsx";
import { ResultSections, type ResultSectionsProps } from "./result-actions.tsx";

/**
 * Output section: the filename field grouped with a format selector, an
 * optional collapsible "Options" drawer (naming source plus codec/level/archive
 * overrides), and a caller-supplied action (run button or inline progress).
 * Shared by apply, create, and trim outputs.
 *
 * The drawer header carries the codec and level as accessible labelled chips, so
 * the settings that change the output stay readable while the drawer is shut.
 */

type FormatOption = { value: string; label: string };
type OutputCompressPanel = {
  /** The full header chip row - one accessible labelled chip per option, built by `buildOutputCompressionPanel`. */
  readouts?: ReactNode;
  children: ReactNode;
  extraChildren?: ReactNode;
  formatValue?: string;
  formatOptions?: FormatOption[];
  formatLabel?: string;
  formatInfo?: ReactNode;
  formatId?: string;
  onFormatChange?: (value: string) => void;
};
type OutputCardProps = ResultSectionsProps & {
  className?: string;
  fileName: string;
  onFileNameChange: (value: string) => void;
  fileNamePlaceholder?: string;
  fileNameLabel?: string;
  fileNameId?: string;
  format: string;
  formatOptions: FormatOption[];
  /** Hold the picker on a placeholder while the default format still depends on pending evidence. */
  formatPending?: boolean;
  onFormatChange: (value: string) => void;
  formatLabel?: string;
  formatId?: string;
  compress?: OutputCompressPanel | null;
  details?: OutputDetailsPanel | null;
  disabled?: boolean;
  /**
   * Toggle between the ROM's identified title and the name derived from the
   * input file. Absent when the ROM carries no single confident title.
   */
  nameSource?: { identifiedName: string; on: boolean; onChange: (on: boolean) => void } | null;
  /**
   * Extensions the output is saved with, the content extension first (`sfc`,
   * then `zip` for a zipped ROM). Set it to warn when the name ends in a
   * different supported extension (`game.gba` for an SFC output).
   */
  outputExtensions?: readonly string[] | null;
};

/** One labeled control field inside the output options grid. */
const OutputField = ({
  label,
  labelInfo,
  className,
  style,
  title,
  children,
}: {
  label: ReactNode;
  labelInfo?: ReactNode;
  className?: string;
  style?: CSSProperties;
  /** Hint on the whole cell, which still shows while its control is disabled. */
  title?: string;
  children: ReactNode;
}) => (
  <div
    className={join("ofld ofield", labelInfo ? "ofld-has-info" : false, className)}
    title={title}
    // Phone layouts keep the cell wide enough for its label.
    style={typeof label === "string" ? ({ "--ofld-label-ch": label.length, ...style } as CSSProperties) : style}
  >
    <span className="ofld-l ofld-lbl">
      <span className="ofld-text">{label}</span>
      {labelInfo}
    </span>
    {children}
  </div>
);

/** Warns when the typed name ends in an extension the output will not have, or would repeat. */
const OutputNameWarning = ({ fileName, outputExtensions }: Pick<OutputCardProps, "fileName" | "outputExtensions">) => {
  const localizer = useUiLocalizer();
  // The format selector appends the extension, so a name that already ends in
  // an output-looking extension would be saved doubled (`game.zip.zip`).
  const doubledExtension = detectOutputLikeExtension(fileName);
  if (doubledExtension) {
    return (
      <p aria-live="polite" className="patch-off-note outname-ext-warn" role="alert">
        <TriangleAlert aria-hidden="true" />
        <span>
          {localizer.message("ui.output.doubledExtension.before")} <code>.{doubledExtension}</code>
          {localizer.message("ui.output.doubledExtension.after")}
        </span>
      </p>
    );
  }
  const mismatchedExtension = detectMismatchedExtension(fileName, outputExtensions);
  if (!mismatchedExtension) return null;
  return (
    <p aria-live="polite" className="patch-off-note outname-ext-warn" role="alert">
      <TriangleAlert aria-hidden="true" />
      <span>
        {localizer.message("ui.output.extensionMismatch", {
          expected: stripLeadingExtensionDot(outputExtensions?.[0]).toLowerCase(),
          extension: mismatchedExtension,
        })}
      </span>
    </p>
  );
};

/** The switch between the ROM's identified title and the input file's name. */
const OutputNameSourceToggle = ({
  disabled,
  nameSource,
}: {
  disabled?: boolean;
  nameSource: NonNullable<OutputCardProps["nameSource"]>;
}) => {
  const localizer = useUiLocalizer();
  return (
    <div className="optsgroup opts-name-source">
      <label className="checkrow outname-source">
        <input
          checked={nameSource.on}
          disabled={disabled}
          onChange={(event) => nameSource.onChange(event.currentTarget.checked)}
          type="checkbox"
        />
        <ScanSearch aria-hidden="true" />
        <span>{localizer.message("ui.output.nameFromIdentified")}</span>
        <span className="mono outname-source-name">{nameSource.identifiedName}</span>
      </label>
    </div>
  );
};

/** The compressed format picker, for outputs with format options, and the codec settings after it. */
const OutputCompressionGroup = ({ compress, disabled }: { compress: OutputCompressPanel; disabled?: boolean }) => {
  const localizer = useUiLocalizer();
  const label = compress.formatLabel || localizer.message("ui.output.type");
  const formatField =
    compress.formatOptions?.length && compress.onFormatChange ? (
      <OutputField label={label} labelInfo={compress.formatInfo}>
        <DropdownSelect
          aria-label={label}
          className="select"
          disabled={disabled}
          id={compress.formatId}
          onChange={(event) => compress.onFormatChange?.(event.currentTarget.value)}
          value={compress.formatValue || ""}
        >
          {compress.formatOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </DropdownSelect>
      </OutputField>
    ) : null;
  if (!(formatField || compress.children)) return null;
  return (
    <div className="optsgroup opts-compression-fields">
      {formatField}
      {compress.children}
    </div>
  );
};

const OutputCard = ({
  className,
  fileName,
  onFileNameChange,
  fileNamePlaceholder,
  fileNameLabel,
  fileNameId,
  format,
  formatOptions,
  formatPending,
  onFormatChange,
  formatLabel,
  formatId,
  compress,
  details,
  disabled,
  action,
  jobs,
  jobsTitle,
  leadingJobs,
  next,
  startOver,
  nameSource,
  outputExtensions,
}: OutputCardProps) => {
  const localizer = useUiLocalizer();
  const resolvedFileNameLabel = fileNameLabel || localizer.message("ui.output.filename");
  const resolvedFormatLabel = formatLabel || localizer.message("ui.output.format");
  return (
    <div className={join("card outcard", className)}>
      <OutputNameWarning fileName={fileName} outputExtensions={outputExtensions} />
      <div className="outbar">
        <div className="fname fname-group">
          <textarea
            aria-label={resolvedFileNameLabel}
            className="input mono outname"
            disabled={disabled}
            id={fileNameId}
            onChange={(event) => onFileNameChange(event.currentTarget.value)}
            onKeyDown={(event) => {
              // The output name is a textarea only so it can grow - a filename
              // must never contain a newline.
              if (event.key === "Enter") event.preventDefault();
            }}
            placeholder={fileNamePlaceholder}
            rows={1}
            spellCheck={false}
            value={fileName}
          />
          <span className="sep" />
          <DropdownSelect
            aria-label={resolvedFormatLabel}
            className="select mono"
            disabled={disabled || formatPending}
            id={formatId}
            onChange={(event) => onFormatChange(event.currentTarget.value)}
            value={formatPending ? "" : format}
          >
            {(formatPending ? [{ label: "…", value: "" }] : formatOptions).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </DropdownSelect>
        </div>
      </div>
      {compress || nameSource ? (
        <Drawer
          bodyClassName="optsbody"
          className="optsblock outopts"
          integrated
          label={localizer.message("ui.output.options")}
          labelIcon={<SlidersHorizontal aria-hidden="true" className="tune" />}
          readouts={compress?.readouts}
        >
          <div className="optsgrid">
            {nameSource ? <OutputNameSourceToggle disabled={disabled} nameSource={nameSource} /> : null}
            {compress ? <OutputCompressionGroup compress={compress} disabled={disabled} /> : null}
            {compress?.extraChildren ? (
              <div className="optsgroup opts-extra-fields">{compress.extraChildren}</div>
            ) : null}
          </div>
        </Drawer>
      ) : null}
      <OutputDetailsDrawer details={details} />
      <ResultSections
        action={action}
        jobs={jobs}
        jobsTitle={jobsTitle}
        leadingJobs={leadingJobs}
        next={next}
        startOver={startOver}
      />
    </div>
  );
};

export { type FormatOption, OutputCard, type OutputCardProps, type OutputCompressPanel, OutputField };
