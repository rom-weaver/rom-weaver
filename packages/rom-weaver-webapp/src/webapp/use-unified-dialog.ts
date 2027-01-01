import { useCallback, useEffect, useRef, useState } from "react";
import { createLogger } from "../lib/logging.ts";
import { OPEN_SETTINGS_EVENT } from "../lib/remote/remote-server.ts";
import { requestPersistentStorage } from "../storage/browser/persistent-storage.ts";
import type { LogDialogTab, SettingsFocusHint } from "./components/log-dialog.tsx";
import { SETTINGS_FIELD_METADATA, SETTINGS_FIELD_TABS, STORAGE_TAB_FIELDS } from "./settings/settings-metadata.ts";
import type { WebappRootProps } from "./webapp-root-types.ts";
import { CONSOLE_HASH_PREFIX } from "./console-route-rebase.ts";

const logger = createLogger("webapp-root");

const loadLogDialog = () => import("./components/log-dialog.tsx").then((module) => ({ default: module.LogDialog }));
const loadSettingsPanel = () => import("./webapp-settings.tsx").then((module) => ({ default: module.SettingsPanel }));
const loadSettingsSwitch = () => import("./webapp-settings.tsx").then((module) => ({ default: module.SettingsSwitch }));

/**
 * Each console section the user visits is a history entry, so the browser's
 * Back walks back through them and then closes the console. The hash, not
 * `history.state`, says which section an entry shows: route changes copy
 * `history.state` onto the next page's entry, but never the hash.
 */
const CONSOLE_TABS: readonly LogDialogTab[] = ["settings", "offline", "storage", "logs", "about"];
/** How many console entries sit on top of the page the console opened over. */
const CONSOLE_DEPTH_KEY = "romWeaverConsoleDepth";
const readConsoleHashTab = (): LogDialogTab | null => {
  if (typeof window === "undefined" || !window.location.hash.startsWith(CONSOLE_HASH_PREFIX)) return null;
  const tab = window.location.hash.slice(CONSOLE_HASH_PREFIX.length) as LogDialogTab;
  return CONSOLE_TABS.includes(tab) ? tab : null;
};

const readConsoleDepth = () => {
  const depth = (window.history.state as Record<string, unknown> | null)?.[CONSOLE_DEPTH_KEY];
  return typeof depth === "number" && depth > 0 ? depth : 0;
};

const pushConsoleEntry = (tab: LogDialogTab) => {
  if (typeof window === "undefined") return;
  const current = readConsoleHashTab();
  if (current === tab) return;
  const depth = current ? readConsoleDepth() + 1 : 1;
  const url = new URL(window.location.href);
  url.hash = `${CONSOLE_HASH_PREFIX}${tab}`;
  const state: Record<string, unknown> = {
    ...(window.history.state as object | null),
    [CONSOLE_DEPTH_KEY]: depth,
  };
  window.history.pushState(state, "", url);
  logger.trace("console history entry", { depth, tab });
};

/** Pops every console entry, or strips the hash when the depth is unknown (a reload). */
const leaveConsoleHistory = () => {
  if (typeof window === "undefined" || !readConsoleHashTab()) return;
  const depth = readConsoleDepth();
  if (depth > 0) {
    const opener = document.activeElement;
    // History traversal MUST finish fragment focus before the console restores its opener.
    window.addEventListener(
      "hashchange",
      () => {
        if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
      },
      { once: true },
    );
    window.history.go(-depth);
    return;
  }
  const url = new URL(window.location.href);
  url.hash = "";
  window.history.replaceState(window.history.state, "", url);
};

/** The section that shows a settings field. */
const tabForField = (fieldId: string | undefined): LogDialogTab =>
  STORAGE_TAB_FIELDS.some((key) => SETTINGS_FIELD_METADATA[key].id === fieldId) ? "storage" : "settings";

/** Open state, active section, and close flow of the settings console. */
const useUnifiedDialog = (actions: WebappRootProps["actions"], state: WebappRootProps["state"]) => {
  const [logOpen, setLogOpen] = useState(false);
  const [logTab, setLogTab] = useState<LogDialogTab>("offline");
  const [settingsFocusHint, setSettingsFocusHint] = useState<SettingsFocusHint | null>(null);
  // Closing on the settings tab goes through the controller, which drops text
  // that was never valid; the dialog closes once `settingsDialogOpen` clears.
  const settingsCloseArmedRef = useRef(false);
  const preloadSettingsPanel = useCallback(() => {
    void loadSettingsPanel().catch(() => undefined);
  }, []);
  const preloadLogDialog = useCallback(() => {
    void loadLogDialog().catch(() => undefined);
  }, []);
  /** Shows a section; `fromHistory` means the browser already moved, so nothing is pushed. */
  const showTab = useCallback(
    (tab: LogDialogTab, fromHistory = false) => {
      preloadLogDialog();
      // Reaching a section with settings MUST refresh its fields exactly as the gear does.
      // Otherwise it would edit stale ones.
      if (SETTINGS_FIELD_TABS.has(tab)) {
        preloadSettingsPanel();
        settingsCloseArmedRef.current = false;
        actions.onOpenSettings();
      }
      // A field that an earlier visit asked for MUST NOT take the focus again.
      setSettingsFocusHint(null);
      setLogTab(tab);
      setLogOpen(true);
      if (!fromHistory) pushConsoleEntry(tab);
    },
    [actions, preloadLogDialog, preloadSettingsPanel],
  );
  // The panel is lazy, but the dialog opens immediately: its section list is
  // there at once, so a still-loading panel shows a usable frame rather than a
  // bare one. Hover/focus/idle preloads mean it is almost always resident.
  const openSettingsTab = useCallback(
    (fieldId?: string) => {
      showTab(tabForField(fieldId));
      // `showTab` clears the focus hint, so the new one MUST come after it.
      if (fieldId) setSettingsFocusHint({ fieldId, token: Date.now() });
    },
    [showTab],
  );
  const handleDialogTabChange = useCallback((tab: LogDialogTab) => showTab(tab), [showTab]);
  const closeDialog = useCallback(() => {
    if (!state.settingsDialogOpen) {
      setLogOpen(false);
      return;
    }
    settingsCloseArmedRef.current = true;
    actions.onCloseSettings();
  }, [actions, state.settingsDialogOpen]);
  const changeSetting = useCallback(
    (field: string, value: string | boolean) => {
      if (field === "keepTestedRomsEnabled" && value === true) {
        void requestPersistentStorage().catch((error: unknown) => {
          logger.debug("Persistent storage request failed", { error: String(error) });
        });
      }
      actions.onDraftChange(field, value);
    },
    [actions],
  );
  useEffect(() => {
    if (state.settingsDialogOpen || !settingsCloseArmedRef.current) return;
    settingsCloseArmedRef.current = false;
    logger.trace("unified dialog closing after its settings closed");
    setLogOpen(false);
  }, [state.settingsDialogOpen]);
  // However the console closed, its entries leave the history with it, so Back
  // from the page goes where it went before the console opened. A close that
  // navigates on (About's What's new) keeps them, so Back returns to About.
  const wasOpenRef = useRef(false);
  const keepHistoryRef = useRef(false);
  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = logOpen;
    if (logOpen || !wasOpen) return;
    if (keepHistoryRef.current) {
      keepHistoryRef.current = false;
      return;
    }
    leaveConsoleHistory();
  }, [logOpen]);
  const closeDialogForNavigation = useCallback(() => {
    keepHistoryRef.current = true;
    closeDialog();
  }, [closeDialog]);
  // Back and Forward move between sections; leaving the last one closes the
  // console. A reload on a console entry opens it on that section.
  const closeDialogRef = useRef(closeDialog);
  closeDialogRef.current = closeDialog;
  const showTabRef = useRef(showTab);
  showTabRef.current = showTab;
  const logTabRef = useRef(logTab);
  logTabRef.current = logTab;
  const logOpenRef = useRef(logOpen);
  logOpenRef.current = logOpen;
  useEffect(() => {
    const sync = () => {
      const tab = readConsoleHashTab();
      if (tab) showTabRef.current(tab, true);
      else if (logOpenRef.current) {
        // Closing removes the console's entries, so put back the one Back just left.
        pushConsoleEntry(logTabRef.current);
        closeDialogRef.current();
      }
    };
    if (readConsoleHashTab()) sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  const openStatusTab = useCallback(() => showTab("offline"), [showTab]);
  const openStorageTab = useCallback(() => showTab("storage"), [showTab]);
  useEffect(() => {
    window.addEventListener("rom-weaver-open-storage", openStorageTab);
    return () => window.removeEventListener("rom-weaver-open-storage", openStorageTab);
  }, [openStorageTab]);
  useEffect(() => {
    const openField = (event: Event) => openSettingsTab((event as CustomEvent<string>).detail);
    window.addEventListener(OPEN_SETTINGS_EVENT, openField);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, openField);
  }, [openSettingsTab]);
  const openLogsTab = useCallback(() => showTab("logs"), [showTab]);
  const openAboutTab = useCallback(() => showTab("about"), [showTab]);
  return {
    changeSetting,
    closeDialog,
    closeDialogForNavigation,
    handleDialogTabChange,
    logOpen,
    logTab,
    openAboutTab,
    openLogsTab,
    openSettingsTab,
    openStatusTab,
    openStorageTab,
    preloadLogDialog,
    preloadSettingsPanel,
    settingsFocusHint,
  };
};

export { loadLogDialog, loadSettingsPanel, loadSettingsSwitch, useUnifiedDialog };
