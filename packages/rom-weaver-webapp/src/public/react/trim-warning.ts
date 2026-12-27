import type { TrimMode } from "../../lib/trim/trim-output-name.ts";

type TrimWarningInput = {
  fileName: string;
  mode: TrimMode;
  preparationPending: boolean;
  restoreAvailable: boolean;
  xisoInput: boolean;
};

const getTrimWarningTitle = ({ mode, xisoInput }: TrimWarningInput) => {
  if (mode === "restore") return "Restoring this ROM's padding";
  return xisoInput ? "XISO trims can't be restored" : "Trimming this ROM";
};

const getTrimWarningBody = ({ fileName, mode, preparationPending, restoreAvailable, xisoInput }: TrimWarningInput) => {
  if (preparationPending) {
    return `A new copy of ${fileName} is saved as a download. Supported padding is removed. Your original file is not changed. Keep the original for patches and tools.`;
  }
  if (mode === "restore") {
    return `A padded copy of ${fileName} is saved as a new download - your original file is not changed. Only a ROM trimmed with a revert marker comes back byte for byte; other padding is rebuilt as 0xFF.`;
  }
  if (xisoInput) {
    return `The trimmed copy of ${fileName} is saved as a new download - your original file is not changed. A trimmed XISO is rebuilt without its unused space and cannot be restored to the original, so keep the original: some patches and tools need it.`;
  }
  if (restoreAvailable) {
    return `The trimmed copy of ${fileName} is saved as a new download - your original file is not changed. A 12-byte revert marker at its end records the removed padding so Restore padding can rebuild the original exactly. Keep the original: some patches and tools need the untrimmed ROM.`;
  }
  return `The trimmed copy of ${fileName} is saved as a new download - your original file is not changed. Keep the original: some patches and tools need the untrimmed ROM, and restored padding may not be byte-identical.`;
};

/** The notice shown when a trim or restore starts. */
const getTrimWarning = (input: TrimWarningInput) => ({
  body: getTrimWarningBody(input),
  title: getTrimWarningTitle(input),
});

export { getTrimWarning };
