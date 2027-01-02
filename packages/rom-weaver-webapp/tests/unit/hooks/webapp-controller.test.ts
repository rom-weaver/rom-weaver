// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { getDefaultSettings } from "../../../src/webapp/settings/settings-schema.ts";
import { cleanFileName, setFileNameSettings } from "../../../src/lib/file-name-rule.ts";
import { setThemePreference } from "../../../src/webapp/theme.ts";
import { ALPHA_WORKFLOW_VIEWS, matchAppRoute } from "../../../src/webapp/app-routes.ts";
import { createWebappRootController } from "../../../src/webapp/webapp-controller.ts";

const appBase = vi.hoisted(() => ({ path: "/" }));
vi.mock("../../../src/webapp/app-base.ts", () => ({
  get APP_BASE_PATH() {
    return appBase.path;
  },
}));

const createStorage = () => {
  const entries = new Map<string, string>();
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    removeItem: (key: string) => {
      entries.delete(key);
    },
    setItem: (key: string, value: string) => {
      entries.set(key, value);
    },
  };
};

const createController = (storage = createStorage()) =>
  createWebappRootController({
    onApplySettings: vi.fn(),
    onCreatorViewRequested: vi.fn(() => true),
    onLocalizationChange: vi.fn(),
    storage,
  });

// Exercise settings through the public store read, subscribe, and mutation methods.
beforeEach(() => {
  appBase.path = "/";
  window.history.replaceState({}, "", "/");
});

describe("createWebappRootController over the vanilla store", () => {
  it("starts on the landing page with seeded session state", () => {
    const state = createController().getState();
    expect(state.currentView).toBe("home");
    expect(state.settingsDialogOpen).toBe(false);
    expect(state.patcherSession.romFilePresent).toBe(false);
    expect(window.location.pathname).toBe("/");
  });

  it("starts on the landing page from the site root instead of restoring a saved Test tab", () => {
    const storage = createStorage();
    storage.setItem("rom-weaver-active-view", "test");

    const controller = createWebappRootController({
      onApplySettings: vi.fn(),
      onCreatorViewRequested: vi.fn(() => true),
      onLocalizationChange: vi.fn(),
      storage,
    });

    expect(controller.getState().currentView).toBe("home");
    expect(window.location.pathname).toBe("/");
  });

  it("can preserve a non-workflow path for an alternate app shell", () => {
    window.history.replaceState({}, "", "/missing");
    const controller = createWebappRootController({
      initialHistoryMode: "none",
      onApplySettings: vi.fn(),
      onCreatorViewRequested: vi.fn(() => true),
      onLocalizationChange: vi.fn(),
      storage: createStorage(),
    });
    expect(controller.getState().currentView).toBe("patcher");
    expect(window.location.pathname).toBe("/missing");
  });

  it("opens every workflow, Save Editor included, without any setting", () => {
    const controller = createController();
    expect(controller.selectView("identify")).toBe("identify");
    expect(controller.selectView("ppf-undo")).toBe("ppf-undo");
    expect(controller.selectView("save-editor")).toBe("save-editor");
    expect(controller.getState().currentView).toBe("save-editor");
  });

  it("opens Trim", () => {
    const controller = createController();
    expect(controller.selectView("trim")).toBe("trim");
    expect(controller.getState().currentView).toBe("trim");
    expect(window.location.pathname).toBe("/trim-rom");
  });

  it("opens Make playlist", () => {
    const controller = createController();
    expect(controller.selectView("playlist")).toBe("playlist");
    expect(controller.getState().currentView).toBe("playlist");
    expect(window.location.pathname).toBe("/create-m3u-playlist");
  });

  it("keeps the legacy tools route pointing to PPF undo", () => {
    window.history.replaceState({}, "", "/tools");
    const controller = createController();
    expect(controller.getState().currentView).toBe("ppf-undo");
    expect(window.location.pathname).toBe("/ppf-undo");
  });

  // No view is alpha right now, so these tests gate Save Editor for their duration.
  const gateSaveEditorAsAlpha = () => {
    (ALPHA_WORKFLOW_VIEWS as Set<string>).add("save-editor");
    onTestFinished(() => (ALPHA_WORKFLOW_VIEWS as Set<string>).delete("save-editor"));
  };

  it("applies saved and changed file name settings", () => {
    onTestFinished(() => setFileNameSettings({ keepNames: false, replaceChar: "" }));
    const storage = createStorage();
    createController(storage).updateDraftSetting("fileNameReplaceChar", "_");
    expect(cleanFileName("A: B")).toBe("A_ B");

    setFileNameSettings({ keepNames: false, replaceChar: "" });
    const reloaded = createController(storage);
    expect(cleanFileName("A: B")).toBe("A_ B");
    reloaded.updateDraftSetting("keepFileNames", true);
    expect(cleanFileName("A: B")).toBe("A: B");
  });

  it("keeps Identify available while gating alpha workflows", () => {
    gateSaveEditorAsAlpha();
    const controller = createController();
    expect(controller.selectView("identify")).toBe("identify");
    expect(controller.selectView("save-editor")).toBe("patcher");
    expect(controller.getState().currentView).toBe("patcher");

    controller.updateDraftSetting("alphaToolsEnabled", true);
    expect(controller.selectView("save-editor")).toBe("save-editor");
    expect(controller.getState().currentView).toBe("save-editor");

    controller.updateDraftSetting("alphaToolsEnabled", false);
    expect(controller.getState().currentView).toBe("patcher");
    expect(controller.selectView("save-editor")).toBe("patcher");
  });

  it("sets the page's alpha attribute before the change renders, as PS2 support reads it", () => {
    const controller = createController();
    const attribute = () => document.documentElement.dataset.alphaToolsEnabled;
    const rendered: (string | undefined)[] = [];
    onTestFinished(controller.subscribe(() => rendered.push(attribute())));

    controller.updateDraftSetting("alphaToolsEnabled", true);
    expect(rendered.at(-1)).toBe("true");

    controller.updateDraftSetting("alphaToolsEnabled", false);
    expect(attribute()).toBe("false");
  });

  it("keeps a direct alpha route when an unrelated setting changes", () => {
    gateSaveEditorAsAlpha();
    window.history.replaceState({}, "", "/rom-save-editor");
    const controller = createController();
    controller.updateDraftSetting("alphaToolsEnabled", true);

    controller.setOnboardingEnabled(false);

    expect(controller.getState().currentView).toBe("save-editor");
    expect(window.location.pathname).toBe("/rom-save-editor");
  });

  it("keeps a direct Save Editor route when an unrelated setting changes", () => {
    window.history.replaceState({}, "", "/rom-save-editor");
    const controller = createController();

    controller.setOnboardingEnabled(false);

    expect(controller.getState().currentView).toBe("save-editor");
    expect(window.location.pathname).toBe("/rom-save-editor");
  });

  it("commits and persists the detailed view toggle immediately", () => {
    const storage = createStorage();
    const controller = createController(storage);

    controller.setDetailedViewEnabled(true);

    expect(controller.getState().settings.detailedViewEnabled).toBe(true);
    expect(controller.getState().draftSettings.detailedViewEnabled).toBe(true);
    expect(storage.getItem("rom-weaver-settings")).toContain('"detailedViewEnabled":true');
  });

  it("loads the create workflow from its path", () => {
    window.history.replaceState({}, "", "/create-rom-patch");
    const controller = createController();
    expect(controller.getState().currentView).toBe("creator");
    expect(matchAppRoute()).toBe("creator");
    expect(window.location.pathname).toBe("/create-rom-patch");
  });

  it("loads the identify workflow from its path", () => {
    const storage = createStorage();
    window.history.replaceState({}, "", "/identify-rom");
    const controller = createController(storage);
    expect(controller.getState().currentView).toBe("identify");
    expect(window.location.pathname).toBe("/identify-rom");
  });

  it("routes the Test workflow", () => {
    window.history.replaceState({}, "", "/rom-emulator");
    const controller = createController();

    expect(controller.getState().currentView).toBe("test");
    expect(matchAppRoute()).toBe("test");
    expect(controller.selectView("patcher")).toBe("patcher");
    expect(window.location.pathname).toBe("/apply-rom-patches");
    expect(controller.selectView("test")).toBe("test");
    expect(window.location.pathname).toBe("/rom-emulator");
  });

  it("resolves a candidate URL without changing the current browser path", () => {
    expect(matchAppRoute("/docs/apply-rom-patches")).toBe("docs");
    expect(matchAppRoute("/create-rom-patch")).toBe("creator");
    expect(matchAppRoute("/identify-rom")).toBe("identify");
    expect(window.location.pathname).toBe("/");
  });

  it("opens the landing page at a self-hosted base without rewriting the address", () => {
    appBase.path = "/rom-weaver/";
    window.history.replaceState({}, "", "/rom-weaver/");
    const controller = createController();
    expect(controller.getState().currentView).toBe("home");
    expect(window.location.pathname).toBe("/rom-weaver/");
  });

  it("preserves a self-hosted subpath while switching workflows", () => {
    appBase.path = "/rom-weaver/";
    window.history.replaceState({}, "", "/rom-weaver/create-rom-patch/");
    const controller = createController();
    expect(controller.getState().currentView).toBe("creator");
    controller.selectView("patcher");
    expect(window.location.pathname).toBe("/rom-weaver/apply-rom-patches");
  });

  it("normalizes a static-host index page to its clean route", () => {
    appBase.path = "/rom-weaver/";
    window.history.replaceState({}, "", "/rom-weaver/weave/index.html");
    expect(matchAppRoute()).toBe("weave");
    const controller = createController();
    expect(controller.getState().currentView).toBe("weave");
    expect(window.location.pathname).toBe("/rom-weaver/weave-rom-patches");
  });

  it.each(["bundle", "bundle-patches", "bundle.html", "bundle-patches/index.html"])(
    "canonicalizes the legacy route %s and preserves its query",
    (route) => {
      appBase.path = "/rom-weaver/";
      window.history.replaceState({}, "", `/rom-weaver/${route}?bundle=old.json`);
      const controller = createController();
      expect(controller.getState().currentView).toBe("weave");
      expect(window.location.pathname).toBe("/rom-weaver/weave-rom-patches");
      expect(window.location.search).toBe("?bundle=old.json");
    },
  );

  it("keeps nested docs routes and returns to the app root", () => {
    appBase.path = "/rom-weaver/";
    window.history.replaceState({}, "", "/rom-weaver/docs/apply-rom-patches");
    const controller = createController();
    expect(controller.getState().currentView).toBe("docs");
    expect(matchAppRoute()).toBe("docs");
    expect(window.location.pathname).toBe("/rom-weaver/docs/apply-rom-patches");

    controller.selectView("creator");
    expect(window.location.pathname).toBe("/rom-weaver/create-rom-patch");
  });

  it("preserves URL session parameters without emitting hash routes", () => {
    window.history.replaceState({}, "", "/apply-patch?weave=first-weave.zip");
    const controller = createController();
    controller.selectView("creator");
    expect(window.location.pathname).toBe("/create-rom-patch");
    expect(window.location.search).toBe("?weave=first-weave.zip");
    expect(window.location.hash).toBe("");
  });

  it("does not preserve legacy hash routes", () => {
    window.history.replaceState({}, "", "/#/create");
    const controller = createController();
    expect(controller.getState().currentView).toBe("home");
    expect(window.location.pathname).toBe("/");
    expect(window.location.hash).toBe("");
  });

  it("routes and tracks the PPF undo workflow", () => {
    const controller = createController();
    expect(controller.selectView("ppf-undo")).toBe("ppf-undo");
    expect(window.location.pathname).toBe("/ppf-undo");
    controller.setPpfUndoSessionState(true);
    expect(controller.getState().ppfUndoSession.active).toBe(true);
  });

  it("routes and tracks the Save Editor workflow", () => {
    const controller = createController();
    expect(controller.selectView("save-editor")).toBe("save-editor");
    expect(window.location.pathname).toBe("/rom-save-editor");
    controller.setSaveEditorSessionState(true);
    expect(controller.getState().saveEditorSession.active).toBe(true);
  });

  it("does not notify subscribers when the PPF undo session state is unchanged", () => {
    const controller = createController();
    const listener = vi.fn();
    controller.subscribe(listener);
    controller.setPpfUndoSessionState(false);
    expect(listener).not.toHaveBeenCalled();
  });

  it.each([
    ["zipCodec", "zs"],
    ["chdCreateCdCodecs", "cdlz:"],
  ] as const)("keeps the saved %s while its text is not valid", (field, text) => {
    const controller = createController();
    controller.openSettings();
    const saved = controller.getState().settings[field];

    controller.updateDraftSetting(field, text);

    expect(controller.getState().draftSettings[field]).toBe(text);
    expect(controller.getState().settings[field]).toBe(saved);
    expect(controller.getState().validation.invalidFields).toHaveLength(1);
  });

  it("writes a burst of edits once more after the first, with the latest value", () => {
    vi.useFakeTimers();
    const storage = createStorage();
    const setItem = vi.spyOn(storage, "setItem");
    const controller = createController(storage);
    controller.openSettings();

    for (const language of ["de", "es", "fr"]) controller.updateDraftSetting("language", language);
    expect(setItem).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(500);
    expect(setItem).toHaveBeenCalledTimes(2);
    expect(JSON.parse(storage.getItem("rom-weaver-settings") ?? "{}").common?.language).toBe("fr");
    vi.useRealTimers();
  });

  it("commits and persists a language change", () => {
    const controller = createController();
    controller.setLanguage("de");
    expect(controller.getState().settings.language).toBe("de");
    expect(controller.getState().draftSettings.language).toBe("de");
  });

  it("commits the offline-copy choice and keeps the other settings", () => {
    const storage = createStorage();
    const controller = createController(storage);
    controller.updateDraftSetting("language", "de");

    controller.setOfflineCopyEnabled(false);
    expect(controller.getState().settings.offlineCopyEnabled).toBe(false);
    expect(controller.getState().draftSettings.offlineCopyEnabled).toBe(false);
    expect(controller.getState().draftSettings.language).toBe("de");
    controller.flushSettings();
    expect(JSON.parse(storage.getItem("rom-weaver-settings") ?? "{}").common?.offlineCopyEnabled).toBe(false);

    controller.setOfflineCopyEnabled(true);
    expect(controller.getState().settings.offlineCopyEnabled).toBe(true);
    expect(controller.getState().draftSettings.language).toBe("de");
    controller.flushSettings();
    expect(JSON.parse(storage.getItem("rom-weaver-settings") ?? "{}").common).toEqual({ language: "de" });

    controller.updateDraftSetting("offlineCopyEnabled", false);
    controller.setOfflineCopyEnabled(true);
    expect(controller.getState().draftSettings.offlineCopyEnabled).toBe(true);
    expect(controller.getState().draftSettings.language).toBe("de");
  });

  it("saves each valid edit at once and keeps the last saved value of a field that is not valid", () => {
    const storage = createStorage();
    const controller = createController(storage);
    const stored = () => JSON.parse(storage.getItem("rom-weaver-settings") ?? "{}").apply;
    controller.openSettings();

    controller.updateDraftSetting("threads", "1");
    expect(controller.getState().settings.threads).toBe(1);
    expect(stored().compression.threads).toBe(1);

    controller.updateDraftSetting("threads", "not-a-number");
    expect(controller.getState().draftSettings.threads).toBe("not-a-number");
    expect(controller.getState().validation.invalidFields).toHaveLength(1);
    expect(controller.getState().settings.threads).toBe(1);

    controller.updateDraftSetting("weavePackage", "rom");
    controller.flushSettings();
    expect(stored().compression.threads).toBe(1);
    expect(stored().output.weavePackage).toBe("rom");
    expect(controller.getState().validation.invalidFields).toHaveLength(1);

    controller.closeSettings();
    expect(controller.getState().settingsDialogOpen).toBe(false);
    expect(controller.getState().draftSettings).toEqual(controller.getState().settings);
    expect(controller.getState().validation.messages).toEqual([]);
  });

  it("rejects a language with no shipped catalog", () => {
    const controller = createController();
    const before = controller.getState().settings.language;
    controller.setLanguage("it");
    expect(controller.getState().settings.language).toBe(before);
  });

  it("commits and persists an accent change from the masthead picker", () => {
    const storage = createStorage();
    const controller = createWebappRootController({
      onApplySettings: vi.fn(),
      onCreatorViewRequested: vi.fn(() => true),
      onLocalizationChange: vi.fn(),
      storage,
    });
    controller.setAccent("woad");
    expect(controller.getState().settings.accent).toBe("woad");
    expect(controller.getState().draftSettings.accent).toBe("woad");
    expect(JSON.parse(storage.getItem("rom-weaver-settings") ?? "{}").common?.accent).toBe("woad");
    // An unknown dye lot is rejected rather than persisted.
    controller.setAccent("chartreuse");
    expect(controller.getState().settings.accent).toBe("woad");
  });

  it("restores the theme and accent along with the other defaults", () => {
    const storage = createStorage();
    const controller = createWebappRootController({
      onApplySettings: vi.fn(),
      onCreatorViewRequested: vi.fn(() => true),
      onLocalizationChange: vi.fn(),
      storage,
    });
    setThemePreference("dark");
    controller.setAccent("woad");
    controller.restoreDefaults();
    expect(localStorage.getItem("rom-weaver-theme")).toBe("auto");
    expect(document.documentElement.getAttribute("data-theme-preference")).toBe("auto");
    expect(controller.getState().settings.accent).toBe(getDefaultSettings().accent);
    expect(controller.getState().draftSettings.accent).toBe(getDefaultSettings().accent);
    controller.flushSettings();
    expect(JSON.parse(storage.getItem("rom-weaver-settings") ?? "{}").common?.accent).not.toBe("woad");
  });

  it("commits and persists the weave package selection from the output card", () => {
    const storage = createStorage();
    const controller = createWebappRootController({
      onApplySettings: vi.fn(),
      onCreatorViewRequested: vi.fn(() => true),
      onLocalizationChange: vi.fn(),
      storage,
    });
    controller.setWeavePackage("rom");
    expect(controller.getState().settings.weavePackage).toBe("rom");
    expect(controller.getState().draftSettings.weavePackage).toBe("rom");
    expect(JSON.parse(storage.getItem("rom-weaver-settings") ?? "{}").apply?.output?.weavePackage).toBe("rom");
    // An unknown package is rejected rather than persisted.
    controller.setWeavePackage("tar:rom");
    expect(controller.getState().settings.weavePackage).toBe("rom");
  });

  it("notifies subscribers on a state mutation and stops after unsubscribe", () => {
    const controller = createController();
    const listener = vi.fn();
    const unsubscribe = controller.subscribe(listener);
    controller.setStartupState("ready", "done");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(controller.getState().startup).toEqual({ message: "done", status: "ready" });

    unsubscribe();
    controller.setStartupState("error", "boom");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("merges partial session updates without dropping sibling fields", () => {
    const controller = createController();
    controller.setPatcherInputState([{}, {}]);
    controller.setPatcherPatchState([{}]);
    const session = controller.getState().patcherSession;
    expect(session.romFilePresent).toBe(true);
    expect(session.patchCount).toBe(1);
  });

  it("resets transient page state without changing saved settings or the current view", () => {
    const controller = createController();
    controller.selectView("creator");
    controller.setCreatorModifiedState({});
    controller.setPatcherInputState([{}]);
    controller.setPatcherPatchState([{}]);
    controller.setPpfUndoSessionState(true);
    controller.setSaveEditorSessionState(true);
    controller.setTrimSourceState({});
    controller.setStartupState("error", "failed");
    controller.openSettings();
    controller.updateDraftSetting("language", "de");

    controller.resetPage();

    const state = controller.getState();
    expect(state.currentView).toBe("creator");
    expect(state.creatorSession.modifiedFilePresent).toBe(false);
    expect(state.patcherSession).toEqual({
      outputCompression: "none",
      outputName: "",
      patchCount: 0,
      pendingDownloadFileName: null,
      romFilePresent: false,
    });
    expect(state.settingsDialogOpen).toBe(false);
    expect(state.draftSettings).toEqual(state.settings);
    expect(state.startup).toEqual({ message: "", status: "ready" });
    expect(state.ppfUndoSession.active).toBe(false);
    expect(state.saveEditorSession.active).toBe(false);
    expect(state.trimSession.sourceFilePresent).toBe(false);
    expect(state.validation).toEqual({ invalidFields: [], messages: [] });
  });
});
