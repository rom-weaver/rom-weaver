import type { ComponentProps, ReactNode } from "react";
import type { ParsedWeaveChecks } from "../../types/weave.ts";
import { ApplyDropAfter, ApplySampleStart, FIRST_WEAVE_ASSET } from "./apply-drop-after.tsx";
import { type ApplyFormMode, resolveWorkflowIntro } from "./apply-form-state.ts";
import type { WeaveToolsState } from "./apply-output-fields.tsx";
import { ApplyPatchListStep } from "./apply-patch-list-step.tsx";
import { type RomRowDeps, groupRomInputs, renderDiscGroup, renderRomInputRow } from "./apply-rom-input-rows.tsx";
import { SectionNotice } from "./apply-section-notice.tsx";
import { getWrongRomAllowance, type WrongRomRecovery } from "./apply-wrong-rom.ts";
import { resolveAssetUrl } from "./asset-url.ts";
import { Notice } from "./components/ds/feedback.tsx";
import { GhostSteps } from "./components/ds/ghost-steps.tsx";
import { InfoPopover, NeedsInput } from "./components/ds/layout.tsx";
import {
  discSetProps,
  RomExpectationCard,
  RomSearchField,
  type RomExpectation,
} from "./components/ds/rom-expectation-card.tsx";
import { UnifiedDropZone } from "./components/ds/unified-drop-zone.tsx";
import { WorkflowRomInputStep } from "./components/ds/workflow-rom-input-step.tsx";
import { ARCHIVE_FILE_EXTENSIONS, PATCH_FILE_EXTENSIONS, ROM_FILE_EXTENSIONS } from "./file-classification.ts";
import type { NoticeState, RomInputRowState } from "./patcher-ui-state.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import type { useExpectedRomIdentification } from "./use-expected-rom-identification.ts";
import type { useRomLookup } from "./use-rom-lookup.ts";
import type { PendingDrop } from "./use-unified-apply-drop.ts";
import type { WeavePatchMeta } from "./use-weave-apply-session.ts";
import { localizeGuides } from "./workflow-guides.ts";

type RomLookup = ReturnType<typeof useRomLookup>;

/** The practice ROM's checksum, which the search offers to try. */
const SAMPLE_CHECKSUM = "46df91ad";

/** Full registry support, listed in the step 1 info popover. */
const getApplySupportedFiles = (localizer: ReturnType<typeof useUiLocalizer>) =>
  [
    { extensions: ROM_FILE_EXTENSIONS, label: localizer.message("ui.apply.fileTypes.roms") },
    { extensions: PATCH_FILE_EXTENSIONS, label: localizer.message("ui.apply.fileTypes.patches") },
    { extensions: ARCHIVE_FILE_EXTENSIONS, label: localizer.message("ui.apply.fileTypes.archives") },
  ] as const;

/** Why the last drop was not taken. `failed` is set when reading it failed, not only when a file was refused. */
export type DropError = { failed: boolean; message: string };

const searchScope = (cheatsPage: boolean) => (cheatsPage ? "cheats" : "apply");

/** What the drop zone shows under its box. `romLookup` is set while the search belongs here. */
const ApplyAfterDropZone = ({
  cheatsPage,
  dropError,
  pendingDrops,
  romLookup,
}: {
  cheatsPage: boolean;
  dropError: DropError | null;
  pendingDrops: PendingDrop[];
  romLookup: RomLookup | undefined;
}) => {
  const localizer = useUiLocalizer();
  return (
    <>
      <ApplyDropAfter pendingDrops={pendingDrops} />
      {dropError ? (
        <Notice copyDetails={dropError.failed} level="error">
          {dropError.message}
        </Notice>
      ) : null}
      {/* Apply keeps the search available without competing with the
          primary file-drop action. The form moves to step 2 after a match. */}
      {romLookup ? (
        <RomSearchField
          localizer={localizer}
          lookup={romLookup}
          sampleChecksum={SAMPLE_CHECKSUM}
          scope={searchScope(cheatsPage)}
        />
      ) : null}
    </>
  );
};

/** Step 1. `romLookup` is set while the search can name the missing ROM. It shows under the empty drop zone. */
export const ApplyDropStep = ({
  accept,
  assetBaseUrl,
  beforeDropZone,
  cheatsPage,
  dropError,
  empty,
  inputId,
  mode,
  onDropStartedChange,
  onFiles,
  pendingDrops,
  romCount,
  romLookup,
  sample,
}: {
  accept: string | undefined;
  assetBaseUrl: string | undefined;
  beforeDropZone: ReactNode;
  cheatsPage: boolean;
  dropError: DropError | null;
  empty: boolean;
  inputId: string;
  mode: ApplyFormMode;
  onDropStartedChange: (started: boolean) => void;
  onFiles: (files: File[]) => void;
  pendingDrops: PendingDrop[];
  romCount: number;
  romLookup: RomLookup | undefined;
  sample: {
    sampleError: string;
    sampleLoading: boolean;
    startApplyCheatsSample: () => void;
    startApplySample: () => void;
    startApplySampleNow: () => void;
    startWeaveSample: () => void;
  };
}) => {
  const localizer = useUiLocalizer();
  const { guide, lead } = resolveWorkflowIntro(mode, cheatsPage);
  return (
    <UnifiedDropZone
      accept={accept}
      addLabel={localizer.message(romCount ? "ui.apply.add.replaceOrPatches" : "ui.apply.add.romOrPatches")}
      afterDropZone={
        <ApplyAfterDropZone
          cheatsPage={cheatsPage}
          dropError={dropError}
          pendingDrops={pendingDrops}
          romLookup={empty ? romLookup : undefined}
        />
      }
      beforeDropZone={beforeDropZone}
      big={empty}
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
      inputId={inputId}
      lead={lead}
      onDropClaimed={() => onDropStartedChange(false)}
      onDropStart={() => onDropStartedChange(true)}
      onFiles={onFiles}
      onboarding={
        pendingDrops.length || mode === "create" ? null : (
          <ApplySampleStart
            cheatsPage={cheatsPage}
            weavePage={mode === "weave"}
            downloadHref={resolveAssetUrl(assetBaseUrl, FIRST_WEAVE_ASSET)}
            onLoadApplySample={sample.startApplySample}
            onLoadApplyCheatsSample={sample.startApplyCheatsSample}
            onLoadApplySampleNow={sample.startApplySampleNow}
            onLoadWeaveSample={sample.startWeaveSample}
            sampleError={sample.sampleError}
            sampleLoading={sample.sampleLoading}
          />
        )
      }
      supported={getApplySupportedFiles(localizer)}
    />
  );
};

/** The outline of the steps to come, on an empty bench. */
export const ApplyGhostSteps = ({ weavePage }: { weavePage: boolean }) => {
  const localizer = useUiLocalizer();
  return (
    <GhostSteps
      steps={[
        { num: "2", title: localizer.message("ui.step.rom") },
        { num: "3", title: localizer.message(weavePage ? "ui.step.patches" : "ui.step.patchesCheats") },
        { num: "4", title: localizer.message(weavePage ? "ui.step.weave" : "ui.step.apply") },
      ]}
    />
  );
};

type ExpectedRomProps = {
  cheatsPage: boolean;
  clearManualRomLookup: () => void;
  expectation: RomExpectation | undefined;
  identification: ReturnType<typeof useExpectedRomIdentification>;
  /** The ROM that the reader's own search named. */
  manualRomLookup: RomLookup["result"];
  romLookup: RomLookup;
};

/** The ROM that the run waits for. */
const ExpectedRom = ({
  cheatsPage,
  clearManualRomLookup,
  expectation,
  identification,
  manualRomLookup,
  romLookup,
}: ExpectedRomProps) => {
  const localizer = useUiLocalizer();
  if (!expectation) return null;
  return (
    <>
      <RomExpectationCard
        {...discSetProps(manualRomLookup)}
        expectation={expectation}
        identification={manualRomLookup?.identification ?? identification}
        {...(manualRomLookup
          ? { onRemove: clearManualRomLookup, removeLabel: localizer.message("ui.apply.clearExpectedRom") }
          : {})}
      />
      {/* A searched-for ROM is the user's guess, so the search stays
          one line away until a real ROM makes the expectation
          concrete. A weave's or patch's check is not up for
          revision, so those get no refine row. */}
      {manualRomLookup ? (
        <RomSearchField
          localizer={localizer}
          lookup={romLookup}
          sampleChecksum={SAMPLE_CHECKSUM}
          scope={searchScope(cheatsPage)}
          variant="compact"
        />
      ) : null}
    </>
  );
};

/** Step 2. */
export const ApplyRomStep = ({
  baseConflict,
  createPage,
  expected,
  fault,
  inputNotice,
  onChooseRom,
  onDismissInputNotice,
  romInputs,
  romRowDeps,
  searchable,
  woven,
}: {
  baseConflict: boolean;
  createPage: boolean;
  expected: ExpectedRomProps;
  fault: boolean;
  inputNotice: NoticeState;
  onChooseRom: () => void;
  onDismissInputNotice: () => void;
  romInputs: RomInputRowState[];
  romRowDeps: RomRowDeps;
  /** The search can still name the missing ROM. */
  searchable: boolean;
  woven: boolean;
}) => {
  const localizer = useUiLocalizer();
  return (
    <WorkflowRomInputStep
      beforeItems={<ExpectedRom {...expected} />}
      // Each section keeps its empty fixture whenever its own list is empty - not
      // just when the whole workflow is - so loading only a ROM (or only patches)
      // still shows the other section's prompt instead of a bare
      // header.
      emptyState={
        <>
          <NeedsInput onClick={onChooseRom}>{localizer.message("ui.apply.needsRom")}</NeedsInput>
          {/* Patches without a ROM leave step 2 empty and the hero gone, so the search
              the hero carried follows the gap here as an island: the ROM can still be
              named before it exists. It leaves once a match or a derived check answers. */}
          {searchable && !expected.manualRomLookup ? (
            <RomSearchField
              localizer={localizer}
              lookup={expected.romLookup}
              sampleChecksum={SAMPLE_CHECKSUM}
              scope={searchScope(expected.cheatsPage)}
              variant="section"
            />
          ) : null}
        </>
      }
      fault={fault}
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
          <SectionNotice id="rom-weaver-input-notice-message" onDismiss={onDismissInputNotice} state={inputNotice} />
        </>
      }
      num="2"
      title={localizer.message(createPage ? "ui.step.original" : "ui.step.rom")}
      woven={woven}
    />
  );
};

/** Step 3. It shows the patches, together with the cheats in `cheats` when the page has them. */
export const ApplyPatchStep = ({
  createPage,
  expectedRomChecks,
  onDraftValidityChange,
  onWeaveMetaBulkChange,
  onWeaveMetaChange,
  patchIds,
  singleRom,
  weaveRomName,
  weaveTools,
  ...step
}: Omit<
  ComponentProps<typeof ApplyPatchListStep>,
  | "expectedRomName"
  | "onDraftValidityChange"
  | "onWeaveMetaBulkChange"
  | "onWeaveMetaChange"
  | "patchKeys"
  | "sharedRomChecks"
  | "title"
  | "weaveOutputCheckHint"
  | "wrongRomAllowance"
> & {
  createPage: boolean;
  expectedRomChecks: ParsedWeaveChecks | undefined;
  onDraftValidityChange: ((id: string, error: string | null) => void) | undefined;
  onWeaveMetaBulkChange: ((ids: readonly string[], updates: Partial<WeavePatchMeta>) => void) | undefined;
  onWeaveMetaChange: ((id: string, updates: Partial<WeavePatchMeta>) => void) | undefined;
  patchIds: string[];
  singleRom: boolean;
  weaveRomName: string | undefined;
  weaveTools: WeaveToolsState | undefined;
  wrongRomRecovery: WrongRomRecovery;
}) => {
  const localizer = useUiLocalizer();
  return (
    <ApplyPatchListStep
      {...step}
      title={createPage ? localizer.message("ui.create.changes") : undefined}
      weaveOutputCheckHint={!!weaveTools?.hasOptionalEntries}
      expectedRomName={singleRom ? weaveRomName : undefined}
      onDraftValidityChange={(index, error) => {
        const id = patchIds[index];
        if (id) onDraftValidityChange?.(id, error);
      }}
      onWeaveMetaChange={(index, updates) => {
        const id = patchIds[index];
        if (id) onWeaveMetaChange?.(id, updates);
      }}
      onWeaveMetaBulkChange={(updates) => onWeaveMetaBulkChange?.(patchIds, updates)}
      patchKeys={patchIds}
      sharedRomChecks={singleRom ? expectedRomChecks : undefined}
      wrongRomAllowance={getWrongRomAllowance(step.wrongRomRecovery)}
    />
  );
};
