import type { useCombinedPatch } from "./use-combined-patch.tsx";
import { SecondaryOutputJob } from "./apply-output-fields.tsx";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { setWorkbenchActivity } from "../../lib/activity-store.ts";
import { getLiteralFileNameExtension, getOutputExtensions } from "../../lib/output/output-name-validation.ts";
import type { WeaveRomExpectation } from "../../lib/weave/weave-session-model.ts";
import { validatePatchDependencies } from "../../lib/weave/weave-targets.ts";
import type { BrowserApplyResult } from "../../platform/browser/browser-api.ts";
import type { ParsedWeaveChecks } from "../../types/weave.ts";
import { RelatedStrip } from "../../webapp/components/related-strip.tsx";
import { getCheatHeaderStripConflict } from "../../lib/cheats/header-guard.ts";
import { ApplyPatchListStep } from "./apply-patch-list-step.tsx";
import {
  findWrongRomPatchIndex,
  getWrongRomAllowance,
  hasDamagedPatch,
  type WrongRomRecovery,
} from "./apply-wrong-rom.ts";
import { ReviewOutputShortcut } from "./apply-review-output-shortcut.tsx";
import type { CheatStackRenderState } from "./components/cheat-database-section.tsx";
import { getEmulatorJsCore } from "./components/emulatorjs.ts";
import { buildOutputCompressionPanel } from "./components/ds/compress-panel.tsx";
import { Notice } from "./components/ds/feedback.tsx";
import { buildApplyOutputDetails, buildTotalTimeReadout } from "./apply-output-details.tsx";
import {
  databaseOnlyChecks,
  ROM_LOOKUP_MESSAGES,
  romLookupSource,
  RomExpectationCard,
  RomSearch,
  type RomExpectation,
} from "./components/ds/rom-expectation-card.tsx";
import { GhostSteps } from "./components/ds/ghost-steps.tsx";
import { InfoPopover, NeedsInput } from "./components/ds/layout.tsx";
import {
  getViewTutorialStep,
  SampleTutorial,
  type SampleTutorialStep,
  useGuidedSampleStart,
} from "./components/ds/sample-tutorial.tsx";
import { skipSourceIdentification } from "../../lib/input/input-identification-policy.ts";
import { UnifiedDropZone } from "./components/ds/unified-drop-zone.tsx";
import { WorkflowOutputStep } from "./components/ds/workflow-output-step.tsx";
import { StartOverButton } from "./components/ds/start-over.tsx";
import { Msu1SecondaryJob, type Msu1Selection } from "./apply-msu1-pack-job.tsx";
import { OutputCard, type OutputCardProps } from "./components/ds/output-card.tsx";
import { WorkflowRomInputStep } from "./components/ds/workflow-rom-input-step.tsx";
import {
  ARCHIVE_FILE_EXTENSIONS,
  PATCH_FILE_EXTENSIONS,
  ROM_FILE_EXTENSIONS,
  isArchiveFileName,
  isRomFileName,
} from "./file-classification.ts";
import { getFileInputAcceptAttributes } from "./file-input-accept";
import type {
  NoticeController,
  PatcherOutputController,
  PatcherStackController,
  PatcherUiController,
  StartupState,
} from "./patcher-form.ts";
import type { PatcherSectionNoticeKey, RomInputRowState } from "./patcher-ui-state.ts";
import { resolveAssetUrl } from "./asset-url.ts";
import { useRomWeaverAssetBaseUrl, useRomWeaverSettings, useUiLocalizer } from "./settings-context.tsx";
import type { WeavePatchMeta } from "./use-weave-apply-session.ts";
import type { PatchInputBasis } from "./patch-input-basis.ts";
import { useExpectedRomIdentification } from "./use-expected-rom-identification.ts";
import { useRomLookup, type RomLookupResultRequest } from "./use-rom-lookup.ts";
import type { PendingDrop } from "./use-unified-apply-drop.ts";
import {
  parseChainInputExpectation,
  buildPlanBaseExpectation,
  buildRomVerificationStates,
  type RomIdentificationState,
  buildRomIdentificationStates,
} from "./apply-rom-expectations.ts";
import { getWeaveVerificationError } from "./apply-declared-checksums.ts";
import { canApplySelection } from "./apply-selection.ts";
import {
  type WeaveToolsState,
  type WeaveExportState,
  OutputHeaderField,
  PostApplyBehaviorFields,
  ApplyOutputAction,
  ApplySecondaryJob,
  buildRomActualsById,
  getWeaveActionLabel,
  WeaveOutputStep,
  WeaveSecondaryJob,
} from "./apply-output-fields.tsx";
import { type RomRowDeps, groupRomInputs, renderRomInputRow, renderDiscGroup } from "./apply-rom-input-rows.tsx";
import { SectionNotice } from "./apply-section-notice.tsx";
import { FIRST_WEAVE_ASSET, usePendingCardMorph, ApplyDropAfter, ApplySampleStart } from "./apply-drop-after.tsx";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import { localizeGuides, WORKFLOW_GUIDES } from "./workflow-guides.ts";
import { clearGuidedSampleQuery } from "./guided-sample-start.ts";

/** Whether the bench holds files of the reader's own, staged or still staging. */
const benchHoldsFiles = (romCount: number, patchCount: number, dropCount: number, staging: boolean) =>
  romCount + patchCount + dropCount > 0 || staging;

/** What the steps before any files need from the form: whether the bench is
    ready to tour, whether the Identify search is on the page, and the practice
    files Continue loads when the reader has none. */
type ApplyTutorialInputs = {
  loadPractice: () => void;
  loading: boolean;
  ready: boolean;
  searchShown: boolean;
};

/**
 * The guided Apply run. It starts on the empty drop zone and waits there: the
 * reader adds files by any of the real routes, looks a ROM up instead, or
 * presses Continue on the search to use the practice files - so nothing
 * appears on the bench they did not ask for.
 */
const getApplySampleTutorialSteps = (
  localizer: ReturnType<typeof useUiLocalizer>,
  inputs: ApplyTutorialInputs,
): readonly SampleTutorialStep[] => [
  {
    actions: [
      ["drop", localizer.message("ui.apply.tutorial.dropFiles")],
      ["drop", localizer.message("ui.apply.tutorial.browse")],
      ["archive", localizer.message("ui.apply.tutorial.archives")],
      ["download", localizer.message("ui.apply.tutorial.practiceFiles")],
    ],
    body: localizer.message("ui.apply.tutorial.addFiles.body"),
    // Some files in but not all - a ROM without a patch - hide the search the
    // next step frames, so Continue here waits for the rest or loads the
    // practice files itself.
    busy: !(inputs.ready || inputs.searchShown) && inputs.loading,
    locked: !(inputs.ready || inputs.searchShown),
    onContinue: inputs.loadPractice,
    placement: "below",
    target: "#rom-weaver-container .unified-drop-step",
    title: localizer.message("ui.apply.tutorial.addFiles.title"),
    tryIt: localizer.message(
      inputs.ready ? "ui.apply.tutorial.addFiles.readyTryIt" : "ui.apply.tutorial.addFiles.tryIt",
    ),
  },
  // The other way in: the search under the empty drop zone. The page hides it
  // once a ROM is added or the patches supply the ROM checks, and the run then
  // passes over this step. A chosen match moves the search into the ROM card,
  // and the ring follows it there.
  {
    body: localizer.message("ui.apply.tutorial.identify.body"),
    busy: !inputs.ready && inputs.loading,
    locked: !inputs.ready,
    onContinue: inputs.loadPractice,
    skip: !inputs.searchShown,
    target: "#rom-weaver-container .identify-search, #rom-weaver-row-file-rom",
    title: localizer.message("ui.apply.tutorial.identify.title"),
    tryIt: localizer.message(
      inputs.ready
        ? "ui.apply.tutorial.addFiles.readyTryIt"
        : inputs.searchShown
          ? "ui.apply.tutorial.identify.tryIt"
          : "ui.apply.tutorial.addFiles.tryIt",
    ),
  },
  getViewTutorialStep(localizer, "#rom-weaver-row-file-rom", {
    actions: [
      ["checks", localizer.message("ui.apply.tutorial.checks")],
      ["remove", localizer.message("ui.apply.tutorial.remove")],
    ],
    body: localizer.message("ui.apply.tutorial.rom.body"),
    target: "#rom-weaver-row-file-rom",
    title: localizer.message("ui.apply.tutorial.rom.title"),
    tryIt: localizer.message("ui.apply.tutorial.rom.tryIt"),
  }),
  {
    actions: [
      ["toggle", localizer.message("ui.apply.tutorial.toggle")],
      ["reorder", localizer.message("ui.apply.tutorial.moveUp")],
      ["reorder", localizer.message("ui.apply.tutorial.moveDown")],
      ["header", localizer.message("ui.apply.tutorial.header")],
      ["checks", localizer.message("ui.apply.tutorial.checks")],
      ["replace", localizer.message("ui.apply.tutorial.replacePatch")],
      ["menu", localizer.message("ui.apply.tutorial.patchDetails")],
      ["menu", localizer.message("ui.apply.tutorial.addCheats")],
    ],
    body: localizer.message("ui.apply.tutorial.patches.body"),
    openMenu: true,
    target: "#rom-weaver-row-patch-stack",
    title: localizer.message("ui.apply.tutorial.patches.title"),
    tryIt: localizer.message("ui.apply.tutorial.patches.tryIt"),
  },
  {
    actions: [
      ["options", localizer.message("ui.apply.tutorial.outputName")],
      ["options", localizer.message("ui.apply.tutorial.format")],
      ["apply", localizer.message("ui.apply.tutorial.applyDownload")],
    ],
    body: localizer.message("ui.apply.tutorial.output.body"),
    cta: ".btn.run",
    placement: "top",
    target: "#rom-weaver-row-output-file-name",
    title: localizer.message("ui.apply.tutorial.output.title"),
    tryIt: localizer.message("ui.apply.tutorial.output.tryIt"),
  },
];

const getCheatsTutorialSteps = (
  localizer: ReturnType<typeof useUiLocalizer>,
  createPage: boolean,
): readonly SampleTutorialStep[] => [
  {
    actions: [["checks", "Checks"]],
    body: "This checksum-matched homebrew ROM unlocks a small practice catalog for this guide.",
    target: "#rom-weaver-row-file-rom",
    title: "Start with the practice ROM",
  },
  {
    actions: [["menu", "Add cheats to the patch order"]],
    body: "Open the cheat picker, add practice cheats, and inspect the address, value, and optional compare byte.",
    target: "#rom-weaver-row-patch-stack",
    title: "Choose cheats",
  },
  {
    actions: [
      ["toggle", "On or off"],
      ["reorder", "Change order"],
      ["menu", "Details"],
    ],
    body: "Cheats share the patch stack. Switch them on, inspect their writes, and place them in execution order.",
    openMenu: true,
    target: "#rom-weaver-row-patch-stack",
    title: "Review the stack",
  },
  {
    actions: [["apply", createPage ? localizer.message("ui.combinedPatch.create") : "Apply & download"]],
    body: createPage
      ? localizer.message("ui.combinedPatch.description")
      : "Apply the stack to bake the selected cheats into a new ROM.",
    cta: ".btn.run",
    placement: "top",
    target: createPage ? "#rom-weaver-combined-patch-output" : "#rom-weaver-row-output-file-name",
    title: createPage ? localizer.message("ui.combinedPatch.title") : "Apply the cheats",
  },
];

const getWeaveSampleTutorialSteps = (localizer: ReturnType<typeof useUiLocalizer>): readonly SampleTutorialStep[] => [
  getViewTutorialStep(localizer, "#rom-weaver-row-file-rom", {
    actions: [
      ["checks", localizer.message("ui.apply.tutorial.checks")],
      ["remove", localizer.message("ui.apply.tutorial.remove")],
    ],
    body: localizer.message("ui.apply.weaveTutorial.rom.body"),
    target: "#rom-weaver-row-file-rom",
    title: localizer.message("ui.apply.weaveTutorial.rom.title"),
  }),
  {
    actions: [
      ["reorder", localizer.message("ui.apply.tutorial.moveUp")],
      ["reorder", localizer.message("ui.apply.tutorial.moveDown")],
      ["toggle", localizer.message("ui.apply.weaveTutorial.optional")],
      ["menu", localizer.message("ui.apply.tutorial.patchDetails")],
    ],
    body: localizer.message("ui.apply.weaveTutorial.patches.body"),
    openMenu: true,
    target: "#rom-weaver-row-patch-stack",
    title: localizer.message("ui.apply.weaveTutorial.patches.title"),
  },
  {
    actions: [["weave", localizer.message("ui.apply.weaveTutorial.weavePatches")]],
    body: localizer.message("ui.apply.weaveTutorial.safeWeave.body"),
    placement: "top",
    target: "#rom-weaver-weave-job",
    title: localizer.message("ui.apply.weaveTutorial.safeWeave.title"),
  },
  {
    actions: [["weave", localizer.message("ui.weaveExport.share")]],
    body: localizer.message("ui.apply.weaveTutorial.download.body"),
    cta: "#rom-weaver-button-export-weave",
    placement: "top",
    target: "#rom-weaver-weave-job",
    title: localizer.message("ui.apply.weaveTutorial.download.title"),
  },
];

/**
 * Purely presentational apply-workflow view: renders the step layout from the
 * ui/patchStack/output/notice/dialog controllers ApplyPatchForm wires up.
 */

/** Full registry support, listed in the step 1 info popover. */
const getApplySupportedFiles = (localizer: ReturnType<typeof useUiLocalizer>) =>
  [
    { extensions: ROM_FILE_EXTENSIONS, label: localizer.message("ui.apply.fileTypes.roms") },
    { extensions: PATCH_FILE_EXTENSIONS, label: localizer.message("ui.apply.fileTypes.patches") },
    { extensions: ARCHIVE_FILE_EXTENSIONS, label: localizer.message("ui.apply.fileTypes.archives") },
  ] as const;

/** Patch On/Off plumbing from the form: stable-id toggle set + index toggle. */
type PatchEnablement = {
  disabledIds: ReadonlySet<string>;
  getPatchIds: () => string[];
  onToggle: (index: number) => void;
};

// The apply view is a singleton in the webapp; a stable per-workflow key keeps
// its activity slot separate from the create/trim forms in the shared store.
const APPLY_ACTIVITY_KEY = "react-apply-view";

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

/**
 * The "ROM header" select only exists when the staged ROM has a strippable copier
 * header (the checksum variants carry the detection). Auto uses the engine's
 * `retainOnOutput` metadata to label whether the header will be kept.
 */
const resolveOutputHeaderOptions = (romInputs: RomInputRowState[]) => {
  const variant = romInputs
    .flatMap((row) => row.info.checksumVariants || [])
    .find(
      (candidate) =>
        candidate.applyCompatibility?.removeHeader === true || candidate.applyCompatibility?.strip_header === true,
    );
  const transform = variant?.transforms?.removeHeader as
    | { headeredExtension?: string; headerlessExtension?: string; retainOnOutput?: boolean }
    | undefined;
  return {
    headeredExtension: transform?.headeredExtension,
    headerlessExtension: transform?.headerlessExtension,
    retained: transform?.retainOnOutput !== false,
    visible: !!variant,
  };
};

/** Fetches the bundled sample and hands it to the drop path, for both guided tutorials. */
const useGuidedSampleLoader = (input: {
  assetBaseUrl: string | undefined;
  mode: "apply" | "weave" | "create";
  createCheatSampleRequestId?: number;
  /** Whether the bench already holds the reader's files, which a sample MUST NOT join or replace. */
  hasInputs: boolean;
  onDrop: (files: File[]) => void;
  onStartWeave: () => void;
  onPracticeCheatSampleChange?: (active: boolean) => void;
}) => {
  const localizer = useUiLocalizer();
  const [sampleLoading, setSampleLoading] = useState(false);
  const [sampleError, setSampleError] = useState("");
  const [sampleTutorial, setSampleTutorial] = useState<"apply" | "apply-cheats" | "weave" | null>(null);
  const loadGenerationRef = useRef(0);
  const closeSampleTutorial = () => {
    loadGenerationRef.current += 1;
    setSampleLoading(false);
    setSampleTutorial(null);
  };
  useEffect(
    () => () => {
      loadGenerationRef.current += 1;
    },
    [],
  );
  const loadFirstWeave = async (guide: "apply" | "apply-cheats" | "apply-sample" | "weave") => {
    const generation = ++loadGenerationRef.current;
    setSampleLoading(true);
    setSampleError("");
    try {
      const sampleAsset = guide === "apply-cheats" ? "hello-world.nes" : FIRST_WEAVE_ASSET;
      const response = await fetch(resolveAssetUrl(input.assetBaseUrl, sampleAsset));
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      if (generation !== loadGenerationRef.current) return;
      const sample = new File([blob], sampleAsset, {
        type: guide === "apply-cheats" ? "application/octet-stream" : "application/zip",
      });
      // The generated homebrew ROM is not in the public identify database. The
      // tutorial MUST become ready without downloading and staging that data.
      skipSourceIdentification(sample);
      input.onDrop([sample]);
      input.onPracticeCheatSampleChange?.(true);
    } catch {
      if (generation !== loadGenerationRef.current) return;
      // Guided Apply stays on the step that started the load, where the card
      // shows why and the reader can still add files of their own; the others
      // close.
      if (guide !== "apply") setSampleTutorial(null);
      input.onPracticeCheatSampleChange?.(false);
      setSampleError(localizer.message("ui.apply.tutorial.sampleLoadFailed"));
    } finally {
      if (generation === loadGenerationRef.current) setSampleLoading(false);
    }
  };
  // Guided Apply opens on the empty drop zone; the practice files load only
  // when the reader asks for them from the guide card.
  const startApplySample = () => {
    loadGenerationRef.current += 1;
    setSampleLoading(false);
    setSampleError("");
    setSampleTutorial("apply");
  };
  const loadApplyPractice = () => {
    void loadFirstWeave("apply");
  };
  // The instant sample stages the practice files without opening the walkthrough
  // or applying anything. A bench holding the reader's files keeps them: the
  // walkthrough opens with the reason instead.
  const startApplySampleNow = () => {
    clearGuidedSampleQuery();
    if (input.hasInputs) {
      loadGenerationRef.current += 1;
      setSampleLoading(false);
      setSampleError(localizer.message("ui.apply.tutorial.sampleBusy"));
      setSampleTutorial("apply");
      return;
    }
    void loadFirstWeave("apply-sample");
  };
  const startApplyCheatsSample = () => {
    setSampleTutorial("apply-cheats");
    void loadFirstWeave("apply-cheats");
  };
  const startWeaveSample = () => {
    input.onStartWeave();
    setSampleTutorial("weave");
    void loadFirstWeave("weave");
  };
  const handledCreateCheats = useRef(0);
  const startCreateCheats = useRef(startApplyCheatsSample);
  startCreateCheats.current = startApplyCheatsSample;
  useEffect(() => {
    const request = input.createCheatSampleRequestId || 0;
    if (!request || request === handledCreateCheats.current) return;
    handledCreateCheats.current = request;
    startCreateCheats.current();
  }, [input.createCheatSampleRequestId]);
  useGuidedSampleStart("apply", startApplySample, closeSampleTutorial, input.mode === "apply");
  useGuidedSampleStart("apply-cheats", startApplyCheatsSample, closeSampleTutorial, input.mode === "apply");
  useGuidedSampleStart("apply-sample", startApplySampleNow, closeSampleTutorial, input.mode === "apply");
  useGuidedSampleStart("weave", startWeaveSample, closeSampleTutorial, input.mode === "weave");
  return {
    closeSampleTutorial,
    loadApplyPractice,
    sampleError,
    sampleLoading,
    sampleTutorial,
    startApplyCheatsSample,
    startApplySample,
    startApplySampleNow,
    startWeaveSample,
  };
};

/** The selvage status strip mirrors the apply job's lifecycle, newest state first. */
const resolveApplyActivity = (input: {
  applyDone: boolean;
  applyFailed: boolean;
  applyStage: string;
  doneStage: string;
  inputsStaging: boolean;
  running: boolean;
  stagingStage: string;
}) => {
  if (input.running) return { stage: input.applyStage, state: "running" as const };
  if (input.applyFailed) return { state: "failed" as const };
  if (input.applyDone) return { stage: input.doneStage, state: "done" as const };
  if (input.inputsStaging) return { stage: input.stagingStage, state: "staging" as const };
  return { state: "idle" as const };
};

/**
 * The expected-ROM group describes THE base ROM, so it only travels to the rows on
 * an unambiguous single-ROM bench.
 */
const buildRomRowDeps = (input: {
  weaveRomExpectation: WeaveRomExpectation | undefined;
  expectedRomChecks: ParsedWeaveChecks | undefined;
  expectedDatabaseChecksums: Record<string, string> | undefined;
  identificationStates: ReadonlyMap<string, RomIdentificationState>;
  localizer: ReturnType<typeof useUiLocalizer>;
  onTestOriginal?: (index: number) => void;
  romInputs: RomInputRowState[];
  romVerificationStates: RomRowDeps["verificationStates"];
  singleRom: boolean;
  uiController: PatcherUiController;
}): RomRowDeps => {
  const { expectedRomChecks, singleRom } = input;
  return {
    identificationStates: input.identificationStates,
    localizer: input.localizer,
    romInputs: input.romInputs,
    onTestOriginal: input.onTestOriginal,
    ui: input.uiController,
    verificationStates: input.romVerificationStates,
    ...(singleRom && expectedRomChecks ? { expectedChecks: expectedRomChecks } : {}),
    ...(singleRom && input.weaveRomExpectation?.name ? { expectedName: input.weaveRomExpectation.name } : {}),
    ...(singleRom && input.expectedDatabaseChecksums
      ? { expectedDatabaseChecksums: input.expectedDatabaseChecksums }
      : {}),
  };
};

function ApplyWorkflowFormView({
  combinedPatch,
  createModeControls,
  createCheatSampleRequestId,
  onPracticeDrop,
  cheats,
  cheatsOn,
  cheatsPresent = false,
  controllers,
  emulatorOutput,
  msu1,
  weaveExpectedRomChecks,
  weaveExport,
  weaveMetaById,
  weaveSessionMatches,
  weaveRomExpectation,
  weaveTools,
  onWeaveMetaChange,
  onDraftValidityChange,
  applyValidationError,
  onWeaveMetaBulkChange,
  onAlwaysPatchAnyway,
  onSelectTab,
  onSelectView,
  onTestOriginal,
  onPracticeCheatSampleChange,
  onUnifiedDrop,
  mode = "apply",
  cheatsPage = false,
  patchEnablement,
  patchInputBasis,
  onPatchInputBasisChange,
  dropError = null,
  pendingDrops: stagedDrops = [],
  romLookupRequest,
  startup = { message: "", status: "ready" },
}: {
  combinedPatch?: ReturnType<typeof useCombinedPatch>;
  createModeControls?: ReactNode;
  createCheatSampleRequestId?: number;
  onPracticeDrop?: (files: File[]) => void;
  /**
   * The optional cheat patch card attached to the ROM step. It receives the
   * header-strip guard the patch controls derive.
   */
  cheats?: (state: {
    headerStripConflict: string;
    renderStack: (stack: CheatStackRenderState) => ReactNode;
  }) => ReactNode;
  /** At least one cheat card's switch is On. */
  cheatsOn?: boolean;
  cheatsPresent?: boolean;
  controllers: {
    output: PatcherOutputController;
    patchStack: PatcherStackController;
    ui: PatcherUiController;
    notice?: NoticeController;
  };
  emulatorOutput?: BrowserApplyResult["output"] | null;
  /** Weave export controls live in the separate sharing job after Apply. */
  weaveExport?: WeaveExportState;
  msu1?: Msu1Selection;
  /** Weave notices + the export reveal state. */
  weaveTools?: WeaveToolsState;
  /** The weave's expected base-ROM checks, folded into the staged ROM card. */
  weaveExpectedRomChecks?: ParsedWeaveChecks;
  /** Per-patch weave metadata (label/description chips), keyed by stable source id. */
  weaveMetaById?: ReadonlyMap<string, WeavePatchMeta>;
  /** A loaded weave's delivered patch names match the current patch list. */
  weaveSessionMatches?: boolean;
  /** Shown while the weave session waits for the user to supply the expected ROM. */
  weaveRomExpectation?: WeaveRomExpectation;
  onWeaveMetaChange?: (id: string, updates: Partial<WeavePatchMeta>) => void;
  onDraftValidityChange?: (id: string, error: string | null) => void;
  applyValidationError?: string;
  onWeaveMetaBulkChange?: (ids: readonly string[], updates: Partial<WeavePatchMeta>) => void;
  onAlwaysPatchAnyway?: () => void;
  /** The nav's own tab-switch handler, threaded down for the result's related-links strip. */
  onSelectTab?: (id: string) => void;
  onSelectView?: (view: "test") => void;
  onTestOriginal?: (index: number) => void;
  onTrace?: (message: string, details?: Record<string, unknown>) => void;
  onUnifiedDrop?: (files: File[], onSettled?: () => void) => void;
  onPracticeCheatSampleChange?: (active: boolean) => void;
  mode?: "apply" | "weave" | "create";
  cheatsPage?: boolean;
  patchEnablement?: PatchEnablement;
  patchInputBasis?: PatchInputBasis;
  onPatchInputBasisChange?: (index: number, basis: PatchInputBasis) => void;
  dropError?: string | null;
  pendingDrops?: PendingDrop[];
  romLookupRequest?: RomLookupResultRequest;
  startup?: StartupState;
}) {
  const uiController = controllers.ui;
  const uiState = useSyncExternalStore(uiController.subscribe, uiController.getState, uiController.getState);
  const outputState = useSyncExternalStore(
    controllers.output.subscribe,
    controllers.output.getState,
    controllers.output.getState,
  );
  const patchState = useSyncExternalStore(
    controllers.patchStack.subscribe,
    controllers.patchStack.getState,
    controllers.patchStack.getState,
  );
  const noticeController = controllers.notice;
  const errorNotice = useSyncExternalStore(
    noticeController ? noticeController.subscribe : () => () => undefined,
    noticeController ? noticeController.getState : () => null,
    noticeController ? noticeController.getState : () => null,
  );

  const fileInputAccept = getFileInputAcceptAttributes();
  const dismissSectionNotice = (key: PatcherSectionNoticeKey) => () => uiController.dismissNotice?.(key);
  const localizer = useUiLocalizer();
  const weavePage = mode === "weave";
  const createPage = mode === "create";
  let guide: (typeof WORKFLOW_GUIDES)[keyof typeof WORKFLOW_GUIDES] = {
    create: WORKFLOW_GUIDES.create,
    weave: WORKFLOW_GUIDES.weave,
    apply: WORKFLOW_GUIDES.apply,
  }[mode];
  const workflowLead: Record<typeof mode, { line1: MessageId; description: MessageId }> = {
    create: { line1: "ui.hero.createThesis", description: "ui.hero.createDescription" },
    weave: { line1: "ui.hero.weaveThesis", description: "ui.hero.weaveDescription" },
    apply: { line1: "ui.hero.thesis", description: "ui.hero.applyDescription" },
  };
  let lead = workflowLead[mode];
  // The cheat entry pages keep their workflow and swap in the cheat guide and copy.
  if (cheatsPage && !weavePage) {
    guide = WORKFLOW_GUIDES.cheats;
    lead = createPage
      ? { line1: "ui.hero.createCheatsThesis", description: "ui.hero.createCheatsDescription" }
      : { line1: "ui.hero.applyCheatsThesis", description: "ui.hero.applyCheatsDescription" };
  }
  const unifiedInputId = `rom-weaver-input-file-unified${mode === "apply" ? "" : `-${mode}`}`;

  const romInputs: RomInputRowState[] = uiState.romInputs;
  const patches = patchState.items;
  // Per-index disabled flags for the loom On/Off switches.
  const patchIds = patchEnablement ? patchEnablement.getPatchIds() : [];
  const disabledPatchFlags = patches.map((_, index) => {
    const id = patchIds[index];
    return !!patchEnablement && id !== undefined && patchEnablement.disabledIds.has(id);
  });
  // Card metadata is resolved by stable id so reorders keep the right annotations.
  const weaveMeta = patches.map((_, index) => {
    const id = patchIds[index];
    const metadata = weaveMetaById && id !== undefined ? weaveMetaById.get(id) : undefined;
    return id ? { id, ...metadata } : metadata;
  });
  const weaveVerificationError =
    applyValidationError ||
    getWeaveVerificationError(weaveMeta, patches, localizer) ||
    validatePatchDependencies(
      weaveMeta.map((meta, index) => ({
        enabled: !disabledPatchFlags[index],
        id: meta?.id || `patch-${index + 1}`,
        input: meta?.input,
        target: meta?.target,
      })),
    ) ||
    null;
  // The per-patch header state in step 3 decides the cheat guard; neither the
  // cheat card nor the header select keeps a copy of it. The output header in
  // step 4 is applied after the cheats bake, so it never moves a write.
  // The request sends a decided auto resolution as an explicit mode, so the
  // guard reads the same value the controller will send.
  const cheatHeaderStripConflict = getCheatHeaderStripConflict({
    cheatsOn: !!cheatsOn,
    patchHeaderModes: patches.map(
      (item) => item.headerChoice ?? (item.headerAutoDecided ? item.headerAutoMode : undefined),
    ),
  });
  const disabledPatchCount = disabledPatchFlags.filter(Boolean).length;
  const enabledPatchCount = patches.length - disabledPatchCount;
  const settings = useRomWeaverSettings();
  // Inputs/patches still resolving - surfaced only on the selvage status strip.
  const inputsStaging =
    romInputs.some((row) => !!row.progress) || patches.some((item) => !!item.progress) || uiState.patchInput.loading;
  // The selvage status strip mirrors the apply job's lifecycle.
  const applyProgress = outputState.applyButton.progress;
  const applyStage = applyProgress ? String(applyProgress.label || applyProgress.message || "") : "";
  const applyFailed = !!errorNotice?.visible && errorNotice.level !== "warning";
  const applyDone = !!outputState.pendingDownloadFileName;
  const applyTotalTime = outputState.totalTiming;
  const stagingStage = localizer.message("ui.drop.staging");
  const doneStage = applyTotalTime ? localizer.message("ui.status.doneMsg", { t: applyTotalTime }) : "";
  useEffect(() => {
    setWorkbenchActivity(
      APPLY_ACTIVITY_KEY,
      resolveApplyActivity({
        applyDone,
        applyFailed,
        applyStage,
        doneStage,
        inputsStaging,
        running: !!applyProgress,
        stagingStage,
      }),
    );
  }, [applyProgress, applyStage, applyFailed, applyDone, doneStage, inputsStaging, stagingStage]);
  const running = !!applyProgress;
  const wovenSteps = running || applyDone;

  const romVerificationStates = buildRomVerificationStates(patches, romInputs, disabledPatchFlags);
  const romIdentificationStates = buildRomIdentificationStates(patches, disabledPatchFlags);
  // Each ROM's computed identity, keyed by id, for patch-card check verification.
  // Disc-track rows are targeted by FILE NAME (their row id is not what the
  // target select resolves), so those alias their actuals under the file name too.
  const romActualsById = buildRomActualsById(romInputs);
  // The expected-ROM group describes THE base ROM, so it only renders for an
  // unambiguous single-ROM bench. Plan base-basis verdicts feed it; without plan
  // evidence the weave expectation, then the chain-input patch's checks, stand in.
  const singleRom = romInputs.length === 1;
  const planBaseExpectation = singleRom
    ? buildPlanBaseExpectation(patches, disabledPatchFlags, weaveMeta, weaveExpectedRomChecks, romInputs[0]?.info)
    : null;
  const expectedRomChecks =
    planBaseExpectation?.expected ?? weaveExpectedRomChecks ?? parseChainInputExpectation(patches, disabledPatchFlags);
  const baseConflict = !!planBaseExpectation?.conflict;
  // Any rom check with no ROM behind it yet raises the expectation card - the
  // weave's own entry, the plan's base verdict, or the chain-input patch's
  // declared source. The identify lookup is what turns the check into a title.
  const hasExpectedChecks = !!(
    Object.keys(expectedRomChecks?.checksums || {}).length || typeof expectedRomChecks?.size === "number"
  );
  const expectedRomIdentification = useExpectedRomIdentification(
    hasExpectedChecks ? expectedRomChecks : undefined,
    romInputs.length === 0,
  );
  // The search-by-checksum-or-name path only exists to fill the gap the
  // derived checks leave: nothing here says which ROM the run needs. A weave
  // or patch that already declares one answers the question, so the search
  // stays out of the way and its own result is dropped.
  const romLookup = useRomLookup(ROM_LOOKUP_MESSAGES(localizer));
  const applyRomLookupRequestRef = useRef({ clear: romLookup.clear, selectResult: romLookup.selectResult });
  applyRomLookupRequestRef.current = { clear: romLookup.clear, selectResult: romLookup.selectResult };
  useEffect(() => {
    if (!romLookupRequest) return;
    if (romLookupRequest.result) applyRomLookupRequestRef.current.selectResult(romLookupRequest.result);
    else applyRomLookupRequestRef.current.clear();
  }, [romLookupRequest]);
  const canSearchRom = romInputs.length === 0 && !hasExpectedChecks;
  const { clear: clearManualRomLookup } = romLookup;
  const staleRomLookup = !canSearchRom && !!(romLookup.text || romLookup.result);
  useEffect(() => {
    if (staleRomLookup) clearManualRomLookup();
  }, [clearManualRomLookup, staleRomLookup]);
  const manualRomLookup = canSearchRom ? romLookup.result : undefined;
  const romExpectation: RomExpectation | undefined =
    romInputs.length === 0 && hasExpectedChecks
      ? {
          ...(expectedRomChecks ? { checks: expectedRomChecks } : {}),
          ...(weaveRomExpectation?.name ? { name: weaveRomExpectation.name } : {}),
          source: weaveRomExpectation ? "weave" : "patch",
        }
      : manualRomLookup
        ? { checks: manualRomLookup.checks, source: romLookupSource(manualRomLookup.foundBy) }
        : undefined;
  const romRowDeps = buildRomRowDeps({
    weaveRomExpectation,
    expectedDatabaseChecksums: databaseOnlyChecks(expectedRomChecks, expectedRomIdentification)?.checksums,
    expectedRomChecks,
    identificationStates: romIdentificationStates,
    localizer,
    onTestOriginal,
    romInputs,
    romVerificationStates,
    singleRom,
    uiController,
  });
  const outputDisabled = outputState.disabled || weaveExport?.busy === true || combinedPatch?.busy === true;
  const header = resolveOutputHeaderOptions(romInputs);
  const renderOutputHeaderField = (id?: string) => (
    <OutputHeaderField
      disabled={outputDisabled}
      headeredExtension={header.headeredExtension}
      headerlessExtension={header.headerlessExtension}
      id={id}
      onChange={(value) => controllers.output.setOutputHeader?.(value)}
      retained={header.retained}
      value={outputState.outputHeader}
      visible={header.visible}
    />
  );
  const emulatorInput = romInputs[0];
  const emulatorPlatform = emulatorInput?.info.romType?.platform?.trim() || undefined;
  const emulatorFileName =
    emulatorInput?.info.fileName || emulatorInput?.info.archiveName || outputState.pendingDownloadFileName || undefined;
  const emulatorCore = getEmulatorJsCore(emulatorPlatform, emulatorFileName);
  // "Share weave" until an export exists, then "Download ...".
  const weaveCreateLabel = getWeaveActionLabel(weaveExport, localizer, false);
  const weaveActionLabel = weaveExport?.downloadable
    ? getWeaveActionLabel(weaveExport, localizer, true)
    : weaveCreateLabel;
  const outputExtraFields = (
    <>
      {renderOutputHeaderField()}
      <PostApplyBehaviorFields
        bootCheckOwner={controllers.output.bootCheckOwner}
        disabled={outputDisabled}
        downloadSetting={settings.postApplyDownloadBehavior}
        testSetting={settings.postApplyTestBehavior}
        verifyBootSetting={settings.verifyBootAfterApply}
      />
    </>
  );

  // Unified drop: bare files stage immediately; each archive shows an
  // "identifying" placeholder until its ROM-vs-patch bucket is classified.
  const handleUnifiedDrop = onUnifiedDrop ?? (() => undefined);
  const handleUnifiedDropFiles = (files: File[]) => {
    // Guided Apply asks for exactly this: the reader's own drop or pick is
    // how its first step fills the bench. Every other guide runs on its
    // sample, which the reader's files replace. The practice catalog stays
    // checksum-gated, so it only ever unlocks for the practice ROM.
    const guidedApply = sampleTutorial === "apply";
    if (!guidedApply) closeSampleTutorial();
    onPracticeCheatSampleChange?.(guidedApply);
    handleUnifiedDrop(files, () => setDropStarted(false));
  };
  const assetBaseUrl = useRomWeaverAssetBaseUrl();
  const {
    closeSampleTutorial,
    loadApplyPractice,
    sampleError,
    sampleLoading,
    sampleTutorial,
    startApplyCheatsSample,
    startApplySample,
    startApplySampleNow,
    startWeaveSample,
  } = useGuidedSampleLoader({
    assetBaseUrl,
    mode,
    createCheatSampleRequestId,
    hasInputs: benchHoldsFiles(romInputs.length, patches.length, stagedDrops.length, inputsStaging),
    onDrop: onPracticeDrop || handleUnifiedDrop,
    onPracticeCheatSampleChange,
    onStartWeave: () => weaveTools?.setWeavePackage("patches"),
  });
  // While the practice files download, the bench shows them as a pending card -
  // the same loading state a real drop shows - instead of sitting empty.
  const practiceName = sampleTutorial === "apply-cheats" ? "hello-world.nes" : FIRST_WEAVE_ASSET;
  const pendingDrops: PendingDrop[] =
    sampleLoading && !stagedDrops.length
      ? [
          {
            downloading: true,
            // Shaped like the card the file becomes next - an archive's pending
            // card or a bare ROM's card - so no drawer appears and then vanishes.
            extracting: isArchiveFileName(practiceName),
            id: "practice-sample",
            kind: isRomFileName(practiceName) ? "rom" : "patch",
            name: practiceName,
          },
        ]
      : stagedDrops;
  const [dropStarted, setDropStarted] = useState(false);
  const workflowHasContent = romInputs.length > 0 || patches.length > 0 || pendingDrops.length > 0 || inputsStaging;
  const sampleTutorialReady =
    romInputs.length > 0 &&
    (sampleTutorial === "apply-cheats" || patches.length > 0) &&
    pendingDrops.length === 0 &&
    !inputsStaging &&
    romInputs.every((input) => !input.progress) &&
    patches.every((patch) => !patch.progress);
  const formReady = pendingDrops.length === 0 && (romInputs.length > 0 || patches.length > 0 || inputsStaging);
  useEffect(() => {
    if (dropStarted && workflowHasContent) setDropStarted(false);
  }, [dropStarted, workflowHasContent]);
  // A checksum match fills the bench the way a patches-only weave does: step 2
  // already knows which ROM it wants, so the whole run is laid out around it.
  const workflowEmpty = !(workflowHasContent || dropStarted || manualRomLookup);
  usePendingCardMorph(pendingDrops.length, romInputs.length + patches.length);
  // "Needs input" directives forward to the unified picker.
  const openUnifiedPicker = () => document.getElementById(unifiedInputId)?.click();
  // Each section keeps its empty fixture whenever its own list is empty - not
  // just when the whole workflow is - so loading only a ROM (or only patches)
  // still shows the other section's prompt instead of a bare
  // header.
  /* Patches without a ROM leave step 2 empty and the hero gone, so the search
     the hero carried follows the gap here as an island: the ROM can still be
     named before it exists. It leaves once a match or a derived check answers. */
  const romNeedsInput = (
    <>
      <NeedsInput onClick={openUnifiedPicker}>{localizer.message("ui.apply.needsRom")}</NeedsInput>
      {canSearchRom && !manualRomLookup ? (
        <RomSearch localizer={localizer} lookup={romLookup} sampleChecksum="46df91ad" variant="section" />
      ) : null}
    </>
  );
  const wrongRomOnCard = findWrongRomPatchIndex(patches, disabledPatchFlags) >= 0;
  const wrongRomRecovery: WrongRomRecovery = {
    accepted: uiState.checksumOverride.checked,
    available: uiState.checksumOverride.visible,
    disabled: uiState.checksumOverride.disabled,
    includesDamagedPatch: hasDamagedPatch(patches, disabledPatchFlags),
    usedInLastRun: uiState.checksumOverride.used,
    onAcceptedChange: (accepted) => uiController.setChecksumOverride?.(accepted),
    onAlwaysPatchAnyway,
    onChooseRom: openUnifiedPicker,
  };
  const patchesNeedsInput = (
    <NeedsInput onClick={openUnifiedPicker}>{localizer.message("ui.apply.needsPatches")}</NeedsInput>
  );
  const renderOutputAction = (
    <ApplyOutputAction
      applyTotalTime={applyTotalTime}
      selectionEnabled={canApplySelection({
        patchCount: patches.length,
        enabledPatchCount,
        cheatsPresent,
        cheatsOn: !!cheatsOn,
      })}
      weaveTools={weaveTools}
      weaveVerificationError={weaveVerificationError}
      cheatHeaderStripConflict={cheatHeaderStripConflict}
      controllers={{ output: controllers.output }}
      disabledPatchCount={disabledPatchCount}
      emulatorCore={emulatorCore}
      msu1Files={msu1?.files}
      emulatorFileName={emulatorFileName}
      emulatorPlatform={emulatorPlatform}
      emulatorOutput={emulatorOutput}
      emulatorSourceSha1={emulatorInput?.info.sha1}
      errorNotice={errorNotice}
      localizer={localizer}
      noticeController={noticeController}
      onSelectView={onSelectView}
      outputState={outputState}
      uiController={uiController}
      uiState={uiState}
      wrongRomOnCard={wrongRomOnCard}
    />
  );
  // Keep the optional sharing job available after Apply once the bench has content.
  const showWeaveJob = weaveExport && weaveTools && (romInputs.length > 0 || patches.length > 0 || applyDone);
  const weaveSecondaryJob =
    showWeaveJob && !weavePage ? (
      <WeaveSecondaryJob
        weaveActionLabel={weaveActionLabel}
        weaveExport={weaveExport}
        weaveTools={weaveTools}
        disabled={outputDisabled || !weaveExport.ready || !romInputs.length}
        combinedCheats={cheatsOn}
      />
    ) : null;

  const msu1Job = msu1 && (
    <Msu1SecondaryJob
      {...msu1}
      disabled={outputDisabled}
      emulatorCore={emulatorCore}
      outputFileName={outputState.pendingDownloadFileName || outputState.displayFileName}
    />
  );
  const applyOutputProps: OutputCardProps = {
    action: renderOutputAction,
    compress: buildOutputCompressionPanel({
      disabled: outputDisabled,
      extraChildren: outputExtraFields,
      // The format picker beside the file name already sets the compression type.
      fields: outputState.compress?.fields,
      note: outputState.compress?.note,
      onFieldChange: (key, value, updates) => controllers.output.setOutputCompressOption?.(key, value, updates),
      readouts: buildTotalTimeReadout(outputState.totalTiming, localizer),
    }),
    details: buildApplyOutputDetails(outputState),
    disabled: outputDisabled,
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
          onChange: (on) => controllers.output.setUseIdentifiedName(on),
        }
      : null,
    onFileNameChange: (value) => controllers.output.setDisplayFileName(value),
    onFormatChange: (value) => controllers.output.setOutputCompression(value),
  };
  const outputNotice = (
    <SectionNotice
      id={
        uiState.outputNotice.level === "warning"
          ? "rom-weaver-output-warning-message"
          : "rom-weaver-output-notice-message"
      }
      onDismiss={dismissSectionNotice("outputNotice")}
      onRetry={() => controllers.output.runPrimaryAction()}
      state={uiState.outputNotice}
    />
  );
  const applySecondaryJob =
    weavePage || createPage ? (
      <ApplySecondaryJob label={createPage ? localizer.message("ui.secondary.downloadRom") : undefined}>
        <OutputCard {...applyOutputProps} className="apply-output" />
        {outputNotice}
      </ApplySecondaryJob>
    ) : null;

  const combinedSecondaryJob =
    combinedPatch && !createPage ? (
      <SecondaryOutputJob
        id="rom-weaver-combined-patch-job"
        label={localizer.message("ui.combinedPatch.downloadTitle")}
      >
        {romInputs.length > 1 ? <Notice level="warn">{localizer.message("ui.combinedPatch.needsRom")}</Notice> : null}
        <OutputCard {...combinedPatch.outputProps} />
      </SecondaryOutputJob>
    ) : null;

  if (startup.status === "error") {
    return (
      <section className="panel" id="rom-weaver-container">
        <div className="step-body">
          <Notice level="error">{startup.message || localizer.message("ui.apply.loadFailed")}</Notice>
        </div>
      </section>
    );
  }

  return (
    <section className={formReady ? "panel form-ready" : "panel"} id="rom-weaver-container">
      <UnifiedDropZone
        accept={fileInputAccept.unifiedApply}
        addLabel={localizer.message(romInputs.length ? "ui.apply.add.replaceOrPatches" : "ui.apply.add.romOrPatches")}
        afterDropZone={
          <>
            <ApplyDropAfter pendingDrops={pendingDrops} />
            {dropError ? <Notice level="error">{dropError}</Notice> : null}
            {/* Apply keeps the search available without competing with the
                primary file-drop action. The form moves to step 2 after a match. */}
            {canSearchRom && workflowEmpty ? (
              <RomSearch localizer={localizer} lookup={romLookup} sampleChecksum="46df91ad" />
            ) : null}
          </>
        }
        beforeDropZone={createModeControls}
        big={workflowEmpty}
        guide={localizeGuides([guide], localizer.locale)[0]}
        heroLabel={localizer.message("ui.apply.drop.hero")}
        heroLabelCoarse={localizer.message("ui.apply.drop.heroCoarse")}
        id="rom-weaver-row-unified-drop"
        info={
          <ul className="info-list">
            <li>{localizer.message("ui.apply.drop.info.nested")}</li>
            <li>{localizer.message("ui.apply.drop.info.compressed")}</li>
            <li>{localizer.message("ui.apply.drop.info.weave")}</li>
            <li>{localizer.message("ui.apply.drop.info.retroArch")}</li>
          </ul>
        }
        inputId={unifiedInputId}
        lead={lead}
        onDropClaimed={() => setDropStarted(false)}
        onDropStart={() => setDropStarted(true)}
        onFiles={handleUnifiedDropFiles}
        onboarding={
          pendingDrops.length || createPage ? null : (
            <ApplySampleStart
              cheatsPage={cheatsPage}
              weavePage={weavePage}
              downloadHref={resolveAssetUrl(assetBaseUrl, FIRST_WEAVE_ASSET)}
              onLoadApplySample={startApplySample}
              onLoadApplyCheatsSample={startApplyCheatsSample}
              onLoadApplySampleNow={startApplySampleNow}
              onLoadWeaveSample={startWeaveSample}
              sampleError={sampleError}
              sampleLoading={sampleLoading}
            />
          )
        }
        supported={getApplySupportedFiles(localizer)}
      />
      {workflowEmpty && !createPage ? (
        <GhostSteps
          steps={[
            { num: "2", title: localizer.message("ui.step.rom") },
            {
              num: "3",
              title: localizer.message(weavePage ? "ui.step.patches" : "ui.step.patchesCheats"),
            },
            ...(weavePage
              ? [{ num: "4", title: localizer.message("ui.step.weave") }]
              : [{ num: "4", title: localizer.message("ui.step.apply") }]),
          ]}
        />
      ) : (
        <>
          <WorkflowRomInputStep
            beforeItems={
              romExpectation ? (
                <>
                  <RomExpectationCard
                    expectation={romExpectation}
                    identification={manualRomLookup?.identification ?? expectedRomIdentification}
                    {...(manualRomLookup
                      ? { onRemove: clearManualRomLookup, removeLabel: localizer.message("ui.apply.clearExpectedRom") }
                      : {})}
                  />
                  {/* A searched-for ROM is the user's guess, so the search stays
                      one line away until a real ROM makes the expectation
                      concrete. A weave's or patch's check is not up for
                      revision, so those get no refine row. */}
                  {manualRomLookup ? (
                    <RomSearch localizer={localizer} lookup={romLookup} sampleChecksum="46df91ad" variant="compact" />
                  ) : null}
                </>
              ) : null
            }
            emptyState={romNeedsInput}
            fault={applyFailed}
            id="rom-weaver-row-file-rom"
            info={
              <InfoPopover title={localizer.message("ui.apply.inputHandling.title")}>
                <strong>{localizer.message("ui.apply.inputHandling.title")}</strong>
                <ul>
                  <li>{localizer.message("ui.apply.inputHandling.archives")}</li>
                  <li>{localizer.message("ui.apply.inputHandling.compressed")}</li>
                  <li>{localizer.message("ui.apply.inputHandling.nested")}</li>
                  <li>{localizer.message("ui.apply.inputHandling.weaveIndex")}</li>
                  <li>{localizer.message("ui.apply.inputHandling.patchEntries")}</li>
                  <li>{localizer.message("ui.apply.inputHandling.weaveContents")}</li>
                  <li>
                    <a href="https://docs.libretro.com/guides/softpatching/" rel="noreferrer" target="_blank">
                      RetroArch softpatch format
                    </a>{" "}
                    is supported.
                  </li>
                </ul>
              </InfoPopover>
            }
            items={groupRomInputs(romInputs).map((group) =>
              group.kind === "disc"
                ? renderDiscGroup(group.rows, romRowDeps)
                : renderRomInputRow(group.row, group.index, romRowDeps),
            )}
            listId="rom-weaver-list-input-stack"
            notice={
              <>
                {baseConflict ? (
                  <Notice id="rom-weaver-rom-expected-conflict" level="warn">
                    {localizer.message("ui.rom.baseConflict")}
                  </Notice>
                ) : null}
                <SectionNotice
                  id="rom-weaver-input-notice-message"
                  onDismiss={dismissSectionNotice("inputNotice")}
                  state={uiState.inputNotice}
                />
              </>
            }
            num="2"
            title={localizer.message(createPage ? "ui.step.original" : "ui.step.rom")}
            woven={wovenSteps}
          />

          {(() => {
            const renderPatchStep = (stack?: CheatStackRenderState) => (
              <ApplyPatchListStep
                title={createPage ? localizer.message("ui.create.changes") : undefined}
                cheats={stack}
                weaveMeta={weaveMeta}
                weaveOutputCheckHint={!!weaveTools?.hasOptionalEntries}
                weaveSessionMatches={weaveSessionMatches}
                disabledFlags={disabledPatchFlags}
                emptyState={patchesNeedsInput}
                expectedRomName={singleRom ? weaveRomExpectation?.name : undefined}
                fault={applyFailed}
                onDraftValidityChange={(index, error) => {
                  const id = patchIds[index];
                  if (id) onDraftValidityChange?.(id, error);
                }}
                onWeaveMetaChange={(index, updates) => {
                  const id = patchIds[index];
                  if (id) onWeaveMetaChange?.(id, updates);
                }}
                onWeaveMetaBulkChange={(updates) => onWeaveMetaBulkChange?.(patchIds, updates)}
                onTogglePatch={patchEnablement?.onToggle}
                overrideAvailable={uiState.checksumOverride.visible}
                patches={patches}
                patchKeys={patchIds}
                patchStack={controllers.patchStack}
                patchInputBasis={patchInputBasis}
                patchInputBasisDisabled={weaveExport?.busy}
                onPatchInputBasisChange={onPatchInputBasisChange}
                romActualsById={romActualsById}
                sharedRomChecks={singleRom ? expectedRomChecks : undefined}
                stripDisabled={!!cheatsOn}
                notice={
                  <SectionNotice
                    id="rom-weaver-patch-notice-message"
                    onDismiss={dismissSectionNotice("patchNotice")}
                    state={uiState.patchNotice}
                  />
                }
                woven={wovenSteps}
                wrongRomAllowance={getWrongRomAllowance(wrongRomRecovery)}
                wrongRomRecovery={wrongRomRecovery}
              />
            );
            return romInputs.length === 1 && cheats
              ? cheats({ headerStripConflict: cheatHeaderStripConflict, renderStack: renderPatchStep })
              : renderPatchStep();
          })()}

          {weaveExport && weaveTools && showWeaveJob && weavePage ? (
            <WeaveOutputStep
              weaveActionLabel={weaveActionLabel}
              weaveExport={weaveExport}
              weaveTools={weaveTools}
              disabled={outputDisabled || !weaveExport.ready || !romInputs.length}
              combinedCheats={cheatsOn}
              fileName={outputState.displayFileName}
              headerField={
                header.visible ? renderOutputHeaderField("rom-weaver-select-weave-output-header") : undefined
              }
              onFileNameChange={(value) => controllers.output.setDisplayFileName(value)}
              onFormatChange={(value) => {
                weaveExport.setFormat(value);
                controllers.output.setOutputCompression(value);
              }}
              secondary={
                <>
                  <StartOverButton disabled={outputDisabled} show={weaveExport.downloadable && !weaveExport.busy} />
                  {applySecondaryJob}
                  {combinedSecondaryJob}
                  {msu1Job}
                </>
              }
            />
          ) : null}

          {weavePage || createPage ? null : (
            <WorkflowOutputStep
              {...applyOutputProps}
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
              notice={outputNotice}
              num="4"
              secondary={
                <>
                  <StartOverButton disabled={outputDisabled} show={applyDone && !running} />
                  {weaveSecondaryJob}
                  {combinedSecondaryJob}
                  {msu1Job}
                </>
              }
              title={localizer.message("ui.step.apply")}
              woven={applyDone || running}
            />
          )}
          {createPage && combinedPatch ? (
            <WorkflowOutputStep
              {...combinedPatch.outputProps}
              num="4"
              title={localizer.message("ui.combinedPatch.title")}
              id="rom-weaver-combined-patch-output"
              notice={
                romInputs.length > 1 ? (
                  <Notice level="warn">{localizer.message("ui.combinedPatch.needsRom")}</Notice>
                ) : undefined
              }
              secondary={
                <>
                  <StartOverButton disabled={outputDisabled} show={combinedPatch.done && !combinedPatch.busy} />
                  {applySecondaryJob}
                  {weaveSecondaryJob}
                </>
              }
            />
          ) : null}
          {applyDone && onSelectTab ? <RelatedStrip entryKey="patcher" onSelectTab={onSelectTab} /> : null}
          {weavePage || createPage ? null : (
            <ReviewOutputShortcut
              ready={
                romInputs.length > 0 &&
                pendingDrops.length === 0 &&
                !inputsStaging &&
                !running &&
                !applyDone &&
                !sampleTutorial &&
                !outputState.applyButton.disabled
              }
            />
          )}
        </>
      )}

      {sampleTutorial ? (
        <SampleTutorial
          download={{
            href: resolveAssetUrl(
              assetBaseUrl,
              sampleTutorial === "apply-cheats" ? "hello-world.nes" : FIRST_WEAVE_ASSET,
            ),
            name: sampleTutorial === "apply-cheats" ? "hello-world.nes" : FIRST_WEAVE_ASSET,
          }}
          error={sampleTutorial === "apply" ? sampleError : ""}
          loadingBody={localizer.message("ui.apply.tutorial.loading")}
          onClose={closeSampleTutorial}
          ready={sampleTutorial === "apply" || sampleTutorialReady}
          steps={
            sampleTutorial === "weave"
              ? getWeaveSampleTutorialSteps(localizer)
              : sampleTutorial === "apply-cheats"
                ? getCheatsTutorialSteps(localizer, createPage)
                : getApplySampleTutorialSteps(localizer, {
                    loadPractice: loadApplyPractice,
                    loading: sampleLoading,
                    ready: sampleTutorialReady,
                    searchShown: canSearchRom,
                  })
          }
        />
      ) : null}
    </section>
  );
}

export { ApplyWorkflowFormView };
