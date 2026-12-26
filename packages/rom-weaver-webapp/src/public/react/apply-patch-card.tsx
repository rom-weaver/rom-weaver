import { Tag, UserRound } from "lucide-react";
import { useState } from "react";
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

const PatchCard = ({
  basisChoice,
  basisDisabled,
  weaveSessionMatches,
  canReorder,
  chainChip,
  expectedRomName,
  handleProps,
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
}: {
  basisChoice: PatchInputBasis;
  basisDisabled?: boolean;
  /** A loaded weave's patch list matches this card list; metadata may still be landing. */
  weaveSessionMatches?: boolean;
  canReorder: boolean;
  /** Plain-language chain verdict for the Checks drawer header readout. */
  chainChip?: { text: string; warn?: boolean } | null;
  /** The loaded weave's name for the ROM this run needs. */
  expectedRomName?: string;
  handleProps: ReorderHandleProps;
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
  /** Set on every card, unlike the recovery. */
  wrongRomAllowance?: WrongRomAllowance;
}) => {
  // Pencil edit state: the name and description editors open/close together.
  const [metaEditing, setMetaEditing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const editing = metaEditing && !!onMetaChange;
  const description = meta?.description || "";
  // Keep the Extract and Checks drawers mounted to limit layout shifts.
  // The Reading status covers patch extraction and parsing; verification follows.
  const staging = !!item.progress;
  const stagingProps = staging ? toWorkflowFileProgressProps(item.progress) : null;
  const percent = stagePercent(stagingProps);
  // A patch pulled from a container archive extracts before it is parsed; the
  // runtime labels that stage "extracting …". (Patch rows have no validationPhase,
  // so the label is the available signal here - unlike ROM inputs.)
  const patchExtracting = /extract/i.test(String(stagingProps?.label ?? ""));
  const disabledClass = isDisabled ? "is-disabled" : undefined;
  const localizer = useUiLocalizer();
  const { detailedViewEnabled = false } = useRomWeaverSettings();
  const selectedInput = meta?.input;
  // Tracks belong to the original ROM, so a patch-output source has none to pick.
  const showTrack = !(staging || isDisabled || item.dcp || (selectedInput && "patch" in selectedInput));
  const sharedPredecessor =
    selectedInput && "patch" in selectedInput
      ? predecessors.find((predecessor) => predecessor.id === selectedInput.patch)
      : undefined;
  const usesRootRom = (!!selectedInput && "rom" in selectedInput) || item.chainVerdict?.matched.kind === "base";
  const sharedInputChecks = sharedPredecessor?.outputChecks || (usesRootRom ? sharedRomChecks : undefined);
  // A member lane names its track so the shared-check heading is unambiguous; the
  // whole-source lanes carry no member, so they read as the plain source name.
  const sharedInputLabel = sharedPredecessor
    ? sharedPredecessor.label + (selectedInput?.member ? ` / ${selectedInput.member}` : "")
    : usesRootRom
      ? localizer.message("ui.patchInputs.original") +
        (selectedInput && "rom" in selectedInput && selectedInput.member ? ` / ${selectedInput.member}` : "")
      : undefined;
  // A disabled patch is out of the run: its (stale) verification verdict
  // stays off the card; the Checks drawer stays editable (metadata only).
  const verdict = getPatchCardVerdict(item.validationState, isDisabled);
  const needsAnotherRom = verdict === "bad" && isWrongRomPatch(item);
  const cardState = needsAnotherRom && wrongRomAllowance ? "warn" : verdict;
  // Verification is the second phase: once the ROM is ready, the deferred dry-run runs while
  // the card already shows its full body (Extract + Checks). A top-edge bar carries
  // that async work - a later phase following the "Reading…" staging bar.
  const verifying = !(staging || isDisabled) && item.validationState === "verifying";
  return (
    <FileCard
      {...rowProps}
      className={[rowProps.className, disabledClass].filter(Boolean).join(" ") || undefined}
      description={
        editing && onMetaChange ? (
          <div className="patch-desc-line is-editing">
            <PatchMetaFields
              index={index}
              item={item}
              meta={meta}
              onMetaChange={onMetaChange}
              onSubmit={() => setMetaEditing(false)}
            />
          </div>
        ) : description ? (
          <p className="patch-desc" id={`rom-weaver-patch-card-description-${index}`}>
            {description}
          </p>
        ) : undefined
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
        <span className="patch-card-meta-controls" inert={menuOpen}>
          {onTogglePatch ? (
            <PatchEnableToggle disabled={isDisabled} fileName={item.fileName} onToggle={() => onTogglePatch(index)} />
          ) : null}
          {meta?.label ? <span className="meta-fmt mono">{meta.label}</span> : null}
          {/* Icon chips mark authored metadata such as a release tag or credit. */}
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
          {/* A DCP runs alone on the whole disc: the engine picks the data track, and it has no
              header, byte order, chain basis, or checks to choose. */}
          {staging || item.dcp ? null : (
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
          )}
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
          {staging || isDisabled || item.dcp ? null : (
            <PatchHeaderModeSelect index={index} item={item} patchStack={patchStack} stripDisabled={stripDisabled} />
          )}
          {staging || isDisabled || item.dcp ? null : (
            <PatchN64ByteOrderSelect index={index} item={item} patchStack={patchStack} />
          )}
          {staging ? (
            <StageStatus
              id={`rom-weaver-progress-patch-${index}`}
              label={stageStatusLabel(localizer.message("ui.patch.reading"), patchExtracting, localizer)}
              percent={percent}
            />
          ) : null}
        </span>
      }
      name={
        <ExtractName
          displayName={meta?.name}
          fileName={item.fileName}
          // The first archive-path entry is the source archive itself (shown
          // in the Files drawer / picker); the rest is the folder path
          // within it, surfaced inline on the name.
          // A custom display name replaces the whole title, folder prefix included.
          folderPath={
            meta?.name
              ? undefined
              : (item.archivePathEntries || [])
                  .slice(1)
                  .map((entry) => entry.fileName)
                  .filter(Boolean)
                  .join(" › ") || undefined
          }
        />
      }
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
      state={staging ? undefined : cardState}
      verifyBar={verifying}
    >
      <div className="patch-body">
        <div className="patch-body-inner">
          {needsAnotherRom ? (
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
          ) : verdict === "bad" ? (
            <PatchFaultWell
              dcp={item.dcp}
              errorCode={item.validationErrorCode}
              message={item.validationMessage}
              overrideAvailable={overrideAvailable}
              unreadable={item.validationUnreadable}
            />
          ) : null}
          {!detailedViewEnabled ||
          isDisabled ||
          (staging && !patchExtracting && !meta) ||
          (weaveSessionMatches && !meta) ? null : (
            <ExtractDrawer
              fileName={item.fileName}
              fileSize={item.fileSize}
              integrated
              parentCompressions={item.archivePathEntries}
              timing={TIMING_LABEL(item.decompressionTimeMs)}
              typeLabel={item.format?.toUpperCase()}
            />
          )}
          {/* Reserve the Checks drawer through staging even before the parse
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
