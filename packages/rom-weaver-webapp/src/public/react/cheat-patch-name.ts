import { replaceRefusedCharacters } from "../../lib/file-name-rule.ts";

/**
 * Shared naming rules for a patch built from cheats. Both the create workflow's
 * cheat-codes mode and the apply workflow's "Save as patch" name a patch after
 * the ROM plus the cheats that went into it, so the sanitizing and the length
 * cap live here rather than in either caller.
 */

/** Limit long cheat descriptions so the filename remains readable in the UI. */
const MAX_DESCRIPTION_SUFFIX_LENGTH = 80;

/** Replace characters a file name cannot carry, keeping the text readable. */
const sanitizeCheatPatchNamePart = (value: string): string => replaceRefusedCharacters(String(value || "")).trim();

/** Sanitize the assembled description suffix and cap its length with an ellipsis. */
const toCheatPatchNameSuffix = (value: string): string => {
  const sanitized = sanitizeCheatPatchNamePart(value);
  if (sanitized.length <= MAX_DESCRIPTION_SUFFIX_LENGTH) return sanitized;
  return `${sanitized.slice(0, MAX_DESCRIPTION_SUFFIX_LENGTH).trimEnd()}…`;
};

export { sanitizeCheatPatchNamePart, toCheatPatchNameSuffix };
