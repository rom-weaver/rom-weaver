import { RotateCcw } from "lucide-react";
import { type ChangeEvent, useRef } from "react";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";

type StagedFile = { file: File; id: number; sourceName?: string };
type ConvertAnotherOptions = {
  cancelOpening: (id: number) => void;
  pendingArchives: ReadonlyArray<{ id: number }>;
  releaseArchiveEntry: (id: number) => void;
  setOutputName: (name: string) => void;
  setStagedFiles: (files: StagedFile[]) => void;
  stageFiles: (files: File[]) => void;
  stagedFiles: readonly StagedFile[];
};
type ConvertAnotherButtonProps = {
  disabled: boolean;
  format: string;
  hasOutput: boolean;
  onFiles: (files: File[]) => void;
};

const DISC_OUTPUT_FORMATS: readonly string[] = ["chd", "rvz"];

/** Replaces the staged inputs with the chosen disc's files. Staging them disposes the finished output. */
const createConvertAnother =
  ({
    cancelOpening,
    pendingArchives,
    releaseArchiveEntry,
    setOutputName,
    setStagedFiles,
    stageFiles,
    stagedFiles,
  }: ConvertAnotherOptions) =>
  (chosen: File[]) => {
    for (const archive of pendingArchives) cancelOpening(archive.id);
    for (const { id } of stagedFiles) releaseArchiveEntry(id);
    setStagedFiles([]);
    setOutputName("");
    stageFiles(chosen);
  };

/** Offered once a CHD or RVZ is ready. Opens its own file chooser, so cancelling it leaves the output untouched. */
const ConvertAnotherButton = ({ disabled, format, hasOutput, onFiles }: ConvertAnotherButtonProps) => {
  const localizer = useUiLocalizer();
  const inputRef = useRef<HTMLInputElement>(null);
  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = Array.from(event.target.files ?? []);
    // Clearing the value lets the same file be chosen again and still fire a change.
    event.target.value = "";
    if (chosen.length) onFiles(chosen);
  };
  const isOffered = hasOutput && DISC_OUTPUT_FORMATS.includes(format);
  if (!isOffered) return null;
  return (
    <>
      <input hidden multiple onChange={onChange} ref={inputRef} tabIndex={-1} type="file" />
      <button
        className="btn convert-another"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        type="button"
      >
        <RotateCcw aria-hidden="true" size={16} />
        {localizer.message("ui.compress.convertAnother")}
      </button>
    </>
  );
};

export { ConvertAnotherButton, createConvertAnother };
