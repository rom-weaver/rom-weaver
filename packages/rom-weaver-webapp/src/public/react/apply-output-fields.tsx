import { useLatestRef } from "./use-latest-ref.ts";
import { WorkflowErrorMessage } from "./workflow-error-message.tsx";
import { Spool, TriangleAlert } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import {
  postApplyDownloadBehaviorOption,
  postApplyTestBehaviorOption,
  POST_APPLY_DOWNLOAD_BEHAVIOR_OPTIONS,
  POST_APPLY_TEST_BEHAVIOR_OPTIONS,
} from "../../lib/apply/post-apply-behavior.ts";
import type { BrowserApplyResult } from "../../platform/browser/browser-api.ts";
import { usePressThroughLayoutShift } from "../../presentation/react/use-press-through-layout-shift.ts";
import type { ProgressViewModel } from "../../presentation/workflow-presentation.ts";
import type { RomCheckActuals } from "./apply-patch-input-checks.ts";
import { getRomDisplayName } from "./apply-wrong-rom.ts";
import { DropdownSelect } from "./components/ds/dropdown-select.tsx";
import { FieldInfoToggle } from "./components/ds/compress-panel.tsx";
import { Drawer } from "./components/ds/drawer.tsx";
import { Notice } from "./components/ds/feedback.tsx";
import { FinishedNote } from "./components/ds/finished-note.tsx";
import { OutputField } from "./components/ds/output-card.tsx";
import { WorkflowOutputStep } from "./components/ds/workflow-output-step.tsx";
import { FitLabel, type FitText } from "./components/ds/fit-label.tsx";
import { useOpenJob } from "./components/ds/result-actions.tsx";
import { SendFilesButton } from "./send-files-button.tsx";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import { PatcherPrimaryAction } from "./components/patcher-output-controls.tsx";
import { ProgressActionButton } from "./components/progress-action-button.tsx";
import type { NoticeController, PatcherOutputController, PatcherUiController } from "./patcher-form.ts";
import type { PatcherOutputState } from "./patcher-presentation.ts";
import type { NoticeState, RomInputRowState } from "./patcher-ui-state.ts";
import { useRomWeaverAssetBaseUrl, useRomWeaverSettings, useUiLocalizer } from "./settings-context.tsx";
import { resolveAssetUrl } from "./asset-url.ts";
import { guideLink } from "./workflow-guides.ts";
import {
  setPostApplyDownloadBehaviorOverride,
  setPostApplyTestBehaviorOverride,
  usePostApplyDownloadBehaviorValue,
  usePostApplyTestBehaviorValue,
  useVerifyBootAfterApplyValue,
} from "./use-apply-download-orchestration.ts";
import type { PostApplyActionBehavior } from "../../types/settings.ts";
import { EmulatorJsAction } from "./apply-emulatorjs-action.tsx";
import { BootCheckStatus, VerifyBootField } from "./apply-boot-check.tsx";

/** Weave-related notices and export reveal state, threaded from the form. */
export type WeaveToolsState = {
  /** Persist the weave package choice, synced to user settings. */
  setWeavePackage: (value: string) => void;
  /** The run has optional entries (or patches toggled off): output checks only
   * describe the full chain. */
  hasOptionalEntries: boolean;
  /** Why the woven final result won't be verified against an expected output;
   * null when it will be, or when nothing declares an output. */
  outputVerification: { level: "warn"; message: string } | null;
  /** The per-track checks from the identification database were skipped (lookup unavailable). */
  memberChecksSkipped: boolean;
};

export type WeaveExportState = {
  msu1?: { included: boolean; setIncluded: (include: boolean) => void };
  weaveRom: boolean;
  /** Why export waits on the user (a malformed checks draft), shown beside the action. */
  blockedReason?: string;
  busy: boolean;
  cancelExport: () => void;
  downloadable: boolean;
  error: string;
  /** The finished weave, once there is one to download. */
  output?: PublicOutput | null;
  format: string;
  progress: ProgressViewModel | null;
  ready: boolean;
  runExport: () => Promise<void>;
  setWeaveRom: (value: boolean) => void;
  setFormat: (value: string) => void;
};
export const OutputHeaderField = ({
  disabled,
  headeredExtension,
  headerlessExtension,
  id = "rom-weaver-select-output-header",
  onChange,
  retained,
  value,
  visible,
}: {
  disabled: boolean;
  headeredExtension?: string;
  headerlessExtension?: string;
  id?: string;
  onChange: (value: "auto" | "keep" | "strip") => void;
  retained: boolean;
  value?: "auto" | "keep" | "strip";
  visible: boolean;
}) => {
  const localizer = useUiLocalizer();
  if (!visible) return null;
  const extensionsDiffer = !!headeredExtension && !!headerlessExtension && headeredExtension !== headerlessExtension;
  const info = {
    items: [
      localizer.message(retained ? "ui.apply.header.autoRetain" : "ui.apply.header.autoStrip"),
      localizer.message("ui.apply.header.keepInfo"),
      localizer.message("ui.apply.header.stripInfo"),
      ...(extensionsDiffer
        ? [localizer.message("ui.apply.header.extensionInfo", { headeredExtension, headerlessExtension })]
        : []),
    ],
    summary: localizer.message("ui.apply.header.summary"),
    title: localizer.message("ui.apply.header.title"),
  };
  return (
    <OutputField
      label={localizer.message("ui.apply.header.title")}
      labelInfo={<FieldInfoToggle info={info} label={localizer.message("ui.apply.header.title")} />}
    >
      <DropdownSelect
        aria-label={localizer.message("ui.apply.header.title")}
        className="select"
        disabled={disabled}
        id={id}
        onChange={(event) => onChange(event.currentTarget.value as "auto" | "keep" | "strip")}
        value={value || "auto"}
      >
        <option value="auto">
          {localizer.message(retained ? "ui.apply.header.autoKeep" : "ui.apply.header.autoStripOption")}
        </option>
        <option value="keep">{localizer.message("ui.apply.header.keep")}</option>
        <option value="strip">{localizer.message("ui.apply.header.strip")}</option>
      </DropdownSelect>
    </OutputField>
  );
};

const PostApplyActionField = ({
  disabled,
  id,
  label,
  onChange,
  options,
  value,
}: {
  disabled: boolean;
  id: string;
  label: string;
  onChange: (value: PostApplyActionBehavior) => void;
  options: typeof POST_APPLY_TEST_BEHAVIOR_OPTIONS;
  value: PostApplyActionBehavior;
}) => {
  const localizer = useUiLocalizer();
  return (
    <OutputField label={label}>
      <DropdownSelect
        aria-label={label}
        className="select"
        disabled={disabled}
        id={id}
        onChange={(event) => onChange(event.currentTarget.value as PostApplyActionBehavior)}
        value={value}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {localizer.message(option.labelId)}
          </option>
        ))}
      </DropdownSelect>
    </OutputField>
  );
};

/** These fields override the read-only host settings for the current Apply session. */
export const PostApplyBehaviorFields = ({
  bootCheckOwner,
  disabled,
  downloadSetting,
  testSetting,
  verifyBootSetting,
}: {
  bootCheckOwner?: string;
  disabled: boolean;
  downloadSetting: unknown;
  testSetting: unknown;
  verifyBootSetting: unknown;
}) => {
  const localizer = useUiLocalizer();
  const downloadValue = usePostApplyDownloadBehaviorValue(downloadSetting);
  const testValue = usePostApplyTestBehaviorValue(testSetting);
  return (
    <div className="post-apply-fields">
      <PostApplyActionField
        disabled={disabled}
        id="rom-weaver-select-post-apply-download"
        label={localizer.message("ui.apply.postDownload")}
        onChange={setPostApplyDownloadBehaviorOverride}
        options={POST_APPLY_DOWNLOAD_BEHAVIOR_OPTIONS}
        value={downloadValue}
      />
      <PostApplyActionField
        disabled={disabled}
        id="rom-weaver-select-post-apply-test"
        label={localizer.message("ui.apply.postTest")}
        onChange={setPostApplyTestBehaviorOverride}
        options={POST_APPLY_TEST_BEHAVIOR_OPTIONS}
        value={testValue}
      />
      <VerifyBootField disabled={disabled} owner={bootCheckOwner} setting={verifyBootSetting} />
    </div>
  );
};

/** Export while running shows the live bar; otherwise the create/download button. */
const WeaveExportAction = ({
  weaveActionLabel,
  weaveExport,
  disabled,
}: {
  weaveActionLabel: string;
  weaveExport: WeaveExportState;
  disabled: boolean;
}) => {
  const localizer = useUiLocalizer();
  const pressThroughLayoutShift = usePressThroughLayoutShift();
  if (weaveExport.busy) {
    return (
      <ProgressActionButton
        cancelLabel={localizer.message("ui.apply.cancelWeaveExport")}
        disabled
        label={weaveActionLabel}
        onCancel={weaveExport.cancelExport}
        onClick={() => undefined}
        progress={weaveExport.progress}
        progressId="rom-weaver-weave-export-progress"
      />
    );
  }
  return (
    <button
      className="btn primary slim weave-share"
      data-downloadable={weaveExport.downloadable || undefined}
      disabled={disabled}
      id="rom-weaver-button-export-weave"
      onClick={() => void weaveExport.runExport()}
      onPointerDown={pressThroughLayoutShift}
      type="button"
    >
      <Spool aria-hidden="true" />
      <FitLabel
        full={weaveActionLabel}
        short={weaveExport.downloadable ? localizer.message("ui.common.download") : undefined}
      />
    </button>
  );
};

const ApplyErrorNotice = ({
  notice,
  noticeController,
  onRetry,
}: {
  notice: NoticeState | null;
  noticeController?: NoticeController;
  onRetry?: () => void;
}) => {
  if (!notice?.visible) return null;
  return (
    <Notice
      copyDetails
      id="rom-weaver-row-error-message"
      level={notice.level === "warning" ? "warn" : "error"}
      onDismiss={notice.dismissible ? () => noticeController?.dismiss?.() : undefined}
    >
      <WorkflowErrorMessage message={notice.message} onRetry={onRetry} />
    </Notice>
  );
};

const ChecksumOverrideRow = ({
  state,
  uiController,
}: {
  state: ReturnType<PatcherUiController["getState"]>["checksumOverride"];
  uiController: PatcherUiController;
}) => {
  const localizer = useUiLocalizer();
  const assetBaseUrl = useRomWeaverAssetBaseUrl();
  if (!state.visible) return null;
  const guidePath = "docs/fix-checksum-errors";
  const help = guideLink(guidePath, localizer.message("ui.apply.validation.fixChecksum"), localizer);
  return (
    <>
      {state.namesDamagedPatch ? null : (
        <p>
          <a href={resolveAssetUrl(assetBaseUrl, guidePath)} hrefLang={help.hrefLang} target="_blank" rel="noreferrer">
            {help.text}
          </a>
        </p>
      )}
      <label className="checkrow warn">
        <input
          checked={state.checked}
          disabled={state.disabled}
          aria-describedby={state.namesDamagedPatch ? "rom-weaver-damaged-patch-warning" : undefined}
          id="rom-weaver-checkbox-checksum-override"
          onChange={(event) => uiController.setChecksumOverride?.(event.currentTarget.checked)}
          type="checkbox"
        />
        <span>
          {localizer.message(
            state.namesDamagedPatch
              ? "ui.apply.validation.overrideDamagedPatch"
              : "ui.apply.validation.overrideChecksum",
          )}
        </span>
      </label>
      {state.namesDamagedPatch ? (
        <Notice id="rom-weaver-damaged-patch-warning" level="warn">
          {localizer.message("ui.apply.validation.damagedPatchWarning")}
        </Notice>
      ) : null}
    </>
  );
};

/** The weave checks that this apply does not make, under the Apply button. */
const WeaveCheckNotes = ({
  hideUnverified,
  localizer,
  weaveTools,
}: {
  hideUnverified: boolean;
  localizer: ReturnType<typeof useUiLocalizer>;
  weaveTools?: WeaveToolsState;
}) => (
  <>
    {weaveTools?.memberChecksSkipped ? (
      <p aria-live="polite" className="patch-off-note" id="rom-weaver-weave-track-checks-skipped">
        <TriangleAlert aria-hidden="true" />
        <span>{localizer.message("ui.apply.weaveTrackChecksSkipped")}</span>
      </p>
    ) : null}
    {weaveTools?.outputVerification && !hideUnverified ? (
      <p aria-live="polite" className="patch-off-note" id="rom-weaver-weave-output-unverified">
        <TriangleAlert aria-hidden="true" />
        <span>{weaveTools.outputVerification.message}</span>
      </p>
    ) : null}
  </>
);

export const ApplyOutputAction = ({
  applyTotalTime,
  selectionEnabled,
  weaveTools,
  weaveVerificationError,
  cheatHeaderStripConflict,
  controllers,
  disabledPatchCount,
  emulatorCore,
  msu1Files,
  emulatorFileName,
  emulatorPlatform,
  emulatorOutput,
  emulatorSourceSha1,
  errorNotice,
  localizer,
  noticeController,
  onSelectView,
  outputState,
  uiController,
  uiState,
  wrongRomOnCard,
}: {
  applyTotalTime: PatcherOutputState["totalTiming"];
  selectionEnabled: boolean;
  weaveTools?: WeaveToolsState;
  weaveVerificationError: string | null;
  /** Cheats are On while a header strip is pinned - Apply stays blocked. */
  cheatHeaderStripConflict: string;
  controllers: { output: PatcherOutputController };
  disabledPatchCount: number;
  emulatorCore?: string;
  msu1Files?: File[];
  emulatorFileName?: string;
  emulatorPlatform?: string;
  emulatorOutput?: BrowserApplyResult["output"] | null;
  emulatorSourceSha1?: string;
  onSelectView?: (view: "test") => void;
  errorNotice: NoticeState | null;
  localizer: ReturnType<typeof useUiLocalizer>;
  noticeController?: NoticeController;
  outputState: PatcherOutputState;
  uiController: PatcherUiController;
  uiState: ReturnType<PatcherUiController["getState"]>;
  /** A patch card already explains the wrong ROM and offers the way on. This step stays quiet. */
  wrongRomOnCard?: boolean;
}) => {
  const settings = useRomWeaverSettings();
  const postApplyDownloadBehavior = usePostApplyDownloadBehaviorValue(settings.postApplyDownloadBehavior);
  const postApplyTestBehavior = usePostApplyTestBehaviorValue(settings.postApplyTestBehavior);
  const postApplyDownloadOption = postApplyDownloadBehaviorOption(postApplyDownloadBehavior);
  const postApplyTestOption = postApplyTestBehaviorOption(postApplyTestBehavior);
  const showDownloadFallback = !emulatorCore && (postApplyTestOption.visible || postApplyTestOption.automatic);
  const verifyBoot = useVerifyBootAfterApplyValue(settings.verifyBootAfterApply);
  const completedOutput = outputState.pendingDownloadFileName ? emulatorOutput : null;
  return (
    <>
      <ApplyErrorNotice
        notice={errorNotice}
        noticeController={noticeController}
        onRetry={() => controllers.output.runPrimaryAction()}
      />
      {wrongRomOnCard ? null : <ChecksumOverrideRow state={uiState.checksumOverride} uiController={uiController} />}
      <div className={disabledPatchCount ? "reveal is-open" : "reveal"} hidden={!disabledPatchCount}>
        <p aria-live="polite" className="patch-off-note">
          <TriangleAlert aria-hidden="true" />
          <span>{disabledPatchCount ? localizer.messageCount("ui.patch.offCount", disabledPatchCount) : ""}</span>
        </p>
      </div>
      {completedOutput ? (
        <FinishedNote
          fileName={outputState.pendingDownloadFileName || ""}
          saveStarted={outputState.pendingDownloadSaved}
        />
      ) : null}
      <PatcherPrimaryAction
        blockedReason={wrongRomOnCard ? localizer.message("ui.output.waitingForRom") : undefined}
        controller={controllers.output}
        disableRun={!selectionEnabled || !!weaveVerificationError || !!cheatHeaderStripConflict}
        disableReason={weaveVerificationError || cheatHeaderStripConflict || undefined}
        showCompletedDownload={postApplyDownloadOption.visible || showDownloadFallback}
        totalTime={applyTotalTime || undefined}
      />
      <EmulatorJsAction
        msu1Files={msu1Files}
        core={emulatorCore}
        fileName={emulatorFileName}
        onSelectView={onSelectView}
        output={completedOutput}
        platform={emulatorPlatform}
        shown={postApplyTestOption.visible}
        sourceSha1={emulatorSourceSha1}
      />
      <BootCheckStatus
        core={emulatorCore}
        enabled={verifyBoot}
        output={completedOutput}
        owner={controllers.output.bootCheckOwner}
        platform={emulatorPlatform}
      />
      {weaveVerificationError ? <Notice level="error">{weaveVerificationError}</Notice> : null}
      <WeaveCheckNotes
        localizer={localizer}
        hideUnverified={!!wrongRomOnCard && !uiState.checksumOverride.checked}
        weaveTools={weaveTools}
      />
    </>
  );
};

export const buildRomActualsById = (romInputs: RomInputRowState[]) => {
  const actualsById = new Map<string, RomCheckActuals>();
  for (const row of romInputs) {
    const actuals = {
      bytes: typeof row.size === "number" ? row.size : row.sourceSize,
      crc32: row.info.crc32 || undefined,
      md5: row.info.md5 || undefined,
      name: getRomDisplayName(row),
      sha1: row.info.sha1 || undefined,
    };
    actualsById.set(row.id, actuals);
    if (row.kind === "track" && row.info.fileName && !actualsById.has(row.info.fileName)) {
      actualsById.set(row.info.fileName, actuals);
    }
  }
  return actualsById;
};

export const getWeaveActionLabel = (
  weaveExport: WeaveExportState | undefined,
  localizer: ReturnType<typeof useUiLocalizer>,
  downloadable: boolean,
) => {
  if (!downloadable) return weaveExport ? localizer.message("ui.weaveExport.share") : "";
  if (!weaveExport?.downloadable) return "";
  const formatValue = weaveExport.format || "zip";
  const formatName = formatValue === "7z" ? "7z" : formatValue.toUpperCase();
  const downloadKey = weaveExport.weaveRom ? "ui.weaveExport.downloadRom" : "ui.weaveExport.download";
  return localizer.message(downloadKey, { format: formatName });
};

const WeaveOutputFields = ({
  weaveExport,
  weaveTools,
}: {
  weaveExport?: WeaveExportState;
  weaveTools?: WeaveToolsState;
}) => {
  const localizer = useUiLocalizer();
  if (!weaveExport) return null;
  const setWeaveContents = (includeRom: boolean) => {
    weaveTools?.setWeavePackage(includeRom ? "rom" : "patches");
  };
  return (
    <div className="weave-job-fields">
      <div className="weave-rom-option">
        <label className="checkrow" htmlFor="rom-weaver-weave-export-weave-rom">
          <input
            checked={weaveExport.weaveRom}
            disabled={weaveExport.busy}
            id="rom-weaver-weave-export-weave-rom"
            onChange={(event) => setWeaveContents(event.currentTarget.checked)}
            type="checkbox"
          />
          <span>{localizer.message("ui.weaveExport.includeRom")}</span>
        </label>
      </div>
      {weaveExport.msu1 ? (
        <label className="checkrow">
          <input
            id="rom-weaver-weave-export-msu1"
            type="checkbox"
            checked={weaveExport.msu1.included}
            disabled={weaveExport.busy}
            onChange={(event) => weaveExport.msu1?.setIncluded(event.currentTarget.checked)}
          />
          <span>{localizer.message("ui.weaveExport.includeMsu1")}</span>
        </label>
      ) : null}
      {weaveExport.weaveRom ? (
        <div className="weave-rom-warning">
          <Notice level="warn">{localizer.message("ui.weaveExport.romDistributionWarning")}</Notice>
        </div>
      ) : null}
    </div>
  );
};

export const WeaveOutputStep = ({
  weaveActionLabel,
  weaveExport,
  weaveTools,
  disabled,
  fileName,
  headerField,
  onFileNameChange,
  onFormatChange,
  combinedCheats,
  jobs,
  originals,
  startOver,
}: {
  weaveActionLabel: string;
  weaveExport: WeaveExportState;
  weaveTools: WeaveToolsState;
  disabled: boolean;
  fileName: string;
  headerField?: ReactNode;
  onFileNameChange: (value: string) => void;
  onFormatChange: (value: string) => void;
  combinedCheats?: boolean;
  jobs: ReactNode;
  /** The ROM files the weave was made for, handed on with a weave that does not hold them. */
  originals: readonly File[];
  startOver: ReactNode;
}) => {
  const localizer = useUiLocalizer();
  return (
    <WorkflowOutputStep
      action={
        <>
          {combinedCheats ? <p className="patch-off-note">{localizer.message("ui.weaveExport.cheatSteps")}</p> : null}
          {weaveExport.error || weaveExport.blockedReason ? (
            <Notice copyDetails={!!weaveExport.error} level="error">
              {weaveExport.error || weaveExport.blockedReason}
            </Notice>
          ) : null}
          <WeaveExportAction weaveActionLabel={weaveActionLabel} weaveExport={weaveExport} disabled={disabled} />
        </>
      }
      compress={{
        children: null,
        extraChildren: (
          <>
            <WeaveOutputFields weaveExport={weaveExport} weaveTools={weaveTools} />
            {headerField}
          </>
        ),
      }}
      disabled={weaveExport.busy}
      fault={!!weaveExport.error}
      fileName={fileName}
      fileNameId="rom-weaver-input-weave-file-name"
      fileNamePlaceholder={localizer.message("ui.weaveExport.outputFilename")}
      format={weaveExport.format}
      formatId="rom-weaver-weave-export-format"
      formatOptions={[
        { label: ".zip", value: "zip" },
        { label: ".7z", value: "7z" },
      ]}
      id="rom-weaver-weave-job"
      num="4"
      onFileNameChange={onFileNameChange}
      onFormatChange={onFormatChange}
      jobs={jobs}
      next={
        weaveExport.output && !weaveExport.busy ? (
          <SendFilesButton
            disabled={disabled}
            files={[...(weaveExport.weaveRom ? [] : originals), weaveExport.output]}
            label={{ full: localizer.message("ui.result.tryWeave") }}
            needsFreeApply
            view="patcher"
          />
        ) : null
      }
      startOver={startOver}
      title={localizer.message("ui.step.weave")}
    />
  );
};

export const SecondaryOutputJob = ({
  children,
  description,
  hash,
  id,
  label,
  onOpen,
  title,
}: {
  children: ReactNode;
  /** One line under the button's text, which makes the job a full-width row. */
  description?: string;
  hash?: string;
  id: string;
  /** The button's text. */
  label: FitText;
  /** Called when the drawer opens, so a job can start its work then. */
  onOpen?: () => void;
  /** The job's full name, over its fields. */
  title: string;
}) => {
  const [open, setOpen] = useOpenJob(id);
  const setOpenRef = useLatestRef(setOpen);
  useEffect(() => {
    if (open) onOpen?.();
  }, [onOpen, open]);
  const headingRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (typeof window === "undefined" || !hash) return;
    let frameId: number | undefined;
    const revealJob = () => {
      if (window.location.hash.toLowerCase() !== hash) return;
      setOpenRef.current(true);
      frameId = window.requestAnimationFrame(() => {
        frameId = undefined;
        headingRef.current?.scrollIntoView({ block: "start" });
        headingRef.current?.focus();
      });
    };
    revealJob();
    window.addEventListener("hashchange", revealJob);
    return () => {
      window.removeEventListener("hashchange", revealJob);
      if (frameId !== undefined) window.cancelAnimationFrame(frameId);
    };
  }, [hash, setOpenRef]);
  return (
    <div id={id}>
      <Drawer
        bodyClassName="weave-job-content"
        className={description ? "weave-job is-described" : "weave-job"}
        headingRef={headingRef}
        label={
          description ? (
            <>
              <FitLabel {...label} />
              <span className="result-job-desc">{description}</span>
            </>
          ) : (
            <FitLabel {...label} />
          )
        }
        onToggle={setOpen}
        open={open}
      >
        <h3 className="result-job-title">{title}</h3>
        {children}
      </Drawer>
    </div>
  );
};

/** Weave export is the optional alternate job on the Apply route. */
export const WeaveSecondaryJob = ({
  weaveActionLabel,
  weaveExport,
  weaveTools,
  disabled,
  combinedCheats,
}: {
  weaveActionLabel: string;
  weaveExport: WeaveExportState;
  weaveTools: WeaveToolsState;
  disabled: boolean;
  combinedCheats?: boolean;
}) => {
  const localizer = useUiLocalizer();
  return (
    <SecondaryOutputJob
      description={localizer.message("ui.result.weaveFileDescription")}
      hash="#weave"
      id="rom-weaver-weave-job"
      label={{ full: localizer.message("ui.result.weaveFile") }}
      title={localizer.message("ui.secondary.downloadWeave")}
    >
      {combinedCheats ? <p className="patch-off-note">{localizer.message("ui.weaveExport.cheatSteps")}</p> : null}
      <WeaveOutputFields weaveExport={weaveExport} weaveTools={weaveTools} />
      {weaveExport.error || weaveExport.blockedReason ? (
        <Notice copyDetails={!!weaveExport.error} level="error">
          {weaveExport.error || weaveExport.blockedReason}
        </Notice>
      ) : null}
      <WeaveExportAction weaveActionLabel={weaveActionLabel} weaveExport={weaveExport} disabled={disabled} />
    </SecondaryOutputJob>
  );
};

/** Apply is the optional alternate job on the Weave route. */
export const ApplySecondaryJob = ({ children, label }: { children: ReactNode; label?: string }) => {
  const localizer = useUiLocalizer();
  return (
    <SecondaryOutputJob
      id="rom-weaver-apply-job"
      label={{ full: localizer.message("ui.result.patchedRom") }}
      title={label || localizer.message("ui.secondary.downloadThisRom")}
    >
      {children}
    </SecondaryOutputJob>
  );
};
