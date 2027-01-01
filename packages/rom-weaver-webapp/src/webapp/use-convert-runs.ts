import { useCallback, useEffect, useRef, useState } from "react";
import { setWorkbenchActivity } from "../lib/activity-store.ts";
import { getLiteralFileNameExtension } from "../lib/output/output-name-validation.ts";
import type { Localizer } from "../presentation/localization/index.ts";
import { getFormActivityState } from "./components/compress-form-state.ts";
import { selectConvertDisc } from "./components/convert-disc.ts";
import { CONVERT_PAGES, type ConvertPage } from "./components/convert-page.ts";
import { useCompressRun } from "./use-compress-run.ts";
import { useDiscRun } from "./use-disc-run.ts";
import { useExtractSession } from "./use-extract-session.ts";

type ExtractSession = ReturnType<typeof useExtractSession>;

/** A custom name keeps the extracted file’s extension. */
const singleOutputName = (typedName: string, outputFileName: string): string => {
  if (!typedName) return outputFileName;
  const extension = getLiteralFileNameExtension(outputFileName);
  return extension ? `${typedName}.${extension}` : typedName;
};

/** A lone extracted file downloads under its own name. Several have none here and download as one ZIP. */
const getSingleExtractName = (outputs: ExtractSession["outputs"], typedName: string) => {
  const [single] = outputs;
  return single && outputs.length === 1 ? singleOutputName(typedName, single.fileName) : undefined;
};

/** The three runs a conversion can take. Writing a disc in the chosen BIN layout is the first part of its run. */
const useConvertRuns = (localizer: Localizer) => {
  const compressRun = useCompressRun(localizer);
  const extractSession = useExtractSession(localizer, selectConvertDisc);
  const discRun = useDiscRun(compressRun);
  const busy = compressRun.busy || extractSession.busy || discRun.preparing;
  const downloadBusy = compressRun.downloadBusy || extractSession.downloadBusy;
  const { isStopping: isCompressStopping, setError: setCompressError } = compressRun;
  const { isStopping: isExtractStopping, setError: setExtractError } = extractSession;
  const { isStopping: isDiscStopping } = discRun;
  const isStopping = useCallback(
    () => isCompressStopping() || isExtractStopping() || isDiscStopping(),
    [isCompressStopping, isDiscStopping, isExtractStopping],
  );
  const [inputError, setInputError] = useState("");
  const clearErrors = useCallback(() => {
    setInputError("");
    setCompressError("");
    setExtractError("");
  }, [setCompressError, setExtractError]);
  const cancel = () => {
    discRun.cancel();
    compressRun.cancel();
    extractSession.cancel();
  };
  return {
    busy,
    cancel,
    clearErrors,
    compressRun,
    disabled: busy || downloadBusy,
    discRun,
    downloadBusy,
    error: inputError || compressRun.error || extractSession.error,
    extractSession,
    isStopping,
    setInputError,
  };
};

/** Downloads the extracted files, and starts that by itself when a run finishes. */
const useRawDownload = ({
  extractSession,
  typedName,
  waitingForRun,
  zipFileName,
}: {
  extractSession: ExtractSession;
  typedName: string;
  /** A staged disc is unpacked at once, so its files wait for the run button. */
  waitingForRun: boolean;
  zipFileName: string;
}) => {
  const { busy, outputs } = extractSession;
  const autoSavedRef = useRef<typeof outputs | null>(null);

  const downloadRaw = async (interactive = true) => {
    if (extractSession.writtenZip) {
      await extractSession.downloadZip(zipFileName);
      return;
    }
    await extractSession.download(
      outputs.map((output) => output.path),
      { single: getSingleExtractName(outputs, typedName), zip: zipFileName },
      interactive,
    );
  };

  // Like a compressed output, an extracted one downloads as soon as it is ready. The effect also
  // covers a run that waited for the track-layout question.
  const downloadRawRef = useRef(downloadRaw);
  downloadRawRef.current = downloadRaw;
  useEffect(() => {
    if (busy || !outputs.length || autoSavedRef.current === outputs) return;
    if (waitingForRun) return;
    autoSavedRef.current = outputs;
    void downloadRawRef.current(false);
  }, [busy, outputs, waitingForRun]);

  return { autoSavedRef, downloadRaw };
};

/** Reports the form's state to the activity markers. */
const useConvertActivity = (
  page: ConvertPage,
  form: {
    busy: boolean;
    disabled: boolean;
    downloadBusy: boolean;
    failed: boolean;
    hasFiles: boolean;
    hasOutput: boolean;
    staging: boolean;
  },
) => {
  const { activityKey } = CONVERT_PAGES[page];
  const { busy, disabled, downloadBusy, failed, hasFiles, hasOutput, staging } = form;
  const state = getFormActivityState({ busy: disabled, failed, hasFiles, hasOutput, staging });
  const saving = downloadBusy && !busy;
  useEffect(() => {
    setWorkbenchActivity(activityKey, { saving, state, tool: page });
  }, [activityKey, page, saving, state]);
  useEffect(() => () => setWorkbenchActivity(activityKey, { state: "idle" }), [activityKey]);
};

export { type ExtractSession, getSingleExtractName, useConvertActivity, useConvertRuns, useRawDownload };
