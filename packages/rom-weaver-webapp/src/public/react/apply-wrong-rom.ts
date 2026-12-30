import { formatIdentifyTitle } from "../../presentation/identify-title.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import type { ParsedWeaveChecks } from "../../types/weave.ts";
import type { RomCheckActuals } from "./apply-patch-input-checks.ts";
import { parsePatchInputExpectation } from "./apply-rom-expectations.ts";
import { isPatchFileChecksumFailure } from "./patch-validation-failure.ts";
import type { PatchStackItemState } from "./patcher-presentation.ts";
import type { RomInputRowState } from "./patcher-ui-state.ts";
import type { RomWeaverEngineErrorCode } from "../../workers/rom-weaver/runner-errors.ts";

const PATCH_CHECKSUM_MISMATCH: RomWeaverEngineErrorCode = "patch.checksum_mismatch";

/** Drives the wrong-ROM recovery on the patch card that hosts it. */
export type WrongRomRecovery = {
  /** The person chose to run the patches without the ROM check. */
  accepted: boolean;
  /** The check can be skipped at all: strict validation is on. */
  available: boolean;
  disabled: boolean;
  /** A damaged patch is in the same run, and skipping the check uses it as is. */
  includesDamagedPatch: boolean;
  /** The run in progress, or the output it left, skipped the check. */
  usedInLastRun: boolean;
  onAcceptedChange: (accepted: boolean) => void;
  /** Turns the ROM check off in the saved settings. Left out when the host cannot save settings. */
  onAlwaysPatchAnyway?: () => void;
  onChooseRom: () => void;
};

/** What lets patches run despite a ROM mismatch. A choice also covers the output of its run. */
export type WrongRomAllowance = "choice" | "setting";

export const getWrongRomAllowance = (recovery: WrongRomRecovery): WrongRomAllowance | undefined => {
  if (!recovery.available) return "setting";
  return recovery.accepted || recovery.usedInLastRun ? "choice" : undefined;
};

const isDamagedPatch = (item: PatchStackItemState): boolean =>
  item.validationState === "invalid" && isPatchFileChecksumFailure(item.validationErrorCode);

/**
 * The failed verdict is about the base ROM, so another ROM is the fix.
 * Some failures keep their own guidance: a damaged or unreadable patch,
 * a Dreamcast (DCP) patch fault, and a patch that reads another patch's output.
 */
export const isWrongRomPatch = (item: PatchStackItemState): boolean => {
  if (item.validationState !== "invalid" || item.dcp || item.validationUnreadable || isDamagedPatch(item)) return false;
  const verdict = item.chainVerdict;
  if (verdict && (verdict.basis === "previous" || verdict.expectedPredecessor !== undefined)) return false;
  if (verdict && verdict.matched.kind === "none" && verdict.basisSource !== "default") return true;
  return item.sourceChecksumState === "invalid" || item.validationErrorCode === PATCH_CHECKSUM_MISMATCH;
};

/**
 * Which card offers the recovery. One bench has one ROM check to skip, so only the first card that
 * needs another ROM carries the buttons. -1 when no card does.
 */
export const findWrongRomPatchIndex = (
  patches: readonly PatchStackItemState[],
  disabledFlags: readonly boolean[] = [],
): number => patches.findIndex((item, index) => !disabledFlags[index] && isWrongRomPatch(item));

export const hasDamagedPatch = (
  patches: readonly PatchStackItemState[],
  disabledFlags: readonly boolean[] = [],
): boolean => patches.some((item, index) => !disabledFlags[index] && isDamagedPatch(item));

const describeRomFacts = (size: number | undefined, crc32: string | undefined, localizer: Localizer): string => {
  const sizeText = typeof size === "number" ? formatByteSize(size) : "";
  const crcText = (crc32 || "").trim().replace(/^0x/i, "").toUpperCase();
  if (sizeText && crcText) return localizer.message("ui.wrongRom.sizeAndCrc", { crc32: crcText, size: sizeText });
  if (sizeText) return localizer.message("ui.wrongRom.sizeOnly", { size: sizeText });
  if (crcText) return localizer.message("ui.wrongRom.crcOnly", { crc32: crcText });
  return "";
};

/** What the patch needs and what was added, each in the words that tell the two apart. */
export const describeWrongRom = ({
  actuals,
  expectedName,
  item,
  localizer,
  sharedChecks,
}: {
  actuals: RomCheckActuals | undefined;
  /** The loaded weave's name for its ROM. */
  expectedName?: string;
  item: PatchStackItemState;
  localizer: Localizer;
  /** The run's expected ROM checks, for a patch that declares none itself. */
  sharedChecks?: ParsedWeaveChecks;
}): { added: string; needs: string } => {
  const checks = parsePatchInputExpectation(item) ?? sharedChecks;
  const titles = [...new Set((item.sourceTitles || []).map((title) => formatIdentifyTitle(title.trim())))].filter(
    Boolean,
  );
  const needsName = titles.join(" / ") || expectedName || "";
  const needsFacts = describeRomFacts(checks?.size, checks?.checksums?.crc32, localizer);
  const target = item.targetOptions?.find((option) => option.value === item.targetValue)?.label;
  const addedName = actuals?.name || target || "";
  const addedFacts = describeRomFacts(actuals?.bytes, actuals?.crc32, localizer);
  // A name that matches on both sides (a header or a changed copy) says nothing.
  // So the facts join it.
  const sameName = !!needsName && needsName === addedName;
  const withFacts = (name: string, facts: string) => (facts ? `${name}: ${facts}` : name);
  return {
    added: sameName ? withFacts(addedName, addedFacts) : addedName || addedFacts,
    needs: sameName ? withFacts(needsName, needsFacts) : needsName || needsFacts,
  };
};

/** The name a ROM card shows: its identified title, else its file name. */
export const getRomDisplayName = (row: RomInputRowState): string | undefined =>
  (row.info.identificationStatus === "matched" && row.info.romInfo) || row.info.fileName || undefined;
