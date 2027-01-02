import { useCandidateSelection } from "./candidate-selection.tsx";
import { useInputSelectionHandler } from "./input-selection-handler.ts";
import { describeAgentSource, useAgentWorkflow } from "../../webapp/agent/workflow-registry.ts";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
  PSP_MEMORY_STICK_ID,
} from "../../storage/browser/emulator-saves.ts";
import { bumpOfflineWarmupPriority } from "../../webapp/pwa/offline-warmup-client.ts";
import { resolveAssetUrl } from "./asset-url.ts";
import {
  addEntry,
  disposeEntry,
  finishMsu1Pack,
  prepareEntry,
  releaseLargeEntries,
  restartCurrentGameWithSave,
  setMsu1Files,
  useClosedGameName,
  useEmulatorSession,
  type EmulatorSessionEntry,
} from "./emulator-session-store.ts";
import { RemoteLaunchNotice } from "./remote-launch-notice.tsx";
import { reconcileRemoteLaunch, useRemoteLaunchSync } from "./remote-launch-sync.ts";
import { createEmulatorGameIdentity } from "./components/emulator-document.ts";
import { EmulatorGameCard } from "./emulator-game-card.tsx";
import { EmulatorPlayerArea, PlayerHeaderButtons } from "./emulator-player.tsx";
import { usePlayerToast } from "./emulator-player-toast.tsx";
import { readPlayerMessage } from "./emulator-player-message.ts";
import { describeGameEnd, PlayerEndAnnouncement } from "./emulator-player-status-view.tsx";
import {
  convertPlayerSave,
  hasSaveFile,
  isN64CombinedSave,
  isN64SavePart,
  joinSaveParts,
  type PlayerSave,
} from "./emulator-player-save.ts";
import { useStoppedGame } from "./emulator-stopped-game.ts";
import { prefersReducedMotion } from "./components/ds/flat-transition.ts";
import { GhostSteps } from "./components/ds/ghost-steps.tsx";
import { StepSection } from "./components/ds/layout.tsx";
import {
  SampleTutorial,
  SampleTutorialStart,
  type SampleTutorialStep,
  useGuidedSampleStart,
} from "./components/ds/sample-tutorial.tsx";
import { UnifiedDropZone } from "./components/ds/unified-drop-zone.tsx";
import { EmulatorBetaNotice } from "./components/emulator-beta-notice.tsx";
import { EmulatorSaveOffer } from "./components/emulator-save-offer.tsx";
import { type LoadedEmulatorRom, loadEmulatorRom, releaseLoadedEmulatorRom } from "./components/emulator-load-rom.ts";
import { loadedRomStorageFields } from "./components/loaded-rom-entry.ts";
import {
  getEmulatorJsCore,
  getSaveFileCore,
  getSaveTargetCore,
  isFdsGame,
  isPs2SaveName,
  fdsStartOf,
  hasFdsDiskSignature,
  hasWebgl2,
  prefetchEmulatorAssets,
  PS2_CORE,
} from "./components/emulatorjs.ts";
import { countDropEntries, isSaveFileName, readDropEntries } from "./drop-destination.ts";
import { isArchiveFileName, isRomFileName, isWeaveFileName } from "./file-classification.ts";
import { TEST_COMPANION_EXTENSIONS, TEST_SUPPORTED_FILES } from "./page-supported-files.ts";
import { getFileInputAcceptAttributes } from "./file-input-accept.ts";
import {
  disposeEmulatorAudioContext,
  prepareEmulatorAudioContext,
  registerEmulatorStartRequestHandler,
  releaseEmulatorAudioContext,
} from "./emulator-audio-context.ts";
import { startOpenRequest } from "./emulator-open-request.ts";
import {
  type EmulatorError,
  KeepNotice,
  Msu1Controls,
  PendingSaveTray,
  PlayerSlowNotice,
  RomLoadProgress,
  SaveLoadMessage,
  SaveStorageOffNotice,
  SaveWarningsNotice,
  TestNotices,
} from "./emulator-test-view-parts.tsx";
import { resolveGuidedSampleHref } from "./guided-sample-start.ts";
import { useRomWeaverAssetBaseUrl, useRomWeaverSettings, useUiLocalizer } from "./settings-context.tsx";
import { createLogger } from "../../lib/logging.ts";
import { getErrorCode } from "../../presentation/errors.ts";
import type { RemoteEntry } from "../../lib/remote/remote-directory.ts";
import { rememberRemoteKept } from "../../lib/remote/remote-kept.ts";
import { readSaveSyncNotice, subscribeSaveSyncNotice } from "../../lib/remote/save-sync-state.ts";
import { keepTestRom } from "../../storage/browser/kept-roms.ts";
import type { LocalFolderRomEntry } from "../../storage/browser/local-folder-index.ts";
import { reconcileLocalFolderSavesOnLaunch } from "../../storage/browser/local-folder-save-sync.ts";
import { KeptRomsPanel } from "./kept-roms-panel.tsx";
import { LocalFolderPanel, type LocalFolderPlaySource, localFolderReadError } from "./local-folder-panel.tsx";
import type { RemotePlayed } from "./remote-download.tsx";
import { RemoteLibraryPanel } from "./remote-library-panel.tsx";
import { RemotePlayRequest } from "./remote-play-request-view.tsx";
import { useEmulatorGameUrl } from "./use-emulator-game-url.ts";
import { type SaveWarnings, useEmulatorSaveReport } from "./use-emulator-save-report.ts";
import { useEmulatorSteps } from "./use-emulator-steps.ts";
import { useFdsCheck } from "./use-fds-check.ts";
import { useKeptPlace } from "./use-kept-place.ts";
import { useLatestRef } from "./use-latest-ref.ts";
import { useFullscreenDialog, usePlayerFullscreen } from "./use-player-fullscreen.ts";
import { usePlayerStatus } from "./use-player-status.ts";
import type { PageFileDrop } from "./public-types.ts";
import { usePageDropForwarder } from "./workflow-form-effects.ts";
import { guideLink, WORKFLOW_GUIDES } from "./workflow-guides.ts";

const logger = createLogger("emulator");

const TEST_COMPANION_ACCEPT = TEST_COMPANION_EXTENSIONS.map((extension) => `.${extension}`).join(",");

const WEBGL2_ERROR = "EmulatorJS testing requires a browser with WebGL 2.";
const TEST_SAMPLE_ASSET = "hello-world.nes";
const TEST_ACTIVITY_KEY = "test";
/** `failedSave` of the report that Stop left the game running. */
const STOP_FAILURE = "stop";
/** Longest age at which a sync failure is still shown to a mounting player. */
const SYNC_NOTICE_FRESH_MS = 30_000;
const isMsu1Sidecar = (file: File) => /\.(msu|pcm|msu1)$/i.test(file.name);

const shouldKeepRom = (keepingEnabled: boolean, alwaysKept: Pick<WeakSet<File>, "has">, file: File) =>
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

const errorFields = (reason: unknown, fallback: string) => ({
  code: getErrorCode(reason),
  detail: reason instanceof Error && reason.message.trim() ? reason.message : fallback,
});

const hasRetryTarget = (file: File | undefined, localEntry: LocalFolderRomEntry | undefined): boolean =>
  Boolean(file || localEntry);

const lastPickedFileForRetry = (
  file: File,
  localEntry: LocalFolderRomEntry | undefined,
  disposers: Pick<WeakMap<File, unknown>, "has">,
): File | undefined => (localEntry || disposers.has(file) ? undefined : file);

const reconcileLocalFolderLaunch = async (
  localEntry: LocalFolderRomEntry | undefined,
  target: { core: string; fileName: string; saveId: string },
  stopIfCancelled: () => void,
): Promise<void> => {
  if (!localEntry) return;
  await reconcileLocalFolderSavesOnLaunch({
    core: target.core,
    fileName: target.fileName,
    relativePath: localEntry.relativePath,
    saveId: target.saveId,
    stemCollision: localEntry.stemCollision,
  });
  stopIfCancelled();
};

const isCoarsePointer = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(pointer: coarse)").matches;

const hasActiveUserGesture = () => typeof navigator !== "undefined" && navigator.userActivation?.isActive === true;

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
  const saveCore = getSaveFileCore(fileName);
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
 * The system a held save names, by platform (Save editor) or, for a dropped save, by its name or size.
 */
const heldSaveCore = (held: PendingTestSave): string | undefined => {
  if (held.platform) return getEmulatorJsCore(held.platform);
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
  const ownIds = namesOther ? await loaded.saveIds?.() : undefined;
  return [checksum, ...(ownIds ?? [])];
};

/** Clears the held save that went into the game, unless `heldDrop` has already replaced it in the same slot. */
const clearLoadedSave = async (loaded: PendingTestSave | undefined, heldDrop: PendingTestSave | undefined) => {
  if (!loaded) return;
  if (heldDrop && heldDrop.slot === loaded.slot) return;
  await clearPendingTestSave(loaded.slot);
};

type CoreChoice = { core: string; refusal?: undefined } | { core?: undefined; refusal: EmulatorError };

/** The core that plays a loaded ROM, or why the ROM cannot be played. */
const coreForRom = (loaded: LoadedEmulatorRom): CoreChoice => {
  const summary = `Cannot play ${loaded.fileName}.`;
  if (loaded.blob.size === 0) {
    return { refusal: { detail: "The file is empty (0 bytes). Choose a ROM that has data.", summary } };
  }
  const core = getEmulatorJsCore(loaded.platform, loaded.fileName);
  if (core) return { core };
  return {
    refusal: {
      detail: "No emulator core is available for this file. Choose a supported ROM.",
      summary,
    },
  };
};

/** Makes room for a picked game. A file that cannot hold one MUST NOT close the disc that is being played. */
const releaseLargeEntriesFor = (file: File) => {
  if (file.size > 0 && (isRomFileName(file.name) || isArchiveFileName(file.name))) releaseLargeEntries();
};

/**
 * Why a picked Famicom Disk System image cannot take the running game's place. With no game running, the image
 * still loads and the page names what is wrong with it.
 */
const fdsRefusal = async (loaded: LoadedEmulatorRom, gameRunning: boolean): Promise<EmulatorError | undefined> => {
  if (!gameRunning) return undefined;
  const isFds = await hasFdsDiskSignature(loaded.blob).catch(() => false);
  if (fdsStartOf(loaded, isFds) !== "refused") return undefined;
  return {
    detail: "The file does not contain a Famicom Disk System disk signature. Choose a valid FDS disk image.",
    summary: `Cannot play ${loaded.fileName}.`,
  };
};

/** The core for a picked ROM, or why the ROM is not loaded. */
const checkPickedRom = async (loaded: LoadedEmulatorRom, gameRunning: boolean): Promise<CoreChoice> => {
  const choice = coreForRom(loaded);
  if (choice.refusal) return choice;
  const refusal = await fdsRefusal(loaded, gameRunning);
  return refusal ? { refusal } : choice;
};

const packLacksSnes = (msu1Files: File[] | undefined, core: string) => Boolean(msu1Files?.length && core !== "snes");

const msu1SnesRequired = (localizer: ReturnType<typeof useUiLocalizer>): EmulatorError => ({
  detail: localizer.message("ui.test.msu1.snesRequired"),
  summary: localizer.message("ui.test.msu1.failed"),
});

/** Attaches the MSU-1 pack on the first call, and only when the drop carried one. */
const createPackAttacher = (msu1Files: File[], attach: (files: File[]) => void) => {
  let packWaits = msu1Files.length > 0;
  return () => {
    if (packWaits) attach(msu1Files);
    packWaits = false;
  };
};

/** The fields that only some session entries have. `disposers` close the kept ROMs that play again. */
const optionalEntryFields = (
  loaded: LoadedEmulatorRom,
  {
    core,
    disposers,
    file,
    msu1Files,
  }: { core: string; disposers: WeakMap<File, () => Promise<void>>; file: File; msu1Files: File[] | undefined },
) => ({
  ...(core === "snes" && msu1Files?.length ? { pendingMsu1Files: msu1Files } : {}),
  ...loadedRomStorageFields(loaded),
  ...(disposers.has(file)
    ? { artifact: { dispose: async () => disposers.get(file)?.(), getBlob: async () => loaded.blob } }
    : {}),
});

type ChosenSave = {
  failure?: EmulatorError;
  /** The held save that `save` was converted from. */
  matched?: PendingTestSave;
  save?: PlayerSave;
  /** A save dropped with the ROM that waits for another one. */
  waiting?: HeldDrop;
};

/** Picks and converts the save that a ROM loads with. */
const chooseSave = async (
  held: readonly PendingTestSave[],
  saves: readonly File[],
  rom: { acceptsUnnamed: boolean; blob: Blob; core: string; saveIds: readonly string[] },
): Promise<ChosenSave> => {
  const { failure: dropFailure, heldDrop: waiting, romSave } = await routeDroppedSave(rom.core, saves);
  // A save dropped with the ROM wins; a fitting held save then stays held for a later load.
  const fitting = romSave ? undefined : held.find((candidate) => heldSaveFits(candidate, rom));
  // The file is read before anything changes, so an unreadable save fails the load without losing the held save.
  const parts = fitting
    ? [new File([new Uint8Array(fitting.bytes)], fitting.fileName)]
    : await readSaveParts(romSave ?? []);
  const { failure, save }: SaveConversion = parts.length
    ? await convertForGame(parts, { core: rom.core, rom: rom.blob })
    : {};
  // A held save that did not convert stays held.
  return { failure: failure ?? dropFailure, matched: save ? fitting : undefined, save, waiting };
};

/** The Save editor's copy stays a preview: it is a test of an edit, not a replacement. */
const isSaveEdit = ({ matched }: ChosenSave) => Boolean(matched?.platform);

/** Stores a dropped save, which is the visitor's to keep, and releases the held save it came from. */
const storeChosenSave = async (
  chosen: ChosenSave,
  game: { fileName: string; saveId: string },
  stopIfCancelled: () => void,
) => {
  const { matched, save, waiting } = chosen;
  const heldDrop = waiting?.held;
  // Stored before the player mounts so it boots once, with the save already in place.
  const outcome =
    save?.bytes && !isSaveEdit(chosen) ? await loadDroppedSram(game.saveId, save.bytes, game.fileName) : undefined;
  stopIfCancelled();
  // Dolphin's card is written by the player, so its held save stays until the player reports it.
  const cardSave = save?.cardFiles && heldDrop?.slot !== matched?.slot ? matched : undefined;
  if (!cardSave) await clearLoadedSave(matched, heldDrop);
  return { cardSave, outcome };
};

/** Hands the player the save it reads at game start, when that is not the stored one. */
const stageChosenSave = (chosen: ChosenSave, saveId: string, outcome: "preview" | "stored" | undefined) => {
  const { save } = chosen;
  if (save?.bytes && outcome !== "stored") setEmulatorSavePreview(saveId, save.bytes);
  if (save?.cardFiles) stageEmulatorCardFiles(saveId, save.cardFiles, isSaveEdit(chosen));
};

type HeldWarnings = { fileName: string; list: readonly string[] };

const chosenSaveWarnings = ({ matched, save }: ChosenSave, joined: HeldWarnings | undefined) => [
  ...(matched && joined?.fileName === matched.fileName ? joined.list : []),
  ...(save?.warnings ?? []),
];

/** Says that the held save on show did not go into the ROM that was picked alone. */
const heldSaveMismatch = (
  shown: PendingTestSave | undefined,
  { matched }: ChosenSave,
  romFileName: string,
): EmulatorError | undefined => {
  if (!shown || shown === matched || !heldSaveCore(shown)) return undefined;
  return {
    detail: shown.romSha1 ? "Choose the ROM linked to the uploaded save." : "Choose a ROM for the save's game system.",
    summary: `${romFileName} does not match ${shown.fileName}.`,
  };
};

const previewOnlyGame = (outcome: "preview" | "stored" | undefined, gameId: string) =>
  outcome === "preview" ? gameId : undefined;

/** Makes a loaded ROM the current game. Shows which save it plays, which one still waits, and what went wrong. */
const showLoadedGame = (
  entry: EmulatorSessionEntry,
  saves: {
    chosen: ChosenSave;
    held: readonly PendingTestSave[];
    outcome: "preview" | "stored" | undefined;
    saveId: string;
    savesDropped: boolean;
  },
  view: {
    heldWarningsRef: { current: HeldWarnings | undefined };
    setError: (error: EmulatorError) => void;
    setPendingSave: (save: PendingTestSave | undefined) => void;
    setPreviewOnlyGameId: (gameId: string | undefined) => void;
    setSaveWarnings: (warnings: SaveWarnings) => void;
  },
) => {
  const { chosen, held, outcome, saveId, savesDropped } = saves;
  addEntry({ ...entry, ...(chosen.save ? { savePreviewRevision: 1 } : {}) });
  // Replacing the current game with the same ROM clears that ROM's preview, so these are set after addEntry.
  stageChosenSave(chosen, saveId, outcome);
  view.setPreviewOnlyGameId(previewOnlyGame(outcome, entry.id));
  const list = chosenSaveWarnings(chosen, view.heldWarningsRef.current);
  view.setSaveWarnings({ gameId: entry.id, list, revision: 1 });
  const heldDrop = chosen.waiting?.held;
  if (heldDrop) {
    view.heldWarningsRef.current = { fileName: heldDrop.fileName, list: chosen.waiting?.warnings ?? [] };
  }
  view.setPendingSave(heldDrop ?? held.find((candidate) => candidate !== chosen.matched));
  const saveError = chosen.failure ?? (savesDropped ? undefined : heldSaveMismatch(held[0], chosen, entry.fileName));
  if (saveError) view.setError(saveError);
};

/** Puts back a held GameCube save that the player did not get to put on the card. */
const returnHeldCardSave = (
  heldCardSaveRef: { current: PendingTestSave | undefined },
  setPendingSave: (save: PendingTestSave) => void,
) => {
  if (heldCardSaveRef.current) setPendingSave(heldCardSaveRef.current);
  heldCardSaveRef.current = undefined;
};

type LoadedGame = { game: EmulatorSessionEntry; identity: ReturnType<typeof createEmulatorGameIdentity> };

/** The running game, when a save with this file name can go into it. */
const gameForSave = (loaded: LoadedGame | undefined, first: File | undefined) => {
  const game = loaded?.game;
  if (!(loaded && game?.core && first)) return undefined;
  const core = getSaveTargetCore(game.core, game.platform);
  return saveFitsCore(core, first.name) ? { core, game, identity: loaded.identity } : undefined;
};

const coreOfGame = (game: EmulatorSessionEntry | null) => {
  if (!game) return null;
  return game.core || getEmulatorJsCore(game.platform, game.fileName);
};

/** The practice ROM, or undefined once another load takes over. */
const fetchSampleRom = async (url: string, signal: AbortSignal, superseded: () => boolean) => {
  const response = await fetch(url, { signal });
  if (superseded()) return undefined;
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return new File([await response.blob()], TEST_SAMPLE_ASSET, { type: "application/octet-stream" });
};

const loadActivityOf = (loading: boolean, pendingSave: PendingTestSave | undefined) => {
  if (loading) return "staging";
  return pendingSave?.memoryOnly ? "ready" : "idle";
};

/** A player has its place here once nothing is missing and nothing refuses the game. */
const hasStage = (needed: readonly unknown[], refusals: readonly unknown[]) =>
  needed.every(Boolean) && !refusals.some(Boolean);

type EmulatorTestViewProps = {
  /** False while another workflow tab is shown; the running game pauses until the view returns. */
  active?: boolean;
  /** Files dropped on the page or routed here from another tab. */
  pageDrop?: PageFileDrop | null;
  /** Takes a weave, which Apply has to build before there is a game to play. */
  onPlayWeave?: (files: File[]) => void;
  /** Names of saves that were dropped with a weave and so were not loaded. */
  skippedSaves?: string[];
  onDismissSkippedSaves?: () => void;
};

/** Only these names can hold a weave, so any other pick loads without a listing. */
const mayHoldWeave = (file: File) => isWeaveFileName(file.name) || isArchiveFileName(file.name);

const holdsWeave = async (files: File[]) => countDropEntries(await readDropEntries(files)).weaves > 0;

const SAVE_NOTICES = {
  cardSetAside: { detail: "ui.test.cardSetAside.detail", summary: "ui.test.cardSetAside.summary" },
  unread: { detail: "ui.test.saveUnread.detail", summary: "ui.test.saveUnread.summary" },
} as const;

/** The notice that the shown game's player has about its stored save. */
const saveNoticeFor = (
  game: EmulatorSessionEntry | null,
  saveId: string | undefined,
  notice: { saveId: string; kind: keyof typeof SAVE_NOTICES } | undefined,
) => (game && notice && notice.saveId === saveId ? SAVE_NOTICES[notice.kind] : undefined);

const hasTestNotices = ({
  closedGameName,
  currentGame,
  error,
  ignoredSaves,
  invalidFds,
  shownSaveNotice,
  skippedSaves,
}: {
  closedGameName: string | null;
  currentGame: EmulatorSessionEntry | null;
  error: EmulatorError | null;
  ignoredSaves: object | undefined;
  invalidFds: boolean;
  shownSaveNotice: object | undefined;
  skippedSaves: string[] | undefined;
}) => {
  const hasSaveNotice = Boolean(ignoredSaves || shownSaveNotice || skippedSaves?.length);
  return Boolean(error || invalidFds || hasSaveNotice || (!currentGame && closedGameName));
};

const PracticeStart = ({
  assetBaseUrl,
  error,
  hidden,
  loading,
  onStart,
}: {
  assetBaseUrl: ReturnType<typeof useRomWeaverAssetBaseUrl>;
  error: string;
  hidden: boolean;
  loading: boolean;
  onStart: () => void;
}) => {
  const localizer = useUiLocalizer();
  if (hidden) return null;
  return (
    <SampleTutorialStart
      chipLabel={localizer.message("ui.tutorial.tryTest")}
      documentation={{
        href: resolveAssetUrl(assetBaseUrl, WORKFLOW_GUIDES.test.path),
        label: guideLink(WORKFLOW_GUIDES.test.path, localizer.message(WORKFLOW_GUIDES.test.label), localizer).text,
      }}
      downloadHref={resolveAssetUrl(assetBaseUrl, TEST_SAMPLE_ASSET)}
      downloadLabel="Download the sample ROM"
      downloadName={TEST_SAMPLE_ASSET}
      error={error}
      guideHref={resolveGuidedSampleHref(assetBaseUrl, "test")}
      label="Start a practice run"
      loading={loading}
      onStart={onStart}
      startAction="play"
    />
  );
};

/** The session's current game, who it is, and both in a ref for work that outlasts a render. */
const useCurrentGame = () => {
  const { currentGameId, entries } = useEmulatorSession();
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
  const loadedGameRef = useRef<LoadedGame | undefined>(undefined);
  loadedGameRef.current = currentGame && currentIdentity ? { game: currentGame, identity: currentIdentity } : undefined;
  return { currentGame, currentGameId, currentIdentity, loadedGameRef };
};

/**
 * Puts what the page reports in the app log, and logs a save that fails every second once. `usePlayerStatus` logs why a
 * player ended.
 */
const useEmulatorProblemLog = (error: EmulatorError | null, isLoadSlow: boolean, core: string | null | undefined) => {
  const { code, detail, summary } = error ?? {};
  // A ref, because another game's core MUST NOT log the last load again.
  const coreRef = useLatestRef(core);
  useEffect(() => {
    if (summary) logger.error(summary, { code, detail });
  }, [code, detail, summary]);
  useEffect(() => {
    if (isLoadSlow) logger.warn("the player takes long to load", { core: coreRef.current });
  }, [coreRef, isLoadSlow]);
};

/** Builds the MSU-1 pack for the running game once its audio tracks are waiting. */
const useMsu1Pack = ({
  currentGameId,
  pendingMsu1Files,
  saveId,
  setError,
}: {
  currentGameId: ReturnType<typeof useCurrentGame>["currentGameId"];
  pendingMsu1Files: EmulatorSessionEntry["pendingMsu1Files"];
  saveId: string | undefined;
  setError: (error: EmulatorError) => void;
}) => {
  const localizer = useUiLocalizer();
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
  }, [currentGameId, localizer, pendingMsu1Files, saveId, setError]);
};

const EmulatorTestView = ({
  active = true,
  onDismissSkippedSaves,
  onPlayWeave,
  pageDrop,
  skippedSaves,
}: EmulatorTestViewProps) => {
  const { currentGame, currentGameId, currentIdentity, loadedGameRef } = useCurrentGame();
  const closedGameName = useClosedGameName();
  const assetBaseUrl = useRomWeaverAssetBaseUrl();
  const localizer = useUiLocalizer();
  const settings = useRomWeaverSettings();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const loadAbortControllerRef = useRef<AbortController | null>(null);
  const lastPickedRomRef = useRef<File | undefined>(undefined);
  const lastPickedLocalRef = useRef<LocalFolderRomEntry | undefined>(undefined);
  const localFolderFilesRef = useRef(new WeakMap<File, LocalFolderRomEntry>());
  const sampleAbortControllerRef = useRef<AbortController | null>(null);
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
  const remoteFilesRef = useRef(new WeakMap<File, RemoteEntry>());
  const playbackDisposersRef = useRef(new WeakMap<File, () => Promise<void>>());
  const keepingEnabledRef = useRef(settings.keepTestedRomsEnabled === true);
  keepingEnabledRef.current = settings.keepTestedRomsEnabled === true;
  const [sampleLoading, setSampleLoading] = useState(false);
  const [sampleTutorialActive, setSampleTutorialActive] = useState(false);
  const [pendingSave, setPendingSave] = useState<PendingTestSave>();
  const heldWarningsRef = useRef<HeldWarnings>(undefined);
  // A held GameCube save that the player has not put on the card yet.
  const heldCardSaveRef = useRef<PendingTestSave>(undefined);
  const dropTurnRef = useRef(0);
  const [ignoredSaves, setIgnoredSaves] = useState<{ names: string[]; used: string }>();
  const [offerSlot, setOfferSlot] = useState<HTMLDivElement | null>(null);
  const [copySlot, setCopySlot] = useState<HTMLElement | null>(null);
  const [saveAgeSlot, setSaveAgeSlot] = useState<HTMLElement | null>(null);
  // What to tell the running game's player about the stored save it did not start with.
  const [saveNotice, setSaveNotice] = useState<{ saveId: string; kind: keyof typeof SAVE_NOTICES }>();
  const saveId = currentIdentity?.saveId;
  useEmulatorSteps({ core: coreOfGame(currentGame), game: currentGame, iframeRef, saveId });
  const remoteLaunch = useRemoteLaunchSync({
    core: coreOfGame(currentGame),
    platform: currentGame?.platform,
    entryId: currentGame?.id,
    fileName: currentGame?.fileName,
    saveId,
  });
  const { markSynced: markLaunchSynced } = remoteLaunch;
  const playerToast = usePlayerToast(saveId);
  // A ref, because a language change MUST NOT register the running player again.
  const localizerRef = useLatestRef(localizer);
  const { showToast } = playerToast;
  const hasMemoryStick = coreOfGame(currentGame) === "psp";
  // A save that did not sync, whether while playing or just before this player mounted.
  useEffect(() => {
    const show = () => {
      const notice = readSaveSyncNotice();
      const isThisGame = notice?.saveId === saveId || (hasMemoryStick && notice?.saveId === PSP_MEMORY_STICK_ID);
      if (!(notice && saveId && isThisGame) || Date.now() - notice.at > SYNC_NOTICE_FRESH_MS) return;
      showToast(localizerRef.current.message(notice.messageId, notice.values));
    };
    show();
    return subscribeSaveSyncNotice(show);
  }, [hasMemoryStick, localizerRef, saveId, showToast]);
  const romSha1 = currentIdentity?.checksum;
  const currentGameName = currentIdentity?.gameName;
  const pendingMsu1Files = currentGame?.pendingMsu1Files;
  const msu1Pack = currentGame?.msu1Pack;
  useMsu1Pack({ currentGameId, pendingMsu1Files, saveId, setError });
  const savePreviewRevision = currentGame?.savePreviewRevision ?? 0;
  const saveReport = useEmulatorSaveReport({
    currentGame,
    currentGameId,
    currentIdentity,
    heldCardSaveRef,
    iframeRef,
    localizer,
    savePreviewRevision,
    setPendingSave,
  });
  const { forgetSaveLoadFailure, setPreviewOnlyGameId, setSaveWarnings } = saveReport;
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
      // Two formats of a disc share a save but are two ROMs. Each keeps the ID only it has.
      void Promise.resolve(currentGame.saveIds?.())
        .then(async (ids) => {
          const gameId = ids?.[0] ?? romSha1;
          await keepTestRom(gameId, file);
          const entry = remoteFilesRef.current.get(file);
          // The next play of this server file starts from the kept copy.
          if (entry) rememberRemoteKept(entry, gameId);
        })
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
  // A ref, because the stopped game is read further down, after the player's state.
  const stoppedGameRef =
    useRef<Pick<ReturnType<typeof useStoppedGame>, "onPlayerAdded" | "onPlayerRemoved" | "takeResumeState">>(undefined);
  const keepPlaceRef = useRef<ReturnType<typeof useKeptPlace>>(undefined);
  // Nothing moves until EmulatorJS has loaded. The page says so when that takes long.
  const [isLoadSlow, setLoadSlow] = useState(false);
  const registerPlayerFrame = useCallback(
    (frame: HTMLIFrameElement | null) => {
      iframeRef.current = frame;
      if (!(frame && saveId)) return undefined;
      setSaveNotice(undefined);
      // A new frame, such as a retry, has only begun to load.
      setLoadSlow(false);
      forgetSaveLoadFailure();
      stoppedGameRef.current?.onPlayerAdded();
      const unregister = registerEmulatorSaveBridge(frame, saveId, {
        onReadFailed: () => setSaveNotice({ kind: "unread", saveId }),
        onCardSetAside: () => setSaveNotice({ kind: "cardSetAside", saveId }),
        onWriteFailed: (reason, kind) => {
          const report = {
            ...errorFields(reason, localizerRef.current.message("ui.test.saveNotStored.detail")),
            failedSave: `${saveId} ${kind}`,
            summary: localizerRef.current.message("ui.test.saveNotStored.summary"),
          };
          // The player tries again every second. That MUST NOT hide why Stop left the game running.
          setError((current) => (current?.failedSave === STOP_FAILURE ? current : report));
        },
        // By kind: hiding the game writes its in-game save. That does not restore a lost save state.
        onWriteStored: (kind) =>
          setError((current) => {
            const isSolved = current?.failedSave === `${saveId} ${kind}`;
            // Stop failed because of the in-game save, which is stored now.
            const isStopSolved = kind === "save-sram" && current?.failedSave === STOP_FAILURE;
            return isSolved || isStopSolved ? null : current;
          }),
        takeResumeState: () => stoppedGameRef.current?.takeResumeState(currentGameId ?? undefined),
      });
      return () => {
        keepPlaceRef.current?.();
        stoppedGameRef.current?.onPlayerRemoved(frame);
        unregister();
        iframeRef.current = null;
        // A restart or reload of this game replaces the player. The new one takes the same audio.
        if (currentGameName) releaseEmulatorAudioContext(currentGameName);
      };
    },
    [currentGameId, currentGameName, forgetSaveLoadFailure, localizerRef, saveId],
  );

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

  const currentBlob = currentGame?.blob || null;
  const storageEnabled = settings.emulatorSaveStorageEnabled !== false;
  const { awaitsPack, gameUrl, msu1Files, restartPlayer } = useEmulatorGameUrl({
    currentBlob,
    msu1Pack,
    pendingMsu1Files,
    savePreviewRevision,
  });

  const loadedCore = coreOfGame(currentGame);
  const playerStatus = usePlayerStatus({ core: loadedCore, frameRef: iframeRef, gameUrl, saveId });
  useEmulatorProblemLog(error, isLoadSlow, loadedCore);
  useEffect(() => {
    if (!(gameUrl && saveId)) return undefined;
    const handlePlayerLoad = (event: MessageEvent<unknown>) => {
      const data = readPlayerMessage(event, iframeRef.current, saveId);
      if (!data) return;
      if (data.kind === "player-load-slow") setLoadSlow(true);
      else if (data.kind === "player-loaded" || data.kind === "player-load-failed") setLoadSlow(false);
    };
    window.addEventListener("message", handlePlayerLoad);
    return () => {
      window.removeEventListener("message", handlePlayerLoad);
      setLoadSlow(false);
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
      // The entry changes as it gets its bytes. That ends this effect before the lines above run.
      setPreparing(false);
    };
  }, [currentGame]);

  const { fullscreen, playerShellRef, pseudoFullscreen, setPseudoFullscreen, toggleFullscreen } =
    usePlayerFullscreen(currentGame);

  const stopLoading = useCallback(() => {
    loadAbortControllerRef.current?.abort();
    loadAbortControllerRef.current = null;
    setBusy(false);
    setLoadProgress(null);
  }, []);

  const { cancelSelection, candidateSelectionDialog, selectFile } = useCandidateSelection({
    onCancelSelection: stopLoading,
  });
  // Only a ZIP with no ROM asks for several entries. Taking them all, unasked, leaves the load to report that,
  // where declining would report a cancelled selection.
  useInputSelectionHandler(
    "test",
    (request) => {
      if (!request.multiSelect) return selectFile(request);
      const ids = request.candidates.map((candidate) => candidate.id);
      return Promise.resolve({ id: ids[0] as string, ids });
    },
    active,
  );

  const handleFiles = useCallback(
    async (
      files: File[],
      {
        prepareAudio = true,
        saves = [],
        keepHeldSave = false,
        msu1Files,
      }: { prepareAudio?: boolean; saves?: readonly File[]; keepHeldSave?: boolean; msu1Files?: File[] } = {},
    ): Promise<boolean> => {
      const file = files[0];
      if (!file) return false;
      const localEntry = localFolderFilesRef.current.get(file);
      lastPickedLocalRef.current = localEntry;
      lastPickedRomRef.current = lastPickedFileForRetry(file, localEntry, playbackDisposersRef.current);
      if (!hasWebgl2()) {
        setError({
          blocksPlayer: true,
          detail: "Enable hardware acceleration, or use a browser that supports WebGL 2.",
          summary: WEBGL2_ERROR,
        });
        return false;
      }
      // A dialog left open for the earlier load would cancel this one when closed.
      cancelSelection();
      loadAbortControllerRef.current?.abort();
      const abortController = new AbortController();
      loadAbortControllerRef.current = abortController;
      // A game opened from Apply can overtake this load. It MUST NOT then stay busy until this load ends.
      const isNewest = startOpenRequest(() => {
        if (loadAbortControllerRef.current === abortController) stopLoading();
      });
      const cancelled = () =>
        abortController.signal.aborted || loadAbortControllerRef.current !== abortController || !isNewest();
      // Once a load is cancelled it stays so, and the catch block below ends it without a message.
      const stopIfCancelled = () => {
        if (cancelled()) throw new DOMException("Another load took over.", "AbortError");
      };
      const reportFailure = (reason: unknown) => {
        if (cancelled()) return;
        setError({
          ...errorFields(reason, "The ROM could not be prepared for the emulator."),
          summary: `Could not load ${file.name}.`,
        });
      };
      const endLoad = () => {
        if (loadAbortControllerRef.current !== abortController) return;
        loadAbortControllerRef.current = null;
        setLoadProgress(null);
        setBusy(false);
      };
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
      try {
        const startupT0 = performance.now();
        releaseLargeEntriesFor(file);
        prefetchEmulatorAssets(getEmulatorJsCore(undefined, file.name), {
          fdsBios: isFdsGame({ fileName: file.name }),
        });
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
        const romLoadMs = Math.round(performance.now() - startupT0);
        loadedRom = loaded;
        stopIfCancelled();
        const { core, refusal } = await checkPickedRom(loaded, loadedGameRef.current !== undefined);
        const checkMs = Math.round(performance.now() - startupT0 - romLoadMs);
        stopIfCancelled();
        if (refusal) {
          // The running game stays, because nothing replaces it.
          setError(refusal);
          return false;
        }
        console.debug(`[emulator-startup] file=${file.name} core=${core} romLoadMs=${romLoadMs} checkMs=${checkMs}`);
        prefetchEmulatorAssets(core, { fdsBios: isFdsGame(loaded) });
        if (packLacksSnes(msu1Files, core)) setError(msu1SnesRequired(localizer));
        const entry = {
          blob: loaded.blob,
          checksum: loaded.checksum,
          saveIds: loaded.saveIds,
          gameCode: loaded.gameCode,
          core,
          fileName: loaded.fileName,
          id: createLocalEntryId(loaded.fileName),
          platform: loaded.platform,
          source: "local" as const,
          originalFile: file,
          ...optionalEntryFields(loaded, { core, disposers: playbackDisposersRef.current, file, msu1Files }),
        };
        const { gameName, saveId: loadedSaveId } = createEmulatorGameIdentity(entry);
        await reconcileLocalFolderLaunch(
          localEntry,
          { core: getSaveTargetCore(core, loaded.platform), fileName: loaded.fileName, saveId: loadedSaveId },
          stopIfCancelled,
        );
        await reconcileRemoteLaunch({
          core,
          platform: loaded.platform,
          fileName: loaded.fileName,
          saveId: loadedSaveId,
        });
        stopIfCancelled();
        markLaunchSynced(entry.id);
        const held = await readPendingTestSaves();
        stopIfCancelled();
        const saveCore = getSaveTargetCore(core, loaded.platform);
        pendingReadRevisionRef.current += 1;
        setPendingSave(held[0]);
        const saveIds = await readHeldSaveIds(held, loaded);
        stopIfCancelled();
        const chosen = await chooseSave(held, saves, {
          acceptsUnnamed: !keepHeldSave,
          blob: loaded.blob,
          core: saveCore,
          saveIds,
        });
        stopIfCancelled();
        const { cardSave, outcome } = await storeChosenSave(
          chosen,
          { fileName: loaded.fileName, saveId: loadedSaveId },
          stopIfCancelled,
        );
        stopIfCancelled();
        heldCardSaveRef.current = cardSave;
        if (prepareAudio) prepareEmulatorAudioContext(gameName);
        // Set only for a load that opens a player, which reads it for its startup log.
        (window as Window & { __romWeaverStartupT0?: number }).__romWeaverStartupT0 = startupT0;
        // The session entry frees the ROM from here on.
        loadedRom = undefined;
        showLoadedGame(
          entry,
          { chosen, held, outcome, saveId: loadedSaveId, savesDropped: saves.length > 0 },
          { heldWarningsRef, setError, setPendingSave, setPreviewOnlyGameId, setSaveWarnings },
        );
        return true;
      } catch (reason) {
        reportFailure(reason);
        return false;
      } finally {
        releaseLoadedEmulatorRom(loadedRom);
        endLoad();
      }
    },
    [cancelSelection, loadedGameRef, localizer, markLaunchSynced, setPreviewOnlyGameId, setSaveWarnings, stopLoading],
  );
  // A drop can carry a ROM and its battery save together; the save rides along with the ROM.
  // A save dropped alone waits for the next ROM, like a save the Save editor hands over. It survives a
  // reload only while save storage is on.
  const applySaveToCurrentGame = useCallback(
    async (saves: readonly File[], beforeRestart: () => void): Promise<boolean> => {
      const target = gameForSave(loadedGameRef.current, saves[0]);
      if (!target || busy) return false;
      const { core, game, identity } = target;
      dropTurnRef.current += 1;
      const turn = dropTurnRef.current;
      const save = await convertPlayerSave(await readSaveParts(saves), { core, rom: game.blob });
      // A game that changed meanwhile leaves the save for the next ROM, and a newer drop replaces it.
      if (loadedGameRef.current?.game.id !== game.id) return false;
      if (turn !== dropTurnRef.current) return true;
      const outcome = save.bytes ? await loadDroppedSram(identity.saveId, save.bytes, game.fileName) : undefined;
      if (loadedGameRef.current?.game.id !== game.id) return true;
      if (save.cardFiles) {
        stageEmulatorCardFiles(identity.saveId, save.cardFiles, false);
        // The new files take the place of a held save that the player had not put on the card yet.
        returnHeldCardSave(heldCardSaveRef, setPendingSave);
      }
      setPreviewOnlyGameId(previewOnlyGame(outcome, game.id));
      const revision = (loadedGameRef.current.game.savePreviewRevision ?? 0) + 1;
      setSaveWarnings({ gameId: game.id, list: save.warnings, revision });
      setError(null);
      beforeRestart();
      restartCurrentGameWithSave(game.id);
      return true;
    },
    [busy, loadedGameRef, setPreviewOnlyGameId, setSaveWarnings],
  );
  const attachDroppedMsu1 = useCallback(
    (msu1Files: File[]) => {
      if (currentGame?.core === "snes") {
        setError(null);
        setMsu1Files(currentGame.id, msu1Files);
        return;
      }
      setError(msu1SnesRequired(localizer));
    },
    [currentGame, localizer],
  );
  const stageOrApplyDroppedSave = useCallback(
    (saves: readonly File[], msu1Files: File[]) => {
      // The pack goes on with the save, so the game restarts once and the engine reads one of them at a time.
      // The visitor added a save, so the reminder to add one is done.
      onDismissSkippedSaves?.();
      const attachPack = createPackAttacher(msu1Files, attachDroppedMsu1);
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
    [applySaveToCurrentGame, attachDroppedMsu1, onDismissSkippedSaves],
  );
  const loadDroppedFiles = useCallback(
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
      void handleFiles(roms, { msu1Files, saves: used });
    },
    [attachDroppedMsu1, handleFiles, stageOrApplyDroppedSave],
  );
  const handleDroppedFiles = useCallback(
    (files: File[]): void | Promise<void> => {
      if (!(onPlayWeave && files.some(mayHoldWeave))) return loadDroppedFiles(files);
      return holdsWeave(files).then((weave) => {
        if (weave) onPlayWeave(files);
        else loadDroppedFiles(files);
      });
    },
    [loadDroppedFiles, onPlayWeave],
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
      const superseded = () => abortController.signal.aborted || sampleAbortControllerRef.current !== abortController;
      try {
        const url = resolveAssetUrl(assetBaseUrl, TEST_SAMPLE_ASSET);
        const file = await fetchSampleRom(url, abortController.signal, superseded);
        if (!file || superseded()) return;
        const playable = await handleFiles([file], { keepHeldSave: true, prepareAudio });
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

  const currentCore = coreOfGame(currentGame);
  const webglBlocked = error?.blocksPlayer === true;
  // Every route into Test ends at currentGame, so this one check covers pickers, archives, URL sessions and Apply.
  const { fdsChecking, fdsStart, invalidFds } = useFdsCheck(currentGame, currentBlob);
  // The stage stays while the player restarts or is stopped, so fullscreen does too.
  const showStage = hasStage(
    [currentGame, currentBlob, currentCore, currentIdentity],
    [awaitsPack, webglBlocked, fdsChecking, invalidFds],
  );
  const canPlay = showStage && Boolean(gameUrl);
  const fullscreenDialogRef = useFullscreenDialog({ invalidFds, pseudoFullscreen, setPseudoFullscreen, showStage });

  const workflowEmpty = !(currentGame || busy);
  const shownSaveNotice = saveNoticeFor(currentGame, saveId, saveNotice);
  const hasNotices = hasTestNotices({
    closedGameName,
    currentGame,
    error,
    ignoredSaves,
    invalidFds,
    shownSaveNotice,
    skippedSaves,
  });
  const sampleTutorialReady = !sampleLoading && currentGame?.fileName === TEST_SAMPLE_ASSET;

  const scrolledGameRef = useRef<string | null>(null);
  useEffect(() => {
    if (!(active && canPlay && currentGame)) return undefined;
    if (!isCoarsePointer()) return undefined;
    if (scrolledGameRef.current === currentGame.id) return undefined;
    scrolledGameRef.current = currentGame.id;
    const frame = requestAnimationFrame(() => {
      const player = playerShellRef.current;
      if (typeof player?.scrollIntoView !== "function") return;
      player.scrollIntoView({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "center",
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [active, canPlay, currentGame, playerShellRef]);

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
  const loadActivity = loadActivityOf(busy || sampleLoading, pendingSave);
  useEffect(() => setWorkbenchActivity(TEST_ACTIVITY_KEY, { state: loadActivity, tool: "test" }), [loadActivity]);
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

  /** A chosen save restarts the player, and the offer that led to it is reported. */
  const restartWithChangedSave = (entryId: string) => {
    saveReport.expectOfferRestart(entryId);
    restartCurrentGameWithSave(entryId);
  };
  const unloadGame = () => {
    cancelSelection();
    loadAbortControllerRef.current?.abort();
    loadAbortControllerRef.current = null;
    if (currentGame) disposeEntry(currentGame.id);
    returnHeldCardSave(heldCardSaveRef, setPendingSave);
    setBusy(false);
    setError(null);
    setLoadProgress(null);
  };

  const stoppedPlayer = useStoppedGame({
    busy,
    checksum: romSha1,
    core: currentGame?.core,
    crashed: playerStatus?.phase === "crashed",
    entryId: currentGame?.id,
    frameRef: iframeRef,
    onLeave: () => prepareEmulatorAudioContext(currentGameName),
    onStopFailed: (reason) => {
      const summary = localizer.message("ui.player.stopFailed.summary");
      const detail = errorFields(reason, localizer.message("ui.player.stopFailed.detail"));
      setError({ ...detail, failedSave: STOP_FAILURE, summary });
    },
    onStopped: () => {
      // The game has stopped, so the report that it still runs goes.
      setError((current) => (current?.failedSave === STOP_FAILURE ? null : current));
      restartPlayer();
    },
    onUnload: unloadGame,
    revision: savePreviewRevision,
    saveId,
    storageEnabled,
  });
  // The player waits for both: the stopped view's lookup and the server's saves.
  const stoppedGame = remoteLaunch.gate(stoppedPlayer);
  const { stop: stopGame } = stoppedGame;
  stoppedGameRef.current = stoppedGame;
  const keepPlace = useKeptPlace({
    active,
    core: currentGame?.core,
    entryId: currentGame?.id,
    frameRef: iframeRef,
    playerStatus,
    saveId,
    storageEnabled,
    stopKey: stoppedGame.stopKey,
    touch: isCoarsePointer(),
  });
  // In an effect, because a player that gives way to another game is removed after the render for that game.
  useLayoutEffect(() => {
    keepPlaceRef.current = keepPlace;
  }, [keepPlace]);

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
    // The load this replaces no longer ends itself, so its busy state and progress end here.
    stopLoading();
    const controller = new AbortController();
    loadAbortControllerRef.current = controller;
    return controller.signal;
  };

  const weaveOrPlay = (file: File) => {
    if (!(onPlayWeave && mayHoldWeave(file))) return handleFiles([file]);
    return holdsWeave([file]).then((weave) => {
      if (!weave) return handleFiles([file]);
      onPlayWeave([file]);
      return true;
    });
  };

  const playRemote = ({ file, dispose, entry, kept }: RemotePlayed) => {
    // Playing the kept copy MUST NOT replace it.
    if (kept) keptFilesRef.current.add(file);
    else remoteFilesRef.current.set(file, entry);
    playbackDisposersRef.current.set(file, dispose);
    return weaveOrPlay(file);
  };

  const playLocalFolderRom = ({ entry, file }: LocalFolderPlaySource) => {
    // A local-folder ROM plays from disk and MUST NOT be copied into kept ROMs.
    keptFilesRef.current.add(file);
    localFolderFilesRef.current.set(file, entry);
    return weaveOrPlay(file);
  };

  const retryLocalFolderEntry = (entry: LocalFolderRomEntry) => {
    prepareEmulatorAudioContext();
    void entry.handle
      .getFile()
      .then((file) => playLocalFolderRom({ entry, file }))
      .catch((reason: unknown) => {
        const detail =
          localFolderReadError(reason, localizer) ??
          errorFields(reason, "The ROM could not be prepared for the emulator.").detail;
        setError({ ...errorFields(reason, detail), detail, summary: `Could not load ${entry.name}.` });
      });
  };

  const getAgentStartButton = () => {
    const button = iframeRef.current?.contentDocument?.querySelector<HTMLElement>(".ejs_start_button");
    return button?.getClientRects().length ? button : null;
  };
  const getAgentPlayerState = () => {
    const frame = iframeRef.current?.contentWindow as (Window & { __romWeaverGameStarted?: boolean }) | null;
    return { started: frame?.__romWeaverGameStarted === true, startReady: Boolean(getAgentStartButton()) };
  };
  const playerEnd = describeGameEnd(localizer, playerStatus, { core: currentCore, game: currentGame });
  useAgentWorkflow("test", {
    getState: () => ({
      source: describeAgentSource(currentGame?.blob),
      game: currentGame
        ? { id: currentGame.id, name: currentGame.fileName, size: currentGame.sizeBytes, core: currentCore }
        : null,
      busy,
      preparing,
      error: error ?? playerEnd ?? null,
      progress: loadProgress,
      canPlay,
      player: getAgentPlayerState(),
      pendingSave: pendingSave ? { present: true } : null,
      saveLoadStatus: saveReport.saveLoadStatus,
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
      stop: {
        description: "Stop the game, keeping its place; a stopped game is unloaded",
        enabled: Boolean(currentGame || busy),
        execute: stopGame,
      },
      cancel: { description: "Cancel sample loading", enabled: sampleLoading, execute: cancelSampleLoad },
      discardSave: {
        description: "Remove the pending saved upload",
        enabled: Boolean(pendingSave),
        execute: discardPendingSave,
      },
      fullscreen: { description: "Toggle emulator fullscreen", enabled: showStage, execute: toggleFullscreen },
    },
  });

  return (
    <div className="emulator-test-view">
      {candidateSelectionDialog}
      {sampleTutorialActive ? (
        <SampleTutorial
          download={{ href: resolveAssetUrl(assetBaseUrl, TEST_SAMPLE_ASSET), name: TEST_SAMPLE_ASSET }}
          loadingBody="ROM Weaver is loading a tiny homebrew NES ROM for the practice run."
          onClose={closeTestSample}
          ready={sampleTutorialReady}
          steps={getTestSampleTutorialSteps(localizer)}
        />
      ) : null}
      <UnifiedDropZone
        accept={`${getFileInputAcceptAttributes().unifiedRom},${TEST_COMPANION_ACCEPT}`}
        addLabel="Choose another ROM"
        afterDropZone={
          <>
            <PendingSaveTray onDiscard={() => void discardPendingSave()} save={pendingSave} />
            <RomLoadProgress progress={loadProgress} />
            <RemotePlayRequest gameId={currentGameId} onPlay={playRemote} onPlayStart={beginLibraryPlayback} />
            {/* With a game up, the player takes this spot and Add files still reaches the server. */}
            {currentGame ? null : <RemoteLibraryPanel active={active} disabled={loadingGame} />}
          </>
        }
        beforeDropZone={
          hasNotices ? (
            <TestNotices
              closedGameName={closedGameName}
              currentGame={currentGame}
              error={error}
              ignoredSaves={ignoredSaves}
              invalidFds={invalidFds}
              onDismissError={() => setError(null)}
              onDismissIgnoredSaves={() => setIgnoredSaves(undefined)}
              skippedSaves={skippedSaves}
              onDismissSkippedSaves={onDismissSkippedSaves}
              onDismissSaveNotice={() => setSaveNotice(undefined)}
              onRetry={() => {
                const localEntry = lastPickedLocalRef.current;
                if (localEntry) {
                  retryLocalFolderEntry(localEntry);
                  return;
                }
                const file = lastPickedRomRef.current;
                if (!file) return;
                prepareEmulatorAudioContext();
                void handleFiles([file]);
              }}
              canRetry={hasRetryTarget(lastPickedRomRef.current, lastPickedLocalRef.current)}
              saveNotice={shownSaveNotice}
            />
          ) : undefined
        }
        big={workflowEmpty}
        disabled={busy || sampleLoading}
        guide={WORKFLOW_GUIDES.test}
        heroLabel="Drop or click to add a ROM or archive"
        heroLabelCoarse="Tap to add a ROM or archive"
        id="emulator-test-input"
        info={<p>Choosing another ROM stops and replaces the current game. A weave is applied, then played.</p>}
        inputId="emulator-test-file-input"
        lead={{ line1: "ui.hero.testThesis", description: "ui.hero.testDescription" }}
        multiple={true}
        onBrowseStart={() => prepareEmulatorAudioContext()}
        onDropStart={() => prepareEmulatorAudioContext()}
        onFiles={handleDroppedFiles}
        onboarding={
          <PracticeStart
            assetBaseUrl={assetBaseUrl}
            error={sampleError}
            hidden={loadProgress !== null}
            loading={sampleLoading}
            onStart={startTestSample}
          />
        }
        renderServerFiles={(close) => (
          <RemoteLibraryPanel browseOnOpen disabled={loadingGame} onChosen={close} onOpenSettings={close} />
        )}
        supported={TEST_SUPPORTED_FILES}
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
      <LocalFolderPanel
        active={active}
        disabled={loadingGame}
        onPlay={playLocalFolderRom}
        onPlayStart={beginLibraryPlayback}
      />
      <KeepNotice message={keepNotice} />
      {currentGame ? (
        <>
          <StepSection
            headerExtra={
              <PlayerHeaderButtons // The check of the ROM bytes is too short for a button to appear and leave again.
                hasBar={showStage || fdsChecking}
                onStop={unloadGame}
                source={currentGame.source}
              />
            }
            id="emulator-test-player"
            meta={<span>{formatByteSize(currentGame.sizeBytes)}</span>}
            num="2"
            title="Play"
          >
            <EmulatorGameCard game={currentGame} key={currentGame.id} saveAgeSlotRef={setSaveAgeSlot} />
            <div className="card emulator-player">
              <Msu1Controls
                disabled={loadingGame}
                game={currentGame}
                onFiles={(files) => {
                  setError(null);
                  setMsu1Files(currentGame.id, files);
                }}
              />
              <EmulatorBetaNotice
                core={currentCore}
                entryId={currentGame.id}
                frame={offerSlot}
                platform={currentGame.platform}
              />
              <EmulatorSaveOffer
                disabled={loadingGame}
                game={currentGame}
                onFailed={(reason, action) => {
                  const summary = localizer.message(
                    action === "undo" ? "ui.test.saveOffer.undoFailed" : "ui.test.saveOffer.failed",
                  );
                  setError({ ...errorFields(reason, summary), summary });
                }}
                onSaveChanged={restartWithChangedSave}
                menuSlot={copySlot}
                onDismissed={() => playerToast.showToast(localizer.message("ui.player.copyFromMenu"))}
                playerFrame={offerSlot}
                saveId={remoteLaunch.syncedSaveId}
              />
              <SaveStorageOffNotice storageEnabled={settings.emulatorSaveStorageEnabled !== false} />
              <SaveLoadMessage message={saveReport.saveMessage} />
              <SaveWarningsNotice warnings={saveReport.shownSaveWarnings} />
              <PlayerSlowNotice slow={isLoadSlow} />
              <PlayerEndAnnouncement end={playerEnd} />
              <RemoteLaunchNotice syncing={remoteLaunch.syncing} />
              <EmulatorPlayerArea
                blocked={webglBlocked}
                core={currentCore}
                dialogRef={fullscreenDialogRef}
                fdsBios={fdsStart === "fds-bios"}
                fullscreen={fullscreen}
                game={currentGame}
                gameUrl={gameUrl}
                identity={currentIdentity}
                iframeRef={iframeRef}
                msu1Files={msu1Files}
                offerSlotRef={setOfferSlot}
                onChooseRom={() => {
                  prepareEmulatorAudioContext();
                  document.getElementById("emulator-test-file-input")?.click();
                }}
                onCopySlot={setCopySlot}
                onFrameLoad={sendVisibility}
                onImportSave={(file) => stageOrApplyDroppedSave([file], [])}
                onRestartPlayer={restartPlayer}
                onRestartWithSave={() => restartWithChangedSave(currentGame.id)}
                onToggleFullscreen={toggleFullscreen}
                playerStatus={playerStatus}
                playerToast={playerToast}
                preparing={preparing}
                pseudoFullscreen={pseudoFullscreen}
                registerFrame={registerPlayerFrame}
                saveAgeSlot={saveAgeSlot}
                savePreviewRevision={savePreviewRevision}
                shellRef={playerShellRef}
                showStage={showStage}
                stoppedGame={stoppedGame}
                storageEnabled={storageEnabled}
                touch={isCoarsePointer()}
              />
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
