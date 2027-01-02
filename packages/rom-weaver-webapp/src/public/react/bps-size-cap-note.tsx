import { CREATE_BPS_MAX_COMBINED_INPUT_BYTES, isBpsAboveSizeCap } from "../../lib/create/patch-format-limits.ts";
import { useUiLocalizer } from "./settings-context.tsx";

/** Says why Create leaves BPS out of the format list, when the pair is over its size cap. */
const BpsSizeCapNote = ({ modifiedSize, originalSize }: { modifiedSize?: number; originalSize?: number }) => {
  const localizer = useUiLocalizer();
  if (!isBpsAboveSizeCap(originalSize, modifiedSize)) return null;
  return (
    <p aria-live="polite" className="patch-off-note">
      {localizer.message("ui.create.bpsSizeCap", {
        limit: localizer.formatBytes(CREATE_BPS_MAX_COMBINED_INPUT_BYTES),
      })}
    </p>
  );
};

export { BpsSizeCapNote };
