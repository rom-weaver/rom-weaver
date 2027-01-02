import { type MouseEvent, useId } from "react";
import { useUiLocalizer } from "../../settings-context.tsx";

type SingleFilePickerProps = {
  accept?: string;
  disabled?: boolean;
  /** Whether the picker beside it takes several files. One that takes a single file needs no second button. */
  multiple?: boolean;
  /** Fires from the file input's user activation, before the picker opens. */
  onBrowseStart?: (event: MouseEvent<HTMLInputElement>) => void;
  /** `event` is the input's native change event. */
  onFiles: (files: File[], event: Event) => void;
};

/**
 * A link that picks one file, which buttons.css shows only on iPhone and iPad.
 * Files keeps the last folder after such a pick, but was seen to forget it after a `multiple` one.
 */
const SingleFilePicker = ({ accept, disabled, multiple, onBrowseStart, onFiles }: SingleFilePickerProps) => {
  const localizer = useUiLocalizer();
  const inputId = useId();
  if (!multiple) return null;
  return (
    <label aria-disabled={disabled || undefined} className="single-file" htmlFor={inputId}>
      <span className="single-file-action">{localizer.message("ui.drop.pickSingle")}</span>
      <span className="single-file-why">{localizer.message("ui.drop.pickSingleWhy")}</span>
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
