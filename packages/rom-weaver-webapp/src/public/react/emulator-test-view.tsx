import { describeAgentSource, useAgentWorkflow } from "../../webapp/agent/workflow-registry.ts";
import { ArrowLeft, Maximize, Minimize, Music, Save, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Ref,
} from "react";
import {
  createProgressViewModel,
  createProgressViewModelFromEvent,
  formatByteSize,
  type ProgressViewModel,
} from "../../presentation/workflow-presentation.ts";
import {
  clearPendingTestSave,
  configureEmulatorSaveStorage,
  loadDroppedPs2MemoryCard,
  loadDroppedSram,
  PS2_MEMORY_CARD_ID,
  registerEmulatorSaveBridge,
  registerPs2MemoryCardBridge,
  readImportBytes,
  readPendingTestSaves,
  readPs2MemoryCard,
  setEmulatorSavePreview,
  stagePendingTestSave,
  type PendingTestSave,
} from "../../storage/browser/emulator-saves.ts";
import { bumpOfflineWarmupPriority } from "../../webapp/pwa/offline-warmup-client.ts";
import { resolveAssetUrl } from "./asset-url.ts";
import {
  addEntry,
  dismissClosedGameNotice,
  disposeEntry,
  finishMsu1Pack,
  prepareEntry,
  releaseLargeEntries,
  removeMsu1Pack,
  restartCurrentGameWithSave,
  setMsu1Files,
  useClosedGameName,
  useEmulatorSession,
  type EmulatorSessionEntry,
} from "./emulator-session-store.ts";
import { createEmulatorDocument, createEmulatorGameIdentity } from "./components/emulator-document.ts";
import { createEmulatorGameUrl, revokeEmulatorGameUrl } from "./emulator-game-urls.ts";
import { join } from "./components/ds/cx.ts";
import { FileProgress, Notice } from "./components/ds/feedback.tsx";
import { prefersReducedMotion } from "./components/ds/flat-transition.ts";
import { GhostSteps } from "./components/ds/ghost-steps.tsx";
import { ChecksumRow } from "./components/ds/checksum-list.tsx";
import { StepSection } from "./components/ds/layout.tsx";
import {
  SampleTutorial,
  SampleTutorialStart,
  type SampleTutorialStep,
  useGuidedSampleStart,
} from "./components/ds/sample-tutorial.tsx";
import { UnifiedDropZone } from "./components/ds/unified-drop-zone.tsx";
import { type LoadedEmulatorRom, loadEmulatorRom, releaseLoadedEmulatorRom } from "./components/emulator-load-rom.ts";
import {
  getEmulatorJsAspectRatio,
  getEmulatorJsCore,
  getSaveFileCore,
  emulatorAssetUrl,
  emulatorBiosUrl,
  hasFdsDiskSignature,
  hasWebgl2,
  fdsStartOf,
  isWiiPlatform,
  emulatorSystemZipUrl,
} from "./components/emulatorjs.ts";
import { getTestPlayerCore, isTabStationTooCore, tabStationTooUrl } from "./components/tabstationtoo.ts";
import { isSaveFileName } from "./drop-destination.ts";
import { ROM_FILE_EXTENSIONS } from "./file-classification.ts";
import { getFileInputAcceptAttributes } from "./file-input-accept.ts";
import {
  disposeEmulatorAudioContext,
  prepareEmulatorAudioContext,
  registerEmulatorStartRequestHandler,
} from "./emulator-audio-context.ts";
import { resolveGuidedSampleHref } from "./guided-sample-start.ts";
import { useRomWeaverAssetBaseUrl, useRomWeaverSettings, useUiLocalizer } from "./settings-context.tsx";
import { getErrorCode } from "../../presentation/errors.ts";
import { keepTestRom } from "../../storage/browser/kept-roms.ts";
import { KeptRomsPanel } from "./kept-roms-panel.tsx";
import { StorageFullRecovery } from "./storage-full-recovery.tsx";
import type { PageFileDrop } from "./public-types.ts";
import { usePageDropForwarder } from "./workflow-form-effects.ts";
import { WORKFLOW_GUIDES } from "./workflow-guides.ts";

const WEBGL2_ERROR = "EmulatorJS testing requires a browser with WebGL 2.";
const TEST_SAMPLE_ASSET = "hello-world.nes";
const isMsu1Sidecar = (file: File) => /\.(msu|pcm|msu1)$/i.test(file.name);

const getTestSampleTutorialSteps = (localizer: ReturnType<typeof useUiLocalizer>): readonly SampleTutorialStep[] => [
  {
    actions: [
      ["drop", localizer.message("ui.test.tutorial.chooseRom")],
      ["remove", localizer.message("ui.test.tutorial.unload")],
    ],
    body: localizer.message("ui.test.tutorial.load.body"),
    target: ".emulator-test-view .unified-drop-step",
    title: localizer.message("ui.test.tutorial.load.title"),
  },
  {
    actions: [["play", localizer.message("ui.test.tutorial.controls")]],
    body: localizer.message("ui.test.tutorial.play.body"),
    placement: "top",
    target: "#emulator-test-player",
    title: localizer.message("ui.test.tutorial.play.title"),
    tryIt: localizer.message("ui.test.tutorial.play.tryIt"),
  },
];

let localEntryCounter = 0;

const createLocalEntryId = (fileName: string) => {
  localEntryCounter += 1;
  return `local-${Date.now()}-${localEntryCounter}-${fileName}`;
};

type EmulatorError = { blocksPlayer?: boolean; code?: string; detail: string; summary: string };

const errorFields = (reason: unknown, fallback: string) => ({
  code: getErrorCode(reason),
  detail: reason instanceof Error && reason.message.trim() ? reason.message : fallback,
});

const isCoarsePointer = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(pointer: coarse)").matches;

const progressValue = (progress: ProgressViewModel) => {
  if (progress.throughputText) return progress.throughputText;
  return progress.percent === null ? "working" : `${progress.percent}%`;
};

const hasActiveUserGesture = () => typeof navigator !== "undefined" && navigator.userActivation?.isActive === true;

/** The FDS start of the shown game, once its bytes are checked. */
const currentFdsStart = (
  game: { fileName?: string; platform?: string } | null | undefined,
  blob: Blob | null | undefined,
  fdsBytes: { blob: Blob; isFds: boolean } | null,
) => (blob && game && fdsBytes?.blob === blob ? fdsStartOf(game, fdsBytes.isFds) : undefined);

/**
 * A save dropped with a ROM goes into the game (`romSave`). TabStationToo loads only PS2 memory cards, so it
 * holds any other save for a later ROM (`heldDrop`).
 */
const routeDroppedSave = async (
  core: string,
  save: File | undefined,
): Promise<{ heldDrop?: PendingTestSave; romSave?: File }> => {
  if (!save) return {};
  if (!isTabStationTooCore(core) || getSaveFileCore(save.name) === core) return { romSave: save };
  return { heldDrop: await stagePendingTestSave({ data: save, fileName: save.name, slot: "dropped" }) };
};

type SaveLoadMessage = { gameId?: unknown; kind?: unknown; source?: unknown; type?: unknown } | null;

/** Whether the player loaded the save it was started with, from a message an EmulatorJS document or TabStationToo posts. */
const saveLoadOutcome = (message: SaveLoadMessage, saveId: string): "failed" | "loaded" | undefined => {
  if (message?.type === "tabstationtoo:card-loaded") return "loaded";
  if (message?.type === "tabstationtoo:card-failed") return "failed";
  if (message?.source !== "rom-weaver-emulator" || message.gameId !== saveId) return undefined;
  if (message.kind === "sram-loaded") return "loaded";
  return message.kind === "sram-load-failed" ? "failed" : undefined;
};

type EmulatorTestViewProps = {
  /** False while another workflow tab is shown; the running game pauses until the view returns. */
  active?: boolean;
  /** Files dropped on the page or routed here from another tab. */
  pageDrop?: PageFileDrop | null;
};

type PlayerFrameProps = {
  biosUrl: string | undefined;
  /** The PS2 memory card TabStationToo plugs in. */
  cardUrl: string | undefined;
  core: string;
  dataUrl: string;
  emulatorJsRef: Ref<HTMLIFrameElement>;
  fileName: string;
  gameUrl: string;
  identity: ReturnType<typeof createEmulatorGameIdentity>;
  msu1Files: Readonly<Record<string, string>> | undefined;
  /** TabStationToo listens for messages only after its deferred app.js has run, which `load` follows. */
  onTabStationTooLoad: () => void;
  tabStationTooRef: Ref<HTMLIFrameElement>;
};

/** The Test player: TabStationToo's own page for PS2 discs, else an EmulatorJS document for the core. */
const PlayerFrame = (props: PlayerFrameProps) =>
  isTabStationTooCore(props.core) ? (
    <iframe
      allow="autoplay; fullscreen; gamepad"
      allowFullScreen
      onLoad={props.onTabStationTooLoad}
      ref={props.tabStationTooRef}
      src={tabStationTooUrl(props.gameUrl, props.fileName, props.cardUrl)}
      title={`TabStationToo test for ${props.fileName}`}
    />
  ) : (
    <iframe
      allow="autoplay; fullscreen; gamepad"
      allowFullScreen
      ref={props.emulatorJsRef}
      referrerPolicy="no-referrer"
      srcDoc={createEmulatorDocument(props.dataUrl, props.gameUrl, props.identity.gameName, props.core, {
        gameId: props.identity.gameId,
        saveId: props.identity.saveId,
        gameLabel: props.fileName,
        biosUrl: props.biosUrl,
        systemZipUrl: emulatorSystemZipUrl(props.core),
        msu1Files: props.msu1Files,
      })}
      title={`EmulatorJS test for ${props.fileName}`}
    />
  );

const EmulatorTestView = ({ active = true, pageDrop }: EmulatorTestViewProps) => {
  const { currentGameId, entries } = useEmulatorSession();
  const closedGameName = useClosedGameName();
  const assetBaseUrl = useRomWeaverAssetBaseUrl();
  const localizer = useUiLocalizer();
  const settings = useRomWeaverSettings();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const msu1InputRef = useRef<HTMLInputElement>(null);
  const loadAbortControllerRef = useRef<AbortController | null>(null);
  const lastPickedRomRef = useRef<File | undefined>(undefined);
  const sampleAbortControllerRef = useRef<AbortController | null>(null);
  const playerFrameRef = useRef<HTMLDivElement>(null);
  const fullscreenDialogRef = useRef<HTMLDialogElement>(null);
  const pendingReadRevisionRef = useRef(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<EmulatorError | null>(null);
  const [loadProgress, setLoadProgress] = useState<ProgressViewModel | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [sampleError, setSampleError] = useState("");
  const [keepNotice, setKeepNotice] = useState("");
  const keptFilesRef = useRef(new WeakSet<File>());
  const playbackDisposersRef = useRef(new WeakMap<File, () => Promise<void>>());
  const keepingEnabledRef = useRef(settings.keepTestedRomsEnabled === true);
  keepingEnabledRef.current = settings.keepTestedRomsEnabled === true;
  const [sampleLoading, setSampleLoading] = useState(false);
  const [sampleTutorialActive, setSampleTutorialActive] = useState(false);
  const [pendingSave, setPendingSave] = useState<PendingTestSave>();
  // The game whose dropped save plays as a preview, so its in-game progress is not stored.
  const [previewOnlyGameId, setPreviewOnlyGameId] = useState<string>();
  const [ignoredSaves, setIgnoredSaves] = useState<{ names: string[]; used: string }>();
  const [saveLoadResult, setSaveLoadResult] = useState<{
    gameName: string;
    revision: number;
    status: "loaded" | "failed";
  }>();
  const [fullscreen, setFullscreen] = useState(false);
  const [pseudoFullscreen, setPseudoFullscreen] = useState(false);
  const currentGame = entries.find((entry) => entry.id === currentGameId) || null;
  const currentIdentity = useMemo(
    () =>
      currentGame?.checksum
        ? createEmulatorGameIdentity({
            checksum: currentGame.checksum,
            core: currentGame.core,
            fileName: currentGame.fileName,
          })
        : null,
    [currentGame],
  );
  const saveId = currentIdentity?.saveId;
  const pendingMsu1Files = currentGame?.pendingMsu1Files;
  const msu1Pack = currentGame?.msu1Pack;
  useEffect(() => {
    if (!(currentGameId && pendingMsu1Files && saveId)) return;
    const abort = new AbortController();
    void (async () => {
      try {
        const { planBrowserMsu1Pack } = await import("../../platform/browser/browser-msu1-api.ts");
        const pack = await planBrowserMsu1Pack({ files: pendingMsu1Files, name: saveId, signal: abort.signal });
        if (abort.signal.aborted || !finishMsu1Pack(currentGameId, pendingMsu1Files, pack)) await pack.dispose();
      } catch (reason) {
        if (abort.signal.aborted || !finishMsu1Pack(currentGameId, pendingMsu1Files)) return;
        setError({
          ...errorFields(reason, localizer.message("ui.test.msu1.readFailed")),
          summary: localizer.message("ui.test.msu1.failed"),
        });
      }
    })();
    return () => abort.abort();
  }, [currentGameId, localizer, pendingMsu1Files, saveId]);
  useEffect(() => {
    setKeepNotice("");
    if (!currentGame?.originalFile || currentGame.source !== "local" || !saveId) return;
    const file = currentGame.originalFile;
    let current = true;
    const started = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow || !keepingEnabledRef.current) return;
      const data = event.data as { source?: string; kind?: string; gameId?: string } | null;
      if (data?.source !== "rom-weaver-emulator" || data.kind !== "game-started" || data.gameId !== saveId) return;
      if (keptFilesRef.current.has(file)) return;
      keptFilesRef.current.add(file);
      void keepTestRom(saveId, file)
        .then(() => {
          window.dispatchEvent(new Event("rom-weaver-kept-roms-changed"));
        })
        .catch((reason: unknown) => {
          if (current) setKeepNotice(String(reason));
        });
    };
    window.addEventListener("message", started);
    return () => {
      current = false;
      window.removeEventListener("message", started);
    };
  }, [currentGame, saveId]);
  const loadedGameRef = useRef<
    { game: EmulatorSessionEntry; identity: NonNullable<typeof currentIdentity> } | undefined
  >(undefined);
  loadedGameRef.current = currentGame && currentIdentity ? { game: currentGame, identity: currentIdentity } : undefined;
  const registerPlayerFrame = useCallback(
    (frame: HTMLIFrameElement | null) => {
      iframeRef.current = frame;
      if (!(frame && saveId)) return undefined;
      const unregister = registerEmulatorSaveBridge(frame, saveId);
      return () => {
        unregister();
        iframeRef.current = null;
      };
    },
    [saveId],
  );
  const registerTabStationTooFrame = useCallback((frame: HTMLIFrameElement | null) => {
    iframeRef.current = frame;
    if (!frame) return undefined;
    const unregister = registerPs2MemoryCardBridge(frame);
    return () => {
      unregister();
      iframeRef.current = null;
    };
  }, []);
  const currentGameName = currentIdentity?.gameName;
  const dataUrl = emulatorAssetUrl("emulatorjs/data/");

  useEffect(() => {
    // The test view is about to pull EmulatorJS assets; move them to the front
    // of the offline warm-up so its low-priority queue works for, not against,
    // this session.
    bumpOfflineWarmupPriority({ kind: "emulatorjs" });
  }, []);

  useEffect(() => {
    if (!active) return;
    let current = true;
    const revision = pendingReadRevisionRef.current;
    void readPendingTestSaves()
      .then(([save]) => {
        if (current && revision === pendingReadRevisionRef.current) setPendingSave(save);
      })
      .catch((reason) => {
        if (current && revision === pendingReadRevisionRef.current) {
          setError({
            ...errorFields(reason, "The saved upload could not be read."),
            summary: "Could not load the saved upload.",
          });
        }
      });
    return () => {
      current = false;
    };
  }, [active]);

  useLayoutEffect(() => {
    configureEmulatorSaveStorage(settings.emulatorSaveStorageEnabled !== false);
  }, [settings.emulatorSaveStorageEnabled]);

  useEffect(
    () =>
      registerEmulatorStartRequestHandler((requestedGameName) => {
        if (!currentIdentity || (requestedGameName && requestedGameName !== currentIdentity.gameName)) return false;
        if (!prepareEmulatorAudioContext(currentIdentity.gameName)) return false;
        const startButton = iframeRef.current?.contentDocument?.querySelector<HTMLElement>(".ejs_start_button");
        startButton?.click();
        return true;
      }),
    [currentIdentity],
  );

  useEffect(() => {
    if (!currentGameName) return undefined;
    return () => disposeEmulatorAudioContext(currentGameName);
  }, [currentGameName]);

  const sendCurrentVisibilityRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    if (!currentIdentity) return undefined;
    const sendVisibility = (kind: "visibility-pause" | "visibility-resume") => {
      iframeRef.current?.contentWindow?.postMessage(
        { gameId: currentIdentity.saveId, kind, source: "rom-weaver-emulator" },
        "*",
      );
    };
    const hidden = () => document.hidden || !active;
    const handleVisibilityChange = () => sendVisibility(hidden() ? "visibility-pause" : "visibility-resume");
    document.addEventListener("visibilitychange", handleVisibilityChange);
    sendCurrentVisibilityRef.current = handleVisibilityChange;
    // Leaving for another workflow tab hides the panel without a visibility
    // event, so the active flip drives the same pause/resume the tab switch does.
    handleVisibilityChange();
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, [currentIdentity, active]);

  useEffect(() => {
    if (!currentGame) return;
    if (hasWebgl2()) return;
    setError({
      blocksPlayer: true,
      detail: "Enable hardware acceleration, or use a browser that supports WebGL 2.",
      summary: WEBGL2_ERROR,
    });
  }, [currentGame]);

  // Each mount gets its own object URL: EmulatorJS revokes the game URL it is
  // handed after reading it, so a URL stored on the entry would be dead by the
  // second play.
  const currentBlob = currentGame?.blob || null;
  const savePreviewRevision = currentGame?.savePreviewRevision ?? 0;
  useEffect(() => {
    if (!currentIdentity) return undefined;
    if (!savePreviewRevision) return undefined;
    const handleSaveLoad = (event: MessageEvent<unknown>) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      if (!event.data || typeof event.data !== "object") return;
      const status = saveLoadOutcome(event.data as SaveLoadMessage, currentIdentity.saveId);
      if (!status) return;
      setSaveLoadResult({ gameName: currentIdentity.gameName, revision: savePreviewRevision, status });
    };
    window.addEventListener("message", handleSaveLoad);
    return () => window.removeEventListener("message", handleSaveLoad);
  }, [currentIdentity, savePreviewRevision]);
  const saveLoadStatus =
    saveLoadResult?.gameName === currentIdentity?.gameName && saveLoadResult?.revision === savePreviewRevision
      ? saveLoadResult.status
      : undefined;
  const playerName = isTabStationTooCore(currentGame?.core) ? "TabStationToo" : "EmulatorJS";
  let saveLoadMessage = `Waiting for ${playerName} to load the save bytes.`;
  if (saveLoadStatus === "loaded") {
    saveLoadMessage =
      previewOnlyGameId === currentGame?.id
        ? "Save loaded and game restarted as a preview: progress in it is not stored. Import it in Saves & storage to keep it."
        : "Save loaded and game restarted. Check the game's Continue menu.";
  } else if (saveLoadStatus === "failed") {
    saveLoadMessage = `${playerName} could not load the save bytes. Try a save made by this game.`;
  }
  const [gameUrlState, setGameUrlState] = useState<{
    blob: Blob;
    msu1Files?: Record<string, string>;
    pack: typeof msu1Pack;
    revision: number;
    url: string;
  } | null>(null);
  useEffect(() => {
    if (pendingMsu1Files || !currentBlob || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
      setGameUrlState(null);
      return undefined;
    }
    const sidecars = msu1Pack?.plan.files.map(({ name }, index) => {
      const source = msu1Pack.sources[index];
      if (!source) throw new Error(`The planned MSU-1 file ${name} is missing its source.`);
      return { name, source };
    });
    const url = createEmulatorGameUrl(currentBlob);
    const msu1Files =
      sidecars && Object.fromEntries(sidecars.map(({ name, source }) => [`/${name}`, createEmulatorGameUrl(source)]));
    setGameUrlState({ blob: currentBlob, msu1Files, pack: msu1Pack, revision: savePreviewRevision, url });
    return () => {
      revokeEmulatorGameUrl(url);
      for (const source of Object.values(msu1Files ?? {})) revokeEmulatorGameUrl(source);
    };
  }, [currentBlob, msu1Pack, pendingMsu1Files, savePreviewRevision]);
  const gameUrl =
    !pendingMsu1Files &&
    gameUrlState?.blob === currentBlob &&
    gameUrlState.pack === msu1Pack &&
    gameUrlState.revision === savePreviewRevision
      ? gameUrlState.url
      : null;
  // Read again for each start, so a game restarted with a dropped card boots with it.
  const [ps2CardState, setPs2CardState] = useState<{ gameId: string; revision: number; url: string } | null>(null);
  const ps2GameId = currentGame && isTabStationTooCore(currentGame.core) ? currentGame.id : undefined;
  useEffect(() => {
    if (!ps2GameId) return undefined;
    let current = true;
    let url: string | undefined;
    void readPs2MemoryCard().then((bytes) => {
      if (!current) return;
      url = URL.createObjectURL(new Blob([bytes]));
      setPs2CardState({ gameId: ps2GameId, revision: savePreviewRevision, url });
    });
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [ps2GameId, savePreviewRevision]);
  const ps2CardUrl =
    ps2CardState?.gameId === ps2GameId && ps2CardState?.revision === savePreviewRevision ? ps2CardState.url : undefined;

  useEffect(() => {
    if (!currentGame || currentGame.blob || !currentGame.artifact) return;
    let cancelled = false;
    setPreparing(true);
    void prepareEntry(currentGame.id)
      .catch((reason) => {
        if (!cancelled) {
          setError({
            ...errorFields(reason, "The retained ROM could not be read."),
            summary: `Could not open ${currentGame.fileName}.`,
          });
          disposeEntry(currentGame.id);
        }
        return null;
      })
      .finally(() => {
        if (!cancelled) setPreparing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentGame]);

  useEffect(() => {
    if (typeof document === "undefined" || !pseudoFullscreen) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [pseudoFullscreen]);

  // Leaving the game must not strand the page in the pseudo-fullscreen state.
  useEffect(() => {
    if (!currentGame) setPseudoFullscreen(false);
  }, [currentGame]);

  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const handleFullscreenChange = () => setFullscreen(document.fullscreenElement === playerFrameRef.current);
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (typeof document === "undefined") return;
    const frame = playerFrameRef.current;
    // iOS WebKit exposes the Fullscreen API on <video> only, so requesting it on
    // the player throws and the button does nothing. Fall back to filling the
    // viewport ourselves there.
    if (!frame || typeof frame.requestFullscreen !== "function") {
      setPseudoFullscreen((active) => !active);
      return;
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
      return;
    }
    void frame.requestFullscreen().catch(() => undefined);
  }, []);

  const handleFiles = useCallback(
    async (
      files: File[],
      prepareAudio = true,
      save?: File,
      keepHeldSave = false,
      msu1Files?: File[],
    ): Promise<boolean> => {
      const file = files[0];
      if (!file || busy) return false;
      lastPickedRomRef.current = playbackDisposersRef.current.has(file) ? undefined : file;
      if (!hasWebgl2()) {
        setError({
          blocksPlayer: true,
          detail: "Enable hardware acceleration, or use a browser that supports WebGL 2.",
          summary: WEBGL2_ERROR,
        });
        return false;
      }
      loadAbortControllerRef.current?.abort();
      const abortController = new AbortController();
      loadAbortControllerRef.current = abortController;
      setBusy(true);
      setError(null);
      setLoadProgress(
        createProgressViewModel({
          fallbackLabel: `Preparing ${file.name}...`,
          hasProgress: true,
          percent: null,
          stage: "decompress",
        }),
      );
      // A loaded ROM can read from a stored file; whatever path skips the session entry frees it.
      let loadedRom: LoadedEmulatorRom | undefined;
      let adopted = false;
      try {
        releaseLargeEntries();
        const loaded = await loadEmulatorRom(file, file.name, {
          onProgress: (progress) => {
            if (abortController.signal.aborted || loadAbortControllerRef.current !== abortController) return;
            setLoadProgress(
              createProgressViewModelFromEvent(progress, {
                fallbackLabel: `Extracting ${file.name}...`,
                hasProgress: true,
              }),
            );
          },
          signal: abortController.signal,
        });
        loadedRom = loaded;
        if (abortController.signal.aborted || loadAbortControllerRef.current !== abortController) return false;
        if (loaded.blob.size === 0) {
          if (currentGameId) disposeEntry(currentGameId);
          setError({
            detail: "The file is empty (0 bytes). Choose a ROM that has data.",
            summary: `Cannot play ${loaded.fileName}.`,
          });
          return false;
        }
        const core = getTestPlayerCore(loaded.platform, loaded.fileName);
        if (!core) {
          // The new pick replaces the session even when it cannot play, so drop the previous game's player.
          if (currentGameId) disposeEntry(currentGameId);
          setError({
            detail: isWiiPlatform(loaded.platform)
              ? "Wii discs are not supported. Only GameCube discs can be played."
              : "No emulator core is available for this file. Choose a supported ROM.",
            summary: `Cannot play ${loaded.fileName}.`,
          });
          return false;
        }
        if (msu1Files?.length && core !== "snes") {
          setError({
            detail: localizer.message("ui.test.msu1.snesRequired"),
            summary: localizer.message("ui.test.msu1.failed"),
          });
        }
        const entry = {
          blob: loaded.blob,
          checksum: loaded.checksum,
          core,
          fileName: loaded.fileName,
          id: createLocalEntryId(loaded.fileName),
          platform: loaded.platform,
          ...(core === "snes" && msu1Files?.length ? { pendingMsu1Files: msu1Files } : {}),
          ...(loaded.release ? { releaseRom: loaded.release } : {}),
          sizeBytes: loaded.blob.size,
          ...(loaded.expandedSizeBytes === undefined ? {} : { expandedSizeBytes: loaded.expandedSizeBytes }),
          source: "local" as const,
          originalFile: file,
          ...(playbackDisposersRef.current.has(file)
            ? {
                artifact: {
                  dispose: async () => playbackDisposersRef.current.get(file)?.(),
                  getBlob: async () => loaded.blob,
                },
              }
            : {}),
        };
        const cancelled = () => abortController.signal.aborted || loadAbortControllerRef.current !== abortController;
        const held = await readPendingTestSaves();
        if (cancelled()) return false;
        pendingReadRevisionRef.current += 1;
        setPendingSave(held[0]);
        const { heldDrop, romSave } = await routeDroppedSave(core, save);
        // A held save names its system by platform (Save editor) or, for a raw drop, by file extension. One that
        // names neither yields to a save dropped with this ROM and to the guided sample.
        const heldFits = (candidate: PendingTestSave) => {
          const heldCore = candidate.platform
            ? getEmulatorJsCore(candidate.platform)
            : getSaveFileCore(candidate.fileName);
          const systemFits = heldCore
            ? heldCore === core
            : !(candidate.platform || romSave || keepHeldSave || isTabStationTooCore(core));
          return (
            systemFits && (!candidate.romSha1 || candidate.romSha1.toLowerCase() === loaded.checksum.toLowerCase())
          );
        };
        // A save dropped with the ROM wins; a fitting held save then stays held for a later load.
        const matched = romSave ? undefined : held.find(heldFits);
        // A save the visitor dropped is theirs to keep, so it is stored. The Save editor's copy stays a
        // preview: it is a test of an edit, not a replacement. The file is read before anything changes, so
        // an unreadable save fails the load without losing the held save.
        let droppedBytes: Uint8Array | undefined;
        if (matched) droppedBytes = matched.platform ? undefined : matched.bytes;
        else if (romSave) droppedBytes = await readImportBytes(romSave);
        if (cancelled()) return false;
        const identity = createEmulatorGameIdentity(entry);
        // Stored before the player mounts so it boots once, with the save already in place.
        const isPs2 = isTabStationTooCore(core);
        let droppedOutcome: "preview" | "stored" | undefined;
        if (droppedBytes) {
          droppedOutcome = isPs2
            ? await loadDroppedPs2MemoryCard(droppedBytes)
            : await loadDroppedSram(identity.saveId, droppedBytes, loaded.fileName);
        }
        if (cancelled()) return false;
        if (matched) await clearPendingTestSave(matched.slot);
        if (cancelled()) return false;
        if (prepareAudio) prepareEmulatorAudioContext(identity.gameName);
        const previewBytes =
          droppedOutcome === "preview" ? droppedBytes : matched?.platform ? matched.bytes : undefined;
        adopted = true;
        addEntry({ ...entry, ...(droppedBytes || previewBytes ? { savePreviewRevision: 1 } : {}) });
        // Replacing the current game with the same ROM clears that ROM's preview, so it is set after addEntry.
        if (previewBytes) setEmulatorSavePreview(isPs2 ? PS2_MEMORY_CARD_ID : identity.saveId, previewBytes);
        setPreviewOnlyGameId(droppedOutcome === "preview" ? entry.id : undefined);
        const remaining = heldDrop ?? held.find((candidate) => candidate !== matched);
        setPendingSave(remaining);
        const shown = held[0];
        const shownCore = shown?.platform
          ? getEmulatorJsCore(shown.platform)
          : shown && getSaveFileCore(shown.fileName);
        if (shown && shown !== matched && shownCore && !save) {
          setError({
            detail: shown.romSha1
              ? "Choose the ROM linked to the uploaded save."
              : "Choose a ROM for the save's game system.",
            summary: `${loaded.fileName} does not match ${shown.fileName}.`,
          });
        }
        return true;
      } catch (reason) {
        if (abortController.signal.aborted || loadAbortControllerRef.current !== abortController) return false;
        setError({
          ...errorFields(reason, "The ROM could not be prepared for the emulator."),
          summary: `Could not load ${file.name}.`,
        });
        return false;
      } finally {
        if (!adopted) releaseLoadedEmulatorRom(loadedRom);
        if (loadAbortControllerRef.current === abortController) {
          loadAbortControllerRef.current = null;
          setLoadProgress(null);
          setBusy(false);
        }
      }
    },
    [busy, currentGameId, localizer],
  );
  // A drop can carry a ROM and its battery save together; the save rides along with the ROM.
  // A save dropped alone waits for the next ROM, like a save the Save editor hands over. It survives a
  // reload only while save storage is on.
  const applySaveToCurrentGame = useCallback(
    async (save: File): Promise<boolean> => {
      const game = loadedGameRef.current?.game;
      const identity = loadedGameRef.current?.identity;
      // A false return holds the save for a later ROM; TabStationToo loads only PS2 memory cards.
      if (!(game?.core && identity) || busy) return false;
      const isPs2 = isTabStationTooCore(game.core);
      const saveCore = getSaveFileCore(save.name);
      if (isPs2 ? saveCore !== game.core : saveCore && saveCore !== game.core) return false;
      const bytes = await readImportBytes(save);
      const outcome = isPs2
        ? await loadDroppedPs2MemoryCard(bytes)
        : await loadDroppedSram(identity.saveId, bytes, game.fileName);
      if (loadedGameRef.current?.game.id !== game.id) return true;
      setPreviewOnlyGameId(outcome === "preview" ? game.id : undefined);
      restartCurrentGameWithSave(game.id);
      return true;
    },
    [busy],
  );
  const stageOrApplyDroppedSave = useCallback(
    (save: File) => {
      void (async () => {
        try {
          if (await applySaveToCurrentGame(save)) return;
          const staged = await stagePendingTestSave({ data: save, fileName: save.name, slot: "dropped" });
          pendingReadRevisionRef.current += 1;
          setPendingSave(staged);
        } catch (reason) {
          setError({
            ...errorFields(reason, "The save could not be loaded."),
            summary: `Could not load ${save.name}.`,
          });
        }
      })();
    },
    [applySaveToCurrentGame],
  );
  const attachDroppedMsu1 = useCallback(
    (msu1Files: File[]) => {
      if (currentGame?.core === "snes") {
        setError(null);
        setMsu1Files(currentGame.id, msu1Files);
        return;
      }
      setError({
        detail: localizer.message("ui.test.msu1.snesRequired"),
        summary: localizer.message("ui.test.msu1.failed"),
      });
    },
    [currentGame, localizer],
  );
  const handleDroppedFiles = useCallback(
    (files: File[]) => {
      const saves = files.filter((file) => isSaveFileName(file.name));
      const [save] = saves;
      const hasSnesRom = files.some((file) => getEmulatorJsCore(undefined, file.name) === "snes");
      const isPackInput = (file: File) => isMsu1Sidecar(file) || (hasSnesRom && /\.zip$/i.test(file.name));
      const msu1Files = files.filter(isPackInput);
      const roms = files.filter((file) => !(isSaveFileName(file.name) || isPackInput(file)));
      setIgnoredSaves(
        save && saves.length > 1 ? { names: saves.slice(1).map((file) => file.name), used: save.name } : undefined,
      );
      if (!roms.length && (save || msu1Files.length)) {
        if (save) stageOrApplyDroppedSave(save);
        if (msu1Files.length) attachDroppedMsu1(msu1Files);
        return;
      }
      void handleFiles(roms, true, save, false, msu1Files);
    },
    [attachDroppedMsu1, handleFiles, stageOrApplyDroppedSave],
  );
  const handledPageDropIdRef = useRef<number | null>(null);
  usePageDropForwarder(pageDrop, handleDroppedFiles, handledPageDropIdRef);

  const cancelSampleLoad = useCallback(() => {
    const sampleAbortController = sampleAbortControllerRef.current;
    if (!sampleAbortController) return;
    sampleAbortController.abort();
    sampleAbortControllerRef.current = null;
    loadAbortControllerRef.current?.abort();
    loadAbortControllerRef.current = null;
    setBusy(false);
    setLoadProgress(null);
    setSampleLoading(false);
  }, []);

  const loadTestSample = useCallback(
    async (prepareAudio: boolean) => {
      cancelSampleLoad();
      const abortController = new AbortController();
      sampleAbortControllerRef.current = abortController;
      setSampleLoading(true);
      setSampleError("");
      try {
        const response = await fetch(resolveAssetUrl(assetBaseUrl, TEST_SAMPLE_ASSET), {
          signal: abortController.signal,
        });
        if (abortController.signal.aborted || sampleAbortControllerRef.current !== abortController) return;
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const file = new File([await response.blob()], TEST_SAMPLE_ASSET, { type: "application/octet-stream" });
        if (abortController.signal.aborted || sampleAbortControllerRef.current !== abortController) return;
        const playable = await handleFiles([file], prepareAudio, undefined, true);
        if (abortController.signal.aborted) return;
        if (!playable) setSampleTutorialActive(false);
      } catch {
        if (abortController.signal.aborted) return;
        setSampleTutorialActive(false);
        setSampleError("Couldn't load the practice files. Check your connection and try again.");
      } finally {
        if (sampleAbortControllerRef.current === abortController) {
          sampleAbortControllerRef.current = null;
          setSampleLoading(false);
        }
      }
    },
    [assetBaseUrl, cancelSampleLoad, handleFiles],
  );

  const startTestSample = useCallback(() => {
    const prepareAudio = hasActiveUserGesture();
    if (prepareAudio) prepareEmulatorAudioContext();
    setSampleTutorialActive(true);
    void loadTestSample(prepareAudio);
  }, [loadTestSample]);

  const closeTestSample = useCallback(() => {
    cancelSampleLoad();
    setSampleTutorialActive(false);
  }, [cancelSampleLoad]);

  useGuidedSampleStart("test", startTestSample, closeTestSample);

  const currentCore = currentGame
    ? currentGame.core || getEmulatorJsCore(currentGame.platform, currentGame.fileName)
    : null;
  const webglBlocked = error?.blocksPlayer === true;
  // Every route into Test ends at currentGame, so this one check covers pickers, archives, URL sessions and Apply.
  // Apply can hand over a headerless FDS image under any output name, so the bytes decide as well.
  const [fdsBytes, setFdsBytes] = useState<{ blob: Blob; isFds: boolean } | null>(null);
  useEffect(() => {
    if (!currentBlob) {
      setFdsBytes(null);
      return undefined;
    }
    let cancelled = false;
    void hasFdsDiskSignature(currentBlob)
      .catch(() => false)
      .then((isFds) => {
        if (!cancelled) setFdsBytes({ blob: currentBlob, isFds });
      });
    return () => {
      cancelled = true;
    };
  }, [currentBlob]);
  const fdsChecking = Boolean(currentBlob && fdsBytes?.blob !== currentBlob);
  const fdsStart = currentFdsStart(currentGame, currentBlob, fdsBytes);
  const invalidFds = fdsStart === "refused";
  const canPlay = Boolean(
    currentGame && currentCore && gameUrl && currentIdentity && !webglBlocked && !fdsChecking && !invalidFds,
  );
  useEffect(() => {
    if (!canPlay) {
      if (invalidFds) setPseudoFullscreen(false);
      return undefined;
    }
    const dialog = fullscreenDialogRef.current;
    if (!dialog || typeof dialog.showModal !== "function") return undefined;
    // The top layer is what escapes the panel's `overflow: clip`; a plain fixed
    // player is clipped away by it. The dialog wraps the player at all times so
    // opening it never reparents the iframe, which would reload the game.
    if (pseudoFullscreen && !dialog.open) dialog.showModal();
    if (!pseudoFullscreen && dialog.open) dialog.close();
    const handleClose = () => setPseudoFullscreen(false);
    dialog.addEventListener("close", handleClose);
    return () => dialog.removeEventListener("close", handleClose);
  }, [canPlay, invalidFds, pseudoFullscreen]);

  const workflowEmpty = !(currentGame || busy);
  const showPlayer = Boolean(currentGame);
  const sampleTutorialReady = !sampleLoading && currentGame?.fileName === TEST_SAMPLE_ASSET;

  const scrolledGameRef = useRef<string | null>(null);
  useEffect(() => {
    if (!(active && canPlay && currentGame && isCoarsePointer())) return undefined;
    if (scrolledGameRef.current === currentGame.id) return undefined;
    scrolledGameRef.current = currentGame.id;
    const frame = requestAnimationFrame(() => {
      const player = playerFrameRef.current;
      if (typeof player?.scrollIntoView !== "function") return;
      player.scrollIntoView({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "center",
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [active, canPlay, currentGame]);

  useEffect(() => {
    if (!(active && error)) return undefined;
    const frame = requestAnimationFrame(() => {
      const notice = document.getElementById("emulator-test-error");
      if (typeof notice?.scrollIntoView !== "function") return;
      notice.scrollIntoView({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "nearest",
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [active, error]);

  useEffect(
    () => () => {
      sampleAbortControllerRef.current?.abort();
      sampleAbortControllerRef.current = null;
      loadAbortControllerRef.current?.abort();
      loadAbortControllerRef.current = null;
    },
    [],
  );

  const stopGame = () => {
    loadAbortControllerRef.current?.abort();
    loadAbortControllerRef.current = null;
    if (currentGame) disposeEntry(currentGame.id);
    setBusy(false);
    setError(null);
    setLoadProgress(null);
  };

  const discardPendingSave = async () => {
    try {
      await clearPendingTestSave(pendingSave?.slot);
      pendingReadRevisionRef.current += 1;
      // A save held in the other slot becomes the one shown.
      setPendingSave((await readPendingTestSaves())[0]);
    } catch (reason) {
      setError({
        ...errorFields(reason, "The saved upload could not be removed."),
        summary: "Could not remove the saved upload.",
      });
    }
  };

  const getAgentStartButton = () => {
    const button = iframeRef.current?.contentDocument?.querySelector<HTMLElement>(".ejs_start_button");
    return button?.getClientRects().length ? button : null;
  };
  const getAgentPlayerState = () => {
    const frame = iframeRef.current?.contentWindow as (Window & { __romWeaverGameStarted?: boolean }) | null;
    return { started: frame?.__romWeaverGameStarted === true, startReady: Boolean(getAgentStartButton()) };
  };
  useAgentWorkflow("test", {
    getState: () => ({
      source: describeAgentSource(currentGame?.blob),
      game: currentGame
        ? { id: currentGame.id, name: currentGame.fileName, size: currentGame.sizeBytes, core: currentCore }
        : null,
      busy,
      preparing,
      error,
      progress: loadProgress,
      canPlay,
      player: getAgentPlayerState(),
      pendingSave: pendingSave ? { present: true } : null,
      saveLoadStatus,
    }),
    actions: {
      run: {
        description: "Start the loaded ROM in EmulatorJS",
        get enabled() {
          return canPlay && Boolean(getAgentStartButton());
        },
        execute: () => {
          const button = getAgentStartButton();
          if (!button) throw new Error("The emulator is not ready to start");
          button.click();
        },
      },
      stop: { description: "Stop and unload the game", enabled: Boolean(currentGame || busy), execute: stopGame },
      cancel: { description: "Cancel sample loading", enabled: sampleLoading, execute: cancelSampleLoad },
      discardSave: {
        description: "Remove the pending saved upload",
        enabled: Boolean(pendingSave),
        execute: discardPendingSave,
      },
      fullscreen: { description: "Toggle emulator fullscreen", enabled: canPlay, execute: toggleFullscreen },
    },
  });

  return (
    <div className="emulator-test-view">
      {sampleTutorialActive ? (
        <SampleTutorial
          download={{ href: resolveAssetUrl(assetBaseUrl, TEST_SAMPLE_ASSET), name: TEST_SAMPLE_ASSET }}
          loadingBody="RomWeaver is loading a tiny homebrew NES ROM for the Test guide."
          onClose={closeTestSample}
          ready={sampleTutorialReady}
          steps={getTestSampleTutorialSteps(localizer)}
        />
      ) : null}
      <UnifiedDropZone
        accept={`${getFileInputAcceptAttributes().unifiedRom},.msu,.pcm,.msu1`}
        addLabel="Choose another ROM"
        afterDropZone={
          <>
            {pendingSave ? (
              <div className="drop-tray emulator-pending-save">
                <div className="drop-tray-row">
                  <span className="drop-tray-label">
                    <Save aria-hidden="true" /> Save to load
                  </span>
                  <div className="drop-tray-control">
                    <span className="emulator-pending-file">
                      <span className="mono">{pendingSave.fileName}</span>
                      <button
                        aria-label="Discard save"
                        className="emulator-pending-discard"
                        onClick={() => void discardPendingSave()}
                        type="button"
                      >
                        <X aria-hidden="true" />
                      </button>
                    </span>
                    <p className="save-status">Add the ROM of the game that made this save.</p>
                    {pendingSave.memoryOnly ? (
                      <p className="save-status is-failed">
                        Save storage is off, so reloading or closing this page loses this save.
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}
            {loadProgress ? (
              <div aria-live="polite" className="emulator-load-progress">
                <FileProgress
                  indeterminate={loadProgress.indeterminate}
                  label={loadProgress.label || "Preparing the ROM..."}
                  percent={loadProgress.visualPercent}
                  value={progressValue(loadProgress)}
                />
              </div>
            ) : null}
          </>
        }
        beforeDropZone={
          error || invalidFds || ignoredSaves || (!currentGame && closedGameName) ? (
            <>
              {!currentGame && closedGameName ? (
                <Notice id="emulator-test-closed-game" level="info" onDismiss={dismissClosedGameNotice}>
                  <b>{localizer.message("ui.test.closedGame.summary", { fileName: closedGameName })}</b>{" "}
                  {localizer.message("ui.test.closedGame.detail")}
                </Notice>
              ) : null}
              {ignoredSaves ? (
                <Notice id="emulator-test-ignored-saves" level="warn" onDismiss={() => setIgnoredSaves(undefined)}>
                  <b>Only one save loads at a time.</b> Used {ignoredSaves.used}; ignored{" "}
                  {ignoredSaves.names.join(", ")}.
                </Notice>
              ) : null}
              {invalidFds && currentGame ? (
                <Notice id="emulator-test-invalid-fds" level="error">
                  <b>Cannot play {currentGame.fileName}.</b> The file does not contain a Famicom Disk System disk
                  signature. Choose a valid FDS disk image.
                </Notice>
              ) : null}
              {error ? (
                <Notice
                  id="emulator-test-error"
                  level="error"
                  onDismiss={error.blocksPlayer ? undefined : () => setError(null)}
                >
                  <b>{error.summary}</b> {error.detail}
                  <StorageFullRecovery
                    code={error.code}
                    message={error.detail}
                    onRetry={
                      lastPickedRomRef.current
                        ? () => {
                            const file = lastPickedRomRef.current;
                            if (file) void handleFiles([file]);
                          }
                        : undefined
                    }
                  />
                </Notice>
              ) : null}
            </>
          ) : undefined
        }
        big={workflowEmpty}
        disabled={busy || sampleLoading}
        guide={WORKFLOW_GUIDES.test}
        heroLabel="Drop or click to add a ROM or archive"
        heroLabelCoarse="Tap to add a ROM or archive"
        id="emulator-test-input"
        info={<p>Choosing another ROM stops and replaces the current game.</p>}
        inputId="emulator-test-file-input"
        lead={{ line1: "ui.hero.testThesis", description: "ui.hero.testDescription" }}
        multiple={true}
        onBrowseStart={() => prepareEmulatorAudioContext()}
        onDropStart={() => prepareEmulatorAudioContext()}
        onFiles={handleDroppedFiles}
        onboarding={
          loadProgress ? null : (
            <SampleTutorialStart
              chipLabel={localizer.message("ui.tutorial.tryTest")}
              documentation={{
                href: resolveAssetUrl(assetBaseUrl, WORKFLOW_GUIDES.test.path),
                label: localizer.message(WORKFLOW_GUIDES.test.label),
              }}
              downloadHref={resolveAssetUrl(assetBaseUrl, TEST_SAMPLE_ASSET)}
              downloadLabel="Download the sample ROM"
              downloadName={TEST_SAMPLE_ASSET}
              error={sampleError}
              guideHref={resolveGuidedSampleHref(assetBaseUrl, "test")}
              label="Start a practice run"
              loading={sampleLoading}
              onStart={startTestSample}
              startAction="play"
            />
          )
        }
        supported={[
          { extensions: ROM_FILE_EXTENSIONS, label: "ROMs" },
          { extensions: ["zip", "7z"], label: "Archives" },
        ]}
        title="Load a game"
      />

      <KeptRomsPanel
        active={active}
        disabled={busy || preparing}
        onPlayStart={() => {
          loadAbortControllerRef.current?.abort();
          const controller = new AbortController();
          loadAbortControllerRef.current = controller;
          return controller.signal;
        }}
        onPlay={({ file, dispose }) => {
          // Replaying MUST NOT replace the kept original.
          keptFilesRef.current.add(file);
          playbackDisposersRef.current.set(file, dispose);
          return handleFiles([file]);
        }}
      />
      {keepNotice ? (
        <p role="status">
          {localizer.message("ui.keptRoms.keepFailed")}
          <StorageFullRecovery message={keepNotice} />
        </p>
      ) : null}
      {showPlayer ? (
        <>
          <StepSection
            headerExtra={
              <div className="step-head-buttons">
                {currentGame?.source === "apply" ? (
                  <a className="btn ghost slim" href="apply-patch">
                    <ArrowLeft aria-hidden="true" /> Back to Apply
                  </a>
                ) : null}
                <button aria-label="Stop and unload game" className="btn ghost slim" onClick={stopGame} type="button">
                  Stop
                </button>
                {canPlay ? (
                  <>
                    <button
                      aria-label={fullscreen || pseudoFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                      className="btn ghost slim emulator-fullscreen-btn"
                      onClick={toggleFullscreen}
                      type="button"
                    >
                      {fullscreen || pseudoFullscreen ? (
                        <Minimize aria-hidden="true" />
                      ) : (
                        <Maximize aria-hidden="true" />
                      )}
                    </button>
                  </>
                ) : null}
              </div>
            }
            id="emulator-test-player"
            meta={currentGame ? <span>{formatByteSize(currentGame.sizeBytes)}</span> : undefined}
            num="2"
            title="Play"
          >
            <div className="card emulator-player">
              {currentGame ? (
                <div className="cks emulator-player-copy">
                  <div className="ckrows">
                    <ChecksumRow label="NAME" value={currentGame.fileName} />
                    {currentGame.checksum ? <ChecksumRow label="SHA-1" value={currentGame.checksum} /> : null}
                  </div>
                </div>
              ) : null}
              {currentGame?.core === "snes" ? (
                <>
                  <div className="step-head-buttons">
                    <input
                      accept=".msu,.pcm,.zip,.msu1"
                      hidden
                      multiple
                      onChange={(event) => {
                        const files = Array.from(event.currentTarget.files ?? []);
                        event.currentTarget.value = "";
                        if (!files.length) return;
                        setError(null);
                        setMsu1Files(currentGame.id, files);
                      }}
                      ref={msu1InputRef}
                      type="file"
                    />
                    <button
                      className="btn ghost slim"
                      disabled={busy || preparing}
                      onClick={() => msu1InputRef.current?.click()}
                      type="button"
                    >
                      <Music aria-hidden="true" />
                      {localizer.message(msu1Pack ? "ui.test.msu1.replace" : "ui.test.msu1.add")}
                    </button>
                    {msu1Pack || pendingMsu1Files ? (
                      <button className="btn ghost slim" onClick={() => removeMsu1Pack(currentGame.id)} type="button">
                        {localizer.message("ui.test.msu1.remove")}
                      </button>
                    ) : null}
                  </div>
                  {pendingMsu1Files ? (
                    <p role="status">{localizer.message("ui.test.msu1.loading")}</p>
                  ) : msu1Pack ? (
                    <>
                      <p role="status">{localizer.message("ui.test.msu1.attached")}</p>
                      {msu1Pack.plan.has_data_file ? null : (
                        <Notice level="warn">
                          {localizer.message("ui.msu1.noDataFile", { file: `${msu1Pack.plan.pack_name}.msu` })}
                        </Notice>
                      )}
                      {msu1Pack.plan.bad_tracks.length ? (
                        <Notice level="warn">
                          {localizer.message("ui.msu1.badTracks", { tracks: msu1Pack.plan.bad_tracks.join(", ") })}
                        </Notice>
                      ) : null}
                    </>
                  ) : null}
                </>
              ) : null}
              {currentGame?.savePreviewRevision ? (
                <p
                  className={join(
                    "save-status emulator-save-status",
                    saveLoadStatus === "loaded" && "is-ready",
                    saveLoadStatus === "failed" && "is-failed",
                  )}
                  role="status"
                >
                  {saveLoadMessage}
                </p>
              ) : null}
              {canPlay && currentGame && currentCore && gameUrl && currentIdentity && (ps2CardUrl || !ps2GameId) ? (
                <dialog className="emulator-fullscreen-dialog" ref={fullscreenDialogRef}>
                  <div
                    className={
                      pseudoFullscreen ? "emulator-player-frame is-pseudo-fullscreen" : "emulator-player-frame"
                    }
                    ref={playerFrameRef}
                    style={{ "--emulator-aspect": getEmulatorJsAspectRatio(currentCore) } as CSSProperties}
                  >
                    <PlayerFrame
                      biosUrl={emulatorBiosUrl(currentCore, fdsStart === "fds-bios")}
                      cardUrl={ps2CardUrl}
                      core={currentCore}
                      dataUrl={dataUrl}
                      emulatorJsRef={registerPlayerFrame}
                      fileName={currentGame.fileName}
                      gameUrl={gameUrl}
                      identity={currentIdentity}
                      key={`${currentGame.id}:${gameUrl}:${currentGame.savePreviewRevision ?? 0}`}
                      msu1Files={gameUrlState?.msu1Files}
                      onTabStationTooLoad={() => sendCurrentVisibilityRef.current()}
                      tabStationTooRef={registerTabStationTooFrame}
                    />
                    {pseudoFullscreen ? (
                      <button
                        aria-label="Exit fullscreen"
                        className="btn ghost slim emulator-pseudo-exit"
                        onClick={() => setPseudoFullscreen(false)}
                        type="button"
                      >
                        <Minimize aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </dialog>
              ) : currentGame && currentCore && preparing ? (
                <div className="emulator-player-loading">
                  <FileProgress indeterminate label="Preparing the ROM..." value="working" />
                </div>
              ) : currentGame && !webglBlocked ? (
                <div className="emulator-player-loading" />
              ) : null}
            </div>
          </StepSection>
        </>
      ) : (
        <GhostSteps steps={[{ num: "2", title: "Play" }]} />
      )}
    </div>
  );
};

export { EmulatorTestView };
