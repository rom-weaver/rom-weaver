import { type ChangeEvent, useRef } from "react";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";

type ConvertAnotherButtonProps = {
  disabled: boolean;
  onFiles: (files: File[]) => void;
};

/** Opens its own file chooser, so cancelling it leaves the finished output untouched. */
const ConvertAnotherButton = ({ disabled, onFiles }: ConvertAnotherButtonProps) => {
  const localizer = useUiLocalizer();
  const inputRef = useRef<HTMLInputElement>(null);
  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = Array.from(event.target.files ?? []);
    // Clearing the value lets the same file be chosen again and still fire a change.
    event.target.value = "";
    if (chosen.length) onFiles(chosen);
  };
  return (
    <>
      <input hidden multiple onChange={onChange} ref={inputRef} tabIndex={-1} type="file" />
      <button className="btn" disabled={disabled} onClick={() => inputRef.current?.click()} type="button">
        {localizer.message("ui.compress.convertAnother")}
      </button>
    </>
  );
};

export { ConvertAnotherButton };
