import { Plus, TriangleAlert } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import type { Localizer } from "../../presentation/localization/index.ts";
import type { ParsedWeaveChecks } from "../../types/weave.ts";
import {
  CHECK_FIELDS_PAIRED,
  CHECK_LABELS,
  type CheckAlgorithm,
  type CheckField,
  isValidCheckValue,
  normalizeCheckInput,
} from "./components/ds/check-fields.ts";
import { ChecksumList, ChecksumRow } from "./components/ds/checksum-list.tsx";
import { DrawerReadout } from "./components/ds/drawer.tsx";
import { DropdownSelect } from "./components/ds/dropdown-select.tsx";
import type { PatcherStackController } from "./patcher-form.ts";
import type { PatchStackItemState } from "./patcher-presentation.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import type { WeavePatchMeta } from "./use-weave-apply-session.ts";
import type { PatchInputBasis } from "./patch-input-basis.ts";
import {
  getPatchVerificationRows,
  PreflightSuccess,
  preflightBasisFor,
  getEmbeddedChecks,
  weaveCheckRows,
} from "./apply-patch-list-helpers.tsx";
import { checkInputBasisLabel, IdentifiedCheckTitle } from "./apply-patch-chain-labels.tsx";
import { type RomCheckActuals, matchInputCheck, checkErrorMessage } from "./apply-patch-input-checks.ts";
import { EditableCheckRow } from "./apply-patch-check-row.tsx";

type VerificationRows = readonly { label: string; value: string }[];

/** Short values on both sides (at most a CRC32 and a size) let the groups sit in columns. */
const fitsTwoColumns = (inputRows: VerificationRows, outputRows: VerificationRows) =>
  inputRows.length > 0 &&
  outputRows.length > 0 &&
  [...inputRows, ...outputRows].every((row) => String(row.value).length < 16);

const resolveDrawerVerdict = (item: PatchStackItemState, disabled: boolean | undefined, userMismatch: boolean) => ({
  bad: !disabled && (item.validationState === "invalid" || userMismatch),
  ok: !disabled && item.validationState === "valid" && !userMismatch,
});

const ChainChipReadout = ({ chip, index }: { chip: { text: string; warn?: boolean }; index: number }) => (
  <span id={`rom-weaver-patch-chain-chip-${index}`}>
    {chip.warn ? "⚠ " : ""}
    {chip.text}
  </span>
);

/** The drawer header's line: the chain verdict, or why nothing was compared. Only a passed dry
 * run explains a missing checksum, so a pending or failed check never claims one. */
const resolveHeaderNote = ({
  chainChip,
  index,
  item,
  localizer,
  ok,
}: {
  chainChip?: { text: string; warn?: boolean } | null;
  index: number;
  item: PatchStackItemState;
  localizer: Localizer;
  ok: boolean;
}) => {
  if (chainChip) return <ChainChipReadout chip={chainChip} index={index} />;
  if (!(ok && item.noChecksum && preflightBasisFor(item) === "applied")) return undefined;
  return <span id={`rom-weaver-patch-no-checksum-${index}`}>{localizer.message("ui.patch.noChecksum")}</span>;
};

/** The checks another card already declares for this patch's input state, as read-only evidence. */
const SharedInputChecks = ({
  checks,
  disabled,
  index,
  label,
}: {
  checks?: ParsedWeaveChecks;
  disabled?: boolean;
  index: number;
  label: string;
}) => {
  const localizer = useUiLocalizer();
  const rows = weaveCheckRows(checks);
  if (!rows.length) return null;
  return (
    <div className="ck-group" id={`rom-weaver-patch-shared-input-checks-${index}`}>
      <div className="ck-group-head">
        <span>{localizer.message("ui.patchChecks.sharedInput", { input: label })}</span>
      </div>
      <IdentifiedCheckTitle checks={checks} enabled={!disabled} />
      {rows.map((row) => (
        <ChecksumRow key={`shared:${row.label}:${row.value}`} label={row.label} value={row.value} />
      ))}
    </div>
  );
};

const PatchChecksDrawer = ({
  basisChoice,
  chainChip,
  disabled,
  index,
  integrated,
  isChainInput,
  isChainOutput,
  item,
  meta,
  onMetaChange,
  onDraftValidityChange,
  outputCheckHint,
  patchType,
  patchStack,
  romActuals,
  sharedInputChecks,
  sharedInputLabel,
}: {
  /** The selected or resolved state that the authored input checks describe. */
  basisChoice: PatchInputBasis;
  /** Plain-language chain verdict rendered in the drawer header readout. */
  chainChip?: { text: string; warn?: boolean } | null;
  /** The patch is toggled out of the run: verification state is not part of the
   * plan, so the header verdict/timing readouts stay off - the drawer remains
   * editable. */
  disabled?: boolean;
  index: number;
  /** Render as a flush section of the patch card (see Drawer). */
  integrated?: boolean;
  /** First/last enabled patch in the stack: user-entered input checks on the chain
   * input verify the ROM live (and gate the apply); output checks on the chain
   * output verify the run's result. Mid-chain checks are metadata only - they
   * describe intermediates that cannot be verified before applying. */
  isChainInput?: boolean;
  isChainOutput?: boolean;
  item: PatchStackItemState;
  meta?: WeavePatchMeta;
  onMetaChange?: (updates: Partial<WeavePatchMeta>) => void;
  onDraftValidityChange?: (error: string | null) => void;
  /** Chain-output card of a run with optional/skipped patches: remind that the
   * expected output only describes the full chain. */
  outputCheckHint?: boolean;
  patchType?: string;
  patchStack: PatcherStackController;
  /** The chain-input patch's target ROM computed checks - the actual values a
   * user-entered INPUT check is compared against for its per-row match mark. */
  romActuals?: RomCheckActuals;
  /** Checks declared by the predecessor for the same explicit input state. */
  sharedInputChecks?: ParsedWeaveChecks;
  sharedInputLabel?: string;
}) => {
  const setOption = patchStack.setPatchOption;
  const localizer = useUiLocalizer();
  const [invalidChecks, setInvalidChecks] = useState<Record<string, boolean>>({});
  // Fields opened via "Add check" that have no committed value yet.
  const [draftFields, setDraftFields] = useState<Record<string, boolean>>({});
  // Committed fields the user has opened or typed into: they stay editors when
  // the patch's embedded value arrives, but never take focus like an added field.
  const [editedFields, setEditedFields] = useState<Record<string, boolean>>({});
  const { inputRows, outputRows } = getPatchVerificationRows(item);
  const invalidChecksRef = useRef(invalidChecks);
  const validityCallbackRef = useRef(onDraftValidityChange);
  validityCallbackRef.current = onDraftValidityChange;
  useEffect(() => () => validityCallbackRef.current?.(null), []);
  const setInvalid = (fieldKey: string, invalid: boolean) => {
    if (invalidChecksRef.current[fieldKey] === invalid) return;
    const next = { ...invalidChecksRef.current, [fieldKey]: invalid };
    invalidChecksRef.current = next;
    setInvalidChecks(next);
    const invalidKey = Object.keys(next).find((key) => next[key]);
    onDraftValidityChange?.(invalidKey ? checkErrorMessage(invalidKey.split(":")[1] as CheckField, localizer) : null);
  };
  const validateDraft = (side: "input" | "output", field: CheckField, raw: string) => {
    const value = field === "bytes" ? raw.trim() : normalizeCheckInput(raw);
    const valid =
      field === "bytes" ? /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) : isValidCheckValue(field, value);
    setInvalid(`${side}:${field}`, !!value && !valid);
  };
  // A valid check on a chain endpoint feeds the run's validation option so the
  // ROM re-verifies immediately (card coloring) and the apply enforces it.
  const syncEndpointValidation = (side: "input" | "output", checksums: Record<string, string>) => {
    const preferred = checksums.sha1 || checksums.md5 || checksums.crc32 || "";
    if (side === "input" && isChainInput)
      void setOption?.(index, { revalidate: true, validateInputChecksum: preferred });
    if (side === "output" && isChainOutput)
      void setOption?.(index, { revalidate: true, validateOutputChecksum: preferred });
  };
  const commitCheck = (side: "input" | "output", algorithm: CheckAlgorithm, raw: string) => {
    const value = normalizeCheckInput(raw);
    const invalid = !!value && !isValidCheckValue(algorithm, value);
    setInvalid(`${side}:${algorithm}`, invalid);
    if (invalid) return;
    const field = side === "input" ? "inputChecks" : "outputChecks";
    const checksums = { ...meta?.[field]?.checksums };
    // A blur that did not change the value must not publish new metadata: the
    // fresh object would re-render the card and, with focus still moving, blur
    // again.
    if ((checksums[algorithm] || "") === value) return;
    if (value) checksums[algorithm] = value;
    else delete checksums[algorithm];
    onMetaChange?.({ [field]: { ...meta?.[field], checksums } });
    syncEndpointValidation(side, checksums);
  };
  // Bytes MUST remain exact in the exported metadata; malformed drafts block
  // readiness without replacing the previously committed size.
  const commitSize = (side: "input" | "output", raw: string) => {
    const value = raw.trim();
    const invalid = !!value && !(/^\d+$/.test(value) && Number.isSafeInteger(Number(value)));
    setInvalid(`${side}:bytes`, invalid);
    if (invalid) return;
    const field = side === "input" ? "inputChecks" : "outputChecks";
    const size = value ? Number(value) : undefined;
    if ((meta?.[field]?.size ?? undefined) === size) return;
    onMetaChange?.({ [field]: { ...meta?.[field], size } });
  };
  const markEdited = (key: string) =>
    setEditedFields((previous) => (previous[key] ? previous : { ...previous, [key]: true }));
  const removeCheck = (side: "input" | "output", field: CheckField) => {
    setDraftFields((previous) => ({ ...previous, [`${side}:${field}`]: false }));
    setEditedFields((previous) => ({ ...previous, [`${side}:${field}`]: false }));
    setInvalid(`${side}:${field}`, false);
    if (field === "bytes") {
      commitSize(side, "");
      return;
    }
    commitCheck(side, field, "");
  };
  const sides = (["input", "output"] as const).map((side) => {
    const builtInRows = side === "input" ? inputRows : outputRows;
    const embedded = getEmbeddedChecks(item, side);
    const metaField = side === "input" ? ("inputChecks" as const) : ("outputChecks" as const);
    const userSize = meta?.[metaField]?.size;
    const userChecks = meta?.[metaField]?.checksums || {};
    const userValue = (field: CheckField): string => {
      if (field === "bytes") return typeof userSize === "number" ? String(userSize) : "";
      return userChecks[field] || "";
    };
    const editableFields = CHECK_FIELDS_PAIRED.filter(
      (field) =>
        !!draftFields[`${side}:${field}`] ||
        !!editedFields[`${side}:${field}`] ||
        !!invalidChecks[`${side}:${field}`] ||
        (!embedded[field] && !!userValue(field)),
    );
    const addableFields = CHECK_FIELDS_PAIRED.filter((field) => !(embedded[field] || editableFields.includes(field)));
    // Only the chain-input side's checks describe the ROM we actually hold, so
    // only those can be matched against a real value; every other side stays
    // metadata-only (no mark).
    const markFor = (field: CheckField): "bad" | "ok" | undefined =>
      side === "input" && isChainInput && !invalidChecks[`${side}:${field}`]
        ? matchInputCheck(field, userValue(field), romActuals)
        : undefined;
    // A row kept open beside the patch's own check warns when the two disagree.
    const warningFor = (field: CheckField): string | undefined => {
      const value = userValue(field);
      return embedded[field] && value && embedded[field].toLowerCase() !== value.toLowerCase()
        ? localizer.message("ui.patch.differsFromPatch", { check: CHECK_LABELS[field] })
        : undefined;
    };
    return { addableFields, builtInRows, editableFields, markFor, metaField, side, userValue, warningFor };
  });
  const hasUserChecks = sides.some((entry) => entry.editableFields.length > 0);
  // A user-entered input check that disagrees with the real ROM fails the drawer
  // verdict even when the patch itself dry-applies (the ROM just isn't the one
  // the check describes).
  const userMismatch = sides.some((entry) => entry.editableFields.some((field) => entry.markFor(field) === "bad"));
  const verifying = !disabled && item.validationState === "verifying";
  const { bad, ok } = resolveDrawerVerdict(item, disabled, userMismatch);
  const hasBuiltIn = !!(inputRows.length || outputRows.length);
  const compact = !hasUserChecks && fitsTwoColumns(inputRows, outputRows);
  return (
    <ChecksumList
      action={ok ? <PreflightSuccess basis={preflightBasisFor(item)} /> : undefined}
      className="patch-checks"
      bodyClassName={compact ? "ckrows patch-check-columns" : "ckrows patch-checks-body"}
      defaultOpen={hasBuiltIn || hasUserChecks}
      integrated={integrated}
      label={localizer.message("ui.patch.checks")}
      match={bad ? { label: null, ok: false } : undefined}
      summary={patchType ? <DrawerReadout>{patchType}</DrawerReadout> : undefined}
      sublabel={disabled || verifying ? undefined : resolveHeaderNote({ chainChip, index, item, localizer, ok })}
      timing={
        disabled || !item.checksumTiming
          ? undefined
          : localizer.message("ui.apply.checksumTiming", { timing: item.checksumTiming })
      }
      verifying={verifying}
    >
      {sides.map(({ addableFields, builtInRows, editableFields, markFor, metaField, side, userValue, warningFor }) => {
        const inputHeading =
          side === "input"
            ? localizer.message("ui.patchChecks.input", {
                basis: checkInputBasisLabel(basisChoice, localizer, item.chainVerdict?.basis),
              })
            : undefined;
        const addControl =
          onMetaChange && addableFields.length ? (
            <label className="ck-add" htmlFor={`rom-weaver-patch-${side}-add-check-${index}`}>
              <Plus aria-hidden="true" />
              <span className="sr-only">
                {localizer.message("ui.patch.addCheck", {
                  side: localizer.message(side === "input" ? "ui.patch.input" : "ui.patch.output").toLowerCase(),
                })}
              </span>
              <DropdownSelect
                className="ck-add-select"
                id={`rom-weaver-patch-${side}-add-check-${index}`}
                onChange={(event) => {
                  const field = event.currentTarget.value as CheckField;
                  event.currentTarget.value = "";
                  if (field) setDraftFields((previous) => ({ ...previous, [`${side}:${field}`]: true }));
                }}
                value=""
              >
                <option disabled value="">
                  {localizer.message("ui.patch.addCheckLabel")}
                </option>
                {addableFields.map((field) => (
                  <option key={field} value={field}>
                    {CHECK_LABELS[field]}
                  </option>
                ))}
              </DropdownSelect>
            </label>
          ) : null;
        return (
          <Fragment key={side}>
            {side === "output" && builtInRows.length ? (
              <div className="ck-group">
                <div className="ck-group-head">
                  <span>{localizer.message("ui.patchChecks.embeddedOutput")}</span>
                </div>
                {builtInRows.map((row) => (
                  <ChecksumRow key={`${side}:embedded:${row.label}:${row.value}`} label={row.label} value={row.value} />
                ))}
              </div>
            ) : null}
            <div className="ck-group">
              <div className="ck-group-head">
                <span>{side === "output" ? localizer.message("ui.patchChecks.stackOutput") : inputHeading}</span>
                {addControl}
              </div>
              <IdentifiedCheckTitle checks={meta?.[metaField]} enabled={!disabled} />
              {side === "input"
                ? builtInRows.map((row) => (
                    <ChecksumRow key={`${side}:${row.label}:${row.value}`} label={row.label} value={row.value} />
                  ))
                : null}
              {editableFields.map((field) => (
                <EditableCheckRow
                  field={field}
                  focusOnMount={!!draftFields[`${side}:${field}`] && !userValue(field)}
                  id={`rom-weaver-patch-${side}-${field}-${index}`}
                  invalid={!!invalidChecks[`${side}:${field}`]}
                  key={`${side}:${field}:${item.key ?? index}:${userValue(field)}`}
                  mark={markFor(field)}
                  onDraftChange={(raw) => {
                    // Typing keeps the row an editor when its embedded value arrives mid-edit.
                    markEdited(`${side}:${field}`);
                    validateDraft(side, field, raw);
                  }}
                  onCommit={(raw) => {
                    // Clearing a committed check removes its row, as before it was edited.
                    if (!raw.trim()) setEditedFields((previous) => ({ ...previous, [`${side}:${field}`]: false }));
                    if (field === "bytes") commitSize(side, raw);
                    else commitCheck(side, field, raw);
                  }}
                  // So does opening it, even before the first keystroke.
                  onOpen={() => markEdited(`${side}:${field}`)}
                  onRemove={() => removeCheck(side, field)}
                  value={userValue(field)}
                  warning={warningFor(field)}
                />
              ))}
            </div>
          </Fragment>
        );
      })}
      {sharedInputLabel ? (
        <SharedInputChecks checks={sharedInputChecks} disabled={disabled} index={index} label={sharedInputLabel} />
      ) : null}
      {outputCheckHint ? (
        <p className="patch-off-note" id={`rom-weaver-patch-output-check-hint-${index}`}>
          <TriangleAlert aria-hidden="true" />
          <span>{localizer.message("ui.patch.outputCheckHint")}</span>
        </p>
      ) : null}
    </ChecksumList>
  );
};

export { PatchChecksDrawer };
