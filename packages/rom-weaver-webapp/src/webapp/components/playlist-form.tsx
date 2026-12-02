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
import type { PlaylistLayout } from "../../wasm/generated/rom-weaver-rust-types.d.ts";
import { useAgentWorkflow } from "../agent/workflow-registry.ts";
import { getGameName, isAbort, isAllAtTop, resolveFormat } from "../playlist-planning.ts";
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

/** An error from the form, which the user can dismiss. */
const ErrorNotice = ({ error, onDismiss }: { error: string; onDismiss: () => void }) =>
  error ? (
    <Notice level="error" onDismiss={onDismiss}>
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

/** The run's progress while an action writes: the ZIP with its percent and a cancel, or a rename or save with no percent. */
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

/** Runs one action at a time, keeping what it is doing, its error, and its notice. */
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

/** What the page shows of the discs: a card per listed disc with its size, and the tracks that go with each. */
const usePlaylistDiscs = (
  source: PlaylistSource | null,
  plan: BrowserPlaylistPlan | null,
  survey: BrowserPlaylistPlan | null,
) => {
  const discPaths = useMemo(() => new Set((survey?.discs ?? []).map((disc) => disc.path)), [survey]);
  const companions = usePlaylistCompanions(source?.files, discPaths);
  const discs = useMemo<PlaylistDisc[]>(() => {
    const sizes = new Map((source?.files ?? []).map((entry) => [entry.path, entry.file.size]));
    return (plan?.discs ?? []).map((disc) => {
      const paths = [disc.path, ...(companions.get(disc.path) ?? []).map((track) => track.path)];
      return { bytes: paths.reduce((total, path) => total + (sizes.get(path) ?? 0), 0), path: disc.path };
    });
  }, [companions, plan, source]);
  return { companions, discs };
};

const PlaylistForm = ({ onSessionChange, pageDrop }: PlaylistFormProps) => {
  const localizer = useUiLocalizer();
  const { busy, busyRef, done, error: actionError, runAction, setDone, setError: setActionError } = useBusyAction();
  const [canWriteFolders, setCanWriteFolders] = useState(false);
  const [source, setSource] = useState<PlaylistSource | null>(null);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [dismissedRefusal, setDismissedRefusal] = useState("");
  const [name, setName] = useState("");
  const [rename, setRename] = useState(true);
  const [layout, setLayout] = useState<PlaylistLayout>("flat");
  const [compress, setCompress] = useState(true);
  const [chosenFormat, setChosenFormat] = useState<PlaylistFormat>("zip");
  const nameProblem = checkGameName(name);
  const canRename = canWriteFolders && !!source?.directory;
  const typedName = nameProblem ? "" : name.trim();

  const planned = usePlaylistPlan({
    choices: { canRename, compress, format: chosenFormat, layout, rename },
    removed,
    source,
    typedName,
  });
  const { identification, identifiedName, outputPlan, outputReason, plan, planError, planning } = planned;
  const { companions, discs } = usePlaylistDiscs(source, plan, planned.survey);
  const error = actionError || planError;

  const { createZip, disposeZip, downloadZip, keptZip, writtenZip, zipAbortRef, zipPercent } = usePlaylistZip({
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

  /** Frees the written ZIP and the notice, as any change to the choices does. */
  const clearOutput = useCallback(() => {
    disposeZip();
    setDone("");
    setActionError("");
  }, [disposeZip, setActionError, setDone]);

  const listed = useMemo(() => (plan?.discs ?? []).map((disc) => disc.path), [plan]);
  const { addFiles, folderInputRef, openFolder, openFolderFiles, reloadFolder, removeDisc, replaceSource } =
    usePlaylistSource({
      busyRef,
      clearOutput,
      forgetSurvey: planned.forgetSurvey,
      listed,
      localizer,
      pageDrop,
      resetPlan: planned.resetPlan,
      runAction,
      setDismissedRefusal,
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

  useEffect(() => {
    // Read after hydration: the prerendered page cannot know the browser.
    setCanWriteFolders(canWritePlaylistFolders());
  }, []);
  useEffect(() => {
    onSessionChange(busy === "rename" || busy === "zip" || !!keptZip);
  }, [busy, keptZip, onSessionChange]);
  useEffect(() => {
    setWorkbenchActivity(
      PLAYLIST_ACTIVITY_KEY,
      getPlaylistActivity({ busy: !!busy, done, error, hasSource: !!source, localizer, planning }),
    );
  }, [busy, done, error, localizer, planning, source]);
  useEffect(() => () => setWorkbenchActivity(PLAYLIST_ACTIVITY_KEY, { state: "idle" }), []);
  // A click must ask for folder access while it still counts as a user action, so the writer loads before the click.
  useEffect(() => {
    if (canRename) void import("../../storage/browser/playlist-folder-write.ts");
  }, [canRename]);

  const format = resolveFormat({ canRename, format: chosenFormat }, plan);
  const locked = !!busy;
  const actionsReady = !!plan && !planning && !locked && !nameProblem;
  // A clash that stops the ZIP or the rename holds its action.
  const needsOutputPlan = format === "zip" || (format === "folder" && rename);
  const outputReady = actionsReady && (!needsOutputPlan || !!outputPlan);

  const folderTree = useMemo(
    () =>
      source?.folderName
        ? buildFolderTree({
            companions,
            files: source.files,
            folderName: source.folderName,
            leftOut: removed,
            listed,
            localizer,
          })
        : null,
    [companions, listed, localizer, removed, source],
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
      busy,
      compress,
      entries: plan?.entries ?? [],
      error: error || null,
      fileName: plan?.file_name ?? null,
      files: source?.files.length ?? 0,
      format,
      layout,
      planning,
      rename,
    }),
  });

  const refusedKey = planned.refused.join("\n");
  const nameNeeded = !plan && !!source && planError.includes(GAME_NAME_NEEDED);
  const errorNotice = <ErrorNotice error={error} onDismiss={() => setActionError("")} />;
  // Clearing the output first means a changed choice never leaves a ZIP written for the old one.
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
      rename={rename}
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
        folder={source?.folderName && folderTree ? { name: source.folderName, tree: folderTree } : null}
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
        strayFiles={
          source && !(plan || planning || source.folderName)
            ? source.files.map((entry) => ({ bytes: entry.file.size, path: entry.path }))
            : []
        }
      />
      {(plan && previewTree) || nameNeeded ? (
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
        <GhostSteps steps={[{ num: "0x02", title: localizer.message("ui.apply.outputOptions.output") }]} />
      )}
      {source ? errorNotice : null}
    </section>
  );
};

export { PlaylistForm };
export type { PlaylistFormProps };
