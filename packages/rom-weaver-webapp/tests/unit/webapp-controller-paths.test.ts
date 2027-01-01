// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getDefaultSettings,
  LOCAL_STORAGE_SETTINGS_ID,
  serializeSettingsForStorage,
  type SettingsState,
} from "../../src/webapp/settings/settings-state.ts";
import { createWebappRootController } from "../../src/webapp/webapp-controller.ts";
import {
  appHomeHref,
  appPathHref,
  matchAppRoute,
  readCreatorModeFromSearch,
  appendRequestedOutput,
  removeCreatorModeFromSearch,
  removeRequestedOutputFromSearch,
} from "../../src/webapp/app-routes.ts";

const appBase = vi.hoisted(() => ({ path: "/" }));
vi.mock("../../src/webapp/app-base.ts", () => ({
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

type Storage = ReturnType<typeof createStorage>;

// Writes what another tab would have persisted. A settings object equal to the defaults
// serializes to null, which is the schema's way of storing nothing at all.
const persistExternalSettings = (storage: Storage, changes: Partial<SettingsState>) => {
  const serialized = serializeSettingsForStorage({ ...getDefaultSettings(), ...changes });
  if (serialized === null) storage.removeItem(LOCAL_STORAGE_SETTINGS_ID);
  else storage.setItem(LOCAL_STORAGE_SETTINGS_ID, serialized);
};

const createController = ({
  initialHistoryMode,
  onConfirmViewLeave,
  onCreatorViewRequested = vi.fn(() => true),
  storage = createStorage(),
}: {
  initialHistoryMode?: "none" | "push" | "replace";
  onConfirmViewLeave?: (context: { currentView: string; nextView: string }) => boolean;
  onCreatorViewRequested?: () => boolean;
  storage?: Storage;
} = {}) =>
  createWebappRootController({
    initialHistoryMode,
    onApplySettings: vi.fn(),
    onConfirmViewLeave,
    onCreatorViewRequested,
    onLocalizationChange: vi.fn(),
    storage,
  });

beforeEach(() => {
  appBase.path = "/";
  window.history.replaceState({}, "", "/");
});

describe("hasDraftSettingsChanges", () => {
  it("is false once a valid edit saves and true while a field is not valid", () => {
    const controller = createController();

    expect(controller.hasDraftSettingsChanges()).toBe(false);

    controller.updateDraftSetting("fixChecksum", !getDefaultSettings().fixChecksum);

    expect(controller.getState().settings.fixChecksum).toBe(!getDefaultSettings().fixChecksum);
    expect(controller.hasDraftSettingsChanges()).toBe(false);

    controller.updateDraftSetting("rvzBlockSize", "not-a-size");

    expect(controller.hasDraftSettingsChanges()).toBe(true);
  });

  it("treats a numeric field retyped as a string with the same value as unchanged", () => {
    const controller = createController();
    const blockSize = getDefaultSettings().rvzBlockSize;

    controller.updateDraftSetting("rvzBlockSize", String(blockSize));

    expect(controller.getState().draftSettings.rvzBlockSize).toBe(String(blockSize));
    expect(controller.hasDraftSettingsChanges()).toBe(false);
  });
});

describe("reloadPersistedSettings", () => {
  it("returns the current settings unchanged when storage holds the same values", () => {
    const storage = createStorage();
    const controller = createController({ storage });
    const before = controller.getState().settings;

    expect(controller.reloadPersistedSettings()).toBe(before);
  });

  it("drops a held save when another tab saved newer settings", () => {
    const storage = createStorage();
    const controller = createController({ storage });
    controller.setAccent("woad");
    controller.setDetailedViewEnabled(true);
    persistExternalSettings(storage, { fixChecksum: !getDefaultSettings().fixChecksum });

    controller.reloadPersistedSettings();
    controller.flushSettings();

    const saved = JSON.parse(storage.getItem(LOCAL_STORAGE_SETTINGS_ID) ?? "{}");
    expect(saved.common?.accent).toBeUndefined();
  });

  it("adopts the persisted settings wholesale when the draft is untouched", () => {
    const storage = createStorage();
    const controller = createController({ storage });
    persistExternalSettings(storage, { fixChecksum: !getDefaultSettings().fixChecksum });

    controller.reloadPersistedSettings();

    const state = controller.getState();
    expect(state.settings.fixChecksum).toBe(!getDefaultSettings().fixChecksum);
    expect(state.draftSettings.fixChecksum).toBe(state.settings.fixChecksum);
  });

  it("keeps the edited draft field while taking every other one from storage", () => {
    const storage = createStorage();
    const controller = createController({ storage });
    controller.updateDraftSetting("rvzBlockSize", "not-a-size");
    persistExternalSettings(storage, { fixChecksum: !getDefaultSettings().fixChecksum, rvzBlockSize: 524288 });

    controller.reloadPersistedSettings();

    const state = controller.getState();
    expect(state.settings.rvzBlockSize).toBe(524288);
    expect(state.settings.fixChecksum).toBe(!getDefaultSettings().fixChecksum);
    // The field the user was editing survives the reload; every untouched one follows storage.
    expect(state.draftSettings.rvzBlockSize).toBe("not-a-size");
    expect(state.draftSettings.fixChecksum).toBe(state.settings.fixChecksum);
  });
});

describe("selectView with a leave guard", () => {
  it("keeps the current view when the guard refuses", () => {
    window.history.replaceState({}, "", "/apply-patch");
    const onConfirmViewLeave = vi.fn(() => false);
    const controller = createController({ onConfirmViewLeave });

    const view = controller.selectView("docs");

    expect(view).toBe("patcher");
    expect(controller.getState().currentView).toBe("patcher");
    expect(onConfirmViewLeave).toHaveBeenCalledWith({ currentView: "patcher", nextView: "docs" });
    expect(window.location.pathname).toBe("/apply-rom-patches");
  });

  it("moves on when the guard agrees", () => {
    const onConfirmViewLeave = vi.fn(() => true);
    const controller = createController({ onConfirmViewLeave });

    expect(controller.selectView("docs")).toBe("docs");
    expect(controller.getState().currentView).toBe("docs");
  });

  it("does not ask the guard when the view is unchanged", () => {
    window.history.replaceState({}, "", "/apply-patch");
    const onConfirmViewLeave = vi.fn(() => false);
    const controller = createController({ onConfirmViewLeave });

    expect(controller.selectView("patcher")).toBe("patcher");
    expect(onConfirmViewLeave).not.toHaveBeenCalled();
  });

  it("falls back to the default view when the creator cannot open", () => {
    const onCreatorViewRequested = vi.fn(() => false);
    const controller = createController({ onCreatorViewRequested });

    expect(controller.selectView("creator")).toBe("patcher");
    expect(onCreatorViewRequested).toHaveBeenCalledTimes(1);
  });
});

describe("the landing route at the app base", () => {
  beforeEach(() => {
    appBase.path = "/roms/";
  });

  it.each(["constructor", "toString", "__proto__"])("rejects inherited route names %s", (slug) => {
    expect(matchAppRoute(`/roms/${slug}.html`)).toBeNull();
    expect(matchAppRoute(`/roms/${slug}`)).toBeNull();
  });

  it.each(["weave", "weave-patches", "bundle", "bundle-patches"])("preserves the HTML alias for %s", (slug) => {
    expect(matchAppRoute(`/roms/${slug}.html`)).toBe("weave");
  });
  it.each(["ppf-undo", "tools"])("resolves the HTML alias for %s to the PPF undo page", (slug) => {
    expect(matchAppRoute(`/roms/${slug}.html`)).toBe("ppf-undo");
  });

  it("resolves a bare app base to the landing page, and every workflow slug to its own view", () => {
    appBase.path = "/";
    expect(matchAppRoute("/")).toBe("home");
    expect(matchAppRoute("/index.html")).toBe("home");
    for (const [route, view] of [
      ["/apply", "patcher"],
      ["/apply-patch", "patcher"],
      ["/weave", "weave"],
      ["/create", "creator"],
      ["/create-patch", "creator"],
      ["/create-rom-patch", "creator"],
      ["/checksum", "checksum"],
      ["/checksum.html", "checksum"],
      ["/compress", "compress"],
      ["/compress.html", "compress"],
      ["/identify", "identify"],
      ["/identify-rom", "identify"],
      ["/test", "test"],
      ["/test-rom", "test"],
      ["/trim", "trim"],
      ["/trim-rom", "trim"],
    ] as const) {
      expect(matchAppRoute(route)).toBe(view);
    }
    expect(matchAppRoute("/roms/", "/roms/")).toBe("home");
    expect(matchAppRoute("/roms", "/roms/")).toBe("home");
    expect(matchAppRoute("/missing")).toBeNull();
  });

  it("writes the app base back to the address bar when the landing page is selected", () => {
    appBase.path = "/rom-weaver/";
    window.history.replaceState({}, "", "/rom-weaver/create-rom-patch");
    const controller = createController();
    expect(controller.getState().currentView).toBe("creator");

    controller.selectView("home");
    expect(controller.getState().currentView).toBe("home");
    expect(window.location.pathname).toBe("/rom-weaver/");

    controller.selectView("patcher");
    expect(window.location.pathname).toBe("/rom-weaver/apply-rom-patches");
  });
});

describe("stable Identify routing", () => {
  it.each(["/identify", "/identify-rom"])("opens %s with alpha tools disabled", (path) => {
    const storage = createStorage();
    persistExternalSettings(storage, { alphaToolsEnabled: false });
    window.history.replaceState({}, "", path);
    const controller = createController({ storage });
    expect(controller.getState().currentView).toBe("identify");
  });
});

describe("Create mode requests", () => {
  it("reads only the supported modes", () => {
    expect(readCreatorModeFromSearch("?mode=rom")).toBe("rom");
    expect(readCreatorModeFromSearch("?guide=create&mode=cheats")).toBe("cheats");
    expect(readCreatorModeFromSearch("?mode=codes")).toBeNull();
    expect(readCreatorModeFromSearch("")).toBeNull();
  });

  it("drops only the mode and keeps the rest of the query as written", () => {
    expect(removeCreatorModeFromSearch("?mode=rom&weave=/weaves/a.zip")).toBe("weave=/weaves/a.zip");
    expect(removeCreatorModeFromSearch("?guide=create&mode&modes=1")).toBe("guide=create&modes=1");
    expect(removeCreatorModeFromSearch("?mode=cheats")).toBe("");
    expect(removeRequestedOutputFromSearch("?output=chd&mode=rom")).toBe("mode=rom");
    expect(appendRequestedOutput("/compress-files", "chd")).toBe("/compress-files?output=chd");
    expect(appendRequestedOutput("/create-rom-patch?mode=rom", "chd")).toBe("/create-rom-patch?mode=rom&output=chd");
  });
});

describe("task entry routes", () => {
  beforeEach(() => {
    appBase.path = "/roms/";
  });

  it.each([
    ["apply-cheats", "patcher"],
    ["create-rom-cheat-patch", "creator"],
    ["convert-save", "convert"],
  ] as const)("keeps %s on initialization and selecting its view", (slug, view) => {
    window.history.replaceState({}, "", `/roms/${slug}/index.html`);
    const controller = createController({});
    expect(controller.getState().currentView).toBe(view);
    expect(matchAppRoute(`/roms/${slug}.html`)).toBe(view);
    expect(controller.selectView(view)).toBe(view);
    expect(window.location.pathname).toBe(`/roms/${slug}/index.html`);
    controller.selectView("checksum");
    expect(window.location.pathname).toBe("/roms/file-checksum");
  });

  it.each([
    ["apply-cheats", "patcher", "apply-rom-patches"],
    ["create-rom-cheat-patch", "creator", "create-rom-patch"],
    ["convert-save", "convert", "convert-files"],
  ] as const)("leaves %s for its tool page before the render that reads the URL", (slug, view, toolSlug) => {
    window.history.replaceState({}, "", `/roms/${slug}#console-settings`);
    const controller = createController({});
    const renderedPaths: string[] = [];
    controller.subscribe(() => renderedPaths.push(window.location.pathname));

    controller.selectView(view, { leaveEntryPage: true });

    expect(renderedPaths).toEqual([`/roms/${toolSlug}`]);
    expect(window.location.hash).toBe("");
  });
});

describe("descriptive URL migration", () => {
  it.each([
    ["apply-patches", "apply-rom-patches", "patcher"],
    ["weave-patches", "weave-rom-patches", "weave"],
    ["save-editor", "rom-save-editor", "save-editor"],
    ["checksum", "file-checksum", "checksum"],
    ["compress", "compress-files", "compress"],
    ["convert", "convert-files", "convert"],
    ["convert-rom", "convert-files", "convert"],
    ["extract", "extract-files", "extract"],
    ["test-rom", "rom-emulator", "test"],
    ["play", "rom-emulator", "test"],
    ["play-rom", "rom-emulator", "test"],
    ["emulate", "rom-emulator", "test"],
    ["emulator", "rom-emulator", "test"],
  ] as const)("preserves %s aliases and selects %s canonically", (legacy, canonical, view) => {
    for (const prefix of ["/", "/roms/"]) {
      appBase.path = prefix;
      for (const slug of [legacy, canonical]) {
        for (const suffix of ["", "/", ".html", "/index.html"]) {
          expect(matchAppRoute(`${prefix}${slug}${suffix}`)).toBe(view);
        }
      }
      window.history.replaceState({}, "", `${prefix}${legacy}?guide=apply#console-storage`);
      const storage = createStorage();
      persistExternalSettings(storage, { alphaToolsEnabled: true });
      const controller = createController({ storage });
      expect(controller.getState().currentView).toBe(view);
      expect(window.location.pathname).toBe(`${prefix}${canonical}`);
      expect(window.location.search).toBe("?guide=apply");
      expect(window.location.hash).toBe("#console-storage");
      controller.selectView("home");
      controller.selectView(view);
      expect(window.location.pathname).toBe(`${prefix}${canonical}`);
    }
  });
});

describe("netplay invites", () => {
  const invite = `#netplay=${"a".repeat(22)}`;

  it("survive an old name of the Emulator page", () => {
    window.history.replaceState({}, "", `/play-rom${invite}`);
    createController();
    expect(window.location.pathname).toBe("/rom-emulator");
    expect(window.location.hash).toBe(invite);
  });

  it("leave with the page", () => {
    window.history.replaceState({}, "", `/rom-emulator${invite}`);
    createController().selectView("checksum");
    expect(window.location.hash).toBe("");
  });
});

describe("appPathHref", () => {
  it("keeps root deployments on root paths", () => {
    expect(appPathHref("/docs/faq", "/")).toBe("/docs/faq");
    expect(appPathHref("apply-rom-patches", "/")).toBe("/apply-rom-patches");
  });

  it("re-roots rooted and bare paths on a sub-path base, keeping query and fragment", () => {
    const base = "https://host.test/rom-weaver/";
    expect(appPathHref("/docs/faq#files", base)).toBe("/rom-weaver/docs/faq#files");
    expect(appPathHref("docs?highlight=a+b#x", base)).toBe("/rom-weaver/docs?highlight=a+b#x");
    expect(appPathHref("//docs", base)).toBe("/rom-weaver/docs");
  });
});

describe("localized tool routes", () => {
  it("initializes a localized route in its page language without overwriting the saved preference", () => {
    const storage = createStorage();
    persistExternalSettings(storage, { language: "de" });
    window.history.replaceState({}, "", "/es/apply-rom-patches");
    const controller = createController({ storage });

    expect(controller.getState().currentView).toBe("patcher");
    expect(controller.getState().settings.language).toBe("es");
    expect(controller.getState().draftSettings.language).toBe("es");
    expect(window.location.pathname).toBe("/es/apply-rom-patches");
    expect(JSON.parse(storage.getItem(LOCAL_STORAGE_SETTINGS_ID) ?? "{}").common?.language).toBe("de");
  });

  it("keeps the locale prefix when switching between localized workflows and entry pages", () => {
    window.history.replaceState({}, "", "/es/apply-rom-patches");
    const controller = createController();

    controller.selectView("creator");
    expect(window.location.pathname).toBe("/es/create-rom-patch");

    window.history.replaceState({}, "", "/es/apply-cheats");
    const entryController = createController();
    expect(entryController.getState().currentView).toBe("patcher");
    expect(window.location.pathname).toBe("/es/apply-cheats");
    entryController.selectView("patcher", { leaveEntryPage: true });
    expect(window.location.pathname).toBe("/es/apply-rom-patches");

    entryController.selectView("home");
    expect(window.location.pathname).toBe("/es");
    entryController.selectView("docs");
    expect(window.location.pathname).toBe("/docs");
    entryController.selectView("identify");
    expect(window.location.pathname).toBe("/identify-rom");
  });

  it("canonicalizes localized static-host document and entry paths", () => {
    window.history.replaceState({}, "", "/de/index.html");
    const home = createController();
    expect(home.getState().currentView).toBe("home");
    expect(window.location.pathname).toBe("/de");

    window.history.replaceState({}, "", "/pt-br/apply-cheats/index.html");
    const entry = createController();
    expect(entry.getState().currentView).toBe("patcher");
    expect(window.location.pathname).toBe("/pt-br/apply-cheats/index.html");

    window.history.replaceState({}, "", "/de/apply-rom-patches.html");
    const workflow = createController();
    expect(workflow.getState().currentView).toBe("patcher");
    expect(window.location.pathname).toBe("/de/apply-rom-patches");
  });

  it("updates the URL with the UI language while keeping docs and What's new unlocalized", () => {
    window.history.replaceState({}, "", "/es/apply-rom-patches");
    const controller = createController();

    controller.setLanguage("de");
    expect(window.location.pathname).toBe("/de/apply-rom-patches");
    expect(controller.getState().settings.language).toBe("de");

    controller.setLanguage("en");
    expect(window.location.pathname).toBe("/apply-rom-patches");

    window.history.replaceState({}, "", "/es/apply-cheats");
    const entry = createController();
    entry.setLanguage("pt-br");
    expect(window.location.pathname).toBe("/pt-br/apply-cheats");

    for (const path of ["/docs/faq", "/whats-new"]) {
      window.history.replaceState({}, "", path);
      const other = createController();
      other.setLanguage("es");
      expect(window.location.pathname).toBe(path);
    }
  });

  it("keeps the saved language preference when other settings save on a localized route", () => {
    const storage = createStorage();
    persistExternalSettings(storage, { language: "de" });
    window.history.replaceState({}, "", "/es/apply-rom-patches");
    const controller = createController({ storage });

    controller.setAccent("woad");
    expect(controller.getState().settings).toMatchObject({ accent: "woad", language: "es" });
    expect(JSON.parse(storage.getItem(LOCAL_STORAGE_SETTINGS_ID) ?? "{}").common?.language).toBe("de");

    controller.setDetailedViewEnabled(true);
    controller.flushSettings();
    expect(JSON.parse(storage.getItem(LOCAL_STORAGE_SETTINGS_ID) ?? "{}").common?.language).toBe("de");

    controller.openSettings();
    controller.updateDraftSetting("weavePackage", "rom");
    controller.flushSettings();
    expect(controller.getState().settings).toMatchObject({ language: "es", weavePackage: "rom" });
    expect(JSON.parse(storage.getItem(LOCAL_STORAGE_SETTINGS_ID) ?? "{}").common?.language).toBe("de");
  });

  it("persists and routes a Settings language change on a localized route", () => {
    const storage = createStorage();
    persistExternalSettings(storage, { language: "de" });
    window.history.replaceState({}, "", "/es/apply-rom-patches");
    const controller = createController({ storage });

    controller.openSettings();
    controller.updateDraftSetting("language", "pt-br");

    expect(window.location.pathname).toBe("/pt-br/apply-rom-patches");
    expect(controller.getState().settings.language).toBe("pt-br");
    expect(JSON.parse(storage.getItem(LOCAL_STORAGE_SETTINGS_ID) ?? "{}").common?.language).toBe("pt-br");
  });

  it("adopts the route language on navigation without persisting it", () => {
    const storage = createStorage();
    persistExternalSettings(storage, { language: "de" });
    window.history.replaceState({}, "", "/es/apply-rom-patches");
    const controller = createController({ storage });

    window.history.replaceState({}, "", "/docs/faq");
    controller.syncRouteLanguage();
    expect(controller.getState().settings.language).toBe("de");
    expect(controller.getState().draftSettings.language).toBe("de");

    window.history.replaceState({}, "", "/es/apply-rom-patches");
    controller.syncRouteLanguage();
    expect(controller.getState().settings.language).toBe("es");
    expect(JSON.parse(storage.getItem(LOCAL_STORAGE_SETTINGS_ID) ?? "{}").common?.language).toBe("de");
  });

  it("leaves an unmatched path alone when the UI language changes", () => {
    window.history.replaceState({}, "", "/missing");
    const controller = createController({ initialHistoryMode: "none" });

    controller.setLanguage("de");

    expect(controller.getState().settings.language).toBe("de");
    expect(window.location.pathname).toBe("/missing");
  });

  it("localizes workflow links and home while leaving docs and What's new on their English routes", () => {
    window.history.replaceState({}, "", "/es/apply-rom-patches");
    expect(appPathHref("create-rom-patch", "/")).toBe("/es/create-rom-patch");
    expect(appPathHref("/create-rom-patch?mode=rom#top", "/")).toBe("/es/create-rom-patch?mode=rom#top");
    expect(appPathHref("docs/faq", "/")).toBe("/docs/faq");
    expect(appPathHref("whats-new", "/")).toBe("/whats-new");
    expect(appPathHref("create-rom-patch", "https://host.test/rom-weaver/")).toBe("/rom-weaver/es/create-rom-patch");
    expect(appHomeHref("/")).toBe("/es");
    expect(appHomeHref("https://host.test/rom-weaver/")).toBe("/rom-weaver/es");

    window.history.replaceState({}, "", "/apply-rom-patches");
    expect(appPathHref("create-rom-patch", "/")).toBe("/create-rom-patch");
    expect(appHomeHref("/")).toBe("/");
  });
  it("syncs the route when persisted settings change the language externally", () => {
    const storage = createStorage();
    window.history.replaceState({}, "", "/apply-rom-patches");
    const controller = createController({ storage });
    persistExternalSettings(storage, { language: "de" });

    controller.reloadPersistedSettings();

    expect(controller.getState().settings.language).toBe("de");
    expect(window.location.pathname).toBe("/de/apply-rom-patches");
  });

  it.each(["/playlist", "/es/apply-patches"])(
    "leaves a served not-found document URL alone when the UI language changes at %s",
    (path) => {
      document.documentElement.dataset.page = "not-found";
      window.history.replaceState({}, "", path);
      const controller = createController({ initialHistoryMode: "none" });

      controller.setLanguage("de");

      expect(controller.getState().settings.language).toBe("de");
      expect(window.location.pathname).toBe(path);
      delete document.documentElement.dataset.page;
    },
  );
});
