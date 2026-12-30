import { type MouseEvent, useRef } from "react";
import { useUiLocalizer } from "../../settings-context.tsx";
import { useOneFilePicking } from "../../use-one-file-picking.ts";

type SeveralFilesPickerProps = {
  accept?: string;
  disabled?: boolean;
  /** Whether the picker beside it takes several files where the device allows it. */
  multiple?: boolean;
  /** Fires from the file input's user activation, before the picker opens. */
  onBrowseStart?: (event: MouseEvent<HTMLInputElement>) => void;
  onFiles: (files: File[]) => void;
};

/**
 * The link beside a one-file picker that takes several files at once. Renders nothing on a device whose
 * picker already takes several. See `useOneFilePicking`.
 * It has an input of its own because iOS can drop a selection when `multiple` changes under an open picker.
 */
const SeveralFilesPicker = ({ accept, disabled, multiple, onBrowseStart, onFiles }: SeveralFilesPickerProps) => {
  const localizer = useUiLocalizer();
  const inputRef = useRef<HTMLInputElement>(null);
  const oneFilePicking = useOneFilePicking();
  if (!(multiple && oneFilePicking)) return null;
  return (
    <>
      <button
        className="several-files"
        disabled={disabled}
        onClick={(event) => {
          // The link can sit inside a one-file picker's label, which MUST NOT open that picker too.
          event.preventDefault();
          inputRef.current?.click();
        }}
        type="button"
      >
        {localizer.message("ui.drop.chooseSeveral")}
      </button>
      <input
        accept={accept}
        aria-hidden="true"
        disabled={disabled}
        hidden
        multiple
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length) onFiles(files);
        }}
        onClick={onBrowseStart}
        ref={inputRef}
        tabIndex={-1}
        type="file"
      />
    </>
  );
};

export { SeveralFilesPicker };
