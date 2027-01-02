import { SendFilesButton } from "./send-files-button.tsx";
import type { ReactNode } from "react";
import { getLiteralFileNameExtension, getOutputExtensions } from "../../lib/output/output-name-validation.ts";
import { RelatedStrip } from "../../webapp/components/related-strip.tsx";
import type { ApplyFormMode, describeWeaveJob } from "./apply-form-state.ts";
import { Msu1SecondaryJob, type Msu1Selection } from "./apply-msu1-pack-job.tsx";
import { buildApplyOutputDetails, buildTotalTimeReadout } from "./apply-output-details.tsx";
import { ApplySecondaryJob, SecondaryOutputJob, WeaveOutputStep, WeaveSecondaryJob } from "./apply-output-fields.tsx";
import { ReviewOutputShortcut } from "./apply-review-output-shortcut.tsx";
import { SectionNotice } from "./apply-section-notice.tsx";
import { buildOutputCompressionPanel } from "./components/ds/compress-panel.tsx";
import { type buildDiscOptions, YoullGet } from "./components/ds/disc-card.tsx";
import { Notice } from "./components/ds/feedback.tsx";
import { InfoPopover } from "./components/ds/layout.tsx";
import { OutputCard, type OutputCardProps } from "./components/ds/output-card.tsx";
import { StartOverButton } from "./components/ds/start-over.tsx";
import { WorkflowOutputStep } from "./components/ds/workflow-output-step.tsx";
import type { PatcherOutputController } from "./patcher-form.ts";
import type { NoticeState, RomInputRowState } from "./patcher-ui-state.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import type { useCombinedPatch } from "./use-combined-patch.tsx";

type OutputState = ReturnType<PatcherOutputController["getState"]>;

/** The output card's settings. */
export const buildApplyOutputProps = ({
  action,
  controller,
  disabled,
  discOptions,
  extraFields,
  header,
  localizer,
  outputState,
  romInputs,
}: {
  action: ReactNode;
  controller: PatcherOutputController;
  disabled: boolean;
  discOptions: ReturnType<typeof buildDiscOptions>;
  extraFields: ReactNode;
  header: { headeredExtension?: string; headerlessExtension?: string };
  localizer: ReturnType<typeof useUiLocalizer>;
  outputState: OutputState;
  romInputs: RomInputRowState[];
}): OutputCardProps => ({
  action: (
    <>
      <YoullGet rows={discOptions.rows} />
      {action}
    </>
  ),
  compress: buildOutputCompressionPanel({
    disabled,
    extraChildren: extraFields,
    // The format picker beside the file name already sets the compression type.
    fields: outputState.compress?.fields,
    note: outputState.compress?.note,
    onFieldChange: (key, value, updates) => controller.setOutputCompressOption?.(key, value, updates),
    readouts: (
      <>
        {discOptions.readout}
        {buildTotalTimeReadout(outputState.totalTiming, localizer)}
      </>
    ),
  }),
  details: buildApplyOutputDetails(outputState),
  disabled,
  fileName: outputState.displayFileName,
  fileNameId: "rom-weaver-input-output-file-name",
  fileNamePlaceholder: localizer.message("ui.apply.outputFilename"),
  format: outputState.compressionFormat,
  // A header strip or restore swaps the ROM extension (smc/sfc), so either one is a real output name.
  outputExtensions: getOutputExtensions(
    [
      ...romInputs.map((row) => getLiteralFileNameExtension(row.info.fileName)),
      header.headeredExtension,
      header.headerlessExtension,
    ],
    outputState.compressionFormat,
    { inputFileName: romInputs[0]?.info.fileName },
  ),
  formatPending: outputState.formatPending,
  formatId: "rom-weaver-select-output-format",
  formatOptions: outputState.options,
  nameSource: outputState.identifiedName
    ? {
        identifiedName: outputState.identifiedName.name,
        on: outputState.identifiedName.on,
        onChange: (on) => controller.setUseIdentifiedName(on),
      }
    : null,
  onFileNameChange: (value) => controller.setDisplayFileName(value),
  onFormatChange: (value) => controller.setOutputCompression(value),
});

const renderApplyTimingMeta = (
  applyDone: boolean,
  localizer: ReturnType<typeof useUiLocalizer>,
  applyTiming?: string,
  compressTiming?: string,
): ReactNode => {
  if (applyDone) {
    return (
      <>
        {applyTiming ? (
          <span className="rb mono done-chip">
            <span className="k">{localizer.message("ui.step.apply")}</span>
            <span className="t">{applyTiming}</span>
          </span>
        ) : null}
        {compressTiming ? (
          <span className="rb mono done-chip" style={{ animationDelay: "0.19s" }}>
            <span className="k">{localizer.message("ui.apply.compress")}</span>
            <span className="t">{compressTiming}</span>
          </span>
        ) : null}
      </>
    );
  }
  if (!applyTiming) return undefined;
  return (
    <span className="rb mono">
      <span className="k">{localizer.message("ui.step.apply")}</span>
      <span className="t">{applyTiming}</span>
    </span>
  );
};

type OutputJobs = {
  applyDone: boolean;
  applyFailed: boolean;
  combinedPatch: ReturnType<typeof useCombinedPatch> | undefined;
  /** The combined patch supports one ROM only. */
  combinedPatchNeedsRom: boolean;
  controller: PatcherOutputController;
  disabled: boolean;
  emulatorCore: string | undefined;
  msu1: Msu1Selection | undefined;
  notice: ReactNode;
  outputProps: OutputCardProps;
  outputState: OutputState;
  running: boolean;
  weaveHeaderField: ReactNode;
  weaveJob: ReturnType<typeof describeWeaveJob>;
};

/** Renders the ROM download as a side job. */
const RomDownloadJob = ({ label, notice, outputProps }: OutputJobs & { label?: string }) => (
  <ApplySecondaryJob label={label}>
    <OutputCard {...outputProps} className="apply-output" />
    {notice}
  </ApplySecondaryJob>
);

const CombinedPatchRomNotice = () => {
  const localizer = useUiLocalizer();
  return <Notice level="warn">{localizer.message("ui.combinedPatch.needsRom")}</Notice>;
};

/** Renders the combined patch as a side job. */
const CombinedPatchJob = ({ combinedPatch, combinedPatchNeedsRom }: OutputJobs) => {
  const localizer = useUiLocalizer();
  if (!combinedPatch) return null;
  return (
    <SecondaryOutputJob
      description={localizer.message("ui.result.singlePatchDescription")}
      id="rom-weaver-combined-patch-job"
      label={{ full: localizer.message("ui.result.singlePatch") }}
      title={localizer.message("ui.combinedPatch.downloadTitle")}
    >
      {combinedPatchNeedsRom ? <CombinedPatchRomNotice /> : null}
      <OutputCard {...combinedPatch.outputProps} />
    </SecondaryOutputJob>
  );
};

const Msu1Job = ({ disabled, emulatorCore, msu1, outputState }: OutputJobs) =>
  msu1 ? (
    <Msu1SecondaryJob
      {...msu1}
      disabled={disabled}
      emulatorCore={emulatorCore}
      outputFileName={outputState.pendingDownloadFileName || outputState.displayFileName}
    />
  ) : null;

/** Step 4 of the Weave page. */
const WeavePageOutputStep = (jobs: OutputJobs) => {
  const { controller, disabled, outputState, weaveJob } = jobs;
  if (!weaveJob) return null;
  const { weaveExport } = weaveJob;
  return (
    <WeaveOutputStep
      {...weaveJob}
      fileName={outputState.displayFileName}
      headerField={jobs.weaveHeaderField}
      onFileNameChange={(value) => controller.setDisplayFileName(value)}
      onFormatChange={(value) => {
        weaveExport.setFormat(value);
        controller.setOutputCompression(value);
      }}
      originals={jobs.combinedPatch?.originals ?? []}
      startOver={<StartOverButton disabled={disabled} show={weaveExport.downloadable && !weaveExport.busy} />}
      jobs={
        <>
          <RomDownloadJob {...jobs} />
          <CombinedPatchJob {...jobs} />
          <Msu1Job {...jobs} />
        </>
      }
    />
  );
};

/** Step 4 of the Apply page. */
const ApplyPageOutputStep = (jobs: OutputJobs) => {
  const { applyDone, applyFailed, combinedPatch, disabled, notice, outputProps, outputState, running, weaveJob } = jobs;
  const localizer = useUiLocalizer();
  return (
    <WorkflowOutputStep
      {...outputProps}
      className="apply-output"
      fault={applyFailed}
      id="rom-weaver-row-output-file-name"
      info={
        <InfoPopover title={localizer.message("ui.apply.outputOptions.title")}>
          <strong>{localizer.message("ui.apply.outputOptions.output")}</strong>
          <ul>
            <li>{localizer.message("ui.apply.outputOptions.filename")}</li>
            <li>{localizer.message("ui.apply.outputOptions.containers")}</li>
            <li>{localizer.message("ui.apply.outputOptions.compression")}</li>
          </ul>
        </InfoPopover>
      }
      meta={renderApplyTimingMeta(applyDone, localizer, outputState.applyTiming, outputState.compressTiming)}
      notice={notice}
      num="4"
      startOver={<StartOverButton disabled={disabled} show={applyDone && !running} />}
      jobs={
        <>
          {weaveJob ? <WeaveSecondaryJob {...weaveJob} /> : null}
          <CombinedPatchJob {...jobs} />
        </>
      }
      jobsTitle={weaveJob || combinedPatch ? localizer.message("ui.result.share") : undefined}
      leadingJobs={<Msu1Job {...jobs} />}
      title={localizer.message("ui.step.apply")}
      woven={applyDone || running}
    />
  );
};

/** Step 4 of the Create page. */
const CreatePageOutputStep = (jobs: OutputJobs) => {
  const { combinedPatch, combinedPatchNeedsRom, disabled, weaveJob } = jobs;
  const localizer = useUiLocalizer();
  if (!combinedPatch) return null;
  return (
    <WorkflowOutputStep
      {...combinedPatch.outputProps}
      num="4"
      title={localizer.message("ui.combinedPatch.title")}
      id="rom-weaver-combined-patch-output"
      notice={combinedPatchNeedsRom ? <CombinedPatchRomNotice /> : undefined}
      next={
        combinedPatch.output && !combinedPatch.busy ? (
          <SendFilesButton
            disabled={disabled}
            files={[...combinedPatch.originals, combinedPatch.output]}
            label={{ full: localizer.message("ui.finished.tryPatch") }}
            needsFreeApply
            view="patcher"
          />
        ) : null
      }
      startOver={<StartOverButton disabled={disabled} show={combinedPatch.done && !combinedPatch.busy} />}
      jobs={
        <>
          <RomDownloadJob {...jobs} label={localizer.message("ui.secondary.downloadRom")} />
          {weaveJob ? <WeaveSecondaryJob {...weaveJob} /> : null}
        </>
      }
    />
  );
};

export const OutputNotice = ({
  onDismiss,
  onRetry,
  state,
}: {
  onDismiss: () => void;
  onRetry: () => void;
  state: NoticeState;
}) => (
  <SectionNotice
    id={state.level === "warning" ? "rom-weaver-output-warning-message" : "rom-weaver-output-notice-message"}
    onDismiss={onDismiss}
    onRetry={onRetry}
    state={state}
  />
);

const OUTPUT_STEPS = { apply: ApplyPageOutputStep, create: CreatePageOutputStep, weave: WeavePageOutputStep };

/** Step 4, and what follows it. */
export const ApplyOutputSteps = ({
  jobs,
  mode,
  onSelectTab,
  reviewReady,
}: {
  jobs: OutputJobs;
  mode: ApplyFormMode;
  onSelectTab: ((id: string) => void) | undefined;
  /** The output can be reviewed, and nothing else covers the screen. */
  reviewReady: boolean;
}) => {
  const OutputStep = OUTPUT_STEPS[mode];
  return (
    <>
      <OutputStep {...jobs} />
      {jobs.applyDone && onSelectTab ? <RelatedStrip entryKey="patcher" onSelectTab={onSelectTab} /> : null}
      {mode === "apply" ? <ReviewOutputShortcut ready={reviewReady} /> : null}
    </>
  );
};
