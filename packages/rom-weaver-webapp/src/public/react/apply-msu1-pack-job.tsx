import { Download, FolderOpen, Music } from "lucide-react";
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { getErrorMessage } from "../../lib/errors.ts";
import { removeKnownOutputExtension } from "../../lib/output/output-name-validation.ts";
import { getPathBaseName } from "../../lib/path-utils.ts";
import type { BrowserMsu1Plan, OpenedMsu1Files } from "../../platform/browser/browser-msu1-api.ts";
import { useKeptZip } from "../../webapp/use-kept-zip.ts";
import { SecondaryOutputJob } from "./apply-output-fields.tsx";
import { Notice } from "./components/ds/feedback.tsx";
import { useUiLocalizer } from "./settings-context.tsx";
import { useServerAddFiles } from "./use-server-add-files.tsx";

export type Msu1Selection = {
  files: File[];
  onFiles: (files: File[]) => void;
};

type Msu1PackJobProps = Msu1Selection & {
  /** The name the pack takes: the output ROM's file name without its extension. */
  romName: string;
  disabled: boolean;
};

type PlanState =
  | { status: "empty" }
  | { status: "reading" }
  | { status: "ready"; result: BrowserMsu1Plan }
  | { status: "failed"; message: string };

/**
 * The name a pack takes for an output file: its name without the archive and ROM extensions, so
 * `Game (Hack).sfc` and `Game (Hack).sfc.zip` both give `Game (Hack)`.
 */
export const getMsu1PackName = (outputFileName: string | null | undefined) =>
  removeKnownOutputExtension(removeKnownOutputExtension((outputFileName || "").trim()));

/** Extracts the picked pack once for each set of files, and releases it when the set goes. */
const useOpenedPack = (files: File[]) => {
  const [opening, setOpening] = useState<{ files: File[]; pack: Promise<OpenedMsu1Files> }>();
  useEffect(() => {
    if (!files.length) return undefined;
    const abort = new AbortController();
    const pack = import("../../platform/browser/browser-msu1-api.ts").then(({ openMsu1Files }) =>
      openMsu1Files({ files, signal: abort.signal }),
    );
    setOpening({ files, pack });
    return () => {
      abort.abort();
      // A failed read is reported by the plan that waits for it.
      void pack.then((opened) => opened.dispose()).catch(() => undefined);
    };
  }, [files]);
  return opening?.files === files ? opening.pack : undefined;
};

const useMsu1Plan = (files: File[], romName: string): PlanState => {
  const [state, setState] = useState<PlanState>({ status: "empty" });
  const opening = useOpenedPack(files);
  useEffect(() => {
    if (!(files.length && romName)) {
      setState({ status: "empty" });
      return;
    }
    const abort = new AbortController();
    setState({ status: "reading" });
    if (!opening) return;
    void (async () => {
      try {
        const opened = await opening;
        if (abort.signal.aborted) return;
        const { planOpenedMsu1Pack } = await import("../../platform/browser/browser-msu1-api.ts");
        const result = await planOpenedMsu1Pack(opened, { name: romName, signal: abort.signal });
        if (!abort.signal.aborted) setState({ status: "ready", result });
      } catch (error) {
        if (!abort.signal.aborted) setState({ status: "failed", message: getErrorMessage(error) });
      }
    })();
    return () => abort.abort();
  }, [files, opening, romName]);
  return state;
};

const PackProblems = ({ result }: { result: BrowserMsu1Plan }) => {
  const localizer = useUiLocalizer();
  const { plan } = result;
  const problems = [
    plan.has_data_file ? null : localizer.message("ui.msu1.noDataFile", { file: `${plan.name}.msu` }),
    plan.missing_tracks.length
      ? localizer.message("ui.msu1.missingTracks", { tracks: plan.missing_tracks.join(", ") })
      : null,
    plan.bad_tracks.length ? localizer.message("ui.msu1.badTracks", { tracks: plan.bad_tracks.join(", ") }) : null,
    plan.skipped.length
      ? localizer.messageCount("ui.drop.unusedInputs", 0, {
          names: plan.skipped.map((path) => getPathBaseName(path)).join(", "),
        })
      : null,
  ].filter((problem): problem is string => problem !== null);
  if (!problems.length) return null;
  return (
    <Notice level="warn">
      <ul className="info-list">
        {problems.map((problem) => (
          <li key={problem}>{problem}</li>
        ))}
      </ul>
    </Notice>
  );
};

const MSU1_FILES_ACCEPT = ".msu,.pcm,.zip,.msu1";

/** Folder and file pickers for the pack. */
const PackPickers = ({ disabled, onFiles }: { disabled: boolean; onFiles: (files: File[]) => void }) => {
  const localizer = useUiLocalizer();
  const filesInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const server = useServerAddFiles(filesInputRef, { accept: MSU1_FILES_ACCEPT, multiple: true, onPick: onFiles });
  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const list = event.currentTarget.files;
    if (list?.length) onFiles([...list]);
    event.currentTarget.value = "";
  };
  // A folder pick lists subfolders too. Like the CLI, take the folder's own files. A folder that
  // holds only subfolders keeps their files, so the pick is never dropped without a message.
  const onFolderChange = (event: ChangeEvent<HTMLInputElement>) => {
    const list = [...(event.currentTarget.files ?? [])];
    const topLevel = list.filter((file) => file.webkitRelativePath.split("/").length <= 2);
    if (list.length) onFiles(topLevel.length ? topLevel : list);
    event.currentTarget.value = "";
  };
  return (
    <>
      <div className="msu1-pick">
        <button
          className="btn slim ghost"
          disabled={disabled}
          id="rom-weaver-msu1-folder"
          onClick={() => folderInputRef.current?.click()}
          type="button"
        >
          <FolderOpen aria-hidden="true" />
          {localizer.message("ui.msu1.chooseFolder")}
        </button>
        <button
          className="btn slim ghost"
          disabled={disabled}
          id="rom-weaver-msu1-files"
          onClick={() => filesInputRef.current?.click()}
          type="button"
        >
          <Music aria-hidden="true" />
          {localizer.message("ui.msu1.chooseFiles")}
        </button>
      </div>
      <input
        accept={MSU1_FILES_ACCEPT}
        aria-hidden="true"
        className="sr-only"
        hidden
        id="rom-weaver-msu1-files-input"
        multiple
        onChange={onChange}
        onClick={server.onClick}
        ref={filesInputRef}
        tabIndex={-1}
        type="file"
      />
      <input
        aria-hidden="true"
        className="sr-only"
        hidden
        multiple
        onChange={onFolderChange}
        ref={(input) => {
          folderInputRef.current = input;
          input?.setAttribute("webkitdirectory", "");
        }}
        tabIndex={-1}
        type="file"
      />
      {server.dialog}
    </>
  );
};

/** What the engine made of the picked pack: still reading, its refusal, or the renamed pack. */
const PlanStatus = ({ state }: { state: PlanState }) => {
  const localizer = useUiLocalizer();
  if (state.status === "reading") return <p role="status">{localizer.message("ui.msu1.reading")}</p>;
  if (state.status === "failed")
    return (
      <Notice copyDetails level="error">
        {state.message}
      </Notice>
    );
  if (state.status !== "ready") return null;
  const { plan } = state.result;
  const trackCount = plan.files.filter((file) => typeof file.track === "number").length;
  return (
    <>
      <p id="rom-weaver-msu1-summary" role="status">
        {localizer.messageCount("ui.msu1.summary", trackCount, { name: plan.name, pack: plan.pack_name })}
      </p>
      <PackProblems result={state.result} />
    </>
  );
};

type Msu1SecondaryJobProps = Msu1Selection & {
  /** The EmulatorJS core of the output ROM; MSU-1 packs exist only for Super Nintendo games. */
  emulatorCore: string | undefined;
  outputFileName: string;
  disabled: boolean;
};

/** The Apply step's MSU-1 job, shown only for Super Nintendo output. */
export const Msu1SecondaryJob = ({ emulatorCore, outputFileName, ...props }: Msu1SecondaryJobProps) =>
  emulatorCore === "snes" ? <Msu1PackJob {...props} romName={getMsu1PackName(outputFileName)} /> : null;

/** The optional Apply job that renames an MSU-1 audio pack to follow the output ROM. */
const Msu1PackJob = ({ romName, disabled, files, onFiles }: Msu1PackJobProps) => {
  const localizer = useUiLocalizer();
  const [zipError, setZipError] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const planState = useMsu1Plan(files, romName);
  const { disposeZip, keptZip, saveKeptZip, writeZip } = useKeptZip();
  const plan = planState.status === "ready" ? planState.result : null;
  // A kept ZIP belongs to one plan. A new pick or name drops it.
  const [keptFor, setKeptFor] = useState<BrowserMsu1Plan | null>(null);
  const writtenZip = keptZip && keptFor === plan ? keptZip : null;

  const pickFiles = (picked: File[]) => {
    disposeZip();
    setZipError(null);
    onFiles(picked);
  };

  const createZip = () => {
    if (!plan) return;
    setZipError(null);
    setWriting(true);
    void writeZip({
      onKept: () => setKeptFor(plan),
      write: async (signal) => {
        const { writeBrowserMsu1PackZip } = await import("../../platform/browser/browser-msu1-api.ts");
        return writeBrowserMsu1PackZip({ plan, signal });
      },
    })
      .catch((error: unknown) => setZipError(getErrorMessage(error)))
      .finally(() => setWriting(false));
  };

  // The download tap MUST be its own tap (#1893): the write's tap is too old for an iOS share sheet.
  const downloadZip = () => {
    if (writtenZip) void saveKeptZip(writtenZip).catch((error: unknown) => setZipError(getErrorMessage(error)));
  };

  const busy = disabled || writing || planState.status === "reading";
  const zipButton = writtenZip ? (
    <button
      className="btn primary slim weave-share"
      disabled={disabled}
      id="rom-weaver-msu1-download"
      onClick={downloadZip}
      type="button"
    >
      <Download aria-hidden="true" />
      {localizer.message("ui.msu1.downloadAgain", { fileName: writtenZip.fileName })}
    </button>
  ) : (
    <button
      className="btn primary slim weave-share"
      disabled={busy || !plan}
      id="rom-weaver-msu1-zip"
      onClick={createZip}
      type="button"
    >
      <Download aria-hidden="true" />
      {localizer.message(writing ? "ui.msu1.working" : "ui.msu1.download")}
    </button>
  );
  return (
    <SecondaryOutputJob
      id="rom-weaver-msu1-job"
      label={{ full: localizer.message("ui.result.msu1"), short: "MSU-1" }}
      title={localizer.message("ui.msu1.title")}
    >
      <p>{localizer.message("ui.msu1.description", { name: romName || "…" })}</p>
      <PackPickers disabled={busy} onFiles={pickFiles} />
      {files.length && !romName ? <Notice level="warn">{localizer.message("ui.msu1.needsName")}</Notice> : null}
      {files.length ? (
        <button type="button" className="btn slim ghost" disabled={busy} onClick={() => pickFiles([])}>
          {localizer.message("ui.test.msu1.remove")}
        </button>
      ) : null}
      <PlanStatus state={planState} />
      {zipError ? (
        <Notice copyDetails level="error">
          {zipError}
        </Notice>
      ) : null}
      {zipButton}
    </SecondaryOutputJob>
  );
};
