import { FilePlus } from "lucide-react";
import { type MouseEvent, useId } from "react";
import { useUiLocalizer } from "../../settings-context.tsx";

type SingleFilePickerProps = {
  accept?: string;
  disabled?: boolean;
  label: "ui.drop.addSingle" | "ui.drop.chooseSingle";
  /** Whether the picker beside it takes several files. One that takes a single file needs no second button. */
  multiple?: boolean;
  /** Fires from the file input's user activation, before the picker opens. */
  onBrowseStart?: (event: MouseEvent<HTMLInputElement>) => void;
  /** `event` is the input's native change event. */
  onFiles: (files: File[], event: Event) => void;
};

/**
 * A second button on iPhone and iPad that picks one file. Files reopens there at the last folder after a
 * single-file pick, but was seen to forget it after a pick with `multiple`, and a page cannot set the folder.
 *
 * It renders on every device and buttons.css shows it only on iPhone and iPad. The prerendered page then has
 * it from the first paint, and hydration changes nothing. A label opens its input before hydration too.
 */
const SingleFilePicker = ({ accept, disabled, label, multiple, onBrowseStart, onFiles }: SingleFilePickerProps) => {
  const localizer = useUiLocalizer();
  const inputId = useId();
  if (!multiple) return null;
  return (
    <label aria-disabled={disabled || undefined} className="btn single-file" htmlFor={inputId}>
      <FilePlus aria-hidden="true" />
      {localizer.message(label)}
      <input
        accept={accept}
        className="sr-only"
        disabled={disabled}
        id={inputId}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length) onFiles(files, event.nativeEvent);
        }}
        onClick={onBrowseStart}
        type="file"
      />
    </label>
  );
};

export { SingleFilePicker };
