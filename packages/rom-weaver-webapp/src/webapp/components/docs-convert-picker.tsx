import { trackSelectionDelivery } from "../../lib/input/selection-delivery.ts";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { GUIDE_CONVERSIONS } from "../guide-conversion.ts";

type DocsConvertPickerProps = {
  /** Routes the picked files; resolves once they reach their tool. */
  onFiles?: (files: File[]) => Promise<void>;
  slug: string;
};

/** Lets a conversion guide's reader pick the file it describes without leaving for the tool first. */
const DocsConvertPicker = ({ onFiles, slug }: DocsConvertPickerProps) => {
  const localizer = useUiLocalizer();
  const conversion = GUIDE_CONVERSIONS[slug];
  if (!conversion) return null;
  return (
    <div className="docs-convert-pick">
      <label className="btn primary docs-convert-btn">
        {localizer.message(conversion.labelId)}
        <input
          accept={conversion.accept}
          className="sr-only"
          multiple={conversion.multiple}
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            if (files.length) trackSelectionDelivery(event.nativeEvent, onFiles?.(files));
          }}
          type="file"
        />
      </label>
      <span className="docs-convert-hint">{localizer.message("ui.docs.convertPickHint")}</span>
    </div>
  );
};

export { DocsConvertPicker };
