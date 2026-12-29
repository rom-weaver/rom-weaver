import type { Localizer } from "../../presentation/localization/index.ts";
import type { ParsedWeaveChecks } from "../../types/weave.ts";
import { useExpectedRomIdentification } from "./use-expected-rom-identification.ts";
import type { PatchStackItemState } from "./patcher-presentation.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import type { PatchInputBasis } from "./patch-input-basis.ts";
import { isPatchFileChecksumFailure } from "./patch-validation-failure.ts";

type ChainChip = { text: string; warn?: boolean } | null;

/** The chip when no neighbouring patch explains the input: what the check against `input` says. */
const inputStateChip = (
  validationState: PatchStackItemState["validationState"],
  input: string,
  localizer: Localizer,
): ChainChip => {
  if (validationState === "deferred") {
    return { text: localizer.message("ui.patchChecks.deferred", { input }) };
  }
  if (validationState === "valid") {
    return null;
  }
  if (validationState === "invalid") {
    return { text: localizer.message("ui.patchChecks.failed", { input }), warn: true };
  }
  return { text: localizer.message("ui.patchChecks.unknown") };
};

/** The chip for an input that matched a known state. Only a deferred check still needs one. */
const matchedStateChip = (
  validationState: PatchStackItemState["validationState"],
  input: string,
  localizer: Localizer,
): ChainChip =>
  validationState === "deferred" ? { text: localizer.message("ui.patchChecks.deferred", { input }) } : null;

/** The chain chip: one plain-language line for what this patch's input was matched against.
 * Positions in the verdict are 0-based ENABLED-chain positions; `enabledIndexes` maps them to
 * the list numbering the drag handles use. A passed check has no chip: the drawer's check mark
 * already says it. */
export const chainChipText = (
  item: PatchStackItemState,
  hasImplicitPredecessor: boolean,
  enabledIndexes: readonly number[],
  localizer: Localizer,
  patchLabels: readonly string[],
): ChainChip => {
  const verdict = item.chainVerdict;
  if (item.validationState === "invalid" && isPatchFileChecksumFailure(item.validationErrorCode)) {
    return { text: localizer.message("ui.patchChecks.corrupt"), warn: true };
  }
  // The patch itself is unreadable, so no ROM was checked and the chip must not blame the ROM.
  if (item.validationUnreadable) return { text: localizer.message("ui.patchChecks.unreadable"), warn: true };
  const targetLabel = item.targetOptions?.find((option) => option.value === item.targetValue)?.label;
  const checkedTarget =
    targetLabel ||
    localizer.message(hasImplicitPredecessor ? "ui.patchChecks.precedingPatchOutput" : "ui.patchInputs.original");
  if (!verdict) return inputStateChip(item.validationState, checkedTarget, localizer);
  const displayNumber = (enabledPosition: number) => (enabledIndexes[enabledPosition] ?? enabledPosition) + 1;
  const displayPatch = (enabledPosition: number) => {
    const index = enabledIndexes[enabledPosition] ?? enabledPosition;
    return patchLabels[index] || localizer.message("ui.patchChecks.patchNumber", { n: displayNumber(enabledPosition) });
  };
  if (item.validationState === "invalid" && verdict.matched.kind === "none" && verdict.basisSource !== "default") {
    return { text: localizer.message("ui.chain.differentRom"), warn: true };
  }
  if (verdict.expectedPredecessor !== undefined) {
    return {
      text: localizer.message("ui.patchChecks.expects", { patch: displayPatch(verdict.expectedPredecessor) }),
      warn: true,
    };
  }
  if (item.validationState === "invalid") {
    return { text: localizer.message("ui.patchChecks.failed", { input: checkedTarget }), warn: true };
  }
  if (verdict.matched.kind === "patch_output") {
    return matchedStateChip(item.validationState, displayPatch(verdict.matched.index), localizer);
  }
  if (verdict.matched.kind === "base") return matchedStateChip(item.validationState, checkedTarget, localizer);
  return inputStateChip(item.validationState, checkedTarget, localizer);
};

export const resolvedBasisLabel = (
  basis: PatchInputBasis,
  localizer: Localizer,
  verdictBasis?: "base" | "previous",
): string => {
  if (basis === "auto") {
    if (verdictBasis === "base") return localizer.message("ui.basis.autoBase");
    if (verdictBasis === "previous") return localizer.message("ui.basis.autoPrevious");
    return localizer.message("ui.patchInputs.auto");
  }
  return basis === "base" ? localizer.message("ui.patchInputs.original") : localizer.message("ui.patchInputs.previous");
};

export const checkInputBasisLabel = (
  basis: PatchInputBasis,
  localizer: Localizer,
  verdictBasis?: "base" | "previous",
): string => {
  if (basis === "auto") {
    if (verdictBasis === "base") return localizer.message("ui.patchChecks.autoBase");
    if (verdictBasis === "previous") return localizer.message("ui.patchChecks.autoPrevious");
    return localizer.message("ui.patchChecks.automatic");
  }
  return basis === "base" ? localizer.message("ui.patchInputs.original") : localizer.message("ui.patchInputs.previous");
};
/**
 * The database title behind a declared check state, so a drawer group names the
 * ROM its checksums describe. A per-track check matches a multi-track record
 * only partially, and the title is still the right one, so any `matched`
 * resolution is shown.
 */
export const IdentifiedCheckTitle = ({ checks, enabled }: { checks?: ParsedWeaveChecks; enabled: boolean }) => {
  const localizer = useUiLocalizer();
  const hasChecksums = !!Object.keys(checks?.checksums || {}).length;
  const identification = useExpectedRomIdentification(hasChecksums ? checks : undefined, enabled && hasChecksums);
  const match = identification?.status === "matched" ? identification.matches[0] : undefined;
  if (!match) return null;
  // Redump-style names already carry the region as its own word or bracketed
  // tag, so it is only appended when the name has no such word.
  const region = match.region?.trim();
  const carriesRegion =
    !!region &&
    new RegExp(`(^|[\\s(,])${region.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[\\s),])`, "i").test(match.name);
  const title = region && !carriesRegion ? `${match.name} (${region})` : match.name;
  return (
    <span className="ck-group-title">
      {localizer.message("ui.patchChecks.identified", { platform: match.platform, title })}
    </span>
  );
};
