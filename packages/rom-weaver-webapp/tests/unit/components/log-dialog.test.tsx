// @vitest-environment happy-dom
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { listBrowserOpfs } from "../../../src/storage/browser/browser-opfs-cleanup.ts";
import { getActiveBrowserVirtualFiles } from "../../../src/workers/protocol/browser-virtual-files.ts";
import { setAdvancedSettings } from "../../../src/webapp/advanced-settings.ts";
import { LogDialog } from "../../../src/webapp/components/log-dialog.tsx";
import { queryOfflineCachedFiles } from "../../../src/webapp/pwa/offline-warmup-client.ts";

vi.mock("../../../src/storage/browser/browser-opfs-cleanup.ts", () => ({
  listBrowserOpfs: vi.fn(),
}));

vi.mock("../../../src/workers/protocol/browser-virtual-files.ts", () => ({
  getActiveBrowserVirtualFiles: vi.fn(() => []),
}));

const offlineCopyStore = vi.hoisted(() => {
  const initial = {
    enabled: true,
    pending: false,
    error: null as string | null,
    downloadRequested: false,
  };
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    getInitial: () => initial,
    reset: () => {
      current = initial;
    },
    set: (change: Partial<typeof initial>) => {
      current = { ...current, ...change };
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
});

vi.mock("../../../src/webapp/pwa/offline-warmup-client.ts", () => ({
  downloadOfflineCopy: vi.fn(() => {
    offlineCopyStore.set({ enabled: true, downloadRequested: true });
    return true;
  }),
  getInitialOfflineCopyState: offlineCopyStore.getInitial,
  getOfflineCopyState: offlineCopyStore.get,
  queryOfflineCachedFiles: vi.fn(() => Promise.resolve([])),
  setOfflineWarmupEnabled: vi.fn((enabled: boolean) => {
    offlineCopyStore.set({ enabled, pending: true, error: null, downloadRequested: false });
  }),
  subscribeOfflineCopyState: offlineCopyStore.subscribe,
}));

// The suite runs without vitest globals, so RTL cannot auto-clean between tests.
afterEach(() => {
  cleanup();
  setAdvancedSettings(false);
  offlineCopyStore.reset();
  vi.mocked(getActiveBrowserVirtualFiles).mockReturnValue([]);
  vi.mocked(queryOfflineCachedFiles).mockResolvedValue([]);
});

describe("LogDialog", () => {
  it("lists every cached offline file with its sizes on Offline app", async () => {
    setAdvancedSettings(true);
    vi.mocked(queryOfflineCachedFiles).mockResolvedValue([
      {
        cache: "emulatorjs-4.2.3",
        compressedBytes: 1024,
        sizeBytes: 4096,
        url: "https://example.test/emulatorjs/data/loader.js",
      },
      {
        cache: "identify-optional",
        compressedBytes: 2048,
        sizeBytes: 2048,
        url: "https://example.test/assets/identify-consoles.pack?sha256=abc",
      },
    ]);
    const { container } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <LogDialog onClose={() => undefined} onLevelChange={() => undefined} open />
      </RomWeaverSettingsProvider>,
    );

    await waitFor(() => expect(container.querySelectorAll(".sw-cache-list tbody tr")).toHaveLength(2));
    const drawer = container.querySelector<HTMLButtonElement>(".sw-cache-drawer > .cks-head");
    expect(drawer?.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(drawer as HTMLButtonElement);
    expect(drawer?.getAttribute("aria-expanded")).toBe("true");
    // Sorted by path by default, and transferred/stored are separate cells:
    // no cache name and no revision query string in the visible text.
    expect(Array.from(container.querySelectorAll(".sw-cache-list tbody tr"), (row) => row.textContent)).toEqual([
      "/assets/identify-consoles.pack2.05 KB2.05 KB",
      "/emulatorjs/data/loader.js1.02 KB4.1 KB",
    ]);
  });

  it("lists the five sections and opens on the one it was asked for", () => {
    const { container } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <LogDialog onClose={() => undefined} onLevelChange={() => undefined} open={false} />
      </RomWeaverSettingsProvider>,
    );

    const dialog = container.querySelector<HTMLDialogElement>("dialog.log-dlg");
    expect(dialog).not.toBeNull();
    const tabs = Array.from(container.querySelectorAll('.console-tabs [role="tab"]'));
    expect(tabs.map((tab) => tab.querySelector(".console-tab-label")?.textContent)).toEqual([
      "Settings",
      "Offline app",
      "Saves & storage",
      "Logs",
      "About",
    ]);
    expect(tabs.filter((tab) => tab.getAttribute("tabindex") === "0").length).toBe(1);
    expect(container.querySelector("#logpanel-offline")).not.toBeNull();
    expect(container.querySelector("#console-pane-title")?.textContent).toBe("Offline app");
    // build facts live on About now, and the trace log on Logs
    expect(container.querySelector(".status-rows")).toBeNull();
    expect(container.querySelector(".tracelog")).toBeNull();
    // the settings panel belongs to its own section, so it is not mounted here
    expect(container.querySelector(".settings-panel-stub")).toBeNull();
  });

  it("keeps the build facts and the ways to the changelog and licenses on About", () => {
    const onOpenWhatsNew = vi.fn();
    const { container, getByRole } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <LogDialog
          initialTab="about"
          licensesHref="/docs/notices"
          onClose={() => undefined}
          onLevelChange={() => undefined}
          onOpenWhatsNew={onOpenWhatsNew}
          open
        />
      </RomWeaverSettingsProvider>,
    );

    expect(container.querySelector("#logpanel-about .status-rows")).not.toBeNull();
    const branchLink = container.querySelector<HTMLAnchorElement>('.status-row a[href$="/tree/dev"]');
    expect(branchLink?.textContent).toBe("dev");
    expect(branchLink?.target).toBe("_blank");
    expect(getByRole("link", { name: "Licenses" }).getAttribute("href")).toBe("/docs/notices");
    fireEvent.click(getByRole("button", { name: "What’s new" }));
    expect(onOpenWhatsNew).toHaveBeenCalledTimes(1);
  });

  it("opens on Settings, mounts the panel there, and offers Defaults and Save", () => {
    const onRestoreDefaults = vi.fn();
    const onSaveSettings = vi.fn();
    const { container, getByRole } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <LogDialog
          initialTab="settings"
          onClose={() => undefined}
          onLevelChange={() => undefined}
          onRestoreDefaults={onRestoreDefaults}
          onSaveSettings={onSaveSettings}
          open
          settingsPanel={<div className="settings-panel-stub" />}
        />
      </RomWeaverSettingsProvider>,
    );

    const panel = container.querySelector("#logpanel-settings");
    expect(panel?.getAttribute("aria-labelledby")).toBe("logtab-settings");
    expect(panel?.querySelector(".settings-panel-stub")).not.toBeNull();
    expect(container.querySelector('[data-logtab="settings"]')?.getAttribute("aria-selected")).toBe("true");

    fireEvent.click(getByRole("button", { name: "Defaults" }));
    expect(onRestoreDefaults).toHaveBeenCalledTimes(1);
    fireEvent.click(getByRole("button", { name: "Save" }));
    expect(onSaveSettings).toHaveBeenCalledTimes(1);
  });

  it("keeps update reload in the banner instead of duplicating it on Status", () => {
    const { container, queryByRole } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <LogDialog
          onClose={() => undefined}
          onLevelChange={() => undefined}
          open
          serviceWorkerStatus="active"
          updateReady
        />
      </RomWeaverSettingsProvider>,
    );

    expect(container.querySelector(".sw-summary")).toBeNull();
    expect(queryByRole("button", { name: "Reload now" })).toBeNull();
  });

  it("reports every tab change so the host can stage a settings draft", () => {
    const onTabChange = vi.fn();
    const { container } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <LogDialog onClose={() => undefined} onLevelChange={() => undefined} onTabChange={onTabChange} open />
      </RomWeaverSettingsProvider>,
    );

    fireEvent.click(container.querySelector('[data-logtab="settings"]') as HTMLButtonElement);
    expect(onTabChange).toHaveBeenCalledWith("settings");
    // arrow keys walk the rail and report the same way
    fireEvent.keyDown(container.querySelector(".console-tabs") as HTMLElement, { key: "ArrowRight" });
    expect(onTabChange).toHaveBeenCalledWith("offline");
  });

  it("offers every log level regardless of Advanced", () => {
    const { container } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <LogDialog initialTab="logs" onClose={() => undefined} onLevelChange={() => undefined} open={false} />
      </RomWeaverSettingsProvider>,
    );
    const levels = () =>
      Array.from(container.querySelectorAll(".loglevel option"), (option) => option.getAttribute("value"));

    expect(levels()).toEqual(["off", "error", "warn", "info", "debug", "trace"]);
    expect(container.querySelector(".tracelog")?.classList.contains("no-caller")).toBe(true);
    fireEvent.click(container.querySelector("#console-advanced-desktop") as HTMLButtonElement);
    expect(levels()).toEqual(["off", "error", "warn", "info", "debug", "trace"]);
    expect(container.querySelector(".tracelog")?.classList.contains("no-caller")).toBe(false);
  });

  it("defaults the capture level to warn and reports level changes", () => {
    setAdvancedSettings(true);
    const onLevelChange = vi.fn();
    const { container } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <LogDialog initialTab="logs" onClose={() => undefined} onLevelChange={onLevelChange} open={false} />
      </RomWeaverSettingsProvider>,
    );

    expect(container.querySelector(".tracelog")).not.toBeNull();
    const select = container.querySelector<HTMLSelectElement>(".loglevel select");
    expect(select?.value).toBe("warn");

    if (!select) throw new Error("log-level select not found");
    select.value = "trace";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    expect(onLevelChange).toHaveBeenCalledWith("trace");
  });

  it("shows bottom-most OPFS entries with their full parent paths", async () => {
    setAdvancedSettings(true);
    vi.mocked(listBrowserOpfs).mockResolvedValue([
      { kind: "directory", path: "/operations" },
      { kind: "directory", path: "/operations/run" },
      { kind: "directory", path: "/operations/run/nested" },
      { kind: "file", path: "/operations/run/nested/input.iso", size: 123 },
      { kind: "directory", path: "/rom-weaver-out" },
      { kind: "directory", path: "/rom-weaver-out/run" },
    ]);
    const { container } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <LogDialog initialTab="storage" onClose={() => undefined} onLevelChange={() => undefined} open />
      </RomWeaverSettingsProvider>,
    );

    await waitFor(() => expect(container.querySelectorAll(".opfs-row")).toHaveLength(2));
    expect(container.querySelector(".opfs-summary")?.textContent).toBe("2 entries");
    const rows = Array.from(container.querySelectorAll(".opfs-row"), (row) => row.textContent);
    expect(rows).toEqual([
      expect.stringContaining("/operations/run/nested/input.iso"),
      expect.stringContaining("/rom-weaver-out/run"),
    ]);
    expect(rows.join("\n")).toContain("/operations/run/nested/");
    expect(rows.join("\n")).not.toContain("directory /operations");
  });

  it("hides empty internal OPFS containers", async () => {
    setAdvancedSettings(true);
    vi.mocked(listBrowserOpfs).mockResolvedValue([
      { kind: "directory", path: "/operations" },
      { kind: "directory", path: "/rom-weaver-out" },
      { kind: "directory", path: "/user-files" },
    ]);
    const { container } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <LogDialog initialTab="storage" onClose={() => undefined} onLevelChange={() => undefined} open />
      </RomWeaverSettingsProvider>,
    );

    await waitFor(() => expect(container.querySelectorAll(".opfs-row")).toHaveLength(1));
    expect(container.querySelector(".opfs-row")?.textContent).toContain("/user-files");
  });

  it("shows emulator saves alone in Storage until Advanced shows the OPFS listing", () => {
    vi.mocked(listBrowserOpfs).mockResolvedValue([]);
    const { container } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <LogDialog initialTab="storage" onClose={() => undefined} onLevelChange={() => undefined} open />
      </RomWeaverSettingsProvider>,
    );
    expect(container.querySelector(".emulator-saves-panel")).not.toBeNull();
    expect(container.querySelector("#storage-opfs-title")).toBeNull();
    fireEvent.click(container.querySelector("#console-advanced-desktop") as HTMLButtonElement);
    expect(container.querySelector("#storage-opfs-title")?.textContent).toBe("OPFS");
  });

  it("shows emulator save controls in Storage", () => {
    setAdvancedSettings(true);
    vi.mocked(listBrowserOpfs).mockResolvedValue([]);
    const { container: storageContainer } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <LogDialog initialTab="storage" onClose={() => undefined} onLevelChange={() => undefined} open />
      </RomWeaverSettingsProvider>,
    );
    expect(storageContainer.querySelector("#storage-opfs-title")?.textContent).toBe("OPFS");
    expect(storageContainer.querySelector(".emulator-saves-panel")).not.toBeNull();
  });

  it("shows active virtual input files with their size", async () => {
    setAdvancedSettings(true);
    vi.mocked(listBrowserOpfs).mockResolvedValue([]);
    vi.mocked(getActiveBrowserVirtualFiles).mockReturnValue([
      { path: "/work/input/game.iso", source: new Uint8Array(123) },
    ]);
    const { container } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <LogDialog initialTab="storage" onClose={() => undefined} onLevelChange={() => undefined} open />
      </RomWeaverSettingsProvider>,
    );

    await waitFor(() => expect(container.querySelectorAll(".opfs-row")).toHaveLength(1));
    expect(container.querySelector(".opfs-row")?.textContent).toEqual(expect.stringContaining("virtual"));
    expect(container.querySelector(".opfs-row")?.textContent).toEqual(expect.stringContaining("123 B"));
    expect(container.querySelector(".opfs-row")?.textContent).toEqual(expect.stringContaining("/work/input/game.iso"));
  });
});
