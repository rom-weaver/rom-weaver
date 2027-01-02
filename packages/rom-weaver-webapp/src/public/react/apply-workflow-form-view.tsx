import type { useCombinedPatch } from "./use-combined-patch.tsx";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { WeaveSearchContext } from "./components/ds/rom-expectation-card.tsx";
import { setWorkbenchActivity } from "../../lib/activity-store.ts";
import type { WeaveRomExpectation } from "../../lib/weave/weave-session-model.ts";
import type { BrowserApplyResult } from "../../platform/browser/browser-api.ts";
import type { ParsedWeaveChecks } from "../../types/weave.ts";
import { type PickedEntry } from "./test-original.ts";
import { getCheatHeaderStripConflict } from "../../lib/cheats/header-guard.ts";
import { findWrongRomPatchIndex, hasDamagedPatch, type WrongRomRecovery } from "./apply-wrong-rom.ts";
import type { CheatStackRenderState } from "./components/cheat-database-section.tsx";
import { Notice } from "./components/ds/feedback.tsx";
import { databaseOnlyChecks, romLookupSource, type RomExpectation } from "./components/ds/rom-expectation-card.tsx";
import { NeedsInput } from "./components/ds/layout.tsx";
import {
  getViewTutorialStep,
  SampleTutorial,
  type SampleTutorialStep,
  useGuidedSampleStart,
} from "./components/ds/sample-tutorial.tsx";
import { skipSourceIdentification } from "../../lib/input/input-identification-policy.ts";
import { type Msu1Selection } from "./apply-msu1-pack-job.tsx";
import { readApplyDiscOrigin, readApplyDiscs } from "./apply-disc-options.ts";
import { buildDiscOptions } from "./components/ds/disc-card.tsx";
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
import { useStagedFiles } from "./staged-files.ts";
import type { WeavePatchMeta } from "./use-weave-apply-session.ts";
import type { PatchInputBasis } from "./patch-input-basis.ts";
import { useExpectedRomIdentification } from "./use-expected-rom-identification.ts";
import { useRomLookup, type RomLookupResultRequest, ROM_LOOKUP_MESSAGES } from "./use-rom-lookup.ts";
import type { PendingDrop } from "./use-unified-apply-drop.ts";
import {
  buildRomVerificationStates,
  type RomIdentificationState,
  buildRomIdentificationStates,
} from "./apply-rom-expectations.ts";
import { canApplySelection } from "./apply-selection.ts";
import {
  type WeaveToolsState,
  type WeaveExportState,
  OutputHeaderField,
  PostApplyBehaviorFields,
  ApplyOutputAction,
  buildRomActualsById,
} from "./apply-output-fields.tsx";
import { type RomRowDeps, groupRomInputs } from "./apply-rom-input-rows.tsx";
import { SectionNotice } from "./apply-section-notice.tsx";
import { usePendingCardMorph } from "./apply-drop-after.tsx";
import { clearGuidedSampleQuery } from "./guided-sample-start.ts";
import { ApplyOutputSteps, buildApplyOutputProps, OutputNotice } from "./apply-form-output-steps.tsx";
import {
  ApplyDropStep,
  ApplyGhostSteps,
  ApplyPatchStep,
  ApplyRomStep,
  type DropError,
} from "./apply-form-sections.tsx";
import {
  type ApplyFormMode,
  areInputsStaging,
  describeApplyStatus,
  describeBench,
  describePatchRows,
  describeWeaveJob,
  findPatchListError,
  getAddCheatsLabelId,
  getSampleAsset,
  isApplyCheatsPage,
  isOutputDisabled,
  type PatchEnablement,
  resolveEmulatorTarget,
  resolveExpectedRom,
  type SampleGuide,
  withPracticeDrop,
} from "./apply-form-state.ts";

/** Whether the bench holds files of the reader's own, staged or still staging. */
const benchHoldsFiles = (romCount: number, patchCount: number, dropCount: number, staging: boolean) =>
  romCount + patchCount + dropCount > 0 || staging;

/** What the steps before any files need from the form: whether the bench is
    ready to tour, whether the Identify search is on the page, and the practice
    files that load when the reader has none. */
type ApplyTutorialInputs = {
  loadPractice: () => void;
  loading: boolean;
  /** The reader asked for the practice files, which are loading or unpacking. */
  practiceAsked: boolean;
  ready: boolean;
  searchShown: boolean;
  /** The bench holds something of the reader's own: a file, or a ROM picked in the search. */
  started: boolean;
};

/**
 * The guided Apply run. It starts on the empty drop zone and waits there: the
 * reader adds files by any of the real routes, looks a ROM up instead, or
 * presses the card's one button to use the practice files - so nothing appears
 * on the bench they did not ask for.
 */
const getApplySampleTutorialSteps = (
  localizer: ReturnType<typeof useUiLocalizer>,
  inputs: ApplyTutorialInputs,
  addCheatsLabelId: ReturnType<typeof getAddCheatsLabelId>,
): readonly SampleTutorialStep[] => {
  const usesPractice = !(inputs.ready || inputs.started);
  const waitsForFiles = !inputs.ready && (usesPractice || inputs.practiceAsked || !inputs.searchShown);
  return [
    {
      actions: [
        ["drop", localizer.message("ui.apply.tutorial.dropFiles")],
        ["drop", localizer.message("ui.apply.tutorial.browse")],
        ["archive", localizer.message("ui.apply.tutorial.archives")],
        ["download", localizer.message("ui.apply.tutorial.practiceFiles")],
      ],
      body: localizer.message("ui.apply.tutorial.addFiles.body"),
      // An empty bench loads the practice files here and goes straight to them.
      // Some files in but not all move on to the search, unless a ROM hides it:
      // then Continue loads the practice files too.
      busy: waitsForFiles && inputs.loading,
      ...(usesPractice ? { continueLabel: localizer.message("ui.tutorial.usePractice") } : {}),
      locked: waitsForFiles,
      onContinue: inputs.loadPractice,
      placement: "below",
      // The drop zone alone: its step also holds the page's About and FAQ text,
      // which would push the card to the end of the page on a phone.
      target: "#rom-weaver-container #rom-weaver-row-unified-drop",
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
        ["menu", localizer.message(addCheatsLabelId)],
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
};

const getCheatsTutorialSteps = (
  localizer: ReturnType<typeof useUiLocalizer>,
  createPage: boolean,
  cheatsPage: boolean,
): readonly SampleTutorialStep[] => [
  {
    actions: [["checks", localizer.message("ui.apply.tutorial.checks")]],
    body: "This checksum-matched homebrew ROM unlocks a small practice catalog for this guide.",
    target: "#rom-weaver-row-file-rom",
    title: "Start with the practice ROM",
  },
  {
    actions: [["menu", localizer.message(getAddCheatsLabelId({ cheatsPage, createPage }))]],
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

// The apply view is a singleton in the webapp; a stable per-workflow key keeps
// its activity slot separate from the create/trim forms in the shared store.
const APPLY_ACTIVITY_KEY = "react-apply-view";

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

const fetchSample = async (url: string): Promise<Blob> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.blob();
};

const createSampleFile = (blob: Blob, guide: SampleGuide): File => {
  const sample = new File([blob], getSampleAsset(guide), {
    type: guide === "apply-cheats" ? "application/octet-stream" : "application/zip",
  });
  // The generated homebrew ROM is not in the public identify database. The
  // tutorial MUST become ready without downloading and staging that data.
  skipSourceIdentification(sample);
  return sample;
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
  const [practiceAsked, setPracticeAsked] = useState(false);
  const loadGenerationRef = useRef(0);
  const closeSampleTutorial = () => {
    loadGenerationRef.current += 1;
    setSampleLoading(false);
    setPracticeAsked(false);
    setSampleTutorial(null);
  };
  useEffect(
    () => () => {
      loadGenerationRef.current += 1;
    },
    [],
  );
  const loadFirstWeave = async (guide: SampleGuide) => {
    const generation = ++loadGenerationRef.current;
    setSampleLoading(true);
    setSampleError("");
    try {
      const blob = await fetchSample(resolveAssetUrl(input.assetBaseUrl, getSampleAsset(guide)));
      if (generation !== loadGenerationRef.current) return;
      input.onDrop([createSampleFile(blob, guide)]);
      input.onPracticeCheatSampleChange?.(true);
    } catch {
      if (generation !== loadGenerationRef.current) return;
      // Guided Apply stays on the step that started the load, where the card
      // shows why and the reader can still add files of their own; the others
      // close.
      if (guide !== "apply") setSampleTutorial(null);
      input.onPracticeCheatSampleChange?.(false);
      setPracticeAsked(false);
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
    setPracticeAsked(false);
    setSampleError("");
    setSampleTutorial("apply");
  };
  const loadApplyPractice = () => {
    setPracticeAsked(true);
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
    practiceAsked,
    sampleError,
    sampleLoading,
    sampleTutorial,
    startApplyCheatsSample,
    startApplySample,
    startApplySampleNow,
    startWeaveSample,
  };
};

const holdsApplyFiles = (staging: boolean, romInputs: readonly unknown[], patches: readonly unknown[]) =>
  staging || romInputs.length > 0 || patches.length > 0;

/** The status strip mirrors the apply job's lifecycle, newest state first. */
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
  onTestOriginal?: (index: number, picked: PickedEntry) => void;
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

const getUnifiedInputId = (mode: ApplyFormMode) =>
  mode === "apply" ? "rom-weaver-input-file-unified" : `rom-weaver-input-file-unified-${mode}`;

const useErrorNotice = (noticeController: NoticeController | undefined) =>
  useSyncExternalStore(
    noticeController ? noticeController.subscribe : () => () => undefined,
    noticeController ? noticeController.getState : () => null,
    noticeController ? noticeController.getState : () => null,
  );

/**
 * The checksum-or-name search only fills the gap the derived checks leave, when nothing here says
 * which ROM the run needs. When a weave or patch already declares one, the search stays out of the
 * way and its own result is dropped.
 */
const useManualRomLookup = (
  canSearchRom: boolean,
  romLookupRequest: RomLookupResultRequest | undefined,
  clearRomInput: (() => void) | undefined,
) => {
  const localizer = useUiLocalizer();
  const romLookup = useRomLookup(ROM_LOOKUP_MESSAGES(localizer));
  const applyRomLookupRequestRef = useRef({ clear: romLookup.clear, selectResult: romLookup.selectResult });
  applyRomLookupRequestRef.current = { clear: romLookup.clear, selectResult: romLookup.selectResult };
  const clearRomInputRef = useRef(clearRomInput);
  clearRomInputRef.current = clearRomInput;
  /** A result that waits for the ROM it replaces to leave. */
  const replacementRef = useRef<RomLookupResultRequest["result"]>(undefined);
  const canSearchRomRef = useRef(canSearchRom);
  canSearchRomRef.current = canSearchRom;
  useEffect(() => {
    if (!romLookupRequest) return;
    replacementRef.current = undefined;
    // The ROM can leave while the question is open, and then there is nothing to wait for.
    if (romLookupRequest.takeReplaceRom?.() && !canSearchRomRef.current) {
      replacementRef.current = romLookupRequest.result;
      clearRomInputRef.current?.();
    } else if (romLookupRequest.result) applyRomLookupRequestRef.current.selectResult(romLookupRequest.result);
    else applyRomLookupRequestRef.current.clear();
  }, [romLookupRequest]);
  useEffect(() => {
    if (!(canSearchRom && replacementRef.current)) return;
    applyRomLookupRequestRef.current.selectResult(replacementRef.current);
    replacementRef.current = undefined;
  }, [canSearchRom]);
  const { clear: clearManualRomLookup } = romLookup;
  const staleRomLookup = !canSearchRom && !!(romLookup.text || romLookup.result);
  useEffect(() => {
    if (staleRomLookup) clearManualRomLookup();
  }, [clearManualRomLookup, staleRomLookup]);
  return { clearManualRomLookup, manualRomLookup: canSearchRom ? romLookup.result : undefined, romLookup };
};

/** The ROM the run needs while the bench has none. Declared checks come first, then the reader's search. */
const resolveRomExpectation = ({
  awaitsDeclaredRom,
  expectedRomChecks,
  manualRomLookup,
  weaveRomExpectation,
}: {
  awaitsDeclaredRom: boolean;
  expectedRomChecks: ParsedWeaveChecks | undefined;
  manualRomLookup: ReturnType<typeof useManualRomLookup>["manualRomLookup"];
  weaveRomExpectation: WeaveRomExpectation | undefined;
}): RomExpectation | undefined => {
  if (awaitsDeclaredRom) {
    return {
      ...(expectedRomChecks ? { checks: expectedRomChecks } : {}),
      ...(weaveRomExpectation?.name ? { name: weaveRomExpectation.name } : {}),
      source: weaveRomExpectation ? "weave" : "patch",
    };
  }
  if (!manualRomLookup) return undefined;
  return { checks: manualRomLookup.checks, source: romLookupSource(manualRomLookup.foundBy) };
};

/** The guided run over the form: its steps, and the practice file it links to. */
const ApplySampleTutorial = ({
  assetBaseUrl,
  cheatsPage,
  createPage,
  inputs,
  onClose,
  sampleError,
  tutorial,
}: {
  assetBaseUrl: string | undefined;
  cheatsPage: boolean;
  createPage: boolean;
  inputs: ApplyTutorialInputs;
  onClose: () => void;
  sampleError: string;
  tutorial: "apply" | "apply-cheats" | "weave";
}) => {
  const localizer = useUiLocalizer();
  const guided = {
    apply: () => getApplySampleTutorialSteps(localizer, inputs, getAddCheatsLabelId({ cheatsPage, createPage })),
    "apply-cheats": () => getCheatsTutorialSteps(localizer, createPage, cheatsPage),
    weave: () => getWeaveSampleTutorialSteps(localizer),
  };
  const sampleAsset = getSampleAsset(tutorial);
  return (
    <SampleTutorial
      download={{ href: resolveAssetUrl(assetBaseUrl, sampleAsset), name: sampleAsset }}
      error={tutorial === "apply" ? sampleError : ""}
      loadingBody={localizer.message("ui.apply.tutorial.loading")}
      onClose={onClose}
      ready={tutorial === "apply" || inputs.ready}
      steps={guided[tutorial]()}
    />
  );
};

/**
 * Purely presentational apply-workflow view: renders the step layout from the
 * ui/patchStack/output/notice/dialog controllers ApplyPatchForm wires up.
 */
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
  onRomSearchableChange,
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
  onTestOriginal?: (index: number, picked: PickedEntry) => void;
  onTrace?: (message: string, details?: Record<string, unknown>) => void;
  onUnifiedDrop?: (files: File[], onSettled?: () => void) => void;
  onPracticeCheatSampleChange?: (active: boolean) => void;
  mode?: ApplyFormMode;
  cheatsPage?: boolean;
  patchEnablement?: PatchEnablement;
  patchInputBasis?: PatchInputBasis;
  onPatchInputBasisChange?: (index: number, basis: PatchInputBasis) => void;
  dropError?: DropError | null;
  pendingDrops?: PendingDrop[];
  romLookupRequest?: RomLookupResultRequest;
  onRomSearchableChange?: ((searchable: boolean, replaceable: boolean) => void) | undefined;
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
  const errorNotice = useErrorNotice(noticeController);

  const fileInputAccept = getFileInputAcceptAttributes();
  const dismissSectionNotice = (key: PatcherSectionNoticeKey) => () => uiController.dismissNotice?.(key);
  const localizer = useUiLocalizer();
  const weavePage = mode === "weave";
  const createPage = mode === "create";
  const unifiedInputId = getUnifiedInputId(mode);

  const romInputs: RomInputRowState[] = uiState.romInputs;
  const patches = patchState.items;
  const { disabledPatchCount, disabledPatchFlags, enabledPatchCount, patchIds, weaveMeta } = describePatchRows(
    patches,
    patchEnablement,
    weaveMetaById,
  );
  const weaveVerificationError = findPatchListError({
    applyValidationError,
    disabledPatchFlags,
    localizer,
    patches,
    weaveMeta,
  });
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
  const settings = useRomWeaverSettings();
  // Staging shows only on the status strip.
  const inputsStaging = areInputsStaging(uiState, patches);
  // The status strip mirrors the apply job's lifecycle.
  const applyProgress = outputState.applyButton.progress;
  const { applyDone, applyFailed, applyStage, doneStage, running } = describeApplyStatus(
    outputState,
    errorNotice,
    localizer,
  );
  useStagedFiles(holdsApplyFiles(inputsStaging, romInputs, patches));
  const stagingStage = localizer.message("ui.drop.staging");
  useEffect(() => {
    const activity = resolveApplyActivity({
      applyDone,
      applyFailed,
      applyStage,
      doneStage,
      inputsStaging,
      running: !!applyProgress,
      stagingStage,
    });
    setWorkbenchActivity(APPLY_ACTIVITY_KEY, { ...activity, tool: "apply" });
  }, [applyProgress, applyStage, applyFailed, applyDone, doneStage, inputsStaging, stagingStage]);
  const wovenSteps = running || applyDone;

  const romVerificationStates = buildRomVerificationStates(patches, romInputs, disabledPatchFlags);
  const romIdentificationStates = buildRomIdentificationStates(patches, disabledPatchFlags);
  // Each ROM's computed identity, keyed by id, for patch-card check verification.
  // Disc-track rows are targeted by FILE NAME (their row id is not what the
  // target select resolves), so those alias their actuals under the file name too.
  const romActualsById = buildRomActualsById(romInputs);
  const {
    awaitsDeclaredRom,
    awaitsRom,
    baseConflict,
    canReplaceRom,
    canSearchRom,
    expectedRomChecks,
    identifiableChecks,
    singleRom,
  } = resolveExpectedRom({
    disabledPatchFlags,
    patches,
    romInputs,
    weaveExpectedRomChecks,
    weaveMeta,
  });
  const expectedRomIdentification = useExpectedRomIdentification(identifiableChecks, awaitsRom);
  const { clearManualRomLookup, manualRomLookup, romLookup } = useManualRomLookup(
    canSearchRom,
    romLookupRequest,
    uiController.clearRomInput,
  );
  useEffect(
    () => onRomSearchableChange?.(canSearchRom, canReplaceRom),
    [canReplaceRom, canSearchRom, onRomSearchableChange],
  );
  const romExpectation = resolveRomExpectation({
    awaitsDeclaredRom,
    expectedRomChecks,
    manualRomLookup,
    weaveRomExpectation,
  });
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
  const outputDisabled = isOutputDisabled(outputState, weaveExport, combinedPatch);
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
  const { emulatorCore, emulatorFileName, emulatorPlatform } = resolveEmulatorTarget(emulatorInput, outputState);
  const discOptions = buildDiscOptions(localizer, {
    disabled: outputDisabled,
    discs: readApplyDiscs(groupRomInputs(romInputs), outputState.displayFileName),
    format: outputState.compressionFormat,
    note: localizer.message("ui.disc.patchNote"),
    onChange: (split) => controllers.output.setOutputSplitBin?.(split),
    origin: readApplyDiscOrigin(romInputs),
    outputName: outputState.displayFileName,
    split: !!outputState.outputSplitBin,
    // Patching can change a file's size, which is not known before the run.
    unknownSizes: true,
  });
  const outputExtraFields = (
    <>
      {discOptions.field}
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
  const guidedSample = useGuidedSampleLoader({
    assetBaseUrl,
    mode,
    createCheatSampleRequestId,
    hasInputs: benchHoldsFiles(romInputs.length, patches.length, stagedDrops.length, inputsStaging),
    onDrop: onPracticeDrop || handleUnifiedDrop,
    onPracticeCheatSampleChange,
    onStartWeave: () => weaveTools?.setWeavePackage("patches"),
  });
  const { closeSampleTutorial, sampleLoading, sampleTutorial } = guidedSample;
  const pendingDrops = withPracticeDrop(stagedDrops, sampleLoading, sampleTutorial);
  const [dropStarted, setDropStarted] = useState(false);
  const { formReady, readyToReview, sampleTutorialReady, workflowHasContent } = describeBench({
    applyRunnable: !(running || applyDone || outputState.applyButton.disabled),
    inputsStaging,
    patches,
    pendingDrops,
    romInputs,
    sampleTutorial,
  });
  useEffect(() => {
    if (dropStarted && workflowHasContent) setDropStarted(false);
  }, [dropStarted, workflowHasContent]);
  // A checksum match fills the bench the way a patches-only weave does: step 2
  // already knows which ROM it wants, so the whole run is laid out around it.
  const workflowEmpty = !(workflowHasContent || dropStarted || manualRomLookup);
  usePendingCardMorph(pendingDrops.length, romInputs.length + patches.length);
  // "Needs input" directives forward to the unified picker.
  const openUnifiedPicker = () => document.getElementById(unifiedInputId)?.click();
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
  const renderOutputAction = (
    <ApplyOutputAction
      applyTotalTime={outputState.totalTiming}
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
  const applyOutputProps = buildApplyOutputProps({
    action: renderOutputAction,
    discOptions,
    controller: controllers.output,
    disabled: outputDisabled,
    extraFields: outputExtraFields,
    header,
    localizer,
    outputState,
    romInputs,
  });
  const outputJobs = {
    applyDone,
    applyFailed,
    combinedPatch,
    combinedPatchNeedsRom: romInputs.length > 1,
    controller: controllers.output,
    disabled: outputDisabled,
    emulatorCore,
    msu1,
    notice: (
      <OutputNotice
        onDismiss={dismissSectionNotice("outputNotice")}
        onRetry={() => controllers.output.runPrimaryAction()}
        state={uiState.outputNotice}
      />
    ),
    outputProps: applyOutputProps,
    outputState,
    running,
    weaveHeaderField: renderOutputHeaderField("rom-weaver-select-weave-output-header"),
    weaveJob: describeWeaveJob({
      applyDone,
      combinedCheats: cheatsOn,
      localizer,
      outputDisabled,
      patches,
      romInputs,
      weaveExport,
      weaveTools,
    }),
  };

  if (startup.status === "error") {
    return (
      <section className="panel" id="rom-weaver-container">
        <div className="step-body">
          <Notice copyDetails level="error">
            {startup.message || localizer.message("ui.apply.loadFailed")}
          </Notice>
        </div>
      </section>
    );
  }

  // Apply cheats asks for cheats first, and patch files become an extra. Creation keeps its own order.
  const cheatsLead = (stack?: CheatStackRenderState) => !!stack && isApplyCheatsPage({ cheatsPage, createPage });
  const renderPatchStep = (stack?: CheatStackRenderState) => (
    <ApplyPatchStep
      cheats={stack}
      cheatsLead={cheatsLead(stack)}
      createPage={createPage}
      disabledFlags={disabledPatchFlags}
      emptyState={
        <NeedsInput onClick={openUnifiedPicker}>
          {localizer.message(cheatsLead(stack) ? "ui.apply.needsPatchesOptional" : "ui.apply.needsPatches")}
        </NeedsInput>
      }
      expectedRomChecks={expectedRomChecks}
      fault={applyFailed}
      notice={
        <SectionNotice
          id="rom-weaver-patch-notice-message"
          onDismiss={dismissSectionNotice("patchNotice")}
          state={uiState.patchNotice}
        />
      }
      onDraftValidityChange={onDraftValidityChange}
      onPatchInputBasisChange={onPatchInputBasisChange}
      onTogglePatch={patchEnablement?.onToggle}
      onWeaveMetaBulkChange={onWeaveMetaBulkChange}
      onWeaveMetaChange={onWeaveMetaChange}
      overrideAvailable={uiState.checksumOverride.visible}
      patches={patches}
      patchIds={patchIds}
      patchInputBasis={patchInputBasis}
      patchInputBasisDisabled={weaveExport?.busy}
      patchStack={controllers.patchStack}
      romActualsById={romActualsById}
      singleRom={singleRom}
      stripDisabled={!!cheatsOn}
      weaveMeta={weaveMeta}
      weaveRomName={weaveRomExpectation?.name}
      weaveSessionMatches={weaveSessionMatches}
      weaveTools={weaveTools}
      woven={wovenSteps}
      wrongRomRecovery={wrongRomRecovery}
    />
  );

  return (
    <WeaveSearchContext.Provider value={weavePage}>
      <section className={formReady ? "panel form-ready" : "panel"} id="rom-weaver-container">
        <ApplyDropStep
          accept={fileInputAccept.unifiedApply}
          assetBaseUrl={assetBaseUrl}
          beforeDropZone={createModeControls}
          cheatsPage={cheatsPage}
          dropError={dropError}
          empty={workflowEmpty}
          inputId={unifiedInputId}
          mode={mode}
          onDropStartedChange={setDropStarted}
          onFiles={handleUnifiedDropFiles}
          pendingDrops={pendingDrops}
          romCount={romInputs.length}
          romLookup={canSearchRom ? romLookup : undefined}
          sample={guidedSample}
        />
        {workflowEmpty && !createPage ? (
          <ApplyGhostSteps weavePage={weavePage} />
        ) : (
          <>
            <ApplyRomStep
              baseConflict={baseConflict}
              createPage={createPage}
              expected={{
                cheatsPage,
                clearManualRomLookup,
                expectation: romExpectation,
                identification: expectedRomIdentification,
                manualRomLookup,
                romLookup,
              }}
              fault={applyFailed}
              inputNotice={uiState.inputNotice}
              onChooseRom={openUnifiedPicker}
              onDismissInputNotice={dismissSectionNotice("inputNotice")}
              romInputs={romInputs}
              romRowDeps={romRowDeps}
              searchable={canSearchRom}
              woven={wovenSteps}
            />
            {romInputs.length === 1 && cheats
              ? cheats({ headerStripConflict: cheatHeaderStripConflict, renderStack: renderPatchStep })
              : renderPatchStep()}
            <ApplyOutputSteps jobs={outputJobs} mode={mode} onSelectTab={onSelectTab} reviewReady={readyToReview} />
          </>
        )}

        {sampleTutorial ? (
          <ApplySampleTutorial
            assetBaseUrl={assetBaseUrl}
            cheatsPage={cheatsPage}
            createPage={createPage}
            inputs={{
              loadPractice: guidedSample.loadApplyPractice,
              loading: sampleLoading,
              practiceAsked: guidedSample.practiceAsked,
              ready: sampleTutorialReady,
              searchShown: canSearchRom,
              started: !workflowEmpty,
            }}
            onClose={closeSampleTutorial}
            sampleError={guidedSample.sampleError}
            tutorial={sampleTutorial}
          />
        ) : null}
      </section>
    </WeaveSearchContext.Provider>
  );
}

export { ApplyWorkflowFormView };
