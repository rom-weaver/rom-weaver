import { trackSelectionDelivery } from "../../lib/input/selection-delivery.ts";
import { useRef } from "react";
import { SeveralFilesPicker } from "../../public/react/components/ds/several-files-picker.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { useServerAddFiles } from "../../public/react/use-server-add-files.tsx";
import { useAnyFileAccept } from "../../public/react/use-any-file-accept.ts";
import { usePickerMultiple } from "../../public/react/use-one-file-picking.ts";
import { guideConversionFor } from "../guide-conversion.ts";

type DocsConvertPickerProps = {
  /** Routes the picked files; resolves once they reach their tool. */
  onFiles?: (files: File[]) => Promise<void>;
  slug: string;
};

/** Lets a conversion guide's reader pick the file it describes without leaving for the tool first. */
const DocsConvertPicker = ({ onFiles, slug }: DocsConvertPickerProps) => {
  const localizer = useUiLocalizer();
  // Mobile Safari ignores an extension-only `accept` list, so it gets one that opens Files with every file.
  // Routing still sends a file the guide does not take to the usual choice.
  const anyFileAccept = useAnyFileAccept();
  const inputRef = useRef<HTMLInputElement>(null);
  const conversion = guideConversionFor(slug);
  const pickerMultiple = usePickerMultiple(conversion?.multiple);
  const server = useServerAddFiles(inputRef, {
    accept: anyFileAccept ?? conversion?.accept,
    multiple: !!conversion?.multiple,
    onPick: (files) => void onFiles?.(files),
  });
  if (!conversion) return null;
  const accept = anyFileAccept ?? conversion.accept;
  return (
    <div className="docs-convert-pick" lang={localizer.locale}>
      <label className="btn primary docs-convert-btn">
        {localizer.message(conversion.labelId)}
        <input
          accept={accept}
          className="sr-only"
          multiple={pickerMultiple}
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            if (files.length) trackSelectionDelivery(event.nativeEvent, onFiles?.(files));
          }}
          onClick={server.onClick}
          ref={inputRef}
          type="file"
        />
      </label>
      <SeveralFilesPicker accept={accept} multiple={conversion.multiple} onFiles={(files) => void onFiles?.(files)} />
      {server.dialog}
      <span className="docs-convert-hint">{localizer.message("ui.docs.convertPickHint")}</span>
    </div>
  );
};

export { DocsConvertPicker };
