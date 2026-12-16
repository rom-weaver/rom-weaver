import { useEffect, useState } from "react";
import {
  type CompressSource,
  loadBrowserRuntime,
  type ValidatedCompressInput,
  validateCompressInputs,
} from "./compress-service.ts";

/** `validated` is the one probe of `files`; a run reuses it instead of probing again. */
type ValidatedInputInfo<Format extends string> = {
  files: File[];
  formats: Format[];
  source: CompressSource | null;
  validated: ValidatedCompressInput | null;
};

type ValidatedInputOptions<Format extends string> = {
  getFormats: (validated: ValidatedCompressInput) => Format[];
  unvalidatedFormats: Format[];
  onError: (message: string) => void;
};

/**
 * Probe the staged files once and offer the formats that suit them. Files that fail validation still
 * offer `unvalidatedFormats`, because they can be archived anyway; the failure goes to `onError`.
 */
const useValidatedInputs = <Format extends string>(
  files: File[],
  { getFormats, unvalidatedFormats, onError }: ValidatedInputOptions<Format>,
): ValidatedInputInfo<Format> | null => {
  const [inputInfo, setInputInfo] = useState<ValidatedInputInfo<Format> | null>(null);

  useEffect(() => {
    let isCurrent = true;
    if (!files.length) return;
    void validateCompressInputs(files, loadBrowserRuntime).then(
      (validated) => {
        if (isCurrent) setInputInfo({ files, formats: getFormats(validated), source: validated.source, validated });
      },
      (cause: unknown) => {
        if (!isCurrent) return;
        setInputInfo({ files, formats: unvalidatedFormats, source: null, validated: null });
        onError(cause instanceof Error ? cause.message : String(cause));
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [files, getFormats, unvalidatedFormats, onError]);

  return inputInfo;
};

export { useValidatedInputs };
