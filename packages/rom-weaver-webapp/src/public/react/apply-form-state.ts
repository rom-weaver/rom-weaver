import { getEmulatorJsCore } from "./components/emulatorjs.ts";
import { validatePatchDependencies } from "../../lib/weave/weave-targets.ts";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import type { ParsedWeaveChecks } from "../../types/weave.ts";
import { getWeaveVerificationError } from "./apply-declared-checksums.ts";
import { getWeaveActionLabel, type WeaveExportState, type WeaveToolsState } from "./apply-output-fields.tsx";
import { FIRST_WEAVE_ASSET } from "./apply-drop-after.tsx";
import { buildPlanBaseExpectation, parseChainInputExpectation } from "./apply-rom-expectations.ts";
import { canPlay } from "./drop-choices.ts";
import { isArchiveFileName, isRomFileName } from "./file-classification.ts";
import type { PatcherOutputController, PatcherStackController } from "./patcher-form.ts";
import type { NoticeState, PatcherUiState, RomInputRowState } from "./patcher-ui-state.ts";
import type { useUiLocalizer } from "./settings-context.tsx";
import type { PendingDrop } from "./use-unified-apply-drop.ts";
import type { WeavePatchMeta } from "./use-weave-apply-session.ts";
import { WORKFLOW_GUIDES } from "./workflow-guides.ts";

type Localizer = ReturnType<typeof useUiLocalizer>;
type OutputState = ReturnType<PatcherOutputController["getState"]>;
type PatchItems = ReturnType<PatcherStackController["getState"]>["items"];

export type ApplyFormMode = "apply" | "weave" | "create";
export type SampleGuide = "apply" | "apply-cheats" | "apply-sample" | "weave";

type WorkflowLead = { line1: MessageId; description: MessageId };

const WORKFLOW_LEADS: Record<ApplyFormMode, WorkflowLead> = {
  create: { line1: "ui.hero.createThesis", description: "ui.hero.createDescription" },
  weave: { line1: "ui.hero.weaveThesis", description: "ui.hero.weaveDescription" },
  apply: { line1: "ui.hero.thesis", description: "ui.hero.applyDescription" },
};

type CheatsPageKind = { cheatsPage: boolean; createPage: boolean };

/** Apply cheats only. Cheat patch creation keeps the Apply and Create order and wording. */
export const isApplyCheatsPage = ({ cheatsPage, createPage }: CheatsPageKind) => cheatsPage && !createPage;

/** The label of the button that opens the cheat picker. */
export const getAddCheatsLabelId = (page: CheatsPageKind) =>
  isApplyCheatsPage(page) ? "ui.home.goCheats" : "ui.apply.tutorial.addCheats";

/** The guide and the hero copy of a page. The cheat entry pages keep their workflow and swap in the cheat ones. */
export const resolveWorkflowIntro = (mode: ApplyFormMode, cheatsPage: boolean) => {
  if (!cheatsPage || mode === "weave") return { guide: WORKFLOW_GUIDES[mode], lead: WORKFLOW_LEADS[mode] };
  const lead: WorkflowLead =
    mode === "create"
      ? { line1: "ui.hero.createCheatsThesis", description: "ui.hero.createCheatsDescription" }
      : { line1: "ui.hero.applyCheatsThesis", description: "ui.hero.applyCheatsDescription" };
  return { guide: WORKFLOW_GUIDES.cheats, lead };
};

/** Patch On/Off plumbing from the form: stable-id toggle set + index toggle. */
export type PatchEnablement = {
  disabledIds: ReadonlySet<string>;
  getPatchIds: () => string[];
  onToggle: (index: number) => void;
};

export const describePatchRows = (
  patches: PatchItems,
  patchEnablement: PatchEnablement | undefined,
  weaveMetaById: ReadonlyMap<string, WeavePatchMeta> | undefined,
) => {
  const patchIds = patchEnablement ? patchEnablement.getPatchIds() : [];
  // Per-index disabled flags for the patch On/Off switches.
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
  const disabledPatchCount = disabledPatchFlags.filter(Boolean).length;
  return {
    disabledPatchCount,
    disabledPatchFlags,
    enabledPatchCount: patches.length - disabledPatchCount,
    patchIds,
    weaveMeta,
  };
};

type WeaveMetaRows = ReturnType<typeof describePatchRows>["weaveMeta"];

export const findPatchListError = ({
  applyValidationError,
  disabledPatchFlags,
  localizer,
  patches,
  weaveMeta,
}: {
  applyValidationError: string | undefined;
  disabledPatchFlags: boolean[];
  localizer: Localizer;
  patches: PatchItems;
  weaveMeta: WeaveMetaRows;
}): string | null =>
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

/** Inputs/patches still resolving. */
export const areInputsStaging = (uiState: PatcherUiState, patches: PatchItems): boolean =>
  uiState.romInputs.some((row) => !!row.progress) ||
  patches.some((item) => !!item.progress) ||
  uiState.patchInput.loading;

export const describeApplyStatus = (
  outputState: OutputState,
  errorNotice: NoticeState | null,
  localizer: Localizer,
) => {
  const { progress } = outputState.applyButton;
  const totalTime = outputState.totalTiming;
  return {
    applyDone: !!outputState.pendingDownloadFileName,
    applyFailed: !!errorNotice?.visible && errorNotice.level !== "warning",
    applyStage: progress ? String(progress.label || progress.message || "") : "",
    doneStage: totalTime ? localizer.message("ui.status.doneMsg", { t: totalTime }) : "",
    running: !!progress,
  };
};

/**
 * The expected-ROM group describes THE base ROM, so it only renders for an
 * unambiguous single-ROM bench. Plan base-basis verdicts feed it. Without plan
 * evidence, the weave expectation, then the chain-input patch's checks, stand in.
 */
export const resolveExpectedRom = ({
  disabledPatchFlags,
  patches,
  romInputs,
  weaveExpectedRomChecks,
  weaveMeta,
}: {
  disabledPatchFlags: boolean[];
  patches: PatchItems;
  romInputs: RomInputRowState[];
  weaveExpectedRomChecks: ParsedWeaveChecks | undefined;
  weaveMeta: WeaveMetaRows;
}) => {
  const singleRom = romInputs.length === 1;
  const planBaseExpectation = singleRom
    ? buildPlanBaseExpectation(patches, disabledPatchFlags, weaveMeta, weaveExpectedRomChecks, romInputs[0]?.info)
    : null;
  const expectedRomChecks =
    planBaseExpectation?.expected ?? weaveExpectedRomChecks ?? parseChainInputExpectation(patches, disabledPatchFlags);
  // Any rom check with no ROM behind it yet raises the expectation card - the
  // weave's own entry, the plan's base verdict, or the chain-input patch's
  // declared source. The identify lookup is what turns the check into a title.
  const hasExpectedChecks = !!(
    Object.keys(expectedRomChecks?.checksums || {}).length || typeof expectedRomChecks?.size === "number"
  );
  const awaitsRom = romInputs.length === 0;
  // A weave or patch that names a ROM still does so once the staged one is gone.
  const namedWithoutRom = weaveExpectedRomChecks ?? parseChainInputExpectation(patches, disabledPatchFlags);
  const namesRom = !!(
    Object.keys(namedWithoutRom?.checksums || {}).length || typeof namedWithoutRom?.size === "number"
  );
  return {
    awaitsDeclaredRom: awaitsRom && hasExpectedChecks,
    awaitsRom,
    baseConflict: !!planBaseExpectation?.conflict,
    expectedRomChecks,
    canReplaceRom: !(awaitsRom || namesRom),
    canSearchRom: awaitsRom && !hasExpectedChecks,
    /** The checks to look up for a title. */
    identifiableChecks: hasExpectedChecks ? expectedRomChecks : undefined,
    singleRom,
  };
};

export const resolveEmulatorTarget = (romInput: RomInputRowState | undefined, outputState: OutputState) => {
  const emulatorPlatform = romInput?.info.romType?.platform?.trim() || undefined;
  const emulatorFileName =
    romInput?.info.fileName || romInput?.info.archiveName || outputState.pendingDownloadFileName || undefined;
  const outputFileName = outputState.pendingDownloadFileName;
  const emulatorCore =
    outputFileName && !canPlay(outputFileName) ? undefined : getEmulatorJsCore(emulatorPlatform, emulatorFileName);
  return { emulatorCore, emulatorFileName, emulatorPlatform };
};

/** The practice file that a guide loads. */
export const getSampleAsset = (guide: SampleGuide | null) =>
  guide === "apply-cheats" ? "hello-world.nes" : FIRST_WEAVE_ASSET;

/**
 * While the practice files download, the bench shows a pending card, as for a real drop,
 * so it does not sit empty.
 */
export const withPracticeDrop = (
  stagedDrops: PendingDrop[],
  sampleLoading: boolean,
  sampleTutorial: SampleGuide | null,
): PendingDrop[] => {
  if (!sampleLoading || stagedDrops.length) return stagedDrops;
  const practiceName = getSampleAsset(sampleTutorial);
  return [
    {
      downloading: true,
      // Shaped like the card the file becomes next - an archive's pending
      // card or a bare ROM's card - so no drawer appears and then vanishes.
      extracting: isArchiveFileName(practiceName),
      id: "practice-sample",
      kind: isRomFileName(practiceName) ? "rom" : "patch",
      name: practiceName,
    },
  ];
};

export const describeBench = ({
  applyRunnable,
  inputsStaging,
  patches,
  pendingDrops,
  romInputs,
  sampleTutorial,
}: {
  /** The Apply button is on, and no run is active or done. */
  applyRunnable: boolean;
  inputsStaging: boolean;
  patches: PatchItems;
  pendingDrops: PendingDrop[];
  romInputs: RomInputRowState[];
  sampleTutorial: SampleGuide | null;
}) => {
  const holdsInputs = romInputs.length > 0 || patches.length > 0 || inputsStaging;
  const romsStaged = romInputs.length > 0 && pendingDrops.length === 0 && !inputsStaging;
  const rowsIdle = [...romInputs, ...patches].every((row) => !row.progress);
  return {
    formReady: pendingDrops.length === 0 && holdsInputs,
    readyToReview: romsStaged && applyRunnable && !sampleTutorial,
    sampleTutorialReady: romsStaged && (sampleTutorial === "apply-cheats" || patches.length > 0) && rowsIdle,
    workflowHasContent: holdsInputs || pendingDrops.length > 0,
  };
};

export const isOutputDisabled = (
  outputState: OutputState,
  weaveExport: WeaveExportState | undefined,
  combinedPatch: { busy: boolean } | undefined,
): boolean => outputState.disabled || weaveExport?.busy === true || combinedPatch?.busy === true;

/** The weave sharing job. It stays available after Apply once the bench has content. */
export const describeWeaveJob = ({
  applyDone,
  combinedCheats,
  localizer,
  outputDisabled,
  patches,
  romInputs,
  weaveExport,
  weaveTools,
}: {
  applyDone: boolean;
  combinedCheats: boolean | undefined;
  localizer: Localizer;
  outputDisabled: boolean;
  patches: PatchItems;
  romInputs: RomInputRowState[];
  weaveExport: WeaveExportState | undefined;
  weaveTools: WeaveToolsState | undefined;
}) => {
  if (!(weaveExport && weaveTools)) return null;
  if (!(romInputs.length > 0 || patches.length > 0 || applyDone)) return null;
  return {
    combinedCheats,
    disabled: outputDisabled || !weaveExport.ready || !romInputs.length,
    // "Share weave" until an export exists, then "Download ...".
    weaveActionLabel: getWeaveActionLabel(weaveExport, localizer, !!weaveExport.downloadable),
    weaveExport,
    weaveTools,
  };
};
