import { useCallback, useEffect, useRef, useState } from "react";
import { setWorkbenchActivity } from "../../lib/activity-store.ts";
import { getErrorMessage } from "../../lib/errors.ts";
import {
  clearPendingTestSave,
  listEmulatorSaves,
  replaceEmulatorSaveSram,
  setEmulatorSavePreview,
  stageEmulatorCardFiles,
  stagePendingTestSave,
  type EmulatorSaveRecord,
} from "../../storage/browser/emulator-saves.ts";
import { readRuntimeOutputBlob } from "../../storage/vfs/runtime-output.ts";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import type { SaveGameDefinition } from "../../wasm/generated/rom-weaver-rust-types.d.ts";
import { ROM_WEAVER_SAVE_FILE_EXTENSIONS } from "../../wasm/generated/rom-weaver-format-metadata.ts";
import {
  saveValueFromText,
  saveValueToText,
  type SaveCandidate,
  type SaveDocument,
  type SaveField,
  type SavePreview,
  type SaveRecognition,
  type SaveValue,
} from "../../lib/runtime/save-editor-result.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import { useRomWeaverSettings, useUiLocalizer } from "../../public/react/settings-context.tsx";
import { Notice } from "../../public/react/components/ds/feedback.tsx";
import { GhostSteps } from "../../public/react/components/ds/ghost-steps.tsx";
import { UnifiedDropZone } from "../../public/react/components/ds/unified-drop-zone.tsx";
import { WORKFLOW_GUIDES } from "../../public/react/workflow-guides.ts";
import { createEmulatorGameIdentity } from "../../public/react/components/emulator-document.ts";
import { getEmulatorJsCore, getSaveTargetCore } from "../../public/react/components/emulatorjs.ts";
import { restartCurrentGameWithSave, useEmulatorSession } from "../../public/react/emulator-session-store.ts";
import type { PageFileDrop } from "../../public/react/public-types.ts";
import {
  DiscardEditsDialog,
  EmulatorSaveActions,
  SaveEditActions,
  SaveBrowsePanel,
  SaveChangeSummary,
  SaveSourceTabs,
} from "./save-editor-parts.tsx";
import { EMPTY_BROWSE_FILTER, type BrowseFilter } from "./save-game-browser.tsx";
import { useSaveEditorAgent } from "./save-editor-agent.ts";
import { type FieldErrors, groupFields, isReadOnly, SaveFieldsStep, validateSaveField } from "./save-editor-fields.tsx";
import { resolveSaveNaming, SaveOutputStep } from "./save-editor-output.tsx";
import { gameIdOf, SaveSourceCard, SaveSourcePicker } from "./save-editor-source.tsx";
import { profileFitsSaveSize } from "./save-platform.ts";
import {
  savedByDownload,
  useDiscardGuard,
  useRequestedProfile,
  useResetSnapshot,
  undoResetAction,
} from "./save-editor-state.ts";
import { useSaveDownload, type SaveCompression } from "../use-save-download.ts";
import {
  isMissingChoice,
  NO_SAVE_CHOICES,
  toConvertArgs,
  type SaveConvertChoices,
  type SaveLayoutOption,
} from "../save-convert-options.ts";

type SaveEditorProps = {
  onSessionChange: (active: boolean) => void;
  onSelectTab?: (tab: string) => void;
  pageDrop?: PageFileDrop | null;
};

// Raw and wrapper extensions come from Rust (`RAW_SAVE_FILE_EXTENSIONS`, `SaveContainerKind::file_extensions`).
const SAVE_CONTAINERS = ROM_WEAVER_SAVE_FILE_EXTENSIONS.containers;
const saveContainerExtensions = (isGroup: (id: SaveContainerId) => boolean): string[] =>
  SAVE_CONTAINERS.filter((container) => isGroup(container.id)).flatMap((container) => [...container.extensions]);
type SaveContainerId = (typeof SAVE_CONTAINERS)[number]["id"];
const isGameSharkSpContainer = (id: SaveContainerId): boolean =>
  id === "shark_port_save" || id === "gameshark_sp_snapshot";
const SAVE_SUPPORTED_FILES = [
  { extensions: ROM_WEAVER_SAVE_FILE_EXTENSIONS.raw, labelId: "ui.saves.editor.supported.raw" },
  { extensions: saveContainerExtensions(isGameSharkSpContainer), labelId: "ui.saves.editor.supported.gamesharkSp" },
  {
    extensions: saveContainerExtensions((id) => !isGameSharkSpContainer(id)),
    labelId: "ui.saves.editor.supported.wrappers",
  },
] as const;
const SAVE_ACCEPT = `${SAVE_SUPPORTED_FILES.flatMap((group) => group.extensions.map((extension) => `.${extension}`)).join(",")},application/octet-stream`;
const GHOST_STEPS = [
  { num: "2", titleId: "ui.saves.editor.step.fields" },
  { num: "3", titleId: "ui.cheats.write" },
] as const;
const outcomeKind = (recognition?: SaveRecognition): "recognized" | "ambiguous" | "unsupported" | "unknown" => {
  const outcome = recognition?.outcome;
  if (!outcome || typeof outcome !== "object") return recognition?.candidates?.length === 1 ? "recognized" : "unknown";
  if ("recognized" in outcome) return "recognized";
  if ("ambiguous" in outcome) return "ambiguous";
  if ("unsupported" in outcome) return "unsupported";
  return "unknown";
};

const candidateFromRecognition = (recognition?: SaveRecognition): SaveCandidate | undefined => {
  const outcome = recognition?.outcome;
  if (outcome && typeof outcome === "object" && "recognized" in outcome) {
    const value = (outcome as { recognized?: { candidate?: SaveCandidate } }).recognized?.candidate;
    if (value) return value;
  }
  return recognition?.candidates?.length === 1 ? recognition.candidates[0] : undefined;
};

const formatAssignment = (field: SaveField, value: string) => `${field.id}=${value}`;
const EMULATOR_SAVE_STATE_EXTENSION = /\.(?:state\d*|st\d|ss\d|zst\d*|sstate)$/i;
const loadSaveApi = () => import("../../platform/browser/browser-save-api.ts");
type SaveValues = Record<string, SaveValue>;

const isFieldChanged = (field: SaveField, values: SaveValues, originalValues: SaveValues) => {
  const value = values[field.id];
  const original = originalValues[field.id] ?? field.value;
  return !!value && saveValueToText(value) !== saveValueToText(original);
};

const getPendingChanges = (document: SaveDocument | null, values: SaveValues, originalValues: SaveValues) =>
  document?.fields
    .filter((field) => field.editable && isFieldChanged(field, values, originalValues))
    .map((field) => ({
      field,
      next: values[field.id] ?? field.value,
      original: originalValues[field.id] ?? field.value,
    })) || [];

/** What the buttons wait for: a save to test, and an edit or a fresh save that can be written. */
const getActionBlocks = ({
  busy,
  document,
  generated,
  hasErrors,
  layout,
  layoutChoices,
  pendingChangeCount,
}: {
  busy: boolean;
  document: SaveDocument | null;
  generated: boolean;
  hasErrors: boolean;
  layout: SaveLayoutOption | undefined;
  layoutChoices: SaveConvertChoices;
  pendingChangeCount: number;
}) => {
  const missingLayoutFile = layout !== undefined && isMissingChoice(layout, layoutChoices);
  return {
    hasNothingToWrite: !((pendingChangeCount || generated) && document),
    isTestBlocked: !document || busy || hasErrors,
    isWriteBlocked: busy || hasErrors || missingLayoutFile,
  };
};

/** The document's field slots and the open one. A fresh save hides the fields nobody can edit. */
const getFieldSlots = (document: SaveDocument | null, generated: boolean, selectedSlot: string) => {
  const slots = document ? groupFields(document.fields.filter((field) => !(generated && isReadOnly(field)))) : [];
  return { activeSlot: slots.find((slot) => slot.id === selectedSlot) ?? slots[0], slots };
};

type TestGame = ReturnType<typeof useEmulatorSession>["entries"][number];

/** Restarts the game that runs in Test with this save. A request that was replaced on the way sends nothing. */
const sendSaveToTestGame = async ({
  checksum,
  core,
  isCurrent,
  onSent,
  save,
  testGame,
}: {
  checksum: string;
  core: string;
  isCurrent: () => boolean;
  onSent: () => void;
  save: File;
  testGame: TestGame;
}) => {
  const { saveId } = createEmulatorGameIdentity({ checksum, core, fileName: testGame.fileName });
  const { convertPlayerSave } = await import("../../public/react/emulator-player-save.ts");
  const { bytes, cardFiles } = await convertPlayerSave([save], { core, rom: testGame.blob });
  if (!isCurrent()) return;
  await clearPendingTestSave("handoff");
  if (bytes) setEmulatorSavePreview(saveId, bytes);
  if (cardFiles) stageEmulatorCardFiles(saveId, cardFiles, true);
  restartCurrentGameWithSave(testGame.id);
  onSent();
};

/** Opens the save in Test: in the running game when it can play the save, else held until its ROM is loaded. */
const sendSaveToTest = async ({
  document,
  isCurrent,
  onSent,
  save,
  sourceRomSha1,
  testCore,
  testGame,
}: {
  document: SaveDocument;
  isCurrent: () => boolean;
  onSent: () => void;
  save: File;
  sourceRomSha1: string | undefined;
  testCore: string | undefined;
  testGame: TestGame | undefined;
}) => {
  if (testCore && testGame?.checksum) {
    await sendSaveToTestGame({ checksum: testGame.checksum, core: testCore, isCurrent, onSent, save, testGame });
    return;
  }
  await stagePendingTestSave({
    // Test converts it once its ROM is loaded.
    data: save,
    fileName: save.name,
    gameId: document.identity.id,
    platform: document.platform,
    romSha1: sourceRomSha1,
  });
  onSent();
};

/** Whether the game loaded in Test can play the opened save, and the line that says so. */
const describeSaveTest = ({
  document,
  hasTestTab,
  localizer,
  sourceRomSha1,
  testGame,
}: {
  document: SaveDocument | null;
  hasTestTab: boolean;
  localizer: Localizer;
  sourceRomSha1: string | undefined;
  testGame: TestGame | undefined;
}) => {
  const testCore = getSaveTargetCore(
    testGame?.core ?? getEmulatorJsCore(testGame?.platform, testGame?.fileName),
    testGame?.platform,
  );
  const canTest = Boolean(
    hasTestTab &&
    testGame?.checksum &&
    document &&
    getEmulatorJsCore(document.platform) === testCore &&
    (!sourceRomSha1 || sourceRomSha1 === testGame.checksum),
  );
  const status = { canTest, romMismatch: false, testCore };
  if (!testGame) return { ...status, testStatus: localizer.message("ui.saves.editor.testNone") };
  if (canTest)
    return { ...status, testStatus: localizer.message("ui.saves.editor.testReady", { file: testGame.fileName }) };
  /** A ROM is loaded in Test but it cannot play this save. */
  return {
    ...status,
    romMismatch: true,
    testStatus: localizer.message("ui.saves.editor.testMismatch", { file: testGame.fileName }),
  };
};

const getSaveActivityState = ({
  busy,
  error,
  hasOutput,
  hasSave,
}: {
  busy: boolean;
  error: string;
  hasOutput: boolean;
  hasSave: boolean;
}) => {
  if (busy) return "running";
  if (error) return "failed";
  if (hasOutput) return "done";
  return hasSave ? "ready" : "idle";
};

const SaveEditor = ({ onSessionChange, onSelectTab, pageDrop }: SaveEditorProps) => {
  const localizer = useUiLocalizer();
  const detailed = useRomWeaverSettings().detailedViewEnabled === true;
  const { currentGameId, entries } = useEmulatorSession();
  const testGame = entries.find((entry) => entry.id === currentGameId);
  const [source, setSource] = useState<File | null>(null);
  const [document, setDocument] = useState<SaveDocument | null>(null);
  const [recognition, setRecognition] = useState<SaveRecognition | undefined>();
  const [saveSize, setSaveSize] = useState<number>();
  const [potentialFormat, setPotentialFormat] = useState<string>();
  const [containerName, setContainerName] = useState<string>();
  const [containerKind, setContainerKind] = useState<string>();
  const [sourceRomSha1, setSourceRomSha1] = useState<string>();
  const [values, setValues] = useState<Record<string, SaveValue>>({});
  const [originalValues, setOriginalValues] = useState<Record<string, SaveValue>>({});
  const [errors, setErrors] = useState<FieldErrors>({});
  const [preview, setPreview] = useState<SavePreview | null>(null);
  const [output, setOutput] = useState<PublicOutput | null>(null);
  /* Set once the edited save has been handed to the browser's download, not when it is only written for Test. */
  const [downloaded, setDownloaded] = useState(false);
  const [saves, setSaves] = useState<EmulatorSaveRecord[]>([]);
  const [selectedSaveId, setSelectedSaveId] = useState<string>();
  const [selectedSlot, setSelectedSlot] = useState("");
  const [fieldQuery, setFieldQuery] = useState("");
  const [generated, setGenerated] = useState(false);
  const [sourceMode, setSourceMode] = useState<"drop" | "browse">("drop");
  const [outputBase, setOutputBase] = useState<string | null>(null);
  const [outputExtension, setOutputExtension] = useState<string | null>(null);
  const [pickedLayoutId, setPickedLayoutId] = useState<string | null>(null);
  const [layoutChoices, setLayoutChoices] = useState(NO_SAVE_CHOICES);
  const [writtenExtension, setWrittenExtension] = useState<string>();
  const [compression, setCompression] = useState<SaveCompression>("none");
  const [browseOpened, setBrowseOpened] = useState(false);
  const [browseFilter, setBrowseFilter] = useState<BrowseFilter>(EMPTY_BROWSE_FILTER);
  const [openedFromBrowse, setOpenedFromBrowse] = useState(false);
  const [originalSram, setOriginalSram] = useState<Uint8Array | null>(null);
  const [replacementSram, setReplacementSram] = useState<Uint8Array | null>(null);
  const [pendingReplacement, setPendingReplacement] = useState(false);
  const [undoAvailable, setUndoAvailable] = useState(false);
  /* The edits that were last saved. Leaving them behind loses nothing, so nothing asks about them. */
  const [savedEdits, setSavedEdits] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [profiles, setProfiles] = useState<SaveGameDefinition[] | null>(null);
  const [selectedProfile, setSelectedProfile] = useState("");
  const { clear: clearRequestedProfile, request: requestProfile, requested: requestedProfile } = useRequestedProfile();
  const { forget: forgetReset, remember: rememberReset, snapshot: resetSnapshot } = useResetSnapshot();
  const outputRef = useRef<PublicOutput | null>(null);
  const handledDropRef = useRef(0);
  const requestRef = useRef(0);
  const requestAbortRef = useRef<AbortController | null>(null);
  const selectSourceRef = useRef<(file: File, romSha1?: string) => void>(() => undefined);

  const naming = resolveSaveNaming({
    containerKind,
    outputBase,
    outputExtension,
    pickedLayoutId,
    platform: document?.platform,
    sourceName: source?.name,
    writtenExtension,
  });
  const { extension, layout, outputName, saveName } = naming;
  const { disposeZip, download, isReady, keptName, publish, warnings } = useSaveDownload({
    compression,
    conversion: layout && { ...toConvertArgs(layout, layoutChoices), extension },
    outputName,
    saveName,
  });

  const startRequest = () => {
    requestAbortRef.current?.abort();
    const controller = new AbortController();
    requestAbortRef.current = controller;
    return { request: ++requestRef.current, signal: controller.signal };
  };
  // A request that a newer one replaced reports nothing and leaves `busy` to its successor.
  const isCurrentRequest = (request: number) => request === requestRef.current;
  const failRequest = (request: number, cause: unknown) => {
    if (isCurrentRequest(request)) setError(getErrorMessage(cause));
  };
  const endRequest = (request: number) => {
    if (isCurrentRequest(request)) setBusy(false);
  };

  const clearOutput = useCallback(() => {
    const previous = outputRef.current;
    outputRef.current = null;
    setOutput(null);
    setDownloaded(false);
    if (previous) void previous.dispose();
    disposeZip();
  }, [disposeZip]);
  const resetEditor = useCallback(() => {
    requestAbortRef.current?.abort();
    requestAbortRef.current = null;
    requestRef.current += 1;
    setBusy(false);
    clearOutput();
    setSource(null);
    setOutputBase(null);
    setOutputExtension(null);
    setPickedLayoutId(null);
    setLayoutChoices(NO_SAVE_CHOICES);
    setWrittenExtension(undefined);
    setOpenedFromBrowse(false);
    setDocument(null);
    setRecognition(undefined);
    setSaveSize(undefined);
    setPotentialFormat(undefined);
    setContainerName(undefined);
    setContainerKind(undefined);
    setSourceRomSha1(undefined);
    setValues({});
    setOriginalValues({});
    setErrors({});
    setPreview(null);
    setSelectedSaveId(undefined);
    setSelectedSlot("");
    setFieldQuery("");
    setGenerated(false);
    setOriginalSram(null);
    setReplacementSram(null);
    setPendingReplacement(false);
    setUndoAvailable(false);
    setError("");
    setProfiles(null);
    setSelectedProfile("");
    setSavedEdits("");
    forgetReset();
  }, [clearOutput, forgetReset]);
  useEffect(() => {
    onSessionChange(Boolean(source || document || output || Object.keys(values).length));
  }, [document, onSessionChange, output, source, values]);
  useEffect(() => {
    const state = getSaveActivityState({ busy, error, hasOutput: !!output, hasSave: !!(source || document) });
    setWorkbenchActivity("save-editor", { state });
  }, [busy, document, error, output, source]);
  useEffect(() => () => setWorkbenchActivity("save-editor", { state: "idle" }), []);
  useEffect(
    () => () => {
      requestAbortRef.current?.abort();
      requestRef.current += 1;
      void outputRef.current?.dispose();
    },
    [],
  );
  useEffect(() => {
    void listEmulatorSaves()
      .then(setSaves)
      .catch(() => setSaves([]));
  }, []);

  const inspectSelected = async (file: File, game?: string, romSha1?: string, activeRequest = startRequest()) => {
    const { request, signal } = activeRequest;
    setBusy(true);
    setError("");
    try {
      const { inspectSave } = await loadSaveApi();
      const result = await inspectSave({ fileName: file.name, game, romSha1, signal, source: file });
      if (!isCurrentRequest(request)) return;
      if (!result.document) throw new Error(localizer.message("ui.saves.editor.noDocument"));
      setRecognition(result.recognition);
      const nextValues = Object.fromEntries(result.document.fields.map((field) => [field.id, field.value]));
      setDocument(result.document);
      setValues(nextValues);
      setOriginalValues(nextValues);
      setSavedEdits("");
      forgetReset();
      setPreview(null);
      setSelectedSlot(groupFields(result.document.fields)[0]?.id ?? "");
    } catch (cause) {
      failRequest(request, cause);
    } finally {
      endRequest(request);
    }
  };
  const clearInspection = () => {
    requestAbortRef.current?.abort();
    requestAbortRef.current = null;
    requestRef.current += 1;
    clearOutput();
    setDocument(null);
    setRecognition(undefined);
    setValues({});
    setOriginalValues({});
    setErrors({});
    setPreview(null);
    setSelectedSlot("");
    setFieldQuery("");
    setGenerated(false);
    setPendingReplacement(false);
    forgetReset();
    setError("");
  };
  const loadProfiles = async () => {
    if (!source) return;
    const activeRequest = startRequest();
    setBusy(true);
    setError("");
    try {
      const { listSaveGames } = await loadSaveApi();
      const result = await listSaveGames(activeRequest.signal);
      if (!isCurrentRequest(activeRequest.request)) return;
      const normalizedSize = saveSize ?? source.size;
      const matching = (result.games ?? []).filter((game) => profileFitsSaveSize(game, normalizedSize));
      setProfiles(matching);
      const loadedGameId = gameIdOf(document?.identity.id);
      setSelectedProfile(matching.find((game) => game.identity.id === loadedGameId)?.identity.id ?? "");
    } catch (cause) {
      failRequest(activeRequest.request, cause);
    } finally {
      endRequest(activeRequest.request);
    }
  };
  const openProfile = () => {
    if (!(source && selectedProfile)) return;
    clearInspection();
    const activeRequest = startRequest();
    void inspectSelected(source, selectedProfile, sourceRomSha1, activeRequest);
  };
  const identifySelected = async (
    file: File,
    activeRequest: ReturnType<typeof startRequest>,
    { requestedGame, romSha1 }: { requestedGame?: string; romSha1?: string },
  ) => {
    const { request, signal } = activeRequest;
    setBusy(true);
    setError("");
    try {
      const { identifySave } = await loadSaveApi();
      const result = await identifySave({ fileName: file.name, romSha1, signal, source: file });
      if (!isCurrentRequest(request)) return;
      setRecognition(result.recognition);
      setSaveSize(result.saveSize);
      setPotentialFormat(result.potentialFormat);
      setContainerName(result.containerName);
      setContainerKind(result.containerKind);
      setWrittenExtension(result.outputExtension);
      const game = requestedGame ?? candidateFromRecognition(result.recognition)?.identity.id;
      if (game) await inspectSelected(file, game, romSha1, activeRequest);
    } catch (cause) {
      failRequest(request, cause);
    } finally {
      endRequest(request);
    }
  };
  const selectSource = (file: File, romSha1?: string) => {
    resetEditor();
    if (EMULATOR_SAVE_STATE_EXTENSION.test(file.name)) {
      setError(localizer.message("ui.saves.editor.saveStateUnsupported"));
      return;
    }
    setSource(file);
    setSourceRomSha1(romSha1);
    const activeRequest = startRequest();
    void identifySelected(file, activeRequest, { requestedGame: requestedProfile?.id, romSha1 });
    clearRequestedProfile();
  };
  const generateSave = async (game: string) => {
    resetEditor();
    const activeRequest = startRequest();
    setBusy(true);
    try {
      const { createSave } = await loadSaveApi();
      const file = await createSave({ game, signal: activeRequest.signal });
      if (!isCurrentRequest(activeRequest.request)) return;
      setSource(file);
      setGenerated(true);
      setOpenedFromBrowse(true);
      await inspectSelected(file, game, undefined, activeRequest);
    } catch (cause) {
      failRequest(activeRequest.request, cause);
    } finally {
      endRequest(activeRequest.request);
    }
  };
  useEffect(() => {
    if (!(pageDrop && pageDrop.id !== handledDropRef.current)) return;
    handledDropRef.current = pageDrop.id;
    const file = pageDrop.files.find((candidate) => !/\.ppf$/i.test(candidate.name));
    if (file) selectSourceRef.current(file);
    pageDrop.onConsumed?.();
  }, [pageDrop]);
  const updateField = (field: SaveField, text: string) => {
    const nextError = validateSaveField(field, text, localizer);
    forgetReset();
    setErrors((current) => ({ ...current, [field.id]: nextError }));
    if (!nextError) setValues((current) => ({ ...current, [field.id]: saveValueFromText(field.kind, text) }));
    clearOutput();
    setPreview(null);
  };
  const isChanged = (field: SaveField) => isFieldChanged(field, values, originalValues);
  const pendingChanges = getPendingChanges(document, values, originalValues);
  const assignments = pendingChanges.map(({ field, next }) => formatAssignment(field, saveValueToText(next)));
  const edits = assignments.join("\n");
  const hasErrors = Object.values(errors).some(Boolean);
  const discard = useDiscardGuard(edits, savedEdits, hasErrors);
  /** Opens another file in place of the open save. A save state cannot be opened, so it leaves edits alone. */
  const replaceSource = (file: File) => {
    if (discard.hasEdits && EMULATOR_SAVE_STATE_EXTENSION.test(file.name)) {
      setError(localizer.message("ui.saves.editor.saveStateUnsupported"));
      return;
    }
    discard.guard(() => selectSource(file));
  };
  selectSourceRef.current = replaceSource;
  const undoResetAll = undoResetAction(resetSnapshot, pendingChanges.length, (saved) => {
    setValues({ ...saved });
    forgetReset();
    clearOutput();
    setPreview(null);
  });
  const { hasNothingToWrite, isTestBlocked, isWriteBlocked } = getActionBlocks({
    busy,
    document,
    generated,
    hasErrors,
    layout,
    layoutChoices,
    pendingChangeCount: pendingChanges.length,
  });
  const previewChanges = async () => {
    if (!(source && document) || assignments.length === 0 || hasErrors) return;
    const { request, signal } = startRequest();
    setBusy(true);
    try {
      const { previewSaveFields } = await loadSaveApi();
      const result = await previewSaveFields({
        assignments,
        fileName: source.name,
        game: document.identity.id,
        outputName: source.name,
        romSha1: sourceRomSha1,
        signal,
        source,
      });
      if (isCurrentRequest(request)) setPreview(result.preview || null);
    } catch (cause) {
      failRequest(request, cause);
    } finally {
      endRequest(request);
    }
  };
  const writeEditedSave = async (publishNow = true): Promise<PublicOutput | undefined> => {
    if (!source || (!generated && assignments.length === 0) || hasErrors) return undefined;
    const { request, signal } = startRequest();
    setBusy(true);
    setError("");
    try {
      const { setSaveFields } = await loadSaveApi();
      const result = await setSaveFields({
        create: generated,
        assignments,
        fileName: source.name,
        game: document?.identity.id,
        outputName: saveName,
        romSha1: sourceRomSha1,
        signal,
        source,
      });
      if (!isCurrentRequest(request)) {
        await result.output.dispose();
        return undefined;
      }
      outputRef.current = result.output;
      setOutput(result.output);
      if (publishNow) {
        await publish(result.output);
        setSavedEdits(savedByDownload(edits));
      }
      return result.output;
    } catch (cause) {
      failRequest(request, cause);
    } finally {
      endRequest(request);
    }
    return undefined;
  };
  const handOffToTest = async (
    { document: opened, source: file }: { document: SaveDocument; source: File },
    written: PublicOutput | undefined,
    onSent: () => void,
  ) => {
    const { request } = startRequest();
    setBusy(true);
    setError("");
    try {
      const saveBlob = written ? await readRuntimeOutputBlob(written) : file;
      if (!isCurrentRequest(request)) return;
      await sendSaveToTest({
        document: opened,
        isCurrent: () => isCurrentRequest(request),
        onSent,
        save: new File([saveBlob], file.name),
        sourceRomSha1,
        testCore,
        testGame: canTest ? testGame : undefined,
      });
    } catch (cause) {
      failRequest(request, cause);
    } finally {
      endRequest(request);
    }
  };
  const testSave = async () => {
    if (!(source && document && onSelectTab) || hasErrors) return;
    const currentOutput = output ?? (assignments.length ? await writeEditedSave(false) : undefined);
    if (assignments.length && !currentOutput) return;
    await handOffToTest({ document, source }, currentOutput, () => onSelectTab("test"));
  };
  /** Writes the save, or packs the one already written for Test. The download is a separate tap (#1893). */
  const prepareEditedSave = async () => {
    if (!output) {
      await writeEditedSave();
      return;
    }
    const { request } = startRequest();
    setBusy(true);
    setError("");
    try {
      await publish(output);
      setSavedEdits(savedByDownload(edits));
    } catch (cause) {
      failRequest(request, cause);
    } finally {
      endRequest(request);
    }
  };
  const downloadEditedSave = async () => {
    if (!output) return;
    setBusy(true);
    try {
      await download(output);
      setDownloaded(true);
      setSavedEdits(savedByDownload(edits));
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  };
  const resetField = (field: SaveField) => {
    forgetReset();
    setValues((current) => ({ ...current, [field.id]: originalValues[field.id] ?? field.value }));
    setErrors((current) => ({ ...current, [field.id]: "" }));
    clearOutput();
    setPreview(null);
  };
  const resetAll = () => {
    rememberReset({ ...values });
    setValues({ ...originalValues });
    setErrors({});
    clearOutput();
    setPreview(null);
  };
  const openProfileForDrop = (id: string, name: string) => {
    requestProfile({ id, name });
    setSourceMode("drop");
  };
  const chooseEmulatorSave = (record: EmulatorSaveRecord) => {
    if (!record.sram) return;
    const copy = new Uint8Array(record.sram);
    const romSha1 = /^[0-9a-f]{40}$/i.test(record.gameId) ? record.gameId : undefined;
    selectSource(new File([copy], `${record.label || "emulator"}.sav`, { type: "application/octet-stream" }), romSha1);
    setSelectedSaveId(record.gameId);
    setOriginalSram(copy);
  };
  const replaceSelectedSram = async () => {
    if (!(selectedSaveId && output && originalSram)) return;
    setBusy(true);
    try {
      const file = await output.vfs.getFile?.(output.path);
      let bytes: Uint8Array;
      if (file) {
        bytes = new Uint8Array(await file.arrayBuffer());
      } else {
        const stat = await output.vfs.stat(output.path);
        if (!stat) throw new Error(localizer.message("ui.saves.editor.outputGone"));
        bytes = new Uint8Array(stat.size);
        await output.vfs.read(output.path, bytes);
      }
      const replaced = await replaceEmulatorSaveSram(selectedSaveId, bytes, replacementSram ?? originalSram);
      setSaves((current) => current.map((record) => (record.gameId === replaced.gameId ? replaced : record)));
      setReplacementSram(bytes);
      setUndoAvailable(true);
      setSavedEdits(edits);
      setPendingReplacement(false);
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  };
  const undoReplacement = async () => {
    if (!(selectedSaveId && originalSram && replacementSram)) return;
    setBusy(true);
    try {
      const restored = await replaceEmulatorSaveSram(selectedSaveId, originalSram, replacementSram);
      setSaves((current) => current.map((record) => (record.gameId === restored.gameId ? restored : record)));
      setUndoAvailable(false);
      setReplacementSram(null);
      setSavedEdits("");
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const kind = outcomeKind(recognition);
  const { activeSlot, slots } = getFieldSlots(document, generated, selectedSlot);
  const sramSaves = saves.filter((record) => record.sram);
  const { canTest, romMismatch, testCore, testStatus } = describeSaveTest({
    document,
    hasTestTab: !!onSelectTab,
    localizer,
    sourceRomSha1,
    testGame,
  });

  useSaveEditorAgent({
    activeSlot,
    busy,
    canTest,
    containerName,
    document,
    error,
    errors,
    fieldQuery,
    generated,
    hasErrors,
    hasNothingToWrite,
    isReady,
    isWriteBlocked,
    kind,
    originalSram,
    originalValues,
    output,
    pendingReplacement,
    potentialFormat,
    preview,
    profiles,
    recognition,
    replacementSram,
    saveSize,
    selectedProfile,
    selectedSaveId,
    slots,
    source,
    sramSaves,
    testStatus,
    undoAvailable,
    values,
    actions: {
      cancelSramReplacement: () => setPendingReplacement(false),
      download: () => void downloadEditedSave(),
      loadProfiles: () => void loadProfiles(),
      openProfile,
      preview: () => void previewChanges(),
      replaceSram: () => void replaceSelectedSram(),
      requestSramReplacement: () => setPendingReplacement(true),
      reset: resetAll,
      resetEditor,
      test: () => void testSave(),
      undoSramReplacement: () => void undoReplacement(),
      write: () => void writeEditedSave(),
    },
    hasTestTab: !!onSelectTab,
    pendingChangeCount: pendingChanges.length,
  });

  const backToResults = () => {
    resetEditor();
    setSourceMode("browse");
  };
  const showBrowseTab = () => {
    clearRequestedProfile();
    setSourceMode("browse");
    setBrowseOpened(true);
  };
  const sourceTabs = source ? null : (
    <SaveSourceTabs
      busy={busy}
      onChange={(mode) => (mode === "browse" ? showBrowseTab() : setSourceMode(mode))}
      sourceMode={sourceMode}
    />
  );
  const browsePanel =
    !source && browseOpened ? (
      <SaveBrowsePanel
        busy={busy}
        error={error}
        filter={browseFilter}
        hidden={sourceMode !== "browse"}
        onError={setError}
        onFilterChange={setBrowseFilter}
        onGenerate={generateSave}
        onOpenProfile={openProfileForDrop}
      />
    ) : null;

  return (
    <section className="panel save-editor" id="save-editor-container">
      {sourceTabs}
      {browsePanel}
      {source || sourceMode === "drop" ? (
        <UnifiedDropZone
          accept={SAVE_ACCEPT}
          addLabel={localizer.message("ui.saves.editor.replaceSave")}
          afterDropZone={
            source ? (
              <SaveSourceCard
                busy={busy}
                container={{ kind: containerKind, name: containerName, potentialFormat }}
                document={document}
                fromEmulator={!!selectedSaveId}
                kind={kind}
                onBackToResults={() => discard.guard(backToResults)}
                openedFromBrowse={openedFromBrowse}
                onChooseCandidate={(gameId) =>
                  discard.guard(() => {
                    setRecognition(undefined);
                    const activeRequest = startRequest();
                    void inspectSelected(source, gameId, sourceRomSha1, activeRequest);
                  })
                }
                onLoadProfiles={() => void loadProfiles()}
                onOpenProfile={() => discard.guard(openProfile)}
                onRemove={() => discard.guard(resetEditor)}
                onSelectProfile={setSelectedProfile}
                profiles={profiles}
                recognition={recognition}
                saveSize={saveSize}
                selectedProfile={selectedProfile}
                source={source}
              />
            ) : (
              <SaveSourcePicker
                busy={busy}
                error={error}
                onChooseSave={chooseEmulatorSave}
                onDismissProfile={clearRequestedProfile}
                requestedName={requestedProfile?.name}
                saves={sramSaves}
              />
            )
          }
          big={!source}
          disabled={busy}
          guide={WORKFLOW_GUIDES.save}
          heroLabel={localizer.message("ui.saves.editor.heroLabel")}
          heroLabelCoarse={localizer.message("ui.saves.editor.heroLabelCoarse")}
          info={<p>{localizer.message("ui.saves.editor.info")}</p>}
          inputId="save-editor-input-picker"
          lead={{ line1: "ui.hero.saveThesis", description: "ui.hero.saveDescription" }}
          multiple={false}
          num="1"
          onFiles={(files) => {
            const selected = files.at(-1);
            if (selected) replaceSource(selected);
          }}
          supported={SAVE_SUPPORTED_FILES.map((group) => ({
            extensions: group.extensions,
            label: localizer.message(group.labelId),
          }))}
          title={
            <>
              {localizer.message("ui.saves.editor.saveFile")}{" "}
              <span className="save-editor-beta">{localizer.message("ui.tools.beta")}</span>
            </>
          }
        />
      ) : null}
      {source ? (
        <>
          <SaveFieldsStep
            activeSlot={activeSlot}
            busy={busy}
            editing={{
              busy,
              detailed,
              downloaded,
              errors,
              isChanged,
              onChange: updateField,
              onReset: resetField,
              originalValues,
              values,
            }}
            error={error}
            fieldQuery={fieldQuery}
            onDismissError={() => setError("")}
            onFieldQueryChange={setFieldQuery}
            onSelectSlot={setSelectedSlot}
            pendingCount={pendingChanges.length}
            slots={slots}
          />
          <SaveOutputStep
            busy={busy}
            compression={compression}
            containerName={containerName}
            downloadReady={isReady}
            layoutChoices={layoutChoices}
            naming={naming}
            notice={
              <>
                <SaveChangeSummary generated={generated} pendingChanges={pendingChanges} preview={preview} />
                {warnings.map((warning) => (
                  <Notice key={warning} level="warn">
                    {warning}
                  </Notice>
                ))}
              </>
            }
            keptName={keptName}
            onCompressionChange={(value) => {
              setCompression(value);
              disposeZip();
              setDownloaded(false);
            }}
            onDownload={() => void downloadEditedSave()}
            onFormatChange={({ extension, layoutId }) => {
              setPickedLayoutId(layoutId);
              setOutputExtension(extension);
              // A template belongs to one layout.
              setLayoutChoices(NO_SAVE_CHOICES);
              clearOutput();
              setPreview(null);
            }}
            onLayoutChoicesChange={(update) => {
              setLayoutChoices((current) => ({ ...current, ...update }));
              clearOutput();
            }}
            onNameChange={(value) => {
              setOutputBase(value);
              clearOutput();
              setPreview(null);
            }}
            onWrite={() => void prepareEditedSave()}
            output={output}
            test={{
              canTest,
              disabled: isTestBlocked,
              hasTab: !!onSelectTab,
              onTest: () => void testSave(),
            }}
            writeDisabled={hasNothingToWrite || isWriteBlocked}
          >
            <SaveEditActions
              busy={busy}
              canTest={canTest}
              hasErrors={hasErrors}
              hasPending={pendingChanges.length > 0}
              onPreview={() => void previewChanges()}
              onResetAll={resetAll}
              onUndoReset={undoResetAll}
              romMismatch={romMismatch}
              showTestStatus={Boolean(onSelectTab && document)}
              testStatus={testStatus}
            />
            {selectedSaveId && output ? (
              <EmulatorSaveActions
                busy={busy}
                onCancelReplace={() => setPendingReplacement(false)}
                onConfirmReplace={() => void replaceSelectedSram()}
                onRemove={() => discard.guard(resetEditor)}
                onRequestReplace={() => setPendingReplacement(true)}
                onUndo={() => void undoReplacement()}
                pendingReplacement={pendingReplacement}
                undoAvailable={undoAvailable}
              />
            ) : null}
          </SaveOutputStep>
        </>
      ) : (
        <GhostSteps steps={GHOST_STEPS.map((step) => ({ num: step.num, title: localizer.message(step.titleId) }))} />
      )}
      <DiscardEditsDialog onCancel={discard.cancel} onConfirm={discard.confirm} open={discard.asking} />
    </section>
  );
};

export { SaveEditor };
export type { SaveEditorProps };
