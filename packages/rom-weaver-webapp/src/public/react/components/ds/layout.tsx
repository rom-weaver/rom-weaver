import { useAnyFileAccept } from "../../use-any-file-accept.ts";
import { ChevronDown, Upload } from "lucide-react";
import { type MouseEvent, type ReactNode, type Ref, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { readDataTransferFiles } from "../../../../lib/input/dropped-files.ts";
import { perfNow, recordDrop } from "../../../../lib/runtime/perf-latency.ts";
import { InfoToggle } from "../../../../presentation/react/info-toggle.tsx";
import { useUiLocalizer } from "../../settings-context.tsx";
import { join } from "./cx.ts";
import { SingleFilePicker } from "./single-file-picker.tsx";

// Stamp the perceived-latency start for each incoming file so the eventual
// command can emit a drop -> done measure. Shared by the drop and picker paths.
const stampDroppedFiles = (files: readonly File[], atMs: number): void => {
  for (const file of files) recordDrop(file.name, atMs);
};

// False until the extension ticker has hydrated once this session. The retained
// prerendered node inherits :root --wall-clock; every later mount stamps the
// current epoch. Module-scoped so it spans the ticker unmounting (hero ->
// compact) and remounting (reset back to hero).
let tickerHasMounted = false;

/**
 * Loom layout primitives: the numbered step section (1, 2, …), the inline info
 * popover, and the drag-and-drop file affordance (hero / add-row variants).
 * Shared by every workflow so the section/upload chrome is defined once.
 */

/** A numbered workflow step with an optional help popover and trailing meta. */
const StepSection = ({
  num,
  title,
  info,
  meta,
  headerExtra,
  children,
  id,
  className,
  woven,
  fault,
  headerAction,
  collapse,
  inert,
}: {
  num: string;
  title: ReactNode;
  info?: ReactNode;
  meta?: ReactNode;
  /** Right-aligned control that shares the header row (e.g. a mode toggle). */
  headerExtra?: ReactNode;
  children: ReactNode;
  id?: string;
  className?: string;
  /** Optional mobile-sized action covering the section heading. */
  headerAction?: { disabled?: boolean; label: string; onClick: () => void };
  /** Accent the step number (a finished stage). */
  woven?: boolean;
  /** Mark the step as the failing stage. */
  fault?: boolean;
  /** Chevron at the end of the header that hides the body while collapsed. */
  collapse?: { collapsed: boolean; label: string; onToggle: () => void };
  /** Render the body but take it out of the tab order and block input (a step switched off). */
  inert?: boolean;
}) => {
  const bodyId = id ? `${id}-body` : undefined;
  return (
    <section
      className={join(
        "step",
        woven && "is-woven",
        fault && "is-fault",
        collapse?.collapsed && "is-collapsed",
        className,
      )}
      id={id}
    >
      <div className="step-head">
        <span className="step-num">{num}</span>
        <h2 className="step-title">{title}</h2>
        {info}
        {meta ? <span className="step-meta mono">{meta}</span> : null}
        {headerExtra}
        {collapse ? (
          <button
            aria-controls={bodyId}
            aria-expanded={!collapse.collapsed}
            aria-label={collapse.label}
            className="step-collapse"
            onClick={collapse.onToggle}
            title={collapse.label}
            type="button"
          >
            <ChevronDown aria-hidden="true" />
          </button>
        ) : null}
        {headerAction ? (
          <button
            aria-label={headerAction.label}
            className="step-head-action"
            disabled={headerAction.disabled}
            onClick={headerAction.onClick}
            type="button"
          />
        ) : null}
      </div>
      {collapse?.collapsed ? null : (
        <div className="step-body" id={bodyId} inert={inert || undefined}>
          {children}
        </div>
      )}
    </section>
  );
};

/**
 * Clickable "i" info mark with a viewport-aware popover. Content is the
 * caller's - typically a `.info-list` bullet list.
 */
const InfoPopover = ({ title, children }: { title?: string; children: ReactNode }) => {
  const localizer = useUiLocalizer();
  const resolvedTitle = title ?? localizer.message("ui.common.moreInfo");
  return (
    <InfoToggle ariaLabel={resolvedTitle} portalPanel title={resolvedTitle}>
      {children}
    </InfoToggle>
  );
};

type FormatEntry = { format: string; key: string };

/** The format pills in rows. A short list repeats to fill one row; a longer one splits over two. */
const getFormatRows = (formats: readonly string[]): FormatEntry[][] => {
  if (formats.length < 4) {
    const row: FormatEntry[] = [];
    for (let repeat = 0; repeat < 12 / formats.length; repeat += 1) {
      for (const format of formats) row.push({ format, key: `${repeat}-${format}` });
    }
    return [row];
  }
  const formatSplit = Math.ceil(formats.length / 2);
  const entries = formats.map((format) => ({ format, key: format }));
  return [entries.slice(0, formatSplit), entries.slice(formatSplit)];
};

const FormatLanes = ({ formats, laneRef }: { formats: readonly string[]; laneRef: Ref<HTMLSpanElement> }) => (
  <span aria-hidden="true" className="formats" ref={laneRef}>
    {getFormatRows(formats).map((row) => (
      <span className="formats-lane" key={row.map((entry) => entry.format).join("|")}>
        <span className="formats-track">
          {[0, 1].map((copy) => (
            <span className="formats-set" key={copy}>
              {row.map(({ format, key }) => (
                <span className="fmt mono" key={key}>
                  {format}
                </span>
              ))}
            </span>
          ))}
        </span>
      </span>
    ))}
  </span>
);

const DropLabel = ({
  label,
  labelCoarse,
  reading,
  readingLabel,
}: {
  label: ReactNode;
  labelCoarse?: ReactNode;
  reading: boolean;
  readingLabel?: ReactNode;
}) => {
  const localizer = useUiLocalizer();
  if (reading) return <span>{readingLabel ?? localizer.message("ui.drop.readingFolder")}</span>;
  if (!labelCoarse) return <span>{label}</span>;
  return (
    <>
      <span className="pointer-copy fine">{label}</span>
      <span className="pointer-copy coarse">{labelCoarse}</span>
    </>
  );
};

const DropHints = ({ hint, hintCoarse }: { hint?: ReactNode; hintCoarse?: ReactNode }) => (
  <>
    {hint ? <span className="hint fine">{hint}</span> : null}
    {hintCoarse ? <span className="hint coarse">{hintCoarse}</span> : null}
  </>
);

/**
 * Drag-and-drop / click-to-browse file affordance backed by a hidden file
 * input. `big` is the hero (empty-state) variant with optional format pills;
 * the compact variant is the add-more row.
 */
const DropZone = ({
  lead,
  heroAction,
  label,
  labelCoarse,
  hint,
  hintCoarse,
  formats,
  big,
  bare,
  multiple,
  accept,
  disabled,
  reading: readingLabel,
  onBrowseStart,
  onBrowseSingleStart,
  onDropStart,
  onFiles,
  id,
  inputId,
  inputRef,
}: {
  /** Intro content rendered inside the hero drop surface. */
  lead?: ReactNode;
  heroAction?: ReactNode;
  label: ReactNode;
  /** Touch-device label shown instead of `label` on coarse pointers. */
  labelCoarse?: ReactNode;
  hint?: ReactNode;
  /** Touch-device hint (shown instead of `hint` on coarse pointers). */
  hintCoarse?: ReactNode;
  /** Format pills under the hero label (hero variant only). */
  formats?: readonly string[];
  big?: boolean;
  /** Hero without its own border (the input step already frames it). */
  bare?: boolean;
  /** Take several files. On iPhone and iPad this also adds a button that picks one. */
  multiple?: boolean;
  accept?: string;
  disabled?: boolean;
  /** Label shown while a dropped folder is being read. */
  reading?: ReactNode;
  /** Fires as soon as the user supplies files, before any staging work begins. */
  onDropStart?: () => void;
  /** Fires from the file input's user activation, before the picker opens. */
  onBrowseStart?: (event: MouseEvent<HTMLInputElement>) => void;
  /** The same for the button that picks one file, which does not fire `onBrowseStart`. */
  onBrowseSingleStart?: (event: MouseEvent<HTMLInputElement>) => void;
  onFiles: (files: File[]) => void;
  id?: string;
  inputId?: string;
  inputRef?: Ref<HTMLInputElement>;
}) => {
  const localizer = useUiLocalizer();
  const generatedInputId = useId();
  const anyFileAccept = useAnyFileAccept();
  const inputAccept = accept ?? anyFileAccept;
  const resolvedInputId = inputId || generatedInputId;
  const [dragging, setDragging] = useState(false);
  const [reading, setReading] = useState(false);
  const formatsRef = useRef<HTMLSpanElement>(null);
  const showFormats = Boolean(big && formats?.length);
  // Hydration MUST preserve the clock seeded in index.html.
  // Later mounts refresh it so the ticker resumes at the current phase.
  useLayoutEffect(() => {
    if (!showFormats) return;
    const lane = formatsRef.current;
    if (lane && tickerHasMounted) lane.style.setProperty("--wall-clock", `${Date.now() / 1000}s`);
    tickerHasMounted = true;
  }, [showFormats]);
  // A page-level listener MAY claim a drop before it reaches this zone, so any
  // drop or cancelled drag ends the highlight. Window capture runs before it.
  useEffect(() => {
    if (!dragging) return;
    const clear = () => setDragging(false);
    window.addEventListener("drop", clear, true);
    window.addEventListener("dragend", clear, true);
    return () => {
      window.removeEventListener("drop", clear, true);
      window.removeEventListener("dragend", clear, true);
    };
  }, [dragging]);

  const emit = (files: File[]) => {
    if (!files.length) return;
    stampDroppedFiles(files, perfNow());
    onDropStart?.();
    onFiles(files);
  };

  // The drop instruction. In the hero it sits below the fell line as the woven
  // cloth; in the compact add-row it rides inline in the button.
  const labelBody = <DropLabel label={label} labelCoarse={labelCoarse} reading={reading} readingLabel={readingLabel} />;
  const mainNode = (
    <span className={join("main", big ? "bead" : "btnish")}>
      {reading ? <span aria-hidden="true" className="spinner" /> : <Upload aria-hidden="true" />}
      {big ? heroAction : labelBody}
    </span>
  );

  const singleFilePicker = (
    <SingleFilePicker
      accept={inputAccept}
      disabled={disabled}
      label="ui.drop.addSingle"
      multiple={multiple}
      onBrowseStart={onBrowseSingleStart}
      onFiles={emit}
    />
  );

  // A <label> wrapping the hidden file input is natively clickable and
  // keyboard-accessible (focus lands on the input), so no role/tabindex needed.
  return (
    <label
      aria-disabled={disabled || undefined}
      className={join("drop", big && "hero", big && bare && "bare", dragging && "dragging", reading && "staging")}
      htmlFor={resolvedInputId}
      id={id}
      onDragLeave={() => setDragging(false)}
      onDragOver={(event) => {
        // The browser opens a dropped file, and leaves the page, unless something claims the drag.
        event.preventDefault();
        if (disabled) {
          event.dataTransfer.dropEffect = "none";
          return;
        }
        setDragging(true);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (disabled) return;
        onDropStart?.();
        // Stamp the drop instant now; folder reads below are async, but the
        // perceived latency starts the moment the user let go of the files.
        const droppedAtMs = perfNow();
        // Read synchronously so folder entries are captured before the
        // DataTransfer is cleared; folders are flattened into the file list.
        // Surface a "reading" hint only if the traversal runs long enough to
        // matter, so plain file drops don't flicker it.
        const readingTimer = setTimeout(() => setReading(true), 120);
        void readDataTransferFiles(event.dataTransfer).then((files) => {
          clearTimeout(readingTimer);
          setReading(false);
          if (files.length) {
            stampDroppedFiles(files, droppedAtMs);
            onFiles(files);
          }
        });
      }}
    >
      {/* First, so focus reaches it before the single-file button. */}
      <input
        accept={inputAccept}
        aria-label={typeof label === "string" ? label : localizer.message("ui.drop.addFiles")}
        className="sr-only"
        disabled={disabled}
        id={resolvedInputId}
        multiple={multiple}
        onClick={onBrowseStart}
        onChange={(event) => {
          emit(Array.from(event.currentTarget.files ?? []));
          event.currentTarget.value = "";
        }}
        ref={inputRef}
        type="file"
      />
      {lead}
      {big ? (
        <>
          {/* the fell line: the active weave row the upload bead sits on as the
              mid-point pivot, with the woven threads meeting it from both selvages */}
          <div className="fell">
            <span aria-hidden="true" className="fell-thread" />
            {mainNode}
            {singleFilePicker}
            <span aria-hidden="true" className="fell-thread" />
          </div>
          {/* woven cloth below the fell: the drop instruction, then the format reed */}
          <div className="drop-base">
            <span className="drop-belowlabel">{labelBody}</span>
            {formats?.length ? <FormatLanes formats={formats} laneRef={formatsRef} /> : null}
          </div>
        </>
      ) : (
        <>
          {mainNode}
          <DropHints hint={hint} hintCoarse={hintCoarse} />
          {singleFilePicker}
        </>
      )}
    </label>
  );
};

/**
 * Quiet directive shown by a secondary input section while empty: points the
 * user up to the step 1 Inputs hero instead of offering its own drop target.
 */
const NeedsInput = ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => (
  <button className="needs-input" onClick={onClick} type="button">
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M12 20V5m-5.5 5.5L12 5l5.5 5.5" />
    </svg>
    <span>{children}</span>
  </button>
);

export { DropZone, InfoPopover, NeedsInput, StepSection };
