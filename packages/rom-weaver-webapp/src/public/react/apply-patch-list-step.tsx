import { Pencil, TriangleAlert } from "lucide-react";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import type { ParsedWeaveChecks } from "../../types/weave.ts";
import { DropdownSelect } from "./components/ds/dropdown-select.tsx";
import { InfoPopover, StepSection } from "./components/ds/layout.tsx";
import { reorder, useListReorder } from "./components/ds/use-list-reorder.ts";
import type { PatcherStackController } from "./patcher-form.ts";
import type { PatchStackItemState } from "./patcher-presentation.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import type { WeavePatchMeta } from "./use-weave-apply-session.ts";
import type { PatchInputBasis } from "./patch-input-basis.ts";
import type { CheatStackRenderState } from "./components/cheat-database-section.tsx";
import { chainChipText } from "./apply-patch-chain-labels.tsx";
import type { RomCheckActuals } from "./apply-patch-input-checks.ts";
import { findWrongRomPatchIndex, type WrongRomAllowance, type WrongRomRecovery } from "./apply-wrong-rom.ts";
import { PatchCard } from "./apply-patch-card.tsx";
import { EditableCheckRow } from "./apply-patch-check-row.tsx";

type MixedEntry = { kind: "patch"; index: number } | { kind: "cheat"; id: string };
type CheatOrder = Parameters<CheatStackRenderState["onOrderChange"]>[0];

const getCheatOrder = (entries: MixedEntry[], disabledFlags?: readonly boolean[]): CheatOrder => {
  let position = 0;
  let weavePosition = 0;
  const order: CheatOrder = [];
  for (const entry of entries) {
    if (entry.kind === "patch") {
      weavePosition += 1;
      if (!disabledFlags?.[entry.index]) position += 1;
    } else {
      order.push({ id: entry.id, position, weavePosition });
    }
  }
  return order;
};

type CheatPosition = { id: string; position: number };

/** Places each cheat card before the patch it was dragged to. An unplaced one follows the patches. */
const mixListEntries = (
  cheatIds: readonly string[],
  cheatOrder: readonly CheatPosition[],
  patchCount: number,
): MixedEntry[] => {
  const currentCheatIds = new Set(cheatIds);
  const orderedCheatIds = [
    ...cheatOrder.filter(({ id }) => currentCheatIds.has(id)).map(({ id }) => id),
    ...cheatIds.filter((id) => !cheatOrder.some((entry) => entry.id === id)),
  ];
  const cheatPositions = new Map(cheatOrder.map(({ id, position }) => [id, Math.min(position, patchCount)]));
  const mixedEntries: MixedEntry[] = [];
  for (let position = 0; position <= patchCount; position += 1) {
    for (const id of orderedCheatIds) {
      if ((cheatPositions.get(id) ?? patchCount) === position) mixedEntries.push({ kind: "cheat", id });
    }
    if (position < patchCount) mixedEntries.push({ kind: "patch", index: position });
  }
  return mixedEntries;
};

/** Where the empty patch prompt goes: under the cheat picker when the page leads with cheats. */
const placeEmptyPrompt = (prompt: ReactNode, cheatsLead: boolean) =>
  cheatsLead ? { above: null, below: prompt } : { above: prompt, below: null };

/** The first patch in the chain has no previous output, so its "previous" is the ROM. */
const resolveBasisChoice = (basis: PatchInputBasis, isChainInput: boolean): PatchInputBasis =>
  isChainInput && basis === "previous" ? "base" : basis;

const describePredecessors = (
  predecessors: readonly PatchStackItemState[],
  weaveMeta: readonly (WeavePatchMeta | undefined)[] | undefined,
) =>
  predecessors.map((predecessor, predecessorIndex) => {
    const predecessorMeta = weaveMeta?.[predecessorIndex];
    return {
      id: predecessorMeta?.id,
      label: predecessorMeta?.name || predecessor.fileName || `Patch ${predecessorIndex + 1}`,
      outputChecks: predecessorMeta?.outputChecks,
    };
  });

const PatchCountMeta = ({
  disabledCount,
  enabledBytes,
  enabledCount,
}: {
  disabledCount: number;
  enabledBytes: number;
  enabledCount: number;
}) => {
  const localizer = useUiLocalizer();
  return (
    <>
      <span className="rb mono">{localizer.messageCount("ui.patch.fileCount", enabledCount)}</span>
      {disabledCount ? (
        <span className="rb mono muted">{localizer.messageCount("ui.patch.disabledCount", disabledCount)}</span>
      ) : null}
      {enabledBytes ? <span className="rb mono">{formatByteSize(enabledBytes)}</span> : null}
    </>
  );
};

/**
 * One list-level order warning, for the first enabled patch whose input matches a patch it does not
 * follow. Fixing one link re-plans the chain, and any remaining break shows next.
 */
const PatchOrderNote = ({
  disabledFlags,
  enabledIndexes,
  patches,
  patchStack,
}: {
  disabledFlags?: readonly boolean[];
  enabledIndexes: readonly number[];
  patches: readonly PatchStackItemState[];
  patchStack: PatcherStackController;
}) => {
  const localizer = useUiLocalizer();
  const outOfOrder = patches.findIndex(
    (item, index) => !disabledFlags?.[index] && item.chainVerdict?.expectedPredecessor !== undefined,
  );
  if (outOfOrder < 0) return null;
  const predecessorPosition = patches[outOfOrder]?.chainVerdict?.expectedPredecessor ?? -1;
  const predecessorIndex = enabledIndexes[predecessorPosition] ?? -1;
  if (predecessorIndex < 0) return null;
  const patchName = patches[outOfOrder]?.fileName || `patch ${outOfOrder + 1}`;
  const predecessorName = patches[predecessorIndex]?.fileName || `patch ${predecessorIndex + 1}`;
  const destination = outOfOrder < predecessorIndex ? predecessorIndex : predecessorIndex + 1;
  return (
    <p aria-live="polite" className="patch-off-note" id="rom-weaver-patch-order-note">
      <TriangleAlert aria-hidden="true" />
      <span>
        {localizer.message("ui.chain.orderNote", { patch: patchName, predecessor: predecessorName })}{" "}
        <button
          className="btn ghost slim"
          id="rom-weaver-button-fix-patch-order"
          onClick={() => patchStack.reorder(outOfOrder, destination)}
          type="button"
        >
          {localizer.message("ui.chain.fixOrder")}
        </button>
      </span>
    </p>
  );
};

const commonPatchMetaValue = (
  weaveMeta: readonly (WeavePatchMeta | undefined)[],
  field: "author" | "version",
): string | undefined => {
  const values = weaveMeta.map((meta) => meta?.[field] || "");
  return values.every((value) => value === values[0]) ? values[0] : undefined;
};

const SharedPatchMetaEditor = ({
  weaveMeta,
  onCancel,
  onApply,
}: {
  weaveMeta: readonly (WeavePatchMeta | undefined)[];
  onCancel: () => void;
  onApply: (updates: Partial<WeavePatchMeta>, enabled?: boolean) => void;
}) => {
  const [author, setAuthor] = useState(commonPatchMetaValue(weaveMeta, "author") || "");
  const [authorChanged, setAuthorChanged] = useState(false);
  const [enabled, setEnabled] = useState<"all" | "none" | "unchanged">("unchanged");
  const [version, setVersion] = useState(commonPatchMetaValue(weaveMeta, "version") || "");
  const [versionChanged, setVersionChanged] = useState(false);
  const versionInputRef = useRef<HTMLInputElement>(null);
  const localizer = useUiLocalizer();

  useEffect(() => versionInputRef.current?.focus(), []);

  const apply = () => {
    const updates: Partial<WeavePatchMeta> = {};
    if (authorChanged) updates.author = author.trim() || undefined;
    if (versionChanged) updates.version = version.trim() || undefined;
    onApply(updates, enabled === "unchanged" ? undefined : enabled === "all");
  };

  return (
    <form
      aria-labelledby="rom-weaver-bulk-patch-meta-title"
      className="patch-shared-meta-editor"
      id="rom-weaver-bulk-patch-meta"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        onCancel();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        apply();
      }}
    >
      <div className="patch-shared-meta-heading" id="rom-weaver-bulk-patch-meta-title">
        <strong>{localizer.message("ui.patch.bulkEdit")}</strong>
        <span>{localizer.message("ui.patch.bulkEditHelp")}</span>
      </div>
      <div className="patch-shared-meta-field">
        <label htmlFor="rom-weaver-shared-patch-version">{localizer.message("ui.patch.version")}</label>
        <input
          className="input popt-input"
          id="rom-weaver-shared-patch-version"
          onChange={(event) => {
            setVersion(event.currentTarget.value);
            setVersionChanged(true);
          }}
          placeholder={localizer.message(
            commonPatchMetaValue(weaveMeta, "version") === undefined ? "ui.patch.multipleValues" : "ui.patch.version",
          )}
          ref={versionInputRef}
          type="text"
          value={version}
        />
      </div>
      <div className="patch-shared-meta-field">
        <label htmlFor="rom-weaver-shared-patch-author">{localizer.message("ui.patch.author")}</label>
        <input
          className="input popt-input"
          id="rom-weaver-shared-patch-author"
          onChange={(event) => {
            setAuthor(event.currentTarget.value);
            setAuthorChanged(true);
          }}
          placeholder={localizer.message(
            commonPatchMetaValue(weaveMeta, "author") === undefined ? "ui.patch.multipleValues" : "ui.patch.author",
          )}
          type="text"
          value={author}
        />
      </div>
      <div className="patch-shared-meta-field">
        <label htmlFor="rom-weaver-shared-patch-enablement">{localizer.message("ui.patch.bulkSelection")}</label>
        <DropdownSelect
          className="input popt-input"
          id="rom-weaver-shared-patch-enablement"
          onChange={(event) => setEnabled(event.currentTarget.value as typeof enabled)}
          value={enabled}
        >
          <option value="unchanged">{localizer.message("ui.patch.bulkSelectionUnchanged")}</option>
          <option value="all">{localizer.message("ui.patch.bulkSelectionAll")}</option>
          <option value="none">{localizer.message("ui.patch.bulkSelectionOptional")}</option>
        </DropdownSelect>
      </div>
      <div className="patch-shared-meta-actions">
        <button className="btn ghost" onClick={onCancel} type="button">
          {localizer.message("ui.common.cancel")}
        </button>
        <button className="btn primary" type="submit">
          {localizer.message("ui.patch.applyToAll")}
        </button>
      </div>
    </form>
  );
};

const ApplyPatchListStep = ({
  title,
  headerExtra,
  weaveOutputCheckHint,
  weaveSessionMatches,
  disabledFlags,
  emptyState,
  expectedRomName,
  fault,
  weaveMeta,
  onWeaveMetaChange,
  onDraftValidityChange,
  onWeaveMetaBulkChange,
  onTogglePatch,
  notice,
  overrideAvailable,
  patches,
  patchKeys,
  patchStack,
  patchInputBasis = "auto",
  patchInputBasisDisabled = false,
  onPatchInputBasisChange,
  romActualsById,
  sharedRomChecks,
  stripDisabled,
  cheats,
  cheatsLead = false,
  woven,
  wrongRomAllowance,
  wrongRomRecovery,
}: {
  title?: ReactNode;
  headerExtra?: ReactNode;
  /** The run has optional/skipped patches: hint on the chain-output card that its
   * expected output only describes the full chain. */
  weaveOutputCheckHint?: boolean;
  /** A loaded weave's delivered patch names match the current patch list. */
  weaveSessionMatches?: boolean;
  disabledFlags?: readonly boolean[];
  /** Fixture shown when no patches are present. */
  emptyState?: ReactNode;
  /** The loaded weave's name for the ROM this run needs. */
  expectedRomName?: string;
  fault?: boolean;
  /** Per-index editable weave metadata. */
  weaveMeta?: readonly (WeavePatchMeta | undefined)[];
  onWeaveMetaChange?: (index: number, updates: Partial<WeavePatchMeta>) => void;
  onDraftValidityChange?: (index: number, error: string | null) => void;
  onWeaveMetaBulkChange?: (updates: Partial<WeavePatchMeta>) => void;
  onTogglePatch?: (index: number) => void;
  notice?: ReactNode;
  /** The step 4 "Apply anyway…" override toggle is on offer - fault hints name it. */
  overrideAvailable?: boolean;
  /** ROM id → its computed checks, for verifying user-entered input checks against
   * the real ROM (the chain-input patch's target). */
  romActualsById?: ReadonlyMap<string, RomCheckActuals>;
  /** Checks declared for the single selected ROM, repeated as card evidence. */
  sharedRomChecks?: ParsedWeaveChecks;
  patches: PatchStackItemState[];
  patchKeys?: readonly string[];
  patchStack: PatcherStackController;
  patchInputBasis?: PatchInputBasis;
  patchInputBasisDisabled?: boolean;
  onPatchInputBasisChange?: (index: number, basis: PatchInputBasis) => void;
  /** The cheat stack has a card switched On, so stripping is not on offer. */
  stripDisabled?: boolean;
  cheats?: CheatStackRenderState;
  /** The page is about cheats: the cheat picker goes above the empty patch prompt. */
  cheatsLead?: boolean;
  woven?: boolean;
  wrongRomAllowance?: WrongRomAllowance;
  /** The way on from a wrong ROM, shown on the first card that needs another one. */
  wrongRomRecovery?: WrongRomRecovery;
}) => {
  const [bulkEditing, setBulkEditing] = useState(false);
  const [cheatOrder, setCheatOrder] = useState<CheatPosition[]>([]);
  const bulkEditButtonRef = useRef<HTMLButtonElement>(null);
  const closeBulkEditor = () => {
    setBulkEditing(false);
    queueMicrotask(() => bulkEditButtonRef.current?.focus());
  };
  const total = patches.length;
  const cheatCards = cheats?.cards || [];
  const mixedEntries = mixListEntries(
    cheatCards.map(({ record }) => record.id),
    cheatOrder,
    total,
  );
  const visibleEntries = mixedEntries;
  const canReorder = visibleEntries.length > 1 && patches.every((item) => item.progress || item.canRemove);
  const publishCheatOrder = (entries: MixedEntry[]) => {
    cheats?.onOrderChange(getCheatOrder(entries, disabledFlags));
  };
  const reorderMixed = (from: number, to: number) => {
    const next = reorder(visibleEntries, from, to);
    const moved = visibleEntries[from];
    if (!moved) return;
    if (cheats) {
      let patchPosition = 0;
      const nextOrder: CheatPosition[] = [];
      for (const entry of next) {
        if (entry.kind === "patch") patchPosition += 1;
        else nextOrder.push({ id: entry.id, position: patchPosition });
      }
      setCheatOrder(nextOrder);
      publishCheatOrder(next);
    }
    if (moved.kind === "patch") {
      const nextIndex = next
        .filter((entry) => entry.kind === "patch")
        .findIndex((entry) => entry.index === moved.index);
      if (nextIndex !== moved.index) patchStack.reorder(moved.index, nextIndex);
    }
  };
  const reorderList = useListReorder({ count: visibleEntries.length, disabled: !canReorder, onReorder: reorderMixed });
  const cheatOrderCallbackRef = useRef(cheats?.onOrderChange);
  cheatOrderCallbackRef.current = cheats?.onOrderChange;
  const cheatOrderKey = JSON.stringify({
    hasCheats: !!cheats,
    entries: mixedEntries,
    disabledFlags,
    patchKeys,
  });
  useEffect(() => {
    const snapshot = JSON.parse(cheatOrderKey) as {
      hasCheats: boolean;
      entries: MixedEntry[];
      disabledFlags?: readonly boolean[];
    };
    if (!snapshot.hasCheats) return;
    cheatOrderCallbackRef.current?.(getCheatOrder(snapshot.entries, snapshot.disabledFlags));
  }, [cheatOrderKey]);
  const emptyPrompt = placeEmptyPrompt(total === 0 ? emptyState : null, cheatsLead);
  const disabledCount = (disabledFlags || []).filter(Boolean).length;
  const enabledBytes = patches.reduce(
    (sum, item, index) => (disabledFlags?.[index] ? sum : sum + (item.fileSize || 0)),
    0,
  );
  const enabledCount = total - disabledCount;
  // Chain endpoints among the ENABLED patches: the first one's input checks
  // describe the base ROM, the last one's output checks describe the run's
  // final result - the only two states verifiable without applying.
  const enabledIndexes = patches
    .map((_, patchIndex) => patchIndex)
    .filter((patchIndex) => !disabledFlags?.[patchIndex]);
  const chainInputIndex = enabledIndexes[0] ?? -1;
  const chainOutputIndex = enabledIndexes.at(-1) ?? -1;
  const wrongRomIndex = findWrongRomPatchIndex(patches, disabledFlags);
  // An earlier enabled patch on the same target lane feeds this patch implicitly.
  const implicitPredecessors = patches.map(
    (item, index) =>
      !!item.targetValue &&
      enabledIndexes.some(
        (predecessorIndex) => predecessorIndex < index && patches[predecessorIndex]?.targetValue === item.targetValue,
      ),
  );
  const localizer = useUiLocalizer();
  const renderCheatEntry = (id: string, orderIndex: number) => {
    const cheat = cheatCards.find(({ record }) => record.id === id);
    return cheat ? (
      <Fragment key={`cheat:${id}`}>
        {cheats?.renderCard(
          cheat,
          reorderList.displayIndex(orderIndex) + 1,
          canReorder,
          reorderList.handleProps(orderIndex),
          reorderList.rowProps(orderIndex),
        )}
      </Fragment>
    ) : null;
  };
  return (
    <StepSection
      fault={fault}
      id="rom-weaver-row-patch-stack"
      info={
        <InfoPopover title={localizer.message("ui.patch.supportedTypes")}>
          <strong>{localizer.message("ui.patch.supportedTypes")}</strong>
          <ul className="info-list">
            <li>{localizer.message("ui.patch.supportedTypesList")}</li>
            <li>{localizer.message("ui.patch.ninjaUnsupported")}</li>
            <li>{localizer.message("ui.patch.pdsUnsupported")}</li>
            <li>{localizer.message("ui.patch.archiveSupport")}</li>
          </ul>
        </InfoPopover>
      }
      headerExtra={
        <>
          {headerExtra}
          {total > 1 && onWeaveMetaBulkChange ? (
            <button
              aria-controls="rom-weaver-bulk-patch-meta"
              aria-expanded={bulkEditing}
              className="patch-bulk-edit-button"
              onClick={() => setBulkEditing((editing) => !editing)}
              ref={bulkEditButtonRef}
              type="button"
            >
              <Pencil aria-hidden="true" />
              {localizer.message("ui.patch.bulkEdit")}
            </button>
          ) : undefined}
        </>
      }
      meta={
        total > 0 ? (
          <PatchCountMeta disabledCount={disabledCount} enabledBytes={enabledBytes} enabledCount={enabledCount} />
        ) : undefined
      }
      num="3"
      title={title ?? localizer.message(cheats ? "ui.step.patchesCheats" : "ui.step.patches")}
      woven={woven}
    >
      {bulkEditing && onWeaveMetaBulkChange ? (
        <SharedPatchMetaEditor
          key="bulk-patch-meta-editor"
          weaveMeta={weaveMeta || patches.map(() => undefined)}
          onApply={(updates, enabled) => {
            onWeaveMetaBulkChange(updates);
            if (enabled !== undefined && onTogglePatch) {
              disabledFlags?.forEach((disabled, index) => {
                if (disabled === enabled) onTogglePatch(index);
              });
            }
            closeBulkEditor();
          }}
          onCancel={closeBulkEditor}
        />
      ) : null}
      {emptyPrompt.above}
      <div
        className="cards patch-cards workflow-file-list"
        id="rom-weaver-list-patch-stack"
        ref={reorderList.containerRef}
      >
        {visibleEntries.map((entry, orderIndex) => {
          if (entry.kind === "cheat") return renderCheatEntry(entry.id, orderIndex);
          const index = entry.index;
          const item = patches[index];
          if (!item) return null;
          const meta = weaveMeta?.[index];
          const hasImplicitPredecessor = implicitPredecessors[index] ?? false;
          return (
            <PatchCard
              basisChoice={resolveBasisChoice(meta?.basis || patchInputBasis, index === chainInputIndex)}
              basisDisabled={patchInputBasisDisabled}
              weaveSessionMatches={weaveSessionMatches}
              canReorder={canReorder}
              chainChip={chainChipText(
                item,
                hasImplicitPredecessor,
                enabledIndexes,
                localizer,
                patches.map((patch, patchIndex) => weaveMeta?.[patchIndex]?.name || patch.fileName),
              )}
              expectedRomName={expectedRomName}
              handleProps={reorderList.handleProps(orderIndex)}
              hasEarlierPatch={enabledIndexes.some((enabledIndex) => enabledIndex < index)}
              hasImplicitPredecessor={hasImplicitPredecessor}
              index={index}
              orderIndex={orderIndex}
              isChainInput={index === chainInputIndex}
              isChainOutput={index === chainOutputIndex}
              isDisabled={!!disabledFlags?.[index]}
              item={item}
              key={item.key ?? `${index}:${item.fileName}`}
              meta={meta}
              onBasisChange={(basis) => onPatchInputBasisChange?.(index, basis)}
              onDraftValidityChange={(error) => onDraftValidityChange?.(index, error)}
              onMetaChange={onWeaveMetaChange ? (updates) => onWeaveMetaChange(index, updates) : undefined}
              onReorder={reorderMixed}
              onTogglePatch={onTogglePatch}
              outputCheckHint={!!weaveOutputCheckHint && index === chainOutputIndex}
              overrideAvailable={overrideAvailable}
              patchStack={patchStack}
              predecessors={describePredecessors(patches.slice(0, index), weaveMeta)}
              previousBasisAvailable={index !== chainInputIndex}
              position={reorderList.displayIndex(orderIndex) + 1}
              romActuals={item.targetValue ? romActualsById?.get(item.targetValue) : undefined}
              rowProps={reorderList.rowProps(orderIndex)}
              sharedRomChecks={sharedRomChecks}
              stripDisabled={stripDisabled}
              total={visibleEntries.length}
              wrongRomAllowance={wrongRomAllowance}
              wrongRomRecovery={index === wrongRomIndex ? wrongRomRecovery : undefined}
            />
          );
        })}
      </div>
      {cheats?.controls}
      {emptyPrompt.below}
      {canReorder ? (
        <PatchOrderNote
          disabledFlags={disabledFlags}
          enabledIndexes={enabledIndexes}
          patches={patches}
          patchStack={patchStack}
        />
      ) : null}
      {notice}
    </StepSection>
  );
};

export { ApplyPatchListStep, EditableCheckRow };
