import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { setWorkbenchActivity } from "../../lib/activity-store.ts";
import { getErrorMessage } from "../../lib/errors.ts";
import type { BrowserPlaylistPlan } from "../../platform/browser/browser-playlist-api.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import { type FileProgressProps, Notice } from "../../public/react/components/ds/feedback.tsx";
import { GhostSteps } from "../../public/react/components/ds/ghost-steps.tsx";
import type { PageFileDrop } from "../../public/react/public-types.ts";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { canWritePlaylistFolders } from "../../storage/browser/playlist-folder-support.ts";
import { checkGameName, GAME_NAME_NEEDED } from "../../storage/browser/playlist-game-name.ts";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import type { PlaylistLayout } from "../../wasm/generated/rom-weaver-rust-types.d.ts";
import { useAgentWorkflow } from "../agent/workflow-registry.ts";
import {
  getGameName,
  getNumberedDiscs,
  isAbort,
  isAllAtTop,
  keepsEveryName,
  resolveFormat,
} from "../playlist-planning.ts";
import { buildFolderTree, buildOutputTree, type PlaylistFormat } from "../playlist-trees.ts";
import { usePlaylistCompanions } from "../use-playlist-companions.ts";
import { usePlaylistSaves } from "../use-playlist-folder-actions.ts";
import { usePlaylistPlan } from "../use-playlist-plan.ts";
import { type PlaylistSource, usePlaylistSource } from "../use-playlist-source.ts";
import { usePlaylistZip } from "../use-playlist-zip.ts";
import { type PlaylistDisc, PlaylistInputsStep } from "./playlist-inputs.tsx";
import { PlaylistOutputStep, PlaylistRunAction } from "./playlist-output.tsx";

const PLAYLIST_ACTIVITY_KEY = "playlist";

type PlaylistFormProps = {
  onSessionChange: (active: boolean) => void;
  pageDrop?: PageFileDrop | null;
};

type Busy = "open" | "save" | "rename" | "zip" | "download" | null;

type PlaylistActivityInput = {
  busy: boolean;
  planning: boolean;
  error: string;
  done: string;
  hasSource: boolean;
  localizer: Localizer;
};

const getPlaylistActivity = ({ busy, planning, error, done, hasSource, localizer }: PlaylistActivityInput) => {
  if (busy || planning) return { stage: localizer.message("ui.playlist.activityStage"), state: "running" } as const;
  if (error) return { state: "failed" } as const;
  if (done) return { stage: done, state: "done" } as const;
  if (hasSource) return { state: "ready" } as const;
  return { state: "idle" } as const;
};

/** An error from the form, which the user can dismiss. A missing game name is an entry to type, not a failure. */
const ErrorNotice = ({ error, onDismiss }: { error: string; onDismiss: () => void }) =>
  error ? (
    <Notice copyDetails={!error.includes(GAME_NAME_NEEDED)} level="error" onDismiss={onDismiss}>
      {error}
    </Notice>
  ) : null;

type ProgressInput = {
  busy: Busy;
  localizer: Localizer;
  plan: BrowserPlaylistPlan | null;
  zipPercent: number | null;
  onCancel: () => void;
};

/** The run's progress while an action writes. A ZIP shows a percent and a cancel; a rename or save has no percent. */
const getProgress = ({ busy, localizer, onCancel, plan, zipPercent }: ProgressInput): FileProgressProps | undefined => {
  if (busy === "zip") {
    return {
      label: localizer.message("ui.playlist.zipCreating", { fileName: `${getGameName(plan)}.zip` }),
      onCancel,
      percent: zipPercent,
      value: typeof zipPercent === "number" ? `${Math.round(zipPercent)}%` : "",
    };
  }
  if (busy === "rename" || busy === "save") {
    const label = localizer.message(busy === "rename" ? "ui.playlist.renamingDiscs" : "ui.playlist.saving");
    return { indeterminate: true, label };
  }
  return undefined;
};

/** Runs one action at a time, keeping its current action, error, and notice. */
const useBusyAction = () => {
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const busyRef = useRef(false);
  const runAction = useCallback(async (kind: NonNullable<Busy>, action: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(kind);
    setError("");
    setDone("");
    try {
      await action();
    } catch (cause) {
      if (!isAbort(cause)) setError(getErrorMessage(cause));
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }, []);
  return { busy, busyRef, done, error, runAction, setDone, setError };
};

type PlaylistDiscsInput = {
  outputPlan: BrowserPlaylistPlan | null;
  plan: BrowserPlaylistPlan | null;
  source: PlaylistSource | null;
  survey: BrowserPlaylistPlan | null;
};

/** What the page shows of the discs. Each listed disc gets a card with its size and its tracks. */
const usePlaylistDiscs = ({ outputPlan, plan, source, survey }: PlaylistDiscsInput) => {
  const discPaths = useMemo(() => new Set((survey?.discs ?? []).map((disc) => disc.path)), [survey]);
  const companions = usePlaylistCompanions(source?.files, discPaths);
  const discs = useMemo<PlaylistDisc[]>(() => {
    const sizes = new Map((source?.files ?? []).map((entry) => [entry.path, entry.file.size]));
    return getNumberedDiscs(plan, outputPlan).map((disc) => {
      const paths = [disc.path, ...(companions.get(disc.path) ?? []).map((track) => track.path)];
      return { ...disc, bytes: paths.reduce((total, path) => total + (sizes.get(path) ?? 0), 0) };
    });
  }, [companions, outputPlan, plan, source]);
  return { companions, discs };
};

type PlaylistReport = {
  busy: Busy;
  done: string;
  error: string;
  hasSource: boolean;
  /** Whether a written ZIP waits for its download. */
  holdsZip: boolean;
  localizer: Localizer;
  planning: boolean;
  onSessionChange: (active: boolean) => void;
};

/** Tells the page when leaving would lose work. Tells the workbench what the form is doing. */
const usePlaylistReport = ({
  busy,
  done,
  error,
  hasSource,
  holdsZip,
  localizer,
  onSessionChange,
  planning,
}: PlaylistReport) => {
  useEffect(() => {
    onSessionChange(busy === "rename" || busy === "zip" || holdsZip);
  }, [busy, holdsZip, onSessionChange]);
  useEffect(() => {
    setWorkbenchActivity(PLAYLIST_ACTIVITY_KEY, {
      ...getPlaylistActivity({ busy: !!busy, done, error, hasSource, localizer, planning }),
      tool: "playlist",
    });
  }, [busy, done, error, hasSource, localizer, planning]);
  useEffect(() => () => setWorkbenchActivity(PLAYLIST_ACTIVITY_KEY, { state: "idle" }), []);
};

/** Whether the browser can change files in a folder. It is read after hydration: the prerendered page cannot know the browser. */
const useCanWriteFolders = () => {
  const [canWriteFolders, setCanWriteFolders] = useState(false);
  useEffect(() => {
    setCanWriteFolders(canWritePlaylistFolders());
  }, []);
  return canWriteFolders;
};

/** Loads the folder writer before a click. The folder access prompt MUST run inside the click's user action. */
const usePreloadFolderWriter = (canRename: boolean) => {
  useEffect(() => {
    if (canRename) void import("../../storage/browser/playlist-folder-write.ts");
  }, [canRename]);
};

/** The loose files to list one by one while they make no playlist. Each has a button to take it out. */
const getStrayFiles = (source: PlaylistSource | null, shown: { plan: boolean; planning: boolean }) =>
  source && !(shown.plan || shown.planning || source.folderName)
    ? source.files.map((entry) => ({ bytes: entry.file.size, path: entry.path }))
    : [];

type PlaylistTreesInput = {
  companions: ReturnType<typeof usePlaylistCompanions>;
  format: PlaylistFormat;
  discNumbers: ReadonlyMap<string, number>;
  localizer: Localizer;
  outputPlan: BrowserPlaylistPlan | null;
  plan: BrowserPlaylistPlan | null;
  removed: ReadonlySet<string>;
  source: PlaylistSource | null;
};

/** The opened folder as it is, and what the chosen format will save. */
const usePlaylistTrees = ({
  companions,
  format,
  discNumbers,
  localizer,
  outputPlan,
  plan,
  removed,
  source,
}: PlaylistTreesInput) => {
  const folderTree = useMemo(
    () =>
      source?.folderName
        ? buildFolderTree({
            companions,
            files: source.files,
            folderName: source.folderName,
            leftOut: removed,
            discNumbers,
            localizer,
          })
        : null,
    [companions, discNumbers, localizer, removed, source],
  );
  const previewTree = useMemo(
    () =>
      plan &&
      buildOutputTree({
        files: source?.files ?? [],
        folderName: source?.folderName ?? null,
        format,
        localizer,
        outputPlan,
        plan,
      }),
    [format, localizer, outputPlan, plan, source],
  );
  const folder = source?.folderName && folderTree ? { name: source.folderName, tree: folderTree } : null;
  return { folder, previewTree };
};

/** The lines of the playlist the format saves. A .m3u saves the plain one; the ZIP and folder save their own. */
const getEntries = (format: PlaylistFormat, plan: BrowserPlaylistPlan | null, outputPlan: BrowserPlaylistPlan | null) =>
  (format === "m3u" ? plan : outputPlan)?.entries ?? plan?.entries ?? [];

type PlaylistAgentInput = {
  actionsReady: boolean;
  busy: Busy;
  compress: boolean;
  createZip: () => void;
  downloadZip: () => void;
  error: string;
  fileCount: number;
  format: PlaylistFormat;
  layout: PlaylistLayout;
  outputPlan: BrowserPlaylistPlan | null;
  outputReady: boolean;
  plan: BrowserPlaylistPlan | null;
  planning: boolean;
  rename: boolean;
  writtenZip: PublicOutput | null;
};

/** What an agent can read of the form and do with it. */
const usePlaylistAgent = (input: PlaylistAgentInput) => {
  const { actionsReady, createZip, downloadZip, format, outputReady, writtenZip } = input;
  useAgentWorkflow(PLAYLIST_ACTIVITY_KEY, {
    actions: {
      createZip: {
        description:
          "Write a ZIP of the playlist and the discs, renamed, arranged, and compressed as the page's Rename, Discs, and Layout choices say. The browser then saves it; call downloadZip if it did not.",
        enabled: outputReady && format === "zip",
        execute: () => createZip(),
      },
      downloadZip: {
        description:
          "Save the ZIP that createZip wrote, with a tap of its own, when the browser did not save it after the write.",
        enabled: actionsReady && !!writtenZip,
        execute: () => downloadZip(),
      },
    },
    getState: () => ({
      busy: input.busy,
      compress: input.compress,
      entries: getEntries(format, input.plan, input.outputPlan),
      error: input.error || null,
      fileName: input.plan?.file_name ?? null,
      files: input.fileCount,
      format,
      layout: input.layout,
      planning: input.planning,
      rename: input.rename,
    }),
  });
};

type ReadinessInput = {
  format: PlaylistFormat;
  locked: boolean;
  nameProblem: ReturnType<typeof checkGameName>;
  outputPlan: BrowserPlaylistPlan | null;
  plan: BrowserPlaylistPlan | null;
  planning: boolean;
  rename: boolean;
};

const getReadiness = ({ format, locked, nameProblem, outputPlan, plan, planning, rename }: ReadinessInput) => {
  const actionsReady = !!plan && !planning && !locked && !nameProblem;
  // Without an output plan, the ZIP or rename action waits.
  const needsOutputPlan = format === "zip" || (format === "folder" && rename);
  return { actionsReady, outputReady: actionsReady && (!needsOutputPlan || !!outputPlan) };
};

type OutputStepInput = {
  hasPreview: boolean;
  plan: BrowserPlaylistPlan | null;
  planError: string;
  source: PlaylistSource | null;
};

/** The output step opens for a plan with a preview. With no plan, it opens only to ask for a missing game name. */
const showsOutputStep = ({ hasPreview, plan, planError, source }: OutputStepInput) =>
  plan ? hasPreview : !!source && planError.includes(GAME_NAME_NEEDED);

/** The typed name, empty while it cannot name a file, and why it cannot. */
const readTypedName = (name: string) => {
  const typedNameProblem = checkGameName(name);
  return { typedName: typedNameProblem ? "" : name.trim(), typedNameProblem };
};

/**
 * Why the name cannot be written into the picked folder; null for the other formats.
 * The plan shortens names to fit, so their length is no problem here.
 */
const checkFolderName = (format: PlaylistFormat, name: string) => {
  if (format !== "folder") return null;
  const problem = checkGameName(name, { inFolder: true });
  return problem === "length" ? null : problem;
};

const PlaylistForm = ({ onSessionChange, pageDrop }: PlaylistFormProps) => {
  const localizer = useUiLocalizer();
  const { busy, busyRef, done, error: actionError, runAction, setDone, setError: setActionError } = useBusyAction();
  const canWriteFolders = useCanWriteFolders();
  const [source, setSource] = useState<PlaylistSource | null>(null);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [dismissedRefusal, setDismissedRefusal] = useState("");
  const [name, setName] = useState("");
  const [rename, setRename] = useState(true);
  const [layout, setLayout] = useState<PlaylistLayout>("flat");
  const [compress, setCompress] = useState(true);
  const [chosenFormat, setChosenFormat] = useState<PlaylistFormat>("zip");
  const { typedName, typedNameProblem } = readTypedName(name);
  const canRename = canWriteFolders && !!source?.directory;

  const planned = usePlaylistPlan({
    choices: { canRename, compress, format: chosenFormat, layout, rename },
    removed,
    source,
    typedName,
  });
  const { identification, identifiedName, outputPlan, outputReason, plan, planError, planning } = planned;
  const { companions, discs } = usePlaylistDiscs({ outputPlan, plan, source, survey: planned.survey });
  const error = actionError || planError;

  const { createZip, disposeZip, downloadZip, forgetZip, keptZip, writtenZip, zipAbortRef, zipPercent } =
    usePlaylistZip({
      compress,
      files: source?.files,
      gameName: getGameName(plan),
      layout,
      localizer,
      plan,
      rename,
      runAction,
      setDone,
    });

  /** Clears the written output and the notice, as any change to the choices does. */
  const clearOutput = useCallback(() => {
    forgetZip();
    setDone("");
    setActionError("");
  }, [forgetZip, setActionError, setDone]);

  const discNumbers = useMemo(() => new Map(discs.map((disc) => [disc.path, disc.number])), [discs]);
  const { addFiles, folderInputRef, openFolder, openFolderFiles, reloadFolder, removeDisc, replaceSource } =
    usePlaylistSource({
      busyRef,
      clearOutput,
      companions,
      disposeZip,
      forgetSurvey: planned.forgetSurvey,
      localizer,
      pageDrop,
      resetPlan: planned.resetPlan,
      runAction,
      setDismissedRefusal,
      setError: setActionError,
      setRemoved,
      setSource,
      source,
    });
  const { downloadPlaylist, renameDiscs, saveToFolder } = usePlaylistSaves({
    localizer,
    onRenamed: () => setRename(false),
    outputPlan,
    plan,
    reloadFolder,
    runAction,
    setDone,
    source,
  });

  usePlaylistReport({
    busy,
    done,
    error,
    hasSource: !!source,
    holdsZip: !!keptZip,
    localizer,
    onSessionChange,
    planning,
  });
  usePreloadFolderWriter(canRename);

  const format = resolveFormat({ canRename, format: chosenFormat }, plan);
  const nameProblem = typedNameProblem ?? checkFolderName(format, typedName || identifiedName || getGameName(plan));
  const locked = !!busy;
  const { actionsReady, outputReady } = getReadiness({
    format,
    locked,
    nameProblem,
    outputPlan,
    plan,
    planning,
    rename,
  });
  const { folder, previewTree } = usePlaylistTrees({
    companions,
    format,
    discNumbers,
    localizer,
    outputPlan,
    plan,
    removed,
    source,
  });

  usePlaylistAgent({
    actionsReady,
    busy,
    compress,
    createZip,
    downloadZip,
    error,
    fileCount: source?.files.length ?? 0,
    format,
    layout,
    outputPlan,
    outputReady,
    plan,
    planning,
    rename,
    writtenZip,
  });

  const refusedKey = planned.refused.join("\n");
  const errorNotice = (
    <ErrorNotice
      error={error}
      onDismiss={() => {
        setActionError("");
        planned.clearPlanError();
      }}
    />
  );
  // Hide the output first, so a ZIP is not offered for choices that have changed.
  const changeChoice =
    <Value,>(set: (value: Value) => void) =>
    (value: Value) => {
      clearOutput();
      set(value);
    };

  const action = plan ? (
    <PlaylistRunAction
      format={format}
      onCreateZip={createZip}
      onDownloadPlaylist={downloadPlaylist}
      onDownloadZip={downloadZip}
      onRenameDiscs={renameDiscs}
      onSaveToFolder={saveToFolder}
      plan={plan}
      progress={getProgress({
        busy,
        localizer,
        onCancel: () => zipAbortRef.current?.abort(),
        plan,
        zipPercent,
      })}
      ready={outputReady}
      // Discs with their final names need no rename. Only the playlist is saved.
      rename={rename && !keepsEveryName(outputPlan)}
      writtenZip={writtenZip}
    />
  ) : null;

  return (
    <section className="panel" id="playlist-container">
      {/* Without a source there are no steps to report a failed folder pick in. */}
      {source ? null : errorNotice}
      <PlaylistInputsStep
        canRename={canRename}
        discs={discs}
        folder={folder}
        folderInputRef={folderInputRef}
        hasFiles={!!source}
        identification={identification}
        locked={locked}
        onCloseFolder={() => replaceSource(null)}
        onDismissRefused={() => setDismissedRefusal(refusedKey)}
        onFiles={addFiles}
        onFolderFiles={openFolderFiles}
        onOpenFolder={openFolder}
        onRemove={removeDisc}
        reading={!plan && planning}
        refused={refusedKey === dismissedRefusal ? [] : planned.refused}
        strayFiles={getStrayFiles(source, { plan: !!plan, planning })}
      />
      {showsOutputStep({ hasPreview: !!previewTree, plan, planError, source }) ? (
        <PlaylistOutputStep
          action={action}
          canSaveInFolder={!!plan && canRename && isAllAtTop(plan)}
          canWriteFolders={canWriteFolders}
          done={done}
          fault={!!error}
          name={name}
          nameProblem={nameProblem}
          onFormat={changeChoice(setChosenFormat)}
          onName={changeChoice(setName)}
          options={{
            compress,
            format,
            layout,
            locked,
            nameFromIdentify: !typedName && !!identifiedName,
            onCompress: changeChoice(setCompress),
            onLayout: changeChoice(setLayout),
            onRename: changeChoice(setRename),
            rename,
          }}
          plan={plan}
          reason={outputReason}
          reasonFromRename={planned.reasonFromRename}
          tree={previewTree}
          woven={!!done || !!writtenZip}
        />
      ) : (
        <GhostSteps steps={[{ num: "2", title: localizer.message("ui.apply.outputOptions.output") }]} />
      )}
      {source ? errorNotice : null}
    </section>
  );
};

export { PlaylistForm };
export type { PlaylistFormProps };
