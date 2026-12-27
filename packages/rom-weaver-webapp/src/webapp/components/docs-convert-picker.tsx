import { trackSelectionDelivery } from "../../lib/input/selection-delivery.ts";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { useAnyFileAccept } from "../../public/react/use-any-file-accept.ts";
import { guideConversionFor } from "../guide-conversion.ts";

type DocsConvertPickerProps = {
  /** Routes the picked files; resolves once they reach their tool. */
  onFiles?: (files: File[]) => Promise<void>;
  slug: string;
};

/** Lets a conversion guide's reader pick the file it describes without leaving for the tool first. */
const DocsConvertPicker = ({ onFiles, slug }: DocsConvertPickerProps) => {
  const localizer = useUiLocalizer();
  // Mobile Safari ignores an extension-only `accept` list, so it offers every file instead, through
  // Files rather than the photo menu; routing still sends a file the guide does not take to the usual choice.
  const anyFileAccept = useAnyFileAccept();
  const conversion = guideConversionFor(slug);
  if (!conversion) return null;
  return (
    <div className="docs-convert-pick">
      <label className="btn primary docs-convert-btn">
        {localizer.message(conversion.labelId)}
        <input
          accept={anyFileAccept ?? conversion.accept}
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
