/** Whether a trim run removes trailing padding or restores it. */
type TrimMode = "trim" | "restore";

const TRIMMED_MARKER = "(trimmed)";
const RESTORED_MARKER = "(restored)";

// Plain string checks. A `\s*` regex backtracks polynomially on long whitespace runs.
const hasMarker = (text: string, marker: string) => text.toLowerCase().endsWith(marker);
const stripMarker = (text: string, marker: string) =>
  hasMarker(text, marker) ? text.slice(0, text.length - marker.length).trimEnd() : text;

/**
 * Mark an output stem with its operation. A trim always ends in `(trimmed)`; a restore drops that
 * marker and ends in `(restored)` only when the result would otherwise reuse the input's stem.
 */
const markTrimOutputStem = (stem: string, sourceStem: string, mode: TrimMode) => {
  const base = stem.trim();
  if (mode === "trim") return hasMarker(base, TRIMMED_MARKER) ? base : `${base || "trimmed"} (trimmed)`;
  const restored = stripMarker(base, TRIMMED_MARKER).trim();
  if (restored && restored.toLowerCase() !== sourceStem.trim().toLowerCase()) return restored;
  return hasMarker(restored, RESTORED_MARKER) ? restored : `${restored || "restored"} (restored)`;
};

export { markTrimOutputStem, type TrimMode };
