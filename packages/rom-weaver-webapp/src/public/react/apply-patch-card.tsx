import { Tag, UserRound } from "lucide-react";
import { useState } from "react";
import type { Localizer } from "../../presentation/localization/index.ts";
import type { ParsedWeaveChecks } from "../../types/weave.ts";
import { ExtractDrawer, ExtractName } from "./components/ds/extraction-tree.tsx";
import { FileCard } from "./components/ds/file-card.tsx";
import { StageStatus, stageBarValue, stagePercent, stageStatusLabel } from "./components/ds/staging-meta.tsx";
import { useListReorder } from "./components/ds/use-list-reorder.ts";
import type { PatcherStackController } from "./patcher-form.ts";
import type { PatchStackItemState } from "./patcher-presentation.ts";
import { useRomWeaverSettings, useUiLocalizer } from "./settings-context.tsx";
import type { WeavePatchMeta } from "./use-weave-apply-session.ts";
import type { PatchInputBasis } from "./patch-input-basis.ts";
import { toWorkflowFileProgressProps } from "./workflow-run-hooks.ts";
import { TIMING_LABEL, PatchFaultWell, toFaultDetail } from "./apply-patch-list-helpers.tsx";
import {
  type ReorderHandleProps,
  PatchDragHandle,
  PatchEnableToggle,
  PatchMetaDoneButton,
  PatchActionsMenu,
} from "./apply-patch-card-controls.tsx";
import type { RomCheckActuals } from "./apply-patch-input-checks.ts";
import { PatchMetaFields } from "./apply-patch-meta-fields.tsx";
import {
  PatchHeaderModeSelect,
  PatchTrackSelect,
  PatchN64ByteOrderSelect,
  PatchRunsOnSelect,
} from "./apply-patch-selects.tsx";
import { PatchChecksDrawer } from "./apply-patch-checks-drawer.tsx";
import { describeWrongRom, isWrongRomPatch, type WrongRomAllowance, type WrongRomRecovery } from "./apply-wrong-rom.ts";
import { WrongRomWell } from "./apply-wrong-rom-well.tsx";

const getPatchCardVerdict = (validationState: string | undefined, isDisabled: boolean): "bad" | "ok" | undefined => {
  if (isDisabled) return undefined;
  if (validationState === "invalid") return "bad";
  if (validationState === "valid") return "ok";
  return undefined;
};

type PatchCardProps = {
  basisChoice: PatchInputBasis;
  basisDisabled?: boolean;
  /** A loaded weave's patch list matches this card list; metadata may still be landing. */
  weaveSessionMatches?: boolean;
  canReorder: boolean;
  /** Plain-language chain verdict for the Properties drawer header readout. */
  chainChip?: { text: string; warn?: boolean } | null;
  /** The loaded weave's name for the ROM this run needs. */
  expectedRomName?: string;
  handleProps: ReorderHandleProps;
  /** An enabled patch sits above this one, so there is a patch output to run on. */
  hasEarlierPatch: boolean;
  /** An earlier enabled patch writes to this patch's implicit target lane. */
  hasImplicitPredecessor: boolean;
  index: number;
  orderIndex?: number;
  isChainInput: boolean;
  isChainOutput: boolean;
  isDisabled: boolean;
  item: PatchStackItemState;
  meta?: WeavePatchMeta;
  onBasisChange?: (basis: PatchInputBasis) => void;
  onMetaChange?: (updates: Partial<WeavePatchMeta>) => void;
  onDraftValidityChange?: (error: string | null) => void;
  onReorder: (from: number, to: number) => void;
  onTogglePatch?: (index: number) => void;
  outputCheckHint?: boolean;
  overrideAvailable?: boolean;
  patchStack: PatcherStackController;
  predecessors: readonly { id?: string; label: string; outputChecks?: ParsedWeaveChecks }[];
  previousBasisAvailable: boolean;
  position: number;
  /** This patch's target ROM computed checks, for verifying input checks. */
  romActuals?: RomCheckActuals;
  rowProps: ReturnType<ReturnType<typeof useListReorder>["rowProps"]>;
  /** Checks declared for the one root-ROM state, shown only as read-only evidence. */
  sharedRomChecks?: ParsedWeaveChecks;
  /** The cheat stack has a card switched On, so stripping is not on offer. */
  stripDisabled?: boolean;
  total: number;
  /** Set on the one card that offers the way past a wrong ROM. */
  wrongRomRecovery?: WrongRomRecovery;
  wrongRomAllowance?: WrongRomAllowance;
};

// A member lane names its track, so the shared-check heading is unambiguous. Whole-source lanes have
// no member and show the plain source name.
const getMemberSuffix = (selectedInput: NonNullable<PatchCardProps["meta"]>["input"]) =>
  selectedInput?.member ? ` / ${selectedInput.member}` : "";

const findSelectedPredecessor = (
  selectedInput: NonNullable<PatchCardProps["meta"]>["input"],
  predecessors: PatchCardProps["predecessors"],
) => {
  if (!(selectedInput && "patch" in selectedInput)) return undefined;
  return predecessors.find((predecessor) => predecessor.id === selectedInput.patch);
};

/** What the patch's selected source declares about itself, when it is a state another card also describes. */
const resolveSharedInput = ({
  item,
  localizer,
  meta,
  predecessors,
  sharedRomChecks,
}: Pick<PatchCardProps, "item" | "meta" | "predecessors" | "sharedRomChecks"> & {
  localizer: Localizer;
}): { sharedInputChecks?: ParsedWeaveChecks; sharedInputLabel?: string } => {
  const selectedInput = meta?.input;
  const memberSuffix = getMemberSuffix(selectedInput);
  const sharedPredecessor = findSelectedPredecessor(selectedInput, predecessors);
  const selectsRom = !!selectedInput && "rom" in selectedInput;
  const usesRootRom = selectsRom || item.chainVerdict?.matched.kind === "base";
  const rootChecks = usesRootRom ? sharedRomChecks : undefined;
  if (sharedPredecessor) {
    return {
      sharedInputChecks: sharedPredecessor.outputChecks || rootChecks,
      sharedInputLabel: sharedPredecessor.label + memberSuffix,
    };
  }
  if (!usesRootRom) return {};
  return {
    sharedInputChecks: rootChecks,
    sharedInputLabel: localizer.message("ui.patchInputs.original") + (selectsRom ? memberSuffix : ""),
  };
};

const renderPatchDescription = (index: number, description: string | undefined) =>
  description ? (
    <p className="patch-desc" id={`rom-weaver-patch-card-description-${index}`}>
      {description}
    </p>
  ) : undefined;

/**
 * The first archive-path entry is the source archive, shown in the Files drawer and picker. The rest is
 * the folder path, shown inline on the name. A custom display name replaces the whole title, folders included.
 */
const patchFolderPath = (item: PatchStackItemState, meta: WeavePatchMeta | undefined): string | undefined => {
  if (meta?.name) return undefined;
  const folders = (item.archivePathEntries || [])
    .slice(1)
    .map((entry) => entry.fileName)
    .filter(Boolean);
  return folders.join(" › ") || undefined;
};

/** Icon chips mark authored metadata such as a release tag or credit. */
const PatchAuthoredMeta = ({ index, meta }: Pick<PatchCardProps, "index" | "meta">) => {
  const localizer = useUiLocalizer();
  return (
    <>
      {meta?.label ? <span className="meta-fmt mono">{meta.label}</span> : null}
      {meta?.version ? (
        <span className="meta-fmt mono meta-ic" id={`rom-weaver-patch-card-version-${index}`}>
          <Tag aria-hidden="true" />
          <span className="sr-only">{localizer.message("ui.patch.version")} </span>
          {meta.version}
        </span>
      ) : null}
      {meta?.author ? (
        <span className="meta-fmt meta-ic meta-author" id={`rom-weaver-patch-card-author-${index}`}>
          <UserRound aria-hidden="true" />
          <span className="sr-only">{localizer.message("ui.patch.author")} </span>
          {meta.author}
        </span>
      ) : null}
    </>
  );
};

const PatchCardFault = ({
  expectedRomName,
  item,
  needsAnotherRom,
  overrideAvailable,
  romActuals,
  sharedRomChecks,
  verdict,
  wrongRomAllowance,
  wrongRomRecovery,
}: Pick<
  PatchCardProps,
  | "expectedRomName"
  | "item"
  | "overrideAvailable"
  | "romActuals"
  | "sharedRomChecks"
  | "wrongRomAllowance"
  | "wrongRomRecovery"
> & { needsAnotherRom: boolean; verdict: "bad" | "ok" | undefined }) => {
  const localizer = useUiLocalizer();
  if (needsAnotherRom) {
    return (
      <WrongRomWell
        {...describeWrongRom({
          actuals: romActuals,
          expectedName: expectedRomName,
          item,
          localizer,
          sharedChecks: sharedRomChecks,
        })}
        detail={toFaultDetail(item.validationMessage, localizer)}
        allowance={wrongRomAllowance}
        recovery={wrongRomRecovery}
      />
    );
  }
  if (verdict !== "bad") return null;
  return (
    <PatchFaultWell
      dcp={item.dcp}
      errorCode={item.validationErrorCode}
      message={item.validationMessage}
      overrideAvailable={overrideAvailable}
      unreadable={item.validationUnreadable}
    />
  );
};

/** Where the card stands: its staging progress, its verdict, and the verification phase that follows. */
const resolvePatchCardStatus = (
  item: PatchStackItemState,
  isDisabled: boolean,
  wrongRomAllowance: WrongRomAllowance | undefined,
) => {
  // Keep the Extract and Properties drawers mounted to limit layout shifts.
  // The Reading status covers patch extraction and parsing; verification follows.
  const staging = !!item.progress;
  const stagingProps = staging ? toWorkflowFileProgressProps(item.progress) : null;
  // A disabled patch is out of the run: its (stale) verification verdict
  // stays off the card; the Properties drawer stays editable (metadata only).
  const verdict = getPatchCardVerdict(item.validationState, isDisabled);
  const needsAnotherRom = verdict === "bad" && isWrongRomPatch(item);
  const settledState: typeof verdict | "warn" = needsAnotherRom && wrongRomAllowance ? "warn" : verdict;
  return {
    cardState: staging ? undefined : settledState,
    needsAnotherRom,
    // A patch from a container archive is extracted before it is parsed. The runtime labels that stage
    // "extracting …". Patch rows have no validationPhase, unlike ROM inputs, so the label is the signal.
    patchExtracting: /extract/i.test(String(stagingProps?.label ?? "")),
    percent: stagePercent(stagingProps),
    staging,
    verdict,
    // Verification runs once the ROM is ready, as a deferred dry run on the full card body (Extract +
    // Properties). A top-edge bar shows that work, after the "Reading…" staging bar.
    verifying: !(staging || isDisabled) && item.validationState === "verifying",
  };
};

/** Whether metadata that sizes the card (a parse or a loaded weave's entry) has yet to land. */
const isPatchMetaPending = (
  { patchExtracting, staging }: ReturnType<typeof resolvePatchCardStatus>,
  meta: WeavePatchMeta | undefined,
  weaveSessionMatches: boolean | undefined,
) => !meta && ((staging && !patchExtracting) || !!weaveSessionMatches);

/** The choices for how one patch runs: its ROM track, header handling, and byte order. */
const PatchRunOptions = ({
  index,
  item,
  meta,
  onMetaChange,
  patchStack,
  stripDisabled,
}: Pick<PatchCardProps, "index" | "item" | "meta" | "onMetaChange" | "patchStack" | "stripDisabled">) => {
  // Tracks belong to the original ROM, so a patch-output source has none to pick.
  const showTrack = !(meta?.input && "patch" in meta.input);
  return (
    <>
      {showTrack ? (
        <PatchTrackSelect
          disabled={!!item.optionsDisabled}
          index={index}
          item={item}
          meta={meta}
          onMetaChange={onMetaChange}
          patchStack={patchStack}
        />
      ) : null}
      <PatchHeaderModeSelect index={index} item={item} patchStack={patchStack} stripDisabled={stripDisabled} />
      <PatchN64ByteOrderSelect index={index} item={item} patchStack={patchStack} />
    </>
  );
};

/** The card's meta line: the On switch, authored metadata, and the selects for how the patch runs. */
const PatchCardControls = ({
  basisChoice,
  basisDisabled,
  hasEarlierPatch,
  hasImplicitPredecessor,
  index,
  inert,
  isDisabled,
  item,
  meta,
  onBasisChange,
  onMetaChange,
  onTogglePatch,
  patchStack,
  predecessors,
  previousBasisAvailable,
  status: { patchExtracting, percent, staging },
  stripDisabled,
}: Pick<
  PatchCardProps,
  | "basisChoice"
  | "basisDisabled"
  | "hasEarlierPatch"
  | "hasImplicitPredecessor"
  | "index"
  | "isDisabled"
  | "item"
  | "meta"
  | "onBasisChange"
  | "onMetaChange"
  | "onTogglePatch"
  | "patchStack"
  | "predecessors"
  | "previousBasisAvailable"
  | "stripDisabled"
> & { inert: boolean; status: ReturnType<typeof resolvePatchCardStatus> }) => {
  const localizer = useUiLocalizer();
  const { detailedViewEnabled = false } = useRomWeaverSettings();
  const showRunOptions = !(staging || isDisabled || item.dcp);
  // With no patch above it, the ROM is the only input, so Simple leaves the target out.
  // A weave that names a patch output keeps it, so a bad reference stays fixable.
  const hasTargetChoice = hasEarlierPatch || (!!meta?.input && "patch" in meta.input);
  // A DCP runs alone on the whole disc: the engine picks the data track, and it has no
  // header, byte order, chain basis, or checks to choose.
  const showRunsOn = !(staging || item.dcp) && (detailedViewEnabled || hasTargetChoice);
  return (
    <span className="patch-card-meta-controls" inert={inert}>
      {onTogglePatch ? (
        <PatchEnableToggle disabled={isDisabled} fileName={item.fileName} onToggle={() => onTogglePatch(index)} />
      ) : null}
      <PatchAuthoredMeta index={index} meta={meta} />
      {showRunsOn ? (
        <PatchRunsOnSelect
          basis={basisChoice}
          disabled={basisDisabled || !!item.optionsDisabled}
          hasImplicitPredecessor={hasImplicitPredecessor}
          index={index}
          item={item}
          meta={meta}
          onBasisChange={onBasisChange}
          onMetaChange={onMetaChange}
          patchStack={patchStack}
          predecessors={predecessors}
          previousBasisAvailable={previousBasisAvailable}
        />
      ) : null}
      {showRunOptions ? (
        <PatchRunOptions
          index={index}
          item={item}
          meta={meta}
          onMetaChange={onMetaChange}
          patchStack={patchStack}
          stripDisabled={stripDisabled}
        />
      ) : null}
      {staging ? (
        <StageStatus
          id={`rom-weaver-progress-patch-${index}`}
          label={stageStatusLabel(localizer.message("ui.patch.reading"), patchExtracting, localizer)}
          percent={percent}
        />
      ) : null}
    </span>
  );
};

const PatchCard = ({
  basisChoice,
  basisDisabled,
  weaveSessionMatches,
  canReorder,
  chainChip,
  expectedRomName,
  handleProps,
  hasEarlierPatch,
  hasImplicitPredecessor,
  index,
  orderIndex = index,
  isChainInput,
  isChainOutput,
  isDisabled,
  item,
  meta,
  onBasisChange,
  onMetaChange,
  onDraftValidityChange,
  onReorder,
  onTogglePatch,
  outputCheckHint,
  overrideAvailable,
  patchStack,
  predecessors,
  previousBasisAvailable,
  position,
  romActuals,
  rowProps,
  sharedRomChecks,
  stripDisabled,
  total,
  wrongRomAllowance,
  wrongRomRecovery,
}: PatchCardProps) => {
  // Pencil edit state: the name and description editors open/close together.
  const [metaEditing, setMetaEditing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const editing = metaEditing && !!onMetaChange;
  const status = resolvePatchCardStatus(item, isDisabled, wrongRomAllowance);
  const { needsAnotherRom, percent, staging, verdict } = status;
  const disabledClass = isDisabled ? "is-disabled" : undefined;
  const localizer = useUiLocalizer();
  const { detailedViewEnabled = false } = useRomWeaverSettings();
  const { sharedInputChecks, sharedInputLabel } = resolveSharedInput({
    item,
    localizer,
    meta,
    predecessors,
    sharedRomChecks,
  });
  const showExtractDrawer =
    detailedViewEnabled && !isDisabled && !isPatchMetaPending(status, meta, weaveSessionMatches);
  return (
    <FileCard
      {...rowProps}
      className={[rowProps.className, disabledClass].filter(Boolean).join(" ") || undefined}
      description={
        editing ? (
          <div className="patch-desc-line is-editing">
            <PatchMetaFields
              index={index}
              item={item}
              meta={meta}
              onMetaChange={onMetaChange}
              onSubmit={() => setMetaEditing(false)}
            />
          </div>
        ) : (
          renderPatchDescription(index, meta?.description)
        )
      }
      handle={
        <PatchDragHandle
          disabled={!canReorder}
          handleProps={handleProps}
          index={orderIndex}
          onReorder={onReorder}
          position={position}
          total={total}
        />
      }
      meta={
        <PatchCardControls
          basisChoice={basisChoice}
          basisDisabled={basisDisabled}
          hasEarlierPatch={hasEarlierPatch}
          hasImplicitPredecessor={hasImplicitPredecessor}
          index={index}
          inert={menuOpen}
          isDisabled={isDisabled}
          item={item}
          meta={meta}
          onBasisChange={onBasisChange}
          onMetaChange={onMetaChange}
          onTogglePatch={onTogglePatch}
          patchStack={patchStack}
          predecessors={predecessors}
          previousBasisAvailable={previousBasisAvailable}
          status={status}
          stripDisabled={stripDisabled}
        />
      }
      name={<ExtractName displayName={meta?.name} fileName={item.fileName} folderPath={patchFolderPath(item, meta)} />}
      menu={
        editing ? (
          <PatchMetaDoneButton index={index} onToggle={() => setMetaEditing(false)} />
        ) : (
          <PatchActionsMenu
            canMoveDown={canReorder && orderIndex < total - 1}
            canMoveUp={canReorder && orderIndex > 0}
            index={index}
            onEdit={onMetaChange ? () => setMetaEditing(true) : undefined}
            onMoveDown={() => onReorder(orderIndex, orderIndex + 1)}
            onMoveUp={() => onReorder(orderIndex, orderIndex - 1)}
            onOpenChange={setMenuOpen}
            onRemove={() => patchStack.removeItem(index)}
            onReplace={(file) => patchStack.replaceItem(index, file)}
            open={menuOpen}
          />
        )
      }
      patch
      stageBar={stageBarValue(staging, percent)}
      state={status.cardState}
      verifyBar={status.verifying}
    >
      <div className="patch-body">
        <div className="patch-body-inner">
          <PatchCardFault
            expectedRomName={expectedRomName}
            item={item}
            needsAnotherRom={needsAnotherRom}
            overrideAvailable={overrideAvailable}
            romActuals={romActuals}
            sharedRomChecks={sharedRomChecks}
            verdict={verdict}
            wrongRomAllowance={wrongRomAllowance}
            wrongRomRecovery={wrongRomRecovery}
          />
          {showExtractDrawer ? (
            <ExtractDrawer
              fileName={item.fileName}
              fileSize={item.fileSize}
              integrated
              parentCompressions={item.archivePathEntries}
              timing={TIMING_LABEL(item.decompressionTimeMs)}
              typeLabel={item.format?.toUpperCase()}
            />
          ) : null}
          {/* Reserve the Properties drawer through staging even before the parse
              lands - a patch still loading has no requirements yet, so it
              renders collapsed and empty (identical to a resolved no-checks
              patch). Mirrors the ROM card: keeping the drawer mounted holds the
              card's resolved height so the patch stack below doesn't jump when
              requirements arrive. */}
          {item.dcp ? null : (
            <PatchChecksDrawer
              basisChoice={basisChoice}
              chainChip={chainChip}
              disabled={isDisabled}
              index={index}
              integrated
              isChainInput={isChainInput}
              isChainOutput={isChainOutput}
              item={item}
              meta={meta}
              onMetaChange={onMetaChange}
              onDraftValidityChange={onDraftValidityChange}
              outputCheckHint={outputCheckHint}
              patchType={detailedViewEnabled ? undefined : item.format?.trim().toUpperCase() || undefined}
              patchStack={patchStack}
              romActuals={romActuals}
              sharedInputChecks={sharedInputChecks}
              sharedInputLabel={sharedInputLabel}
            />
          )}
        </div>
      </div>
    </FileCard>
  );
};

export { PatchCard };
