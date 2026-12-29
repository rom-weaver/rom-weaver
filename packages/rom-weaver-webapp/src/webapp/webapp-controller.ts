import {
  localizedWorkflowSlug,
  readWorkflowEntryFromPathname,
  readWorkflowLocaleFromPathname,
  WORKFLOW_ENTRY_ROUTES,
} from "./workflow-seo.mjs";
import { applyAccent } from "./accent.ts";
import {
  copySettings,
  getCompressionProfileFromIndex,
  getDefaultSettings,
  isSettingsDraftFieldNumeric,
  LOCAL_STORAGE_SETTINGS_ID,
  loadSettings,
  SETTINGS_FIELD_METADATA,
  SETTINGS_VALID_COMPRESSION_PROFILES,
  type SettingsDraftState,
  type SettingsState,
  serializeSettingsForStorage,
  validateSettingsDraft,
} from "./settings/settings-state.ts";
import { setThemePreference } from "./theme.ts";
import { APP_BASE_PATH } from "./app-base.ts";
import { ALPHA_WORKFLOW_VIEWS, matchAppRoute, readAppBaseUrl, VIEW_TO_ROUTE_SLUG } from "./app-routes.ts";
import { createStore } from "./vanilla-store.ts";
import {
  type CompressSessionState,
  createEmptyCompressSessionState,
  type ConvertSessionState,
  createEmptyConvertSessionState,
  type CreatorSessionState,
  createEmptyCreatorSessionState,
  createEmptyPatcherSessionState,
  createEmptyPlaylistSessionState,
  createEmptyPpfUndoSessionState,
  createEmptySaveEditorSessionState,
  createEmptyTrimSessionState,
  createEmptyValidationState,
  type PatcherSessionState,
  type StartupState,
  type PlaylistSessionState,
  type PpfUndoSessionState,
  type SaveEditorSessionState,
  type TrimSessionState,
  type ValidationState,
  type WebappView,
} from "./webapp-state-types.ts";

const DEFAULT_WORKFLOW_VIEW: WebappView = "patcher";
const VALID_WORKFLOW_VIEWS: readonly WebappView[] = [
  "home",
  "weave",
  "patcher",
  "creator",
  "checksum",
  "compress",
  "convert",
  "docs",
  "extract",
  "identify",
  "trim",
  "ppf-undo",
  "playlist",
  "save-editor",
  "test",
  "whats-new",
];

const normalizeWorkflowView = (value: unknown): WebappView | null => {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (normalized === "bundle") return "weave";
  return VALID_WORKFLOW_VIEWS.includes(normalized as WebappView) ? (normalized as WebappView) : null;
};

const normalizeWorkflowViewForSettings = (view: WebappView, settings: SettingsState): WebappView =>
  !settings.alphaToolsEnabled && ALPHA_WORKFLOW_VIEWS.has(view) ? DEFAULT_WORKFLOW_VIEW : view;

type RouteHistoryMode = "none" | "push" | "replace";

const readRouteLocale = (pathname: string): string => readWorkflowLocaleFromPathname(pathname, APP_BASE_PATH) ?? "en";

const viewRouteSlug = (view: WebappView, locale: string): string =>
  view === "docs" || view === "whats-new"
    ? VIEW_TO_ROUTE_SLUG[view]
    : localizedWorkflowSlug(VIEW_TO_ROUTE_SLUG[view], locale);

const writeWorkflowViewToPath = (view: WebappView, historyMode: RouteHistoryMode, leaveEntryPage = false): void => {
  if (typeof window === "undefined") return;
  if (historyMode === "none") return;
  if (view === "docs" && matchAppRoute() === "docs") return;
  const entry = readWorkflowEntryFromPathname(window.location.pathname, APP_BASE_PATH);
  const onEntryPageOfView = entry !== null && WORKFLOW_ENTRY_ROUTES[entry].view === view;
  if (onEntryPageOfView && !leaveEntryPage) return;
  const locale = readRouteLocale(window.location.pathname);
  const nextUrl = new URL(viewRouteSlug(view, locale), readAppBaseUrl());
  nextUrl.search = window.location.search;
  const currentUrl = new URL(window.location.href);
  // Console deep links MUST survive canonicalizing aliases of the same workflow.
  if (!onEntryPageOfView && currentUrl.hash.startsWith("#console-") && matchAppRoute(currentUrl.pathname) === view) {
    nextUrl.hash = currentUrl.hash;
  }
  if (nextUrl.href === currentUrl.href) return;
  window.history[historyMode === "push" ? "pushState" : "replaceState"](window.history.state, "", nextUrl);
};

/** Keeps a localized workflow URL in step with the UI language chosen in Settings. */
const writeLanguageRouteToPath = (
  view: WebappView,
  language: string,
  entry: keyof typeof WORKFLOW_ENTRY_ROUTES | null,
): void => {
  if (typeof window === "undefined" || view === "docs" || view === "whats-new") return;
  if (matchAppRoute(window.location.pathname) === null) return;
  if (document.documentElement.dataset.page === "not-found") return;
  const slug =
    entry !== null && WORKFLOW_ENTRY_ROUTES[entry].view === view
      ? WORKFLOW_ENTRY_ROUTES[entry].slug
      : VIEW_TO_ROUTE_SLUG[view];
  const nextUrl = new URL(localizedWorkflowSlug(slug, language), readAppBaseUrl());
  nextUrl.search = window.location.search;
  const currentUrl = new URL(window.location.href);
  if (currentUrl.hash.startsWith("#console-")) nextUrl.hash = currentUrl.hash;
  if (nextUrl.href === currentUrl.href) return;
  window.history.replaceState(window.history.state, "", nextUrl);
};

type WebappState = {
  compressSession: CompressSessionState;
  convertSession: ConvertSessionState;
  creatorSession: CreatorSessionState;
  currentView: WebappView;
  patcherSession: PatcherSessionState;
  ppfUndoSession: PpfUndoSessionState;
  playlistSession: PlaylistSessionState;
  saveEditorSession: SaveEditorSessionState;
  trimSession: TrimSessionState;
  settingsDialogOpen: boolean;
  settings: SettingsState;
  draftSettings: SettingsDraftState;
  validation: ValidationState;
  startup: StartupState;
};

type ControllerOptions = {
  initialHistoryMode?: RouteHistoryMode;
  onApplySettings: (settings: ReturnType<typeof loadSettings>) => void;
  onLocalizationChange: (language: string) => void;
  onFocusField: (fieldId: string) => void;
  onCreatorViewRequested: (options?: { fallbackOnError?: boolean }) => boolean;
  onConfirmViewLeave?: (context: { currentView: WebappView; nextView: WebappView }) => boolean;
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
};

type ViewSelectionOptions = {
  allowDisabledAlpha?: boolean;
  fallbackOnError?: boolean;
  historyMode?: RouteHistoryMode;
  /** Moves from an entry page such as /apply-cheats to the view's own URL; without it the entry URL stays. */
  leaveEntryPage?: boolean;
};

const emptyValidation = (): ValidationState => createEmptyValidationState();

type DraftSettingsField = Extract<keyof SettingsDraftState, string>;

const areSettingsEqual = (left: Record<string, unknown>, right: Record<string, unknown>) => {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    if (!areDraftFieldValuesEqual(key as DraftSettingsField, left[key], right[key])) return false;
  }
  return true;
};

const areDraftFieldValuesEqual = (field: DraftSettingsField, left: unknown, right: unknown) => {
  if (left === right) return true;
  if (!isSettingsDraftFieldNumeric(field)) return false;
  if (left === "" || right === "") return left === right;
  const leftParsed = Number.parseInt(String(left), 10);
  const rightParsed = Number.parseInt(String(right), 10);
  return Number.isFinite(leftParsed) && Number.isFinite(rightParsed) && leftParsed === rightParsed;
};

const getOutputSettings = (settings: unknown): Record<string, unknown> => {
  if (!(settings && typeof settings === "object")) return {};
  const output = (settings as { output?: unknown }).output;
  return output && typeof output === "object" ? (output as Record<string, unknown>) : {};
};

const getOutputName = (settings: unknown): string => {
  const outputName = getOutputSettings(settings).outputName;
  return typeof outputName === "string" ? outputName : "";
};

const getOutputCompression = (settings: unknown): string => {
  const compression = getOutputSettings(settings).compression;
  return typeof compression === "string" ? compression : "none";
};

const mergeDraftSettings = (
  draftSettings: SettingsDraftState,
  previousSettings: SettingsState,
  nextSettings: SettingsState,
): SettingsDraftState => {
  const mergedDraft = copySettings(nextSettings) as SettingsDraftState;
  const keys = new Set<DraftSettingsField>([
    ...Object.keys(draftSettings),
    ...Object.keys(previousSettings),
    ...Object.keys(nextSettings),
  ] as DraftSettingsField[]);
  for (const key of keys) {
    if (areDraftFieldValuesEqual(key, draftSettings[key], previousSettings[key as keyof SettingsState])) continue;
    (mergedDraft as Record<string, unknown>)[key] = draftSettings[key];
  }
  return mergedDraft;
};

const settingsForRoute = (settings: SettingsState, pathname: string | undefined): SettingsState => {
  const routeLocale = pathname ? readWorkflowLocaleFromPathname(pathname, APP_BASE_PATH) : null;
  return routeLocale ? { ...copySettings(settings), language: routeLocale } : copySettings(settings);
};

const createWebappRootController = (options: ControllerOptions) => {
  const loadedSettings = loadSettings(options.storage);
  // A localized route renders in its own language when it loads; loading it leaves
  // the saved language preference unchanged.
  let preferredLanguage = loadedSettings.language;
  const settings = settingsForRoute(
    loadedSettings,
    typeof window === "undefined" ? undefined : window.location.pathname,
  );
  // Before the React tree renders, so the accent tokens resolve on first paint.
  applyAccent(settings.accent);
  // A direct route MUST keep its requested view through the first render. The
  // server emitted that route's shell. Alpha settings only control later
  // navigation from the app chrome.
  const initialView = matchAppRoute() || DEFAULT_WORKFLOW_VIEW;
  writeWorkflowViewToPath(initialView, options.initialHistoryMode ?? "replace");
  const store = createStore<WebappState>(() => ({
    compressSession: createEmptyCompressSessionState(),
    convertSession: createEmptyConvertSessionState(),
    creatorSession: createEmptyCreatorSessionState(),
    currentView: initialView,
    draftSettings: copySettings(settings),
    patcherSession: createEmptyPatcherSessionState(),
    settings,
    settingsDialogOpen: false,
    startup: {
      message: "",
      status: "loading",
    },
    ppfUndoSession: createEmptyPpfUndoSessionState(),
    playlistSession: createEmptyPlaylistSessionState(),
    saveEditorSession: createEmptySaveEditorSessionState(),
    trimSession: createEmptyTrimSessionState(),
    validation: emptyValidation(),
  }));

  const setState = (nextState: Partial<WebappState>) => {
    store.setState(nextState);
  };

  const persistSettings = (settingsToPersist: SettingsState = store.getState().settings) => {
    if (options.storage) {
      // A localized route's forced language MUST NOT overwrite the saved preference.
      const persistedSettings = { ...copySettings(settingsToPersist), language: preferredLanguage };
      const serializedSettings = serializeSettingsForStorage(persistedSettings);
      if (serializedSettings && typeof options.storage.setItem === "function")
        options.storage.setItem(LOCAL_STORAGE_SETTINGS_ID, serializedSettings);
      else if (!serializedSettings && typeof options.storage.removeItem === "function")
        options.storage.removeItem(LOCAL_STORAGE_SETTINGS_ID);
    }
  };

  const emitCommittedSettings = () => {
    options.onApplySettings(store.getState().settings);
  };

  const buildDraftValidation = (draftSettings: SettingsDraftState, committedSettings: SettingsState) => {
    const validation = validateSettingsDraft(draftSettings, committedSettings);
    return validation.messages.length ? validation : emptyValidation();
  };

  const syncLanguageRoute = (view: WebappView, language: string) => {
    if (typeof window === "undefined") return;
    writeLanguageRouteToPath(view, language, readWorkflowEntryFromPathname(window.location.pathname, APP_BASE_PATH));
  };

  const committedState = (
    nextSettings: SettingsState,
    {
      currentView,
      draftSettings,
      nextCurrentView,
      syncDraftSettings,
      validation,
    }: {
      currentView: WebappView;
      draftSettings?: SettingsDraftState;
      nextCurrentView: WebappView;
      syncDraftSettings?: boolean;
      validation?: ValidationState;
    },
  ): Partial<WebappState> => {
    const nextState: Partial<WebappState> = { settings: copySettings(nextSettings) };
    if (nextCurrentView !== currentView) nextState.currentView = nextCurrentView;
    if (draftSettings) nextState.draftSettings = draftSettings;
    if (syncDraftSettings) nextState.draftSettings = copySettings(nextSettings);
    if (validation) nextState.validation = validation;
    return nextState;
  };

  const applyCommittedSettings = (
    nextSettings: SettingsState,
    optionsForApply?: {
      draftSettings?: SettingsDraftState;
      syncDraftSettings?: boolean;
      syncLanguageRoute?: boolean;
      validation?: ValidationState;
    },
  ) => {
    const previousSettings = store.getState().settings;
    const currentView = store.getState().currentView;
    // A direct alpha route MUST survive unrelated settings changes. Leave it
    // only when the user actually disables alpha tools from an enabled state.
    const alphaToolsDisabled = previousSettings.alphaToolsEnabled && !nextSettings.alphaToolsEnabled;
    const nextCurrentView = alphaToolsDisabled
      ? normalizeWorkflowViewForSettings(currentView, nextSettings)
      : currentView;
    // Set before the state change: its render reads the attribute to tell whether PS2 games can play.
    document.documentElement.dataset.alphaToolsEnabled = nextSettings.alphaToolsEnabled ? "true" : "false";
    if (optionsForApply?.syncLanguageRoute && previousSettings.language !== nextSettings.language)
      syncLanguageRoute(nextCurrentView, nextSettings.language);
    setState(committedState(nextSettings, { ...optionsForApply, currentView, nextCurrentView }));
    if (nextCurrentView !== currentView) writeWorkflowViewToPath(nextCurrentView, "replace");
    emitCommittedSettings();
    applyAccent(nextSettings.accent);
    options.onLocalizationChange(nextSettings.language);
  };

  /** Saves settings changed outside the Settings dialog, without committing its other draft edits. */
  const saveSettingNow = (changed: Partial<Pick<SettingsState, "requireInputChecksumMatch" | "weavePackage">>) => {
    const { draftSettings, settings } = store.getState();
    const nextSettings = { ...copySettings(settings), ...changed };
    persistSettings(nextSettings);
    applyCommittedSettings(nextSettings, { draftSettings: { ...draftSettings, ...changed } });
  };

  const commitMode = (
    mode: WebappView,
    { historyMode = "push", leaveEntryPage }: Pick<ViewSelectionOptions, "historyMode" | "leaveEntryPage"> = {},
  ) => {
    // The state change renders at once, and that render reads the entry page from the URL.
    writeWorkflowViewToPath(mode, historyMode, leaveEntryPage);
    setState({ currentView: mode });
  };

  const updatePatcherSession = (nextPatcherSession: Partial<PatcherSessionState>) => {
    setState({
      patcherSession: {
        ...store.getState().patcherSession,
        ...nextPatcherSession,
      },
    });
  };

  const updateCreatorSession = (nextCreatorSession: Partial<CreatorSessionState>) => {
    setState({
      creatorSession: {
        ...store.getState().creatorSession,
        ...nextCreatorSession,
      },
    });
  };

  const updateTrimSession = (nextTrimSession: Partial<TrimSessionState>) => {
    setState({
      trimSession: {
        ...store.getState().trimSession,
        ...nextTrimSession,
      },
    });
  };

  return {
    activateInitialView(mode: string, optionsForSelection?: ViewSelectionOptions) {
      return this.selectView(mode, { ...optionsForSelection, allowDisabledAlpha: true });
    },
    closeSettings() {
      if (!store.getState().settingsDialogOpen) return;
      setState({ settingsDialogOpen: false });
    },
    discardDraftSettings() {
      const state = store.getState();
      setState({
        draftSettings: copySettings(state.settings),
        settingsDialogOpen: false,
        validation: emptyValidation(),
      });
    },
    getState() {
      return store.getState();
    },
    hasDraftSettingsChanges() {
      const state = store.getState();
      return !areSettingsEqual(state.draftSettings, state.settings);
    },
    openSettings() {
      const state = store.getState();
      const hasUnsavedDraftChanges = !areSettingsEqual(state.draftSettings, state.settings);
      setState({
        draftSettings: hasUnsavedDraftChanges ? state.draftSettings : copySettings(state.settings),
        settingsDialogOpen: true,
        validation: hasUnsavedDraftChanges ? state.validation : emptyValidation(),
      });
    },
    reloadPersistedSettings() {
      const state = store.getState();
      const previousSettings = copySettings(state.settings);
      const loadedSettings = loadSettings(options.storage);
      preferredLanguage = loadedSettings.language;
      const nextSettings = settingsForRoute(
        loadedSettings,
        typeof window === "undefined" ? undefined : window.location.pathname,
      );
      const hasUnsavedDraftChanges = !areSettingsEqual(state.draftSettings, previousSettings);
      const settingsChanged = !areSettingsEqual(previousSettings, nextSettings);
      if (!settingsChanged) return state.settings;
      const nextDraftSettings = hasUnsavedDraftChanges
        ? mergeDraftSettings(state.draftSettings, previousSettings, nextSettings)
        : copySettings(nextSettings);
      const nextValidation = buildDraftValidation(nextDraftSettings, nextSettings);
      applyCommittedSettings(nextSettings, {
        draftSettings: nextDraftSettings,
        syncLanguageRoute: true,
        validation: nextValidation,
      });
      return store.getState().settings;
    },
    resetPage() {
      const state = store.getState();
      setState({
        compressSession: createEmptyCompressSessionState(),
        convertSession: createEmptyConvertSessionState(),
        creatorSession: createEmptyCreatorSessionState(),
        draftSettings: copySettings(state.settings),
        patcherSession: createEmptyPatcherSessionState(),
        settingsDialogOpen: false,
        startup: { message: "", status: "ready" },
        ppfUndoSession: createEmptyPpfUndoSessionState(),
        playlistSession: createEmptyPlaylistSessionState(),
        saveEditorSession: createEmptySaveEditorSessionState(),
        trimSession: createEmptyTrimSessionState(),
        validation: emptyValidation(),
      });
    },
    resetView(view: WebappView) {
      switch (view) {
        case "compress":
          setState({ compressSession: createEmptyCompressSessionState() });
          break;
        case "convert":
          setState({ convertSession: createEmptyConvertSessionState() });
          break;
        case "creator":
          setState({ creatorSession: createEmptyCreatorSessionState() });
          break;
        case "patcher":
        case "weave":
          setState({ patcherSession: createEmptyPatcherSessionState() });
          break;
        case "ppf-undo":
          setState({ ppfUndoSession: createEmptyPpfUndoSessionState() });
          break;
        case "playlist":
          setState({ playlistSession: createEmptyPlaylistSessionState() });
          break;
        case "save-editor":
          setState({ saveEditorSession: createEmptySaveEditorSessionState() });
          break;
        case "trim":
          setState({ trimSession: createEmptyTrimSessionState() });
          break;
        default:
          break;
      }
    },
    restoreDefaults() {
      const draftSettings = getDefaultSettings();
      // Theme and accent apply immediately everywhere else in the dialog, so resetting them does too.
      setThemePreference("auto");
      const nextSettings = { ...copySettings(store.getState().settings), accent: draftSettings.accent };
      persistSettings(nextSettings);
      applyCommittedSettings(nextSettings, {
        draftSettings,
        validation: {
          invalidFields: [],
          messages: ["Defaults staged. Theme and accent reset now; save and close to apply the rest."],
        },
      });
    },
    saveDraftSettings() {
      const state = store.getState();
      const validation = validateSettingsDraft(state.draftSettings, state.settings);
      if (validation.messages.length) {
        setState({ validation });
        if (validation.invalidFields[0]) options.onFocusField(validation.invalidFields[0]);
        return false;
      }
      const languageChanged = validation.settings.language !== state.settings.language;
      if (languageChanged) preferredLanguage = validation.settings.language;
      persistSettings(validation.settings);
      applyCommittedSettings(validation.settings, {
        syncDraftSettings: true,
        syncLanguageRoute: languageChanged,
        validation: emptyValidation(),
      });
      setState({ settingsDialogOpen: false });
      return true;
    },
    selectView(mode: string, optionsForSelection?: ViewSelectionOptions) {
      const state = store.getState();
      let nextView = normalizeWorkflowView(mode) || DEFAULT_WORKFLOW_VIEW;
      if (!optionsForSelection?.allowDisabledAlpha) {
        nextView = normalizeWorkflowViewForSettings(nextView, state.settings);
      }
      if (
        nextView !== state.currentView &&
        typeof options.onConfirmViewLeave === "function" &&
        !options.onConfirmViewLeave({
          currentView: state.currentView,
          nextView: nextView,
        })
      )
        return state.currentView;
      if (nextView === "creator") {
        const opened = options.onCreatorViewRequested(optionsForSelection);
        if (!opened) nextView = DEFAULT_WORKFLOW_VIEW;
      }
      commitMode(nextView, optionsForSelection);
      return nextView;
    },
    setAccent(accent: string) {
      const state = store.getState();
      if (state.settings.accent === accent) return;
      const validAccents = new Set((SETTINGS_FIELD_METADATA.accent.options || []).map((option) => option.value));
      if (!validAccents.has(accent)) return;
      const nextSettings = { ...copySettings(state.settings), accent };
      persistSettings(nextSettings);
      applyCommittedSettings(nextSettings, {
        draftSettings: { ...state.draftSettings, accent },
      });
    },
    setWeavePackage(value: string) {
      const state = store.getState();
      if (state.settings.weavePackage === value) return;
      const validValues = new Set(SETTINGS_FIELD_METADATA.weavePackage.validValues || []);
      if (!validValues.has(value)) return;
      saveSettingNow({ weavePackage: value });
    },
    setRequireInputChecksumMatch(requireInputChecksumMatch: boolean) {
      const state = store.getState();
      if (state.settings.requireInputChecksumMatch === requireInputChecksumMatch) return;
      saveSettingNow({ requireInputChecksumMatch });
    },
    setCreatorModifiedState(file: unknown) {
      updateCreatorSession({ modifiedFilePresent: !!file });
    },
    setCreatorOriginalState(file: unknown) {
      updateCreatorSession({ originalFilePresent: !!file });
    },
    setCreatorPatchType(patchType: unknown) {
      updateCreatorSession({ patchType: typeof patchType === "string" ? patchType : "bps" });
    },
    setCreatorSettingsState(settings: unknown) {
      updateCreatorSession({ outputName: getOutputName(settings) });
    },
    setLanguage(language: string) {
      const state = store.getState();
      const validLanguages = new Set((SETTINGS_FIELD_METADATA.language.options || []).map((option) => option.value));
      if (!validLanguages.has(language)) return;
      if (preferredLanguage !== language) {
        preferredLanguage = language;
        persistSettings({ ...copySettings(state.settings), language });
      }
      if (state.settings.language === language) return;
      const nextSettings = { ...copySettings(state.settings), language };
      applyCommittedSettings(nextSettings, {
        draftSettings: { ...state.draftSettings, language },
        syncLanguageRoute: true,
      });
    },
    setLogLevel(level: string) {
      const state = store.getState();
      if (state.settings.logLevel === level) return;
      const nextSettings = { ...copySettings(state.settings), logLevel: level };
      persistSettings(nextSettings);
      // Commit + persist + re-apply (configureLogger and the per-run logLevel
      // both read this), while preserving any unsaved settings-panel draft.
      applyCommittedSettings(nextSettings, {
        draftSettings: { ...state.draftSettings, logLevel: level },
      });
    },
    setOnboardingEnabled(enabled: boolean) {
      const state = store.getState();
      if (state.settings.onboardingEnabled === enabled) return;
      const nextSettings = { ...copySettings(state.settings), onboardingEnabled: enabled };
      persistSettings(nextSettings);
      applyCommittedSettings(nextSettings, {
        draftSettings: { ...state.draftSettings, onboardingEnabled: enabled },
      });
    },
    setSupportPromptEnabled(enabled: boolean) {
      const state = store.getState();
      if (state.settings.supportPromptEnabled === enabled) return;
      const nextSettings = { ...copySettings(state.settings), supportPromptEnabled: enabled };
      persistSettings(nextSettings);
      applyCommittedSettings(nextSettings, {
        draftSettings: { ...state.draftSettings, supportPromptEnabled: enabled },
      });
    },
    setDetailedViewEnabled(enabled: boolean) {
      const state = store.getState();
      if (state.settings.detailedViewEnabled === enabled) return;
      const nextSettings = { ...copySettings(state.settings), detailedViewEnabled: enabled };
      persistSettings(nextSettings);
      applyCommittedSettings(nextSettings, {
        draftSettings: { ...state.draftSettings, detailedViewEnabled: enabled },
      });
    },
    setOfflineCopyEnabled(enabled: boolean) {
      const state = store.getState();
      const draftSettings = { ...state.draftSettings, offlineCopyEnabled: enabled };
      if (state.settings.offlineCopyEnabled === enabled) {
        if (state.draftSettings.offlineCopyEnabled !== enabled) {
          setState({ draftSettings, validation: buildDraftValidation(draftSettings, state.settings) });
        }
        return;
      }
      const nextSettings = { ...copySettings(state.settings), offlineCopyEnabled: enabled };
      persistSettings(nextSettings);
      applyCommittedSettings(nextSettings, {
        draftSettings,
        validation: buildDraftValidation(draftSettings, nextSettings),
      });
    },
    setPatcherInputState(inputs: readonly unknown[]) {
      updatePatcherSession({ romFilePresent: inputs.length > 0 });
    },
    setPatcherPatchState(patches: readonly unknown[]) {
      updatePatcherSession({ patchCount: patches.length });
    },
    setPatcherSettingsState(settings: unknown) {
      updatePatcherSession({
        outputCompression: getOutputCompression(settings),
        outputName: getOutputName(settings),
      });
    },
    setStartupState(status: StartupState["status"], message?: string) {
      setState({
        startup: {
          message: typeof message === "string" ? message : "",
          status,
        },
      });
    },
    setPpfUndoSessionState(active: unknown) {
      const nextActive = !!active;
      if (store.getState().ppfUndoSession.active === nextActive) return;
      setState({ ppfUndoSession: { active: nextActive } });
    },
    setPlaylistSessionState(active: unknown) {
      const nextActive = !!active;
      if (store.getState().playlistSession.active === nextActive) return;
      setState({ playlistSession: { active: nextActive } });
    },
    setCompressSessionState(active: unknown) {
      const nextActive = !!active;
      if (store.getState().compressSession.active === nextActive) return;
      setState({ compressSession: { active: nextActive } });
    },
    setConvertSessionState(active: unknown) {
      const nextActive = !!active;
      if (store.getState().convertSession.active === nextActive) return;
      setState({ convertSession: { active: nextActive } });
    },
    setSaveEditorSessionState(active: unknown) {
      const nextActive = !!active;
      if (store.getState().saveEditorSession.active === nextActive) return;
      setState({ saveEditorSession: { active: nextActive } });
    },
    setTrimOutputFormat(format: unknown) {
      updateTrimSession({ outputFormat: typeof format === "string" ? format : "" });
    },
    setTrimSettingsState(settings: unknown) {
      updateTrimSession({ outputName: getOutputName(settings) });
    },
    setTrimSourceState(file: unknown) {
      updateTrimSession({ sourceFilePresent: !!file });
    },
    /** Adopts the active URL's localized tool language after popstate or soft navigation. */
    syncRouteLanguage() {
      if (typeof window === "undefined") return;
      const language = readWorkflowLocaleFromPathname(window.location.pathname, APP_BASE_PATH) ?? preferredLanguage;
      const state = store.getState();
      if (state.settings.language === language) return;
      const draftSettings =
        state.draftSettings.language === state.settings.language
          ? { ...state.draftSettings, language }
          : state.draftSettings;
      setState({
        draftSettings,
        settings: { ...copySettings(state.settings), language },
      });
      options.onLocalizationChange(language);
    },
    subscribe(listener: () => void) {
      return store.subscribe(listener);
    },
    updateDraftSetting(field: keyof WebappState["draftSettings"], value: string | boolean) {
      const state = store.getState();
      const currentDraft = state.draftSettings;
      const nextDraft =
        field === "compressionProfile"
          ? {
              ...currentDraft,
              compressionProfile: getCompressionProfileFromIndex(
                SETTINGS_VALID_COMPRESSION_PROFILES,
                typeof value === "boolean" ? undefined : value,
                currentDraft.compressionProfile,
              ),
            }
          : { ...currentDraft, [field]: value };
      const validation = validateSettingsDraft(nextDraft, state.settings);
      setState({
        draftSettings: nextDraft,
        validation: validation.messages.length ? validation : emptyValidation(),
      });
    },
  };
};

export { areSettingsEqual, createWebappRootController };
