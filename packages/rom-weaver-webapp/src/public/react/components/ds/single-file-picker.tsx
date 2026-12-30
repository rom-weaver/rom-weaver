import { FilePlus } from "lucide-react";
import { type MouseEvent, useRef, useSyncExternalStore } from "react";
import { isAppleMobileWebKit } from "../../../../platform/shared/webkit-runtime.ts";
import { useUiLocalizer } from "../../settings-context.tsx";

// The device never changes while the page is open.
const subscribe = () => () => undefined;
const readDevice = () => isAppleMobileWebKit(navigator);
const readServer = () => false;

type SingleFilePickerProps = {
  accept?: string;
  disabled?: boolean;
  label: "ui.drop.addSingle" | "ui.drop.chooseSingle";
  /** Whether the picker beside it takes several files. One that takes a single file needs no second button. */
  multiple?: boolean;
  /** Fires from the file input's user activation, before the picker opens. */
  onBrowseStart?: (event: MouseEvent<HTMLInputElement>) => void;
  onFiles: (files: File[]) => void;
};

/**
 * A second button on iPhone and iPad that picks one file. Files reopens there at the last folder after a
 * single-file pick, but was seen to forget it after a pick with `multiple`, and a page cannot set the folder.
 * Other devices, the static HTML, and the first render that hydrates it have no button.
 */
const SingleFilePicker = ({ accept, disabled, label, multiple, onBrowseStart, onFiles }: SingleFilePickerProps) => {
  const localizer = useUiLocalizer();
  const inputRef = useRef<HTMLInputElement>(null);
  const isAppleMobile = useSyncExternalStore(subscribe, readDevice, readServer);
  if (!(multiple && isAppleMobile)) return null;
  return (
    <>
      <button
        className="btn single-file"
        disabled={disabled}
        onClick={(event) => {
          // The button can sit inside the other picker's label, which MUST NOT open that picker too.
          event.preventDefault();
          inputRef.current?.click();
        }}
        type="button"
      >
        <FilePlus aria-hidden="true" />
        {localizer.message(label)}
      </button>
      <input
        accept={accept}
        aria-hidden="true"
        disabled={disabled}
        hidden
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

export { SingleFilePicker };
