import { describeAgentSource, useAgentWorkflow } from "../../webapp/agent/workflow-registry.ts";
import { ArrowLeft, Maximize, Minimize, Music, Save, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { setWorkbenchActivity } from "../../lib/activity-store.ts";
import {
  createProgressViewModel,
  createProgressViewModelFromEvent,
  formatByteSize,
  type ProgressViewModel,
} from "../../presentation/workflow-presentation.ts";
import {
  clearPendingTestSave,
  configureEmulatorSaveStorage,
  loadDroppedSram,
  registerEmulatorSaveBridge,
  readImportBytes,
  readPendingTestSaves,
  setEmulatorSavePreview,
  stageEmulatorCardFiles,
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
import {
  convertPlayerSave,
  hasSaveFile,
  isN64CombinedSave,
  isN64SavePart,
  joinSaveParts,
  type PlayerSave,
} from "./emulator-player-save.ts";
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
import { EmulatorSaveOffer } from "./components/emulator-save-offer.tsx";
import { type LoadedEmulatorRom, loadEmulatorRom, releaseLoadedEmulatorRom } from "./components/emulator-load-rom.ts";
import {
  getEmulatorJsAspectRatio,
  getEmulatorJsCore,
  getSaveFileCore,
  getSaveTargetCore,
  isPs2SaveName,
  emulatorAssetUrl,
  emulatorBiosUrl,
  hasFdsDiskSignature,
  hasWebgl2,
  fdsStartOf,
  isWiiPlatform,
  emulatorSystemZipUrl,
  PS2_CORE,
} from "./components/emulatorjs.ts";
import { isSaveFileName } from "./drop-destination.ts";
import { ROM_FILE_EXTENSIONS } from "./file-classification.ts";
import { getFileInputAcceptAttributes } from "./file-input-accept.ts";
import {
  disposeEmulatorAudioContext,
  prepareEmulatorAudioContext,
  registerEmulatorStartRequestHandler,
  releaseEmulatorAudioContext,
} from "./emulator-audio-context.ts";
import { startOpenRequest } from "./emulator-open-request.ts";
import { resolveGuidedSampleHref } from "./guided-sample-start.ts";
import { useRomWeaverAssetBaseUrl, useRomWeaverSettings, useUiLocalizer } from "./settings-context.tsx";
import { bytesEqual } from "../../lib/bytes-equal.ts";
import { getErrorCode } from "../../presentation/errors.ts";
import { keepTestRom } from "../../storage/browser/kept-roms.ts";
import { KeptRomsPanel } from "./kept-roms-panel.tsx";
import { RemoteLibraryPanel } from "./remote-library-panel.tsx";
import { useLatestRef } from "./use-latest-ref.ts";
import { StorageFullRecovery } from "./storage-full-recovery.tsx";
import type { PageFileDrop } from "./public-types.ts";
import { usePageDropForwarder } from "./workflow-form-effects.ts";
import { WORKFLOW_GUIDES } from "./workflow-guides.ts";

const WEBGL2_ERROR = "EmulatorJS testing requires a browser with WebGL 2.";
const TEST_SAMPLE_ASSET = "hello-world.nes";
const TEST_ACTIVITY_KEY = "test";
const isMsu1Sidecar = (file: File) => /\.(msu|pcm|msu1)$/i.test(file.name);

const shouldKeepRom = (keepingEnabled: boolean, alwaysKept: WeakSet<File>, file: File) =>
  keepingEnabled || alwaysKept.has(file);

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

type EmulatorError = {
  blocksPlayer?: boolean;
  code?: string;
  detail: string;
  /** The game and kind of save that could not be stored. Loading a ROM again MUST NOT be offered for it. */
  failedSave?: string;
  summary: string;
};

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

/** A save that waits for its ROM, and what joining its parts could not check. */
type HeldDrop = { held?: PendingTestSave; warnings: string[] };

/** Holds a dropped save for a later ROM. A file that is no PS2 save is refused here, not when a PS2 disc loads. */
const holdDroppedSave = async (parts: readonly File[]): Promise<HeldDrop> => {
  const { save, warnings } = await joinSaveParts(parts);
  if (!save) return { warnings };
  if (isPs2SaveName(save.name)) await convertPlayerSave([save], { core: PS2_CORE });
  return { held: await stagePendingTestSave({ data: save, fileName: save.name, slot: "dropped" }), warnings };
};

const saveFailure = (parts: readonly File[], reason: unknown): EmulatorError => ({
  ...errorFields(reason, "The save could not be loaded."),
  summary: `Could not load ${parts[0]?.name ?? "the save"}.`,
});

/** A PS2 save fits only the PS2 core, and a save whose name belongs to another system fits only that one's. */
const saveFitsCore = (core: string, fileName: string): boolean => {
  const saveCore = isPs2SaveName(fileName) ? PS2_CORE : getSaveFileCore(fileName);
  return saveCore ? saveCore === core : fitsUnnamedSave(core, fileName);
};

/**
 * A save dropped with a ROM goes into the game (`romSave`), or is held for a later ROM when it does not fit this
 * one (`heldDrop`).
 */
const routeDroppedSave = async (
  core: string,
  parts: readonly File[],
): Promise<{ failure?: EmulatorError; heldDrop?: HeldDrop; romSave?: File[] }> => {
  const [first] = parts;
  if (!first) return {};
  if (saveFitsCore(core, first.name)) return { romSave: [...parts] };
  try {
    return { heldDrop: await holdDroppedSave(parts) };
  } catch (reason) {
    // The save is for another system, so it does not keep the ROM from loading.
    return { failure: saveFailure(parts, reason) };
  }
};

/** `.sps`, `.xps`, and `.psv` files can hold a PS2 save. A PS2 game takes no other save without a PS2 name. */
const fitsUnnamedSave = (core: string, fileName: string): boolean =>
  core !== PS2_CORE || /\.(?:psv|sps|xps)$/i.test(fileName.trim());

/**
 * The system a held save names, by platform (Save editor) or, for a dropped save, by its name or size. A PS2 save is
 * known by name, because turning alpha tools off MUST NOT turn it into a save for any system.
 */
const heldSaveCore = (held: PendingTestSave): string | undefined => {
  if (held.platform) return getEmulatorJsCore(held.platform);
  if (isPs2SaveName(held.fileName)) return PS2_CORE;
  return getSaveFileCore(held.fileName) ?? (isN64CombinedSave(held.bytes) ? "n64" : undefined);
};

/** `acceptsUnnamed` lets in a save whose name fits any system. */
const heldSaveFits = (
  held: PendingTestSave,
  rom: { acceptsUnnamed: boolean; core: string; saveIds: readonly string[] },
): boolean => {
  if (held.romSha1 && !rom.saveIds.includes(held.romSha1.toLowerCase())) return false;
  const heldCore = heldSaveCore(held);
  if (heldCore) return heldCore === rom.core;
  if (held.platform || !hasSaveFile(rom.core) || !fitsUnnamedSave(rom.core, held.fileName)) return false;
  return rom.acceptsUnnamed;
};

type SaveConversion = { failure?: EmulatorError; save?: PlayerSave };

/** Converts a save for the game. A save that does not convert is reported, and the game still loads without it. */
const convertForGame = async (parts: readonly File[], game: { core: string; rom: Blob }): Promise<SaveConversion> => {
  try {
    return { save: await convertPlayerSave(parts, game) };
  } catch (reason) {
    return { failure: saveFailure(parts, reason) };
  }
};

/** Reads each file whole, so a file that changed or cannot be read fails here. */
const readSaveParts = (parts: readonly File[]): Promise<File[]> =>
  Promise.all(parts.map(async (part) => new File([new Uint8Array(await readImportBytes(part))], part.name)));

/** The IDs a held save can name this ROM by. A disc's own IDs take a read, so only a save with another ID asks. */
const readHeldSaveIds = async (
  held: readonly PendingTestSave[],
  loaded: Pick<LoadedEmulatorRom, "checksum" | "saveIds">,
): Promise<string[]> => {
  const checksum = loaded.checksum.toLowerCase();
  const namesOther = held.some(({ romSha1 }) => romSha1 && romSha1.toLowerCase() !== checksum);
  return [checksum, ...((namesOther && (await loaded.saveIds?.())) || [])];
};

/** Clears the held save that went into the game, unless `heldDrop` has already replaced it in the same slot. */
const clearLoadedSave = async (loaded: PendingTestSave | undefined, heldDrop: PendingTestSave | undefined) => {
  if (!loaded) return;
  if (heldDrop && heldDrop.slot === loaded.slot) return;
  await clearPendingTestSave(loaded.slot);
};

/** Clears a held GameCube save once the player has put it on the card, unless another save took its slot. */
const clearPlacedCardSave = async (placed: PendingTestSave) => {
  const held = (await readPendingTestSaves()).find((save) => save.slot === placed.slot);
  if (held?.fileName !== placed.fileName || !bytesEqual(held.bytes, placed.bytes)) return;
  await clearPendingTestSave(placed.slot);
};

type EmulatorTestViewProps = {
  /** False while another workflow tab is shown; the running game pauses until the view returns. */
  active?: boolean;
  /** Files dropped on the page or routed here from another tab. */
  pageDrop?: PageFileDrop | null;
};

const SAVE_NOTICES = {
  cardSetAside: { detail: "ui.test.cardSetAside.detail", summary: "ui.test.cardSetAside.summary" },
  unread: { detail: "ui.test.saveUnread.detail", summary: "ui.test.saveUnread.summary" },
} as const;

/** The save offer reports the restarts it makes, except when the player could not take the save. */
const isReportedByOffer = (
  isOfferRestart: boolean,
  { isPreviewOnly, saveLoadStatus }: { isPreviewOnly: boolean; saveLoadStatus: "failed" | "loaded" | undefined },
) => isOfferRestart && !isPreviewOnly && saveLoadStatus !== "failed";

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
  const loadingGame = busy || preparing;
  const [sampleError, setSampleError] = useState("");
  const [keepNotice, setKeepNotice] = useState("");
  const keptFilesRef = useRef(new WeakSet<File>());
  // Games from the visitor's server are cached for offline play, whatever the setting says.
  const remoteFilesRef = useRef(new WeakSet<File>());
  const playbackDisposersRef = useRef(new WeakMap<File, () => Promise<void>>());
  const keepingEnabledRef = useRef(settings.keepTestedRomsEnabled === true);
  keepingEnabledRef.current = settings.keepTestedRomsEnabled === true;
  const [sampleLoading, setSampleLoading] = useState(false);
  const [sampleTutorialActive, setSampleTutorialActive] = useState(false);
  const [pendingSave, setPendingSave] = useState<PendingTestSave>();
  // The game whose dropped save plays as a preview, so its in-game progress is not stored.
  const [previewOnlyGameId, setPreviewOnlyGameId] = useState<string>();
  // What converting the loaded save left out or could not check, in the engine's words.
  const [saveWarnings, setSaveWarnings] = useState<{ gameId: string; list: readonly string[]; revision: number }>();
  const heldWarningsRef = useRef<{ fileName: string; list: readonly string[] }>(undefined);
  // A held GameCube save that the player has not put on the card yet.
  const heldCardSaveRef = useRef<PendingTestSave>(undefined);
  const dropTurnRef = useRef(0);
  const [ignoredSaves, setIgnoredSaves] = useState<{ names: string[]; used: string }>();
  const [saveLoadResult, setSaveLoadResult] = useState<{
    gameName: string;
    revision: number;
    status: "loaded" | "failed";
  }>();
  const [dismissedSaveMessage, setDismissedSaveMessage] = useState<string>();
  const [offerRestart, setOfferRestart] = useState<string>();
  const [playerFrame, setPlayerFrame] = useState<HTMLDivElement | null>(null);
  // What to tell the running game's player about the stored save it did not start with.
  const [saveNotice, setSaveNotice] = useState<{ saveId: string; kind: keyof typeof SAVE_NOTICES }>();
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
  const romSha1 = currentIdentity?.checksum;
  const currentGameName = currentIdentity?.gameName;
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
    if (!currentGame?.originalFile || currentGame.source !== "local" || !(saveId && romSha1)) return;
    const file = currentGame.originalFile;
    let current = true;
    const started = (event: MessageEvent) => {
      const wanted = shouldKeepRom(keepingEnabledRef.current, remoteFilesRef.current, file);
      if (event.source !== iframeRef.current?.contentWindow || !wanted) return;
      const data = event.data as { source?: string; kind?: string; gameId?: string } | null;
      if (data?.source !== "rom-weaver-emulator" || data.kind !== "game-started" || data.gameId !== saveId) return;
      if (keptFilesRef.current.has(file)) return;
      keptFilesRef.current.add(file);
      // Two formats of a disc share a save but are two ROMs, so each is kept under the ID that only it has.
      void Promise.resolve(currentGame.saveIds?.())
        .then((ids) => keepTestRom(ids?.[0] ?? romSha1, file))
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
  }, [currentGame, romSha1, saveId]);
  useEffect(() => {
    if (!saveId) return undefined;
    // Azahar's own reason for a game it could not load, which it otherwise only logs behind a black screen.
    const coreError = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as { source?: string; kind?: string; gameId?: string; message?: unknown } | null;
      if (data?.source !== "rom-weaver-emulator" || data.kind !== "core-error" || data.gameId !== saveId) return;
      setError({
        detail: typeof data.message === "string" && data.message.trim() ? data.message : "The emulator gave no reason.",
        summary: "The emulator could not start this game.",
      });
    };
    window.addEventListener("message", coreError);
    return () => window.removeEventListener("message", coreError);
  }, [saveId]);
  const loadedGameRef = useRef<
    { game: EmulatorSessionEntry; identity: NonNullable<typeof currentIdentity> } | undefined
  >(undefined);
  loadedGameRef.current = currentGame && currentIdentity ? { game: currentGame, identity: currentIdentity } : undefined;
  // A ref, because a language change MUST NOT register the running player again.
  const localizerRef = useLatestRef(localizer);
  const attachPlayerFrame = useCallback((frame: HTMLDivElement | null) => {
    playerFrameRef.current = frame;
    setPlayerFrame(frame);
  }, []);
  const registerPlayerFrame = useCallback(
    (frame: HTMLIFrameElement | null) => {
      iframeRef.current = frame;
      if (!(frame && saveId)) return undefined;
      setSaveNotice(undefined);
      const unregister = registerEmulatorSaveBridge(frame, saveId, {
        onReadFailed: () => setSaveNotice({ kind: "unread", saveId }),
        onCardSetAside: () => setSaveNotice({ kind: "cardSetAside", saveId }),
        onWriteFailed: (reason, kind) =>
          setError({
            ...errorFields(reason, localizerRef.current.message("ui.test.saveNotStored.detail")),
            failedSave: `${saveId} ${kind}`,
            summary: localizerRef.current.message("ui.test.saveNotStored.summary"),
          }),
        // By kind, because hiding the game writes its in-game save, which does not make up for a lost save state.
        onWriteStored: (kind) => setError((current) => (current?.failedSave === `${saveId} ${kind}` ? null : current)),
      });
      return () => {
        unregister();
        iframeRef.current = null;
        // A restart or reload of this game replaces the player, and the new one takes the same audio.
        if (currentGameName) releaseEmulatorAudioContext(currentGameName);
      };
    },
    [currentGameName, localizerRef, saveId],
  );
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

  const sendVisibility = useCallback(() => {
    if (!saveId) return;
    const kind = document.hidden || !active ? "visibility-pause" : "visibility-resume";
    iframeRef.current?.contentWindow?.postMessage({ gameId: saveId, kind, source: "rom-weaver-emulator" }, "*");
  }, [active, saveId]);

  useEffect(() => {
    document.addEventListener("visibilitychange", sendVisibility);
    // Leaving for another workflow tab hides the panel without a visibility
    // event, so the active flip drives the same pause/resume the tab switch does.
    sendVisibility();
    return () => document.removeEventListener("visibilitychange", sendVisibility);
  }, [sendVisibility]);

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
      const message = event.data as { source?: unknown; gameId?: unknown; kind?: unknown; preview?: unknown };
      if (message.source !== "rom-weaver-emulator" || message.gameId !== currentIdentity.saveId) return;
      if (message.kind !== "sram-loaded" && message.kind !== "sram-load-failed") return;
      // Only a GameCube player can tell whether its card already has the save.
      if (message.preview === true) setPreviewOnlyGameId(currentGameId ?? undefined);
      const cardSave = heldCardSaveRef.current;
      heldCardSaveRef.current = undefined;
      if (cardSave && message.kind === "sram-loaded") void clearPlacedCardSave(cardSave).catch(() => undefined);
      else if (cardSave) setPendingSave(cardSave);
      setSaveLoadResult({
        gameName: currentIdentity.gameName,
        revision: savePreviewRevision,
        status: message.kind === "sram-loaded" ? "loaded" : "failed",
      });
    };
    window.addEventListener("message", handleSaveLoad);
    return () => window.removeEventListener("message", handleSaveLoad);
  }, [currentGameId, currentIdentity, savePreviewRevision]);
  const shownSaveWarnings =
    savePreviewRevision && saveWarnings?.gameId === currentGame?.id && saveWarnings?.revision === savePreviewRevision
      ? saveWarnings.list
      : undefined;
  const saveLoadStatus =
    saveLoadResult?.gameName === currentIdentity?.gameName && saveLoadResult?.revision === savePreviewRevision
      ? saveLoadResult.status
      : undefined;
  // The status is part of the key, so a failure still shows after the visitor dismisses the wait.
  const saveMessageKey = `${currentGame?.id}:${savePreviewRevision}:${saveLoadStatus}`;
  const showSaveMessage =
    savePreviewRevision > 0 &&
    dismissedSaveMessage !== saveMessageKey &&
    !isReportedByOffer(offerRestart === `${currentGame?.id}:${savePreviewRevision}`, {
      isPreviewOnly: previewOnlyGameId === currentGame?.id,
      saveLoadStatus,
    });
  let saveLoadMessage = "Waiting for EmulatorJS to load the save bytes.";
  if (saveLoadStatus === "loaded") {
    saveLoadMessage =
      previewOnlyGameId === currentGame?.id
        ? localizer.message(currentGame?.core === "dolphin" ? "ui.test.save.cardPreview" : "ui.test.save.preview")
        : "Save loaded and game restarted. Check the game's Continue menu.";
  } else if (saveLoadStatus === "failed") {
    saveLoadMessage = "EmulatorJS could not load the save bytes. Try a save made by this game.";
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

  // The frame is black until EmulatorJS has loaded, so the page says why when that fails or takes long.
  const [playerLoad, setPlayerLoad] = useState<"failed" | "slow">();
  useEffect(() => {
    if (!(gameUrl && saveId)) return undefined;
    const handlePlayerLoad = (event: MessageEvent<unknown>) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as { source?: unknown; kind?: unknown; gameId?: unknown } | null;
      if (data?.source !== "rom-weaver-emulator" || data.gameId !== saveId) return;
      if (data.kind === "player-load-failed") setPlayerLoad("failed");
      else if (data.kind === "player-load-slow") setPlayerLoad("slow");
      else if (data.kind === "player-loaded") setPlayerLoad(undefined);
    };
    window.addEventListener("message", handlePlayerLoad);
    return () => {
      window.removeEventListener("message", handlePlayerLoad);
      setPlayerLoad(undefined);
    };
  }, [gameUrl, saveId]);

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
      // The entry changes as it gets its bytes, which ends this effect before the lines above run.
      setPreparing(false);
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

  const stopLoading = useCallback(() => {
    loadAbortControllerRef.current?.abort();
    loadAbortControllerRef.current = null;
    setBusy(false);
    setLoadProgress(null);
  }, []);

  const handleFiles = useCallback(
    async (
      files: File[],
      prepareAudio = true,
      saves: readonly File[] = [],
      keepHeldSave = false,
      msu1Files?: File[],
    ): Promise<boolean> => {
      const file = files[0];
      if (!file) return false;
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
      // A game opened from Apply can overtake this load, which MUST NOT keep the page busy until it ends.
      const isNewest = startOpenRequest(() => {
        if (loadAbortControllerRef.current === abortController) stopLoading();
      });
      const cancelled = () =>
        abortController.signal.aborted || loadAbortControllerRef.current !== abortController || !isNewest();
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
            if (cancelled()) return;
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
        if (cancelled()) return false;
        if (loaded.blob.size === 0) {
          if (currentGameId) disposeEntry(currentGameId);
          setError({
            detail: "The file is empty (0 bytes). Choose a ROM that has data.",
            summary: `Cannot play ${loaded.fileName}.`,
          });
          return false;
        }
        const core = getEmulatorJsCore(loaded.platform, loaded.fileName);
        if (!core) {
          // The new pick replaces the session even when it cannot play, so drop the previous game's player.
          if (currentGameId) disposeEntry(currentGameId);
          setError({
            detail: isWiiPlatform(loaded.platform)
              ? "Wii discs are not supported unless alpha tools are on in Settings."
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
          saveIds: loaded.saveIds,
          gameCode: loaded.gameCode,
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
        const held = await readPendingTestSaves();
        if (cancelled()) return false;
        const saveCore = getSaveTargetCore(core, loaded.platform);
        pendingReadRevisionRef.current += 1;
        setPendingSave(held[0]);
        const saveIds = await readHeldSaveIds(held, loaded);
        if (cancelled()) return false;
        const { failure: dropFailure, heldDrop: waiting, romSave } = await routeDroppedSave(saveCore, saves);
        const heldDrop = waiting?.held;
        // A save dropped with the ROM wins; a fitting held save then stays held for a later load.
        const fitting = romSave
          ? undefined
          : held.find((candidate) =>
              heldSaveFits(candidate, { acceptsUnnamed: !keepHeldSave, core: saveCore, saveIds }),
            );
        // The file is read before anything changes, so an unreadable save fails the load without losing the held save.
        const parts = fitting
          ? [new File([new Uint8Array(fitting.bytes)], fitting.fileName)]
          : await readSaveParts(romSave ?? []);
        const { failure, save }: SaveConversion = parts.length
          ? await convertForGame(parts, { core: saveCore, rom: loaded.blob })
          : {};
        // A held save that did not convert stays held.
        const matched = save ? fitting : undefined;
        if (cancelled()) return false;
        const identity = createEmulatorGameIdentity(entry);
        // A save the visitor dropped is theirs to keep, so it is stored. The Save editor's copy stays a
        // preview: it is a test of an edit, not a replacement.
        const isEdit = Boolean(matched?.platform);
        // Stored before the player mounts so it boots once, with the save already in place.
        const droppedOutcome =
          save?.bytes && !isEdit ? await loadDroppedSram(identity.saveId, save.bytes, loaded.fileName) : undefined;
        if (cancelled()) return false;
        // Dolphin's card is written by the player, so its held save stays until the player reports it.
        const cardSave = save?.cardFiles && heldDrop?.slot !== matched?.slot ? matched : undefined;
        if (!cardSave) await clearLoadedSave(matched, heldDrop);
        if (cancelled()) return false;
        heldCardSaveRef.current = cardSave;
        if (prepareAudio) prepareEmulatorAudioContext(identity.gameName);
        adopted = true;
        addEntry({ ...entry, ...(save ? { savePreviewRevision: 1 } : {}) });
        // Replacing the current game with the same ROM clears that ROM's preview, so these are set after addEntry.
        if (save?.bytes && droppedOutcome !== "stored") setEmulatorSavePreview(identity.saveId, save.bytes);
        if (save?.cardFiles) stageEmulatorCardFiles(identity.saveId, save.cardFiles, isEdit);
        setPreviewOnlyGameId(droppedOutcome === "preview" ? entry.id : undefined);
        const joined = heldWarningsRef.current;
        const list = [
          ...(matched && joined?.fileName === matched.fileName ? joined.list : []),
          ...(save?.warnings ?? []),
        ];
        setSaveWarnings({ gameId: entry.id, list, revision: 1 });
        if (heldDrop) heldWarningsRef.current = { fileName: heldDrop.fileName, list: waiting?.warnings ?? [] };
        const remaining = heldDrop ?? held.find((candidate) => candidate !== matched);
        setPendingSave(remaining);
        const shown = held[0];
        const shownCore = shown && heldSaveCore(shown);
        const saveError = failure ?? dropFailure;
        if (saveError) setError(saveError);
        else if (shown && shown !== matched && shownCore && !saves.length) {
          setError({
            detail: shown.romSha1
              ? "Choose the ROM linked to the uploaded save."
              : "Choose a ROM for the save's game system.",
            summary: `${loaded.fileName} does not match ${shown.fileName}.`,
          });
        }
        return true;
      } catch (reason) {
        if (cancelled()) return false;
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
    [currentGameId, localizer, stopLoading],
  );
  // A drop can carry a ROM and its battery save together; the save rides along with the ROM.
  // A save dropped alone waits for the next ROM, like a save the Save editor hands over. It survives a
  // reload only while save storage is on.
  const applySaveToCurrentGame = useCallback(
    async (saves: readonly File[], beforeRestart: () => void): Promise<boolean> => {
      const game = loadedGameRef.current?.game;
      const identity = loadedGameRef.current?.identity;
      const [first] = saves;
      if (!(game?.core && identity && first) || busy) return false;
      const saveCore = getSaveTargetCore(game.core, game.platform);
      if (!saveFitsCore(saveCore, first.name)) return false;
      dropTurnRef.current += 1;
      const turn = dropTurnRef.current;
      const save = await convertPlayerSave(await readSaveParts(saves), { core: saveCore, rom: game.blob });
      // A game that changed meanwhile leaves the save for the next ROM, and a newer drop replaces it.
      if (loadedGameRef.current?.game.id !== game.id) return false;
      if (turn !== dropTurnRef.current) return true;
      const outcome = save.bytes ? await loadDroppedSram(identity.saveId, save.bytes, game.fileName) : undefined;
      if (loadedGameRef.current?.game.id !== game.id) return true;
      if (save.cardFiles) {
        stageEmulatorCardFiles(identity.saveId, save.cardFiles, false);
        // The new files take the place of a held save that the player had not put on the card yet.
        if (heldCardSaveRef.current) setPendingSave(heldCardSaveRef.current);
        heldCardSaveRef.current = undefined;
      }
      setPreviewOnlyGameId(outcome === "preview" ? game.id : undefined);
      const revision = (loadedGameRef.current.game.savePreviewRevision ?? 0) + 1;
      setSaveWarnings({ gameId: game.id, list: save.warnings, revision });
      setError(null);
      beforeRestart();
      restartCurrentGameWithSave(game.id);
      return true;
    },
    [busy],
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
  const stageOrApplyDroppedSave = useCallback(
    (saves: readonly File[], msu1Files: File[]) => {
      // The pack goes on with the save, so the game restarts once and the engine reads one of them at a time.
      let packWaits = msu1Files.length > 0;
      const attachPack = () => {
        if (packWaits) attachDroppedMsu1(msu1Files);
        packWaits = false;
      };
      void (async () => {
        try {
          const applied = await applySaveToCurrentGame(saves, attachPack);
          attachPack();
          if (applied) return;
          const { held, warnings } = await holdDroppedSave(saves);
          pendingReadRevisionRef.current += 1;
          if (held) heldWarningsRef.current = { fileName: held.fileName, list: warnings };
          setPendingSave(held);
        } catch (reason) {
          attachPack();
          setError(saveFailure(saves, reason));
        }
      })();
    },
    [applySaveToCurrentGame, attachDroppedMsu1],
  );
  const handleDroppedFiles = useCallback(
    (files: File[]) => {
      const saves = files.filter((file) => isSaveFileName(file.name));
      // The save devices of one Nintendo 64 game can be separate files. Any other game has one save.
      const used = saves.every((file) => isN64SavePart(file.name)) ? saves : saves.slice(0, 1);
      const ignored = saves.slice(used.length);
      const hasSnesRom = files.some((file) => getEmulatorJsCore(undefined, file.name) === "snes");
      const isPackInput = (file: File) => isMsu1Sidecar(file) || (hasSnesRom && /\.zip$/i.test(file.name));
      const msu1Files = files.filter(isPackInput);
      const roms = files.filter((file) => !(isSaveFileName(file.name) || isPackInput(file)));
      setIgnoredSaves(
        used[0] && ignored.length ? { names: ignored.map((file) => file.name), used: used[0].name } : undefined,
      );
      if (!roms.length && (used.length || msu1Files.length)) {
        if (used.length) stageOrApplyDroppedSave(used, msu1Files);
        else attachDroppedMsu1(msu1Files);
        return;
      }
      // The visitor's own ROM replaces a practice run that is still loading.
      if (sampleAbortControllerRef.current) {
        sampleAbortControllerRef.current.abort();
        setSampleTutorialActive(false);
      }
      void handleFiles(roms, true, used, false, msu1Files);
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
    stopLoading();
    setSampleLoading(false);
  }, [stopLoading]);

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
        const playable = await handleFiles([file], prepareAudio, [], true);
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
  const showSaveNotice = showPlayer && saveNotice !== undefined && saveNotice.saveId === saveId;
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

  // An app update reloads a hidden page that reports no activity. That would end a load that is still running, and
  // lose a held save that only this page has.
  const loadActivity = busy || sampleLoading ? "staging" : pendingSave?.memoryOnly ? "ready" : "idle";
  useEffect(() => setWorkbenchActivity(TEST_ACTIVITY_KEY, { state: loadActivity }), [loadActivity]);
  useEffect(() => () => setWorkbenchActivity(TEST_ACTIVITY_KEY, { state: "idle" }), []);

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
    if (heldCardSaveRef.current) setPendingSave(heldCardSaveRef.current);
    heldCardSaveRef.current = undefined;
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

  const beginLibraryPlayback = () => {
    // Reading the ROM can outlast this tap, so the audio is unlocked now.
    prepareEmulatorAudioContext();
    loadAbortControllerRef.current?.abort();
    const controller = new AbortController();
    loadAbortControllerRef.current = controller;
    return controller.signal;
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
          loadingBody="rom-weaver is loading a tiny homebrew NES ROM for the practice run."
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
          error || invalidFds || ignoredSaves || showSaveNotice || (!currentGame && closedGameName) ? (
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
              {showSaveNotice ? (
                <Notice id="emulator-test-save-unread" level="warn" onDismiss={() => setSaveNotice(undefined)}>
                  <b>{localizer.message(SAVE_NOTICES[saveNotice.kind].summary)}</b>{" "}
                  {localizer.message(SAVE_NOTICES[saveNotice.kind].detail)}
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
                      lastPickedRomRef.current && !error.failedSave
                        ? () => {
                            const file = lastPickedRomRef.current;
                            if (!file) return;
                            prepareEmulatorAudioContext();
                            void handleFiles([file]);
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
        disabled={loadingGame}
        onPlayStart={beginLibraryPlayback}
        onPlay={({ file, dispose }) => {
          // Replaying MUST NOT replace the kept original.
          keptFilesRef.current.add(file);
          playbackDisposersRef.current.set(file, dispose);
          return handleFiles([file]);
        }}
      />
      <RemoteLibraryPanel
        active={active}
        disabled={loadingGame}
        onPlayStart={beginLibraryPlayback}
        onPlay={({ file, dispose }) => {
          remoteFilesRef.current.add(file);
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
                    {currentGame.checksum ? (
                      <ChecksumRow
                        label={currentGame.saveIds ? localizer.message("ui.test.saveId") : "SHA-1"}
                        value={currentGame.checksum}
                      />
                    ) : null}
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
                      disabled={loadingGame}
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
              <EmulatorSaveOffer
                disabled={loadingGame}
                game={currentGame}
                onFailed={(reason, action) => {
                  const summary = localizer.message(
                    action === "undo" ? "ui.test.saveOffer.undoFailed" : "ui.test.saveOffer.failed",
                  );
                  setError({ ...errorFields(reason, summary), summary });
                }}
                onSaveChanged={(entryId) => {
                  setPreviewOnlyGameId(undefined);
                  setOfferRestart(`${entryId}:${savePreviewRevision + 1}`);
                  restartCurrentGameWithSave(entryId);
                }}
                playerFrame={playerFrame}
                saveId={saveId}
              />
              {showSaveMessage ? (
                <div className="emulator-save-status">
                  <p
                    className={join(
                      "save-status",
                      saveLoadStatus === "loaded" && "is-ready",
                      saveLoadStatus === "failed" && "is-failed",
                    )}
                    role="status"
                  >
                    {saveLoadMessage}
                  </p>
                  <button
                    aria-label={localizer.message("ui.common.dismiss")}
                    className="emulator-pending-discard"
                    onClick={() => setDismissedSaveMessage(saveMessageKey)}
                    title={localizer.message("ui.common.dismiss")}
                    type="button"
                  >
                    <X aria-hidden="true" />
                  </button>
                </div>
              ) : null}
              {shownSaveWarnings?.length ? (
                <Notice level="warn">
                  {localizer.message("ui.test.save.warnings", { warnings: shownSaveWarnings.join("; ") })}
                </Notice>
              ) : null}
              {playerLoad === "failed" ? (
                <Notice id="emulator-test-player-failed" level="error">
                  <b>{localizer.message("ui.test.playerFailed.summary")}</b>{" "}
                  {localizer.message("ui.test.playerFailed.detail")}
                </Notice>
              ) : playerLoad === "slow" ? (
                <Notice id="emulator-test-player-slow" level="warn">
                  <b>{localizer.message("ui.test.playerSlow.summary")}</b>{" "}
                  {localizer.message("ui.test.playerSlow.detail")}
                </Notice>
              ) : null}
              {canPlay && currentGame && currentCore && gameUrl && currentIdentity ? (
                <dialog className="emulator-fullscreen-dialog" ref={fullscreenDialogRef}>
                  <div
                    className={[
                      "emulator-player-frame",
                      pseudoFullscreen ? "is-pseudo-fullscreen" : "",
                      currentCore === PS2_CORE ? "has-two-sticks" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    ref={attachPlayerFrame}
                    style={{ "--emulator-aspect": getEmulatorJsAspectRatio(currentCore) } as CSSProperties}
                  >
                    <iframe
                      allow="autoplay; fullscreen; gamepad"
                      allowFullScreen
                      key={`${currentGame.id}:${gameUrl}:${currentGame.savePreviewRevision ?? 0}`}
                      // The view can be hidden before the player exists to hear about it.
                      onLoad={sendVisibility}
                      ref={registerPlayerFrame}
                      referrerPolicy="no-referrer"
                      srcDoc={createEmulatorDocument(dataUrl, gameUrl, currentIdentity.gameName, currentCore, {
                        gameId: currentIdentity.gameId,
                        saveId: currentIdentity.saveId,
                        gameLabel: currentGame.fileName,
                        biosUrl: emulatorBiosUrl(currentCore, fdsStart === "fds-bios"),
                        systemZipUrl: emulatorSystemZipUrl(currentCore),
                        msu1Files: gameUrlState?.msu1Files,
                        wii: isWiiPlatform(currentGame.platform),
                      })}
                      title={`EmulatorJS test for ${currentGame.fileName}`}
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
