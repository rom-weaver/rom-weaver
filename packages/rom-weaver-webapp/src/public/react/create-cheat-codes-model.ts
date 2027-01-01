import type { CheatCodeKind, ClassifiedCheatRecord } from "../../lib/cheats/index.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import { getFileNameWithoutExtension } from "../../lib/input/path-utils.ts";
import { sanitizeCheatPatchNamePart, toCheatPatchNameSuffix } from "./cheat-patch-name.ts";

/**
 * Pure projections for cheat codes: reading the classifier's answer back out,
 * naming the patch, and deciding whether the run may start. Everything here
 * renders only what the Rust classifier returned - no address or compare byte
 * is ever inferred here.
 */

/** One code the user typed or picked, with whatever the classifier said about it. */
type CreateCheatCodeEntry = {
  /** Stable per-entry key: the code plus its position in the list. */
  id: string;
  code: string;
  description: string;
  record?: ClassifiedCheatRecord;
  error?: string;
};

type CheatCodeWrite = { offset: number; value: number; width: number; compare?: number | null };

const CHEAT_KIND_OPTIONS: Array<{ value: CheatCodeKind; label: string }> = [
  { value: "game-genie", label: "Game Genie" },
  { value: "pro-action-replay", label: "Action Replay / GameShark" },
  { value: "pro-action-rocky", label: "Pro Action Rocky" },
  { value: "gold-finger", label: "Gold Finger" },
  { value: "game-shark-v1", label: "GBA GameShark / AR v1/v2" },
  { value: "game-shark-v1-raw", label: "GBA GameShark / AR v1/v2 (raw)" },
  { value: "action-replay-v3", label: "GBA Action Replay v3" },
  { value: "action-replay-v3-raw", label: "GBA Action Replay v3 (raw)" },
  { value: "xploder", label: "Xploder" },
];

const toHex = (value: number, digits: number) =>
  `$${Math.max(0, Math.trunc(value)).toString(16).toUpperCase().padStart(digits, "0")}`;

/** One write as `$OFFSET ← $VALUE`, the value sized by the write's own width. */
const formatCheatWrite = (write: CheatCodeWrite): string =>
  `${toHex(write.offset, 6)} ← ${toHex(write.value, Math.max(2, (write.width || 1) * 2))}`;

/** The compare badge, present only when the classifier matched a compare byte. */
const getCheatCompareLabel = (write: CheatCodeWrite, localizer: Localizer): string =>
  typeof write.compare === "number"
    ? localizer.message("ui.cheats.compareFound", { value: toHex(write.compare, 2) })
    : "";

/** Every ROM write a classified record resolved to, in the order Rust returned. */
const getCheatCodeWrites = (record: ClassifiedCheatRecord | undefined): CheatCodeWrite[] => {
  if (!record) return [];
  const { resolution } = record;
  return resolution.type === "romBakeable" ? resolution.writes : [];
};

/** True once the classifier resolved the code into something a patch can carry. */
const isBakeableCheatCode = (entry: CreateCheatCodeEntry): boolean => entry.record?.resolution.type === "romBakeable";

/**
 * The default patch name: the original ROM's name, the first cheat's
 * description, and the format extension - "Zelda - Infinite health.ips". A
 * code with no description of its own falls back to "- cheats".
 */
const getCheatCodesPatchName = (
  originalFileName: string,
  entries: readonly CreateCheatCodeEntry[],
  format: string,
): string => {
  const stem =
    sanitizeCheatPatchNamePart(getFileNameWithoutExtension(String(originalFileName || "").trim())) || "patch";
  const description = entries.map((entry) => entry.description.trim()).find((value) => !!value) || "";
  const extension = String(format || "bps")
    .trim()
    .toLowerCase();
  return `${stem} - ${toCheatPatchNameSuffix(description) || "cheats"}.${extension}`;
};

/**
 * Why the run cannot start, or "" when it can. Every code MUST resolve to ROM
 * writes: a patch carries nothing else.
 */
const getCheatCodesValidationMessage = (
  entries: readonly CreateCheatCodeEntry[],
  classifying: boolean,
  localizer: Localizer,
): string => {
  if (!entries.length) return localizer.message("ui.cheats.validation.empty");
  if (classifying) return localizer.message("ui.cheats.validation.checking");
  const unresolved = entries.filter((entry) => !isBakeableCheatCode(entry));
  if (!unresolved.length) return "";
  const first = unresolved[0] as CreateCheatCodeEntry;
  if (first.error) return `${first.code}: ${first.error}`;
  if (first.record?.resolution.type === "unsupported") return `${first.code}: ${first.record.resolution.reason}`;
  return localizer.message("ui.cheats.validation.unchecked", { code: first.code });
};

export {
  CHEAT_KIND_OPTIONS,
  formatCheatWrite,
  getCheatCodeWrites,
  getCheatCodesPatchName,
  getCheatCodesValidationMessage,
  getCheatCompareLabel,
  type CreateCheatCodeEntry,
};
