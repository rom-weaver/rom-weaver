import { BookOpen, ChevronDown, List } from "lucide-react";
import { type MouseEvent, type ReactNode, useRef, useContext } from "react";
import { createLogger } from "../../../../lib/logging.ts";
import { markDropReceived } from "../../../../lib/perf/op-perf-marks.ts";
import type { MessageId } from "../../../../presentation/localization/catalog.ts";
import { resolveAssetUrl } from "../../asset-url.ts";
import { isFileOnlyAccept } from "../../file-input-accept.ts";
import { useRomWeaverAssetBaseUrl, useUiLocalizer } from "../../settings-context.tsx";
import { useServerAddFiles } from "../../use-server-add-files.tsx";
import { guideLink } from "../../workflow-guides.ts";
import { FileClaimContext } from "./file-claim-context.tsx";
import { HeroDetailsContext } from "./hero-details-context.tsx";
import { DropZone, InfoPopover, StepSection } from "./layout.tsx";

/**
 * The step 1 Inputs section - the single combined drop surface shared by every
 * workflow tab. A hero drop target while the form is empty, shrinking to the
 * compact add-row once files are staged. It traces what it receives and lists
 * every supported format. The caller controls single- or multi-file selection
 * and routing (see `unified-drop-routing.ts`).
 */

const logger = createLogger("unified-drop-zone");

type SupportedFileGroup = {
  label: string;
  extensions: readonly string[];
};

type WorkflowGuide = { path: string; label: MessageId };

type UnifiedDropZoneProps = {
  /** Compact add-row label once files are staged. */
  addLabel: ReactNode;
  /** Hero (empty-state) drop instruction; `heroLabelCoarse` is the touch variant. */
  heroLabel: ReactNode;
  heroLabelCoarse: ReactNode;
  big?: boolean;
  disabled?: boolean;
  accept?: string;
  /** Allow one or more files. Workflows accept multiple files by default. */
  multiple?: boolean;
  id?: string;
  inputId?: string;
  /** Extra content for the step-header info popover (above the supported-file lists). */
  info?: ReactNode;
  /** Full per-bucket extension support for the format disclosure and input help. */
  supported?: readonly SupportedFileGroup[];
  /** Per-workflow thesis lines for the empty-state lead (defaults to the apply copy). */
  lead?: { line1: MessageId; description: MessageId };
  /** Renders the lead as the page's h1; a hidden sibling form turns it off so the page keeps one. */
  heading?: boolean;
  /** The workflow's how-to page, linked from the empty-state help row. `path` is relative to the app base. */
  guide?: WorkflowGuide;
  /** More how-to pages linked after `guide` in the same help row. */
  extraGuides?: readonly WorkflowGuide[];
  /** Onboarding control (the per-page sample link) that leads the empty-state help row. */
  onboarding?: ReactNode;
  /** Step number/title; the inputs step is step 1 in every workflow. */
  num?: string;
  title?: ReactNode;
  /** Right-aligned control sharing the step 1 header row. */
  headerExtra?: ReactNode;
  /** Fires at the drop gesture, before files enter routing or staging. */
  onDropStart?: () => void;
  /** Fires from the file input's user activation, before the picker opens. `preventDefault` keeps it closed. */
  onBrowseStart?: (event: MouseEvent<HTMLInputElement>) => void;
  /** Fires when the page shell took the files, so anything `onDropStart` began can be undone. */
  onDropClaimed?: () => void;
  onFiles: (files: File[]) => void;
  /** Extra content rendered inside the step 1 body, below the drop target (e.g. the
   * "identifying…" placeholders for dropped archives) so it shares the step's content width. */
  afterDropZone?: ReactNode;
  /** Status content rendered inside the step 1 body, above the drop target. */
  beforeDropZone?: ReactNode;
  /** Replaces the server list in Add files. */
  renderServerFiles?: (close: () => void) => ReactNode;
};

const HeroGuideLink = ({ guide }: { guide: WorkflowGuide }) => {
  const localizer = useUiLocalizer();
  const assetBaseUrl = useRomWeaverAssetBaseUrl();
  const href = resolveAssetUrl(assetBaseUrl, guide.path);
  const { hrefLang, text } = guideLink(guide.path, localizer.message(guide.label), localizer);
  return (
    <a className="hero-guide" href={href} hrefLang={hrefLang}>
      <BookOpen aria-hidden="true" className="hero-help-icon" />
      <span className="hero-help-copy">
        <span className="hero-help-title">{text}</span>
        <span className="hero-help-hint">{localizer.message("ui.hero.guideHint")}</span>
      </span>
      <span className="hero-help-end">{localizer.message("ui.hero.guideOpen")}</span>
    </a>
  );
};

const SupportedFormats = ({ groups }: { groups: NonNullable<UnifiedDropZoneProps["supported"]> }) => (
  <div className="info-support">
    {groups.map((group) => (
      <p key={group.label}>
        <b>{group.label}</b> <span className="mono">{group.extensions.join(", ")}</span>
      </p>
    ))}
  </div>
);

const HeroHelp = ({
  extraGuides,
  guide,
  onboarding,
  supportedFormats,
}: Pick<UnifiedDropZoneProps, "extraGuides" | "guide" | "onboarding"> & { supportedFormats: ReactNode }) => {
  const localizer = useUiLocalizer();
  const hasLinks = Boolean(onboarding || guide);
  if (!(hasLinks || supportedFormats)) return null;
  return (
    <div className="hero-help">
      <p className="hero-help-heading">{localizer.message("ui.hero.helpHeading")}</p>
      <div className="hero-help-list">
        {hasLinks ? (
          <div className="hero-help-links">
            {onboarding}
            {guide ? <HeroGuideLink guide={guide} /> : null}
            {extraGuides?.map((extra) => (
              <HeroGuideLink guide={extra} key={extra.path} />
            ))}
          </div>
        ) : null}
        {supportedFormats ? (
          <details className="hero-formats-help">
            <summary>
              <List aria-hidden="true" className="hero-help-icon" />
              <span className="hero-help-copy">
                <span className="hero-help-title">{localizer.message("ui.hero.supportedFormats")}</span>
                <span className="hero-help-hint">{localizer.message("ui.hero.formatsHint")}</span>
              </span>
              <ChevronDown aria-hidden="true" className="hero-help-chevron" />
            </summary>
            {supportedFormats}
          </details>
        ) : null}
      </div>
    </div>
  );
};

/** The server picker's filter: the zone's own `accept`, else one from the formats it lists. */
const serverAcceptOf = (accept: string | undefined, supported: readonly SupportedFileGroup[] | undefined) => {
  if (accept && !isFileOnlyAccept(accept)) return accept;
  if (!supported?.length) return undefined;
  return supported
    .flatMap((group) => group.extensions)
    .map((extension) => (extension.startsWith(".") ? extension : `.${extension}`))
    .join(",");
};

const UnifiedDropZone = ({
  addLabel,
  afterDropZone,
  beforeDropZone,
  extraGuides,
  guide,
  headerExtra,
  heading = true,
  heroLabel,
  heroLabelCoarse,
  info,
  lead = { line1: "ui.hero.thesis", description: "ui.hero.applyDescription" },
  multiple = true,
  num = "1",
  onBrowseStart,
  onDropClaimed,
  onDropStart,
  onFiles,
  onboarding,
  renderServerFiles,
  supported,
  title,
  ...dropZoneProps
}: UnifiedDropZoneProps) => {
  const localizer = useUiLocalizer();
  const inputRef = useRef<HTMLInputElement>(null);
  const big = Boolean(dropZoneProps.big);
  const heroDetails = useContext(HeroDetailsContext);
  const claimFiles = useContext(FileClaimContext);
  const emit = (files: File[]) => {
    // Open the perceived-latency window: a drop/selection just began, measured against the first wasm
    // progress event (see lib/perf/op-perf-marks.ts → romweaver:before-start).
    markDropReceived();
    logger.trace("unified drop zone received files", {
      count: files.length,
      names: files.map((file) => file.name),
    });
    if (claimFiles?.(files)) {
      onDropClaimed?.();
      return;
    }
    onFiles(files);
  };
  const server = useServerAddFiles(
    inputRef,
    {
      accept: serverAcceptOf(dropZoneProps.accept, supported),
      multiple,
      onPick: (files) => {
        onDropStart?.();
        emit(files);
      },
    },
    renderServerFiles,
  );
  const supportedFormats = supported?.length ? <SupportedFormats groups={supported} /> : null;
  const popover =
    info || supportedFormats ? (
      <InfoPopover title={localizer.message("ui.drop.inputHandling")}>
        {info}
        {supportedFormats}
      </InfoPopover>
    ) : undefined;
  const dropCopy = big
    ? {
        label: heroLabel,
        labelCoarse: heroLabelCoarse,
        lead: (
          <div className="hero-lead">
            <span className="lead-title">{localizer.message(lead.line1)}</span>
            <span className="lead-description">{localizer.message(lead.description)}</span>
          </div>
        ),
      }
    : { hintCoarse: localizer.message("ui.drop.tap"), label: addLabel };
  // The single-file button goes straight to the device, whose last folder is the reason to press it.
  return (
    <StepSection
      className={
        big ? "is-input is-empty unified-drop-step unified-drop-step--hero simple-hero" : "is-input unified-drop-step"
      }
      headerAction={{
        disabled: dropZoneProps.disabled,
        label: localizer.message("ui.drop.addFiles"),
        onClick: () => inputRef.current?.click(),
      }}
      headerExtra={headerExtra}
      info={popover}
      num={num}
      title={title ?? localizer.message("ui.drop.inputs")}
    >
      {heading ? <h1 className="sr-only">{localizer.message(lead.line1)}</h1> : null}
      {beforeDropZone}
      <DropZone
        {...dropZoneProps}
        {...dropCopy}
        bare
        heroAction={localizer.message("ui.drop.addFiles")}
        inputRef={inputRef}
        multiple={multiple}
        onBrowseSingleStart={onBrowseStart}
        onBrowseStart={(event) => {
          onBrowseStart?.(event);
          server.onClick(event);
        }}
        onDropStart={onDropStart}
        onFiles={emit}
      />
      {afterDropZone}
      {server.dialog}
      {big ? (
        <>
          <HeroHelp
            extraGuides={extraGuides}
            guide={guide}
            onboarding={onboarding}
            supportedFormats={supportedFormats}
          />
          {heroDetails}
        </>
      ) : null}
    </StepSection>
  );
};

export { UnifiedDropZone, type WorkflowGuide };
