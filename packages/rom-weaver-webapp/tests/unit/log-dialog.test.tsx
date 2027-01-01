// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { copyToClipboard } from "../../src/lib/clipboard.ts";
import { triggerBrowserDownload } from "../../src/platform/browser/browser-download.ts";
import { listBrowserOpfs } from "../../src/storage/browser/browser-opfs-cleanup.ts";
import { getLastSessionEntries, getLogEntries, type LogStoreEntry } from "../../src/webapp/log-store.ts";
import {
  downloadOfflineCopy,
  queryOfflineCachedFiles,
  setOfflineWarmupEnabled,
} from "../../src/webapp/pwa/offline-warmup-client.ts";
import { setAdvancedSettings } from "../../src/webapp/advanced-settings.ts";
import { cachedFileTotals, LogDialog, sortCachedFiles } from "../../src/webapp/components/log-dialog.tsx";
import type { OfflineCachedFile } from "../../src/webapp/offline-warmup.ts";

vi.mock("../../src/lib/clipboard.ts", () => ({ copyToClipboard: vi.fn(async () => undefined) }));
vi.mock("../../src/platform/browser/browser-download.ts", () => ({ triggerBrowserDownload: vi.fn() }));
vi.mock("../../src/storage/browser/browser-opfs-cleanup.ts", () => ({ listBrowserOpfs: vi.fn(async () => []) }));
vi.mock("../../src/workers/protocol/browser-virtual-files.ts", () => ({ getActiveBrowserVirtualFiles: () => [] }));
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

vi.mock("../../src/webapp/pwa/offline-warmup-client.ts", () => ({
  downloadOfflineCopy: vi.fn(() => {
    offlineCopyStore.set({ enabled: true, downloadRequested: true });
    return true;
  }),
  getInitialOfflineCopyState: offlineCopyStore.getInitial,
  getOfflineCopyState: offlineCopyStore.get,
  queryOfflineCachedFiles: vi.fn(async () => []),
  setOfflineWarmupEnabled: vi.fn((enabled: boolean) => {
    offlineCopyStore.set({ enabled, pending: true, error: null, downloadRequested: false });
  }),
  subscribeOfflineCopyState: offlineCopyStore.subscribe,
}));
vi.mock("../../src/webapp/log-store.ts", () => ({
  getLastSessionEntries: vi.fn(() => []),
  getLogEntries: vi.fn(() => []),
  subscribeLogEntries: () => () => undefined,
}));

const entry = (overrides: Partial<LogStoreEntry> = {}): LogStoreEntry => ({
  id: 1,
  level: "info",
  message: "pipeline started",
  namespace: "runner",
  timestamp: "2024-05-04T09:08:07.123Z",
  ...overrides,
});

const cachedFile = (overrides: Partial<OfflineCachedFile> = {}): OfflineCachedFile => ({
  cache: "precache-rom-weaver",
  compressedBytes: 1000,
  sizeBytes: 4000,
  url: "https://example.test/assets/app.js",
  ...overrides,
});

const renderDialog = (props: Partial<Parameters<typeof LogDialog>[0]> = {}) =>
  render(
    <RomWeaverSettingsProvider settings={{}}>
      <LogDialog onClose={() => undefined} onLevelChange={() => undefined} open {...props} />
    </RomWeaverSettingsProvider>,
  );

// The clipboard promise settles in a microtask and the flash then schedules a timer;
// both have to drain inside act() or React reports the state change as unbatched.
const settle = async () => {
  await act(async () => {
    await Promise.resolve();
  });
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

beforeEach(() => {
  setAdvancedSettings(false);
  offlineCopyStore.reset();
  vi.mocked(listBrowserOpfs).mockClear();
  vi.mocked(queryOfflineCachedFiles).mockClear();
  vi.mocked(downloadOfflineCopy).mockClear();
  vi.mocked(setOfflineWarmupEnabled).mockClear();
  vi.mocked(copyToClipboard).mockClear();
  vi.mocked(getLogEntries).mockReturnValue([]);
  vi.mocked(getLastSessionEntries).mockReturnValue([]);
  vi.mocked(listBrowserOpfs).mockResolvedValue([]);
  vi.mocked(queryOfflineCachedFiles).mockResolvedValue([]);
  vi.mocked(copyToClipboard).mockResolvedValue(undefined);
  vi.mocked(triggerBrowserDownload).mockReset();
});

describe("sortCachedFiles", () => {
  const app = cachedFile({ compressedBytes: 300, sizeBytes: 900, url: "https://example.test/a.js" });
  const boot = cachedFile({ compressedBytes: 100, sizeBytes: 900, url: "https://example.test/b.js" });
  const unmeasured = cachedFile({ compressedBytes: null, sizeBytes: null, url: "https://example.test/c.js" });

  const paths = (files: OfflineCachedFile[]) => files.map((file) => new URL(file.url).pathname);

  it("orders by path in both directions without mutating the input", () => {
    const files = [boot, app];

    expect(paths(sortCachedFiles(files, { column: "path", direction: "asc" }))).toEqual(["/a.js", "/b.js"]);
    expect(paths(sortCachedFiles(files, { column: "path", direction: "desc" }))).toEqual(["/b.js", "/a.js"]);
    expect(paths(files)).toEqual(["/b.js", "/a.js"]);
  });

  it("orders by transferred size and parks unmeasured files last", () => {
    const sorted = sortCachedFiles([app, unmeasured, boot], { column: "compressed", direction: "desc" });

    expect(paths(sorted)).toEqual(["/a.js", "/b.js", "/c.js"]);
  });

  it("breaks a size tie by path and keeps two unmeasured files in path order", () => {
    const otherUnmeasured = cachedFile({ compressedBytes: null, sizeBytes: null, url: "https://example.test/d.js" });

    expect(paths(sortCachedFiles([boot, app], { column: "stored", direction: "asc" }))).toEqual(["/a.js", "/b.js"]);
    expect(paths(sortCachedFiles([otherUnmeasured, unmeasured], { column: "stored", direction: "asc" }))).toEqual([
      "/c.js",
      "/d.js",
    ]);
  });
});

describe("cachedFileTotals", () => {
  it("counts a file's one known measurement in both totals", () => {
    expect(
      cachedFileTotals([
        cachedFile({ compressedBytes: 100, sizeBytes: 400 }),
        cachedFile({ compressedBytes: null, sizeBytes: 50 }),
        cachedFile({ compressedBytes: 25, sizeBytes: null }),
      ]),
    ).toEqual({ compressedBytes: 175, sizeBytes: 475 });
  });
});

describe("trace listing", () => {
  it("renders each entry with its time, level, namespace and details", () => {
    vi.mocked(getLogEntries).mockReturnValue([
      entry({ details: { attempt: 2 }, id: 1 }),
      entry({ id: 2, level: "error", message: "run failed", namespace: "worker" }),
    ]);
    const { container } = renderDialog({ initialTab: "logs" });

    const lines = Array.from(container.querySelectorAll(".tracelog .ln"));
    expect(lines).toHaveLength(2);
    expect(lines[0]?.querySelector(".ts")?.textContent).toBe("09:08:07.123");
    expect(lines[0]?.querySelector(".msg")?.textContent).toBe('pipeline started {"attempt":2}');
    expect(lines[1]?.querySelector(".lv")?.className).toBe("lv error");
  });

  it("caps an oversized details payload with its full length", () => {
    vi.mocked(getLogEntries).mockReturnValue([entry({ details: { blob: "x".repeat(6000) } })]);
    const { container } = renderDialog({ initialTab: "logs" });

    const message = container.querySelector(".tracelog .ln .msg")?.textContent ?? "";
    expect(message).toContain("… (6011 chars)");
    expect(message.length).toBeLessThan(4200);
  });

  it("drops details that cannot be serialized", () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    vi.mocked(getLogEntries).mockReturnValue([entry({ details: circular })]);
    const { container } = renderDialog({ initialTab: "logs" });

    expect(container.querySelector(".tracelog .ln .msg")?.textContent).toBe("pipeline started");
  });

  it("filters the listing and reports a query that matches nothing", () => {
    vi.mocked(getLogEntries).mockReturnValue([entry({ id: 1 }), entry({ id: 2, message: "run finished" })]);
    const { container } = renderDialog({ initialTab: "logs" });
    const filter = container.querySelector<HTMLInputElement>(".log-filter");
    if (!filter) throw new Error("The dialog rendered no log filter");

    fireEvent.change(filter, { target: { value: "finished" } });
    expect(container.querySelectorAll(".tracelog .ln")).toHaveLength(1);

    fireEvent.change(filter, { target: { value: "nothing-matches-this" } });
    expect(container.querySelector(".tracelog-empty")?.textContent).toContain("nothing-matches-this");
  });

  it("keeps the scroll position the reader scrolled to", () => {
    vi.mocked(getLogEntries).mockReturnValue(Array.from({ length: 60 }, (_, index) => entry({ id: index })));
    const { container } = renderDialog({ initialTab: "logs" });
    const trace = container.querySelector(".tracelog");
    if (!trace) throw new Error("The dialog rendered no trace list");

    fireEvent.scroll(trace, { target: { scrollTop: 500 } });

    const rendered = Array.from(container.querySelectorAll(".tracelog .ln .caller"));
    expect(rendered.length).toBeGreaterThan(0);
    expect(container.querySelector(".tracelog-virtual-content")?.getAttribute("style")).toContain("height: 1500px");
  });
});

describe("trace scroll position", () => {
  const traceOf = (container: HTMLElement) => {
    const trace = container.querySelector<HTMLElement>(".tracelog");
    if (!trace) throw new Error("The dialog rendered no trace list");
    return trace;
  };
  const sizeTrace = (trace: HTMLElement, clientHeight: number) => {
    Object.defineProperty(trace, "clientHeight", { configurable: true, value: clientHeight });
    Object.defineProperty(trace, "scrollHeight", { configurable: true, value: 1500 });
  };
  const scrollTrace = (trace: HTMLElement, scrollTop: number) => {
    trace.scrollTop = scrollTop;
    fireEvent.scroll(trace);
  };

  it("restores the reader's place after leaving the logs tab and coming back", () => {
    vi.mocked(getLogEntries).mockReturnValue(Array.from({ length: 60 }, (_, index) => entry({ id: index })));
    const { container } = renderDialog({ initialTab: "logs" });
    scrollTrace(traceOf(container), 500);

    fireEvent.click(container.querySelector('[data-logtab="about"]') as HTMLButtonElement);
    fireEvent.click(container.querySelector('[data-logtab="logs"]') as HTMLButtonElement);

    expect(traceOf(container).scrollTop).toBe(500);
  });

  it("keeps the reader's place when the window resizes", () => {
    vi.mocked(getLogEntries).mockReturnValue(Array.from({ length: 60 }, (_, index) => entry({ id: index })));
    const { container } = renderDialog({ initialTab: "logs" });
    const trace = traceOf(container);
    sizeTrace(trace, 300);
    fireEvent(window, new Event("resize"));
    expect(trace.scrollTop).toBe(1500);
    scrollTrace(trace, 200);

    sizeTrace(trace, 250);
    fireEvent(window, new Event("resize"));

    expect(trace.scrollTop).toBe(200);
  });

  it("keeps a reader at the newest line there when the window shrinks", () => {
    vi.mocked(getLogEntries).mockReturnValue(Array.from({ length: 60 }, (_, index) => entry({ id: index })));
    const { container } = renderDialog({ initialTab: "logs" });
    const trace = traceOf(container);
    sizeTrace(trace, 300);
    fireEvent(window, new Event("resize"));
    scrollTrace(trace, 1200);

    sizeTrace(trace, 250);
    fireEvent(window, new Event("resize"));

    expect(trace.scrollTop).toBe(1500);
  });
});

describe("previous session view", () => {
  it("offers the toggle only when a previous session exists and switches to it", () => {
    vi.mocked(getLogEntries).mockReturnValue([entry({ message: "current run" })]);
    vi.mocked(getLastSessionEntries).mockReturnValue([entry({ id: 9, message: "previous run" })]);
    const { container } = renderDialog({ initialTab: "logs" });

    expect(container.querySelector(".logview")).not.toBeNull();
    fireEvent.click(container.querySelectorAll(".logview .seg-btn")[1] as HTMLButtonElement);

    expect(container.querySelector(".tracelog .ln .msg")?.textContent).toBe("previous run");
  });

  it("hides the toggle when there is no previous session", () => {
    const { container } = renderDialog({ initialTab: "logs" });

    expect(container.querySelector(".logview")).toBeNull();
  });
});

/** The header ends at the first empty line of an exported log. */
const splitExport = (text: unknown) => {
  const [header = "", ...body] = String(text).split("\n\n");
  return { body: body.join("\n\n"), header };
};

describe("copy feedback", () => {
  it("flashes the copied state on a trace line and clears it", async () => {
    vi.useFakeTimers();
    vi.mocked(getLogEntries).mockReturnValue([entry()]);
    const { container } = renderDialog({ initialTab: "logs" });

    fireEvent.click(container.querySelector(".tracelog .ln") as HTMLButtonElement);
    await settle();

    expect(copyToClipboard).toHaveBeenCalledWith("09:08:07.123 INFO  runner: pipeline started");
    expect(container.querySelector(".ln.copied")).not.toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    expect(container.querySelector(".ln.copied")).toBeNull();
  });

  it("marks the line failed when the clipboard refuses", async () => {
    vi.useFakeTimers();
    vi.mocked(copyToClipboard).mockRejectedValue(new Error("clipboard is unavailable"));
    vi.mocked(getLogEntries).mockReturnValue([entry()]);
    const { container } = renderDialog({ initialTab: "logs" });

    fireEvent.click(container.querySelector(".tracelog .ln") as HTMLButtonElement);
    await settle();

    expect(container.querySelector(".ln.copy-failed")).not.toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    expect(container.querySelector(".ln.copy-failed")).toBeNull();
  });

  it("copies the whole listing with uncapped details", async () => {
    vi.useFakeTimers();
    vi.mocked(getLogEntries).mockReturnValue([entry({ details: { attempt: 2 } }), entry({ id: 2, message: "done" })]);
    const { container } = renderDialog({ initialTab: "logs" });

    fireEvent.click(container.querySelector(".log-actions .log-icon-btn") as HTMLButtonElement);
    await settle();

    const { body, header } = splitExport(vi.mocked(copyToClipboard).mock.calls[0]?.[0]);
    expect(body).toBe('09:08:07.123 INFO  runner: pipeline started {"attempt":2}\n09:08:07.123 INFO  runner: done');
    expect(header).toContain(navigator.userAgent);
    expect(header).toContain("Log: level warn, from 2024-05-04T09:08:07.123Z");
    expect(header).not.toContain("last visit");
    expect(container.querySelector(".log-icon-btn.copied")).not.toBeNull();
  });
});

describe("log download", () => {
  const downloadButton = (container: HTMLElement) =>
    container.querySelectorAll<HTMLButtonElement>(".log-actions .log-icon-btn")[1];

  it("names the current session's file", () => {
    vi.mocked(getLogEntries).mockReturnValue([entry()]);
    const { container } = renderDialog({ initialTab: "logs" });

    fireEvent.click(downloadButton(container) as HTMLButtonElement);

    const [text, fileName] = vi.mocked(triggerBrowserDownload).mock.calls[0] ?? [];
    expect(splitExport(text).body).toBe("09:08:07.123 INFO  runner: pipeline started");
    expect(fileName).toBe("rom-weaver-log.txt");
  });

  it("names the previous session's file", () => {
    vi.mocked(getLastSessionEntries).mockReturnValue([entry({ message: "previous run" })]);
    const { container } = renderDialog({ initialTab: "logs" });

    fireEvent.click(container.querySelectorAll(".logview .seg-btn")[1] as HTMLButtonElement);
    fireEvent.click(downloadButton(container) as HTMLButtonElement);

    expect(triggerBrowserDownload).toHaveBeenCalledWith(
      expect.stringMatching(/from the last visit[\s\S]*previous run/),
      "rom-weaver-previous-log.txt",
    );
  });

  it("names the OPFS listing's file", async () => {
    setAdvancedSettings(true);
    vi.mocked(listBrowserOpfs).mockResolvedValue([{ kind: "file", path: "/user-files/game.iso", size: 42 }]);
    const { container } = renderDialog({ initialTab: "storage" });

    await waitFor(() => expect(container.querySelectorAll(".opfs-row")).toHaveLength(1));
    fireEvent.click(downloadButton(container) as HTMLButtonElement);

    expect(triggerBrowserDownload).toHaveBeenCalledWith(
      expect.stringMatching(/^file .*\/user-files\/game\.iso$/),
      "rom-weaver-opfs.txt",
    );
  });
});

describe("switches beside what they control", () => {
  it("puts each storage switch in the panel whose list it controls", () => {
    const { getByTestId } = renderDialog({
      initialTab: "storage",
      renderSetting: (field) => <span data-testid={field} />,
    });
    const panelTitle = (field: string) => getByTestId(field).closest("section")?.querySelector("h3")?.textContent;
    expect(panelTitle("emulatorSaveStorageEnabled")).toBe("Emulator saves");
    expect(panelTitle("keepTestedRomsEnabled")).toBe("Kept ROMs");
  });
});

describe("OPFS inspector", () => {
  // The raw listing is an Advanced view.
  beforeEach(() => setAdvancedSettings(true));

  it("re-reads the listing when refresh is pressed", async () => {
    const { container } = renderDialog({ initialTab: "storage" });
    await waitFor(() => expect(listBrowserOpfs).toHaveBeenCalledTimes(1));

    fireEvent.click(container.querySelector(".log-refresh") as HTMLButtonElement);

    await waitFor(() => expect(listBrowserOpfs).toHaveBeenCalledTimes(2));
    expect(container.querySelector(".opfs-empty")?.textContent).toBe("OPFS has no entries");
  });

  it("reports a listing failure", async () => {
    vi.mocked(listBrowserOpfs).mockRejectedValue(new Error("OPFS is not available"));
    const { container } = renderDialog({ initialTab: "storage" });

    await waitFor(() => expect(container.querySelector(".opfs-error")?.textContent).toBe("OPFS is not available"));
  });

  it("reports a filter that matches no entry", async () => {
    vi.mocked(listBrowserOpfs).mockResolvedValue([{ kind: "file", path: "/user-files/game.iso", size: 42 }]);
    const { container } = renderDialog({ initialTab: "storage" });
    await waitFor(() => expect(container.querySelectorAll(".opfs-row")).toHaveLength(1));

    fireEvent.change(container.querySelector(".log-filter") as HTMLInputElement, { target: { value: "no-such-file" } });

    expect(container.querySelector(".opfs-empty")?.textContent).toBe("No matching entries");
  });
});

describe("manual offline installation", () => {
  it("offers the update action inside the current state when an update is ready", () => {
    const onReloadUpdate = vi.fn();
    const view = renderDialog({ updateReady: true, onReloadUpdate });
    const button = view.getByRole("button", { name: "Reload now" });
    expect(button.closest(".sw-legend-row")?.hasAttribute("data-current")).toBe(true);
    fireEvent.click(button);
    expect(onReloadUpdate).toHaveBeenCalledOnce();
  });

  it("does not offer the update action when no update is ready", () => {
    const view = renderDialog({ onReloadUpdate: vi.fn(), serviceWorkerStatus: "off" });
    expect(view.queryByRole("button", { name: "Reload now" })).toBeNull();
  });

  it("previews an update without reloading the real app", () => {
    const onReloadUpdate = vi.fn();
    const onPreviewRuntimeStateChange = vi.fn();
    const view = renderDialog({ previewRuntimeState: "update", onReloadUpdate, onPreviewRuntimeStateChange });
    fireEvent.click(view.getByRole("button", { name: "Reload now" }));
    expect(onPreviewRuntimeStateChange).toHaveBeenCalledWith("ready");
    expect(onReloadUpdate).not.toHaveBeenCalled();
  });

  it("offers the development preview in Status without saving the selected state", () => {
    vi.stubEnv("DEV", true);
    vi.stubEnv("MODE", "development");
    const writes = vi.spyOn(window.localStorage, "setItem");
    const onPreviewRuntimeStateChange = vi.fn();
    const view = renderDialog({ onPreviewRuntimeStateChange });
    const select = view.getByLabelText("Offline status preview");
    expect(select.closest("#logpanel-offline")).toBeTruthy();
    expect(select.closest(".sw-status-cell")).toBeNull();
    expect(select.closest(".status-group")?.querySelector("h3")?.textContent).toBe("Development");
    fireEvent.change(select, { target: { value: "ready" } });
    fireEvent.change(select, { target: { value: "actual" } });
    expect(onPreviewRuntimeStateChange.mock.calls).toEqual([["ready"], [null]]);
    expect(writes).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("tab", { name: "Settings" }));
    expect(view.queryByLabelText("Offline status preview")).toBeNull();
    writes.mockRestore();
  });

  it("keeps the development preview out of production", () => {
    vi.stubEnv("DEV", false);
    vi.stubEnv("MODE", "production");
    const view = renderDialog({ onPreviewRuntimeStateChange: vi.fn() });
    expect(view.queryByLabelText("Offline status preview")).toBeNull();
  });

  it.each([
    ["ready", true, false],
    ["update", true, false],
    ["installing", true, false],
    ["online", false, true],
    ["disabled", false, true],
    ["active", true, false],
  ] as const)("previews %s actions without cache writes", (state, remove, download) => {
    const onPreviewRuntimeStateChange = vi.fn();
    const onOfflineCopyEnabledChange = vi.fn();
    const view = renderDialog({
      previewRuntimeState: state,
      offlineCopyEnabled: false,
      onPreviewRuntimeStateChange,
      onOfflineCopyEnabledChange,
    });
    const removeButton = view.queryByRole("button", { name: "Remove offline copy" });
    const downloadButton = view.queryByRole("button", { name: "Download offline copy" });
    expect(!!removeButton).toBe(remove);
    expect(!!downloadButton).toBe(download);
    for (const button of [removeButton, downloadButton]) {
      if (button) {
        expect(button.hasAttribute("disabled")).toBe(state === "disabled");
        fireEvent.click(button);
      }
    }
    expect(onPreviewRuntimeStateChange.mock.calls.map(([value]) => value)).toEqual([
      ...(remove ? ["online"] : []),
      ...(download && state !== "disabled" ? ["installing"] : []),
    ]);
    expect(onOfflineCopyEnabledChange).not.toHaveBeenCalled();
    expect(downloadOfflineCopy).not.toHaveBeenCalled();
    expect(setOfflineWarmupEnabled).not.toHaveBeenCalled();
  });

  it("requests the remaining files from Status and shows the accepted request", () => {
    const onOfflineCopyEnabledChange = vi.fn();
    const view = renderDialog({
      serviceWorkerStatus: "active",
      offlineProgress: { ready: false, cachedBytes: 1, totalBytes: 10 },
      offlineCopyEnabled: false,
      onOfflineCopyEnabledChange,
    });
    fireEvent.click(view.getByRole("button", { name: "Download offline copy" }));
    expect(onOfflineCopyEnabledChange).toHaveBeenCalledWith(true);
    expect(downloadOfflineCopy).toHaveBeenCalledTimes(1);
    expect(view.getByRole("button", { name: "Download requested" }).getAttribute("disabled")).not.toBeNull();
    expect(view.queryByText("Downloads remaining files, even with data saver on.")).toBeNull();
    expect(
      view.queryByText("Removes downloaded app files. Your files, saves, and settings stay on this device."),
    ).toBeNull();
  });

  it.each([
    ["active", "Remove offline copy"],
    ["off", "Download offline copy"],
  ] as const)("always offers one clear action for %s", (status, name) => {
    const view = renderDialog({
      serviceWorkerStatus: status,
      offlineProgress: { ready: status === "active", cachedBytes: 10, totalBytes: 10 },
    });
    expect(view.getByRole("button", { name }).hasAttribute("disabled")).toBe(status === "off");
    expect(view.getByRole("button", { name }).className).toBe(status === "off" ? "btn primary" : "btn danger");
    if (status === "off") {
      fireEvent.click(view.getByRole("button", { name }));
      expect(downloadOfflineCopy).not.toHaveBeenCalled();
      expect(setOfflineWarmupEnabled).not.toHaveBeenCalled();
    }
    expect(view.container.querySelectorAll(".sw-cache-action button")).toHaveLength(1);
    expect(view.container.querySelector(".sw-cache-action .sw-cache-note")).toBeNull();
  });

  it("keeps the action available when there is no download scheduler", () => {
    vi.mocked(downloadOfflineCopy).mockReturnValueOnce(false);
    const view = renderDialog({ serviceWorkerStatus: "active", offlineCopyEnabled: false });
    const button = view.getByRole("button", { name: "Download offline copy" });
    fireEvent.click(button);
    expect(button.getAttribute("disabled")).toBeNull();
    expect(view.getByRole("alert").textContent).toBe("Offline downloads are unavailable. Reload and try again.");
  });

  it("offers a download even when cached progress still says ready after the preference is disabled", () => {
    const onOfflineCopyEnabledChange = vi.fn();
    const view = renderDialog({
      offlineCopyEnabled: false,
      offlineProgress: { ready: true, cachedBytes: 10, totalBytes: 10 },
      onOfflineCopyEnabledChange,
      serviceWorkerStatus: "active",
    });

    expect(view.getByRole("status").textContent).toContain("Offline copy disabled");
    expect(view.queryByRole("button", { name: "Remove offline copy" })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Download offline copy" }));
    expect(onOfflineCopyEnabledChange).toHaveBeenCalledWith(true);
    expect(downloadOfflineCopy).toHaveBeenCalledTimes(1);
  });

  it("persists removal intent, shows pending and failed states, then allows retry", () => {
    const onOfflineCopyEnabledChange = vi.fn();
    const view = renderDialog({ onOfflineCopyEnabledChange, serviceWorkerStatus: "active" });

    fireEvent.click(view.getByRole("button", { name: "Remove offline copy" }));
    expect(onOfflineCopyEnabledChange).toHaveBeenCalledWith(false);
    expect(setOfflineWarmupEnabled).toHaveBeenCalledWith(false);
    expect(view.getByRole("button", { name: "Removing offline copy…" }).getAttribute("disabled")).not.toBeNull();

    act(() => offlineCopyStore.set({ pending: false, error: "cache deletion failed" }));
    expect(view.getByRole("alert").textContent).toBe("Could not remove the offline copy. Try again.");
    fireEvent.click(view.getByRole("button", { name: "Remove offline copy" }));
    expect(onOfflineCopyEnabledChange).toHaveBeenCalledTimes(2);
    expect(setOfflineWarmupEnabled).toHaveBeenCalledTimes(2);
    expect(view.queryByRole("alert")).toBeNull();
  });
});

describe("cached file inventory", () => {
  // The cached-file list is an Advanced view.
  beforeEach(() => setAdvancedSettings(true));

  it("keeps the cached-file drawer with the offline controls", () => {
    const { container } = renderDialog();
    const section = container.querySelector(".sw-status-cell")?.closest(".status-group");
    expect(section?.querySelector(".sw-cache-drawer")).toBeTruthy();
    expect(section?.querySelector(".dlg-section-title")?.textContent).toBe("Offline");
  });

  const openDrawer = (container: HTMLElement) => {
    fireEvent.click(container.querySelector(".sw-cache-drawer > .cks-head") as HTMLButtonElement);
  };

  it("re-sorts on a column header and reverses on a second click", async () => {
    vi.mocked(queryOfflineCachedFiles).mockResolvedValue([
      cachedFile({ compressedBytes: 100, sizeBytes: 900, url: "https://example.test/a.js" }),
      cachedFile({ compressedBytes: 800, sizeBytes: 100, url: "https://example.test/b.js" }),
    ]);
    const { container } = renderDialog();
    await waitFor(() => expect(container.querySelectorAll(".sw-cache-list tbody tr")).toHaveLength(2));
    openDrawer(container);

    const paths = () =>
      Array.from(container.querySelectorAll(".sw-cache-list tbody tr code"), (cell) => cell.textContent);
    expect(paths()).toEqual(["/a.js", "/b.js"]);

    const transferred = container.querySelectorAll<HTMLButtonElement>(".sw-cache-sort")[1];
    fireEvent.click(transferred as HTMLButtonElement);
    expect(paths()).toEqual(["/b.js", "/a.js"]);
    expect(container.querySelectorAll(".sw-cache-col")[1]?.getAttribute("aria-sort")).toBe("descending");

    fireEvent.click(transferred as HTMLButtonElement);
    expect(paths()).toEqual(["/a.js", "/b.js"]);
    expect(container.querySelectorAll(".sw-cache-col")[1]?.getAttribute("aria-sort")).toBe("ascending");
  });

  it("reports a failed first read of the inventory", async () => {
    vi.mocked(queryOfflineCachedFiles).mockRejectedValue(new Error("the worker did not answer"));
    const { container } = renderDialog();

    openDrawer(container);
    await waitFor(() =>
      expect(container.querySelector(".sw-cache-error")?.textContent).toBe("the worker did not answer"),
    );
  });

  it("shows an em dash for a file with no transferred size", async () => {
    vi.mocked(queryOfflineCachedFiles).mockResolvedValue([cachedFile({ compressedBytes: null })]);
    const { container } = renderDialog();
    await waitFor(() => expect(container.querySelectorAll(".sw-cache-list tbody tr")).toHaveLength(1));
    openDrawer(container);

    expect(container.querySelectorAll(".sw-cache-size")[0]?.textContent).toBe("—");
  });

  it("pauses inventory reads during policy sync and refreshes after acknowledgment", async () => {
    renderDialog({
      offlineProgress: { ready: true, cachedBytes: 1, totalBytes: 1 },
      serviceWorkerStatus: "active",
    });
    await waitFor(() => expect(queryOfflineCachedFiles).toHaveBeenCalledTimes(1));

    act(() => offlineCopyStore.set({ pending: true }));
    expect(queryOfflineCachedFiles).toHaveBeenCalledTimes(1);

    act(() => offlineCopyStore.set({ pending: false }));
    await waitFor(() => expect(queryOfflineCachedFiles).toHaveBeenCalledTimes(2));
  });
});

describe("status offline row", () => {
  it("shows measured transfer bytes, file counts, and the current unit", () => {
    const { container } = renderDialog({
      offlineProgress: {
        cachedBytes: 400,
        cachedFiles: 2,
        detail: { kind: "identify-group", name: "Computers" },
        ready: false,
        totalBytes: 1000,
        totalFiles: 5,
        transferredBytes: 512,
      },
      serviceWorkerStatus: "active",
    });

    const details = Array.from(container.querySelectorAll(".sw-progress-detail"), (node) => node.textContent);
    expect(details).toHaveLength(3);
    expect(details[0]).toContain("2");
    expect(details[1]).toContain("Computers");
    expect(details[2]).toBe("Transferred 512 B");
    expect(details.join(" ")).not.toContain("400 B / 1000 B");
  });

  it("marks a transfer total as incomplete when a cached file has no measurement", () => {
    const { container } = renderDialog({
      offlineProgress: {
        cachedBytes: 400,
        cachedFiles: 2,
        ready: false,
        totalBytes: 1000,
        totalFiles: 5,
        transferredBytes: 1024,
        transferBytesIncomplete: true,
      },
      serviceWorkerStatus: "active",
    });

    expect(container.textContent).toContain("Transferred at least 1.02 KB");
  });

  it("uses file counts without a transfer value from an older worker", () => {
    const { container } = renderDialog({
      offlineProgress: { cachedBytes: 400, cachedFiles: 2, ready: false, totalBytes: 1000, totalFiles: 5 },
      serviceWorkerStatus: "active",
    });

    const details = Array.from(container.querySelectorAll(".sw-progress-detail"), (node) => node.textContent);
    expect(details).toEqual(["2 of 5 files"]);
    expect(container.textContent).not.toContain("400 B / 1000 B");
    expect(container.textContent).not.toContain("Transferred 400 B");
  });

  it("keeps the measured transfer result visible when offline setup is ready", () => {
    const { container } = renderDialog({
      offlineProgress: {
        cachedBytes: 1000,
        cachedFiles: 5,
        ready: true,
        totalBytes: 1000,
        totalFiles: 5,
        transferredBytes: 512,
      },
      serviceWorkerStatus: "active",
    });

    expect(container.textContent).toContain("Transferred 512 B");
  });

  it("omits the unit line when the progress names no unit", () => {
    const { container } = renderDialog({
      offlineProgress: { cachedBytes: 0, cachedFiles: 0, ready: false, totalBytes: 0, totalFiles: 4 },
      serviceWorkerStatus: "active",
    });

    expect(container.querySelectorAll(".sw-progress-detail")).toHaveLength(1);
  });

  it("shows install progress on the current state and folds the file details away", () => {
    const view = renderDialog({
      offlineProgress: {
        cachedBytes: 400,
        cachedFiles: 2,
        phase: "warmup",
        ready: false,
        totalBytes: 1000,
        totalFiles: 5,
      },
      serviceWorkerStatus: "active",
    });

    const current = view.container.querySelector<HTMLElement>(".offline-group > .sw-legend-row[data-current]");
    const bar = current?.querySelector('[role="progressbar"]');
    const percent = bar?.getAttribute("aria-valuenow");
    expect(Number(percent)).toBeGreaterThan(0);
    expect(current?.querySelector(".sw-legend-label")?.textContent).toBe("Saving an offline copy");
    expect(current?.querySelector(".sw-legend-description")?.textContent).toBe(
      `${percent}% done. You can keep using rom-weaver.`,
    );

    const details = view.getByRole("button", { name: "Download details" });
    expect(details.getAttribute("aria-expanded")).toBe("false");
    expect(view.container.querySelector(".sw-details-drawer .sw-progress-detail")?.textContent).toBe("2 of 5 files");
  });

  it("shows no progress bar once the copy is saved", () => {
    const view = renderDialog({
      offlineProgress: { cachedBytes: 1000, ready: true, totalBytes: 1000 },
      serviceWorkerStatus: "active",
    });

    expect(view.container.querySelector("[data-current] .sw-legend-label")?.textContent).toBe("Offline active");
    expect(view.queryByRole("progressbar")).toBeNull();
    expect(view.queryByRole("button", { name: "Download details" })).toBeNull();
  });

  it("shows only the current offline state and folds the key to every state under it", () => {
    const { container } = renderDialog({ serviceWorkerStatus: "off" });

    const legend = container.querySelector(".sw-legend-drawer");
    const heading = legend?.querySelector<HTMLButtonElement>(".cks-head");
    expect(heading?.textContent).toBe("What the offline icon can show");
    expect(heading?.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(heading as HTMLButtonElement);
    expect(heading?.getAttribute("aria-expanded")).toBe("true");
    const rows = legend?.querySelectorAll(".sw-legend-row") ?? [];
    expect(rows).toHaveLength(6);
    const section = container.querySelector(".offline-group");
    expect(section?.querySelectorAll(":scope > .sw-legend-row")).toHaveLength(1);
    expect(section?.querySelectorAll(".sw-legend-icon")).toHaveLength(7);
    expect(section?.querySelector(".sw-status-cell [role=status] svg")).toBeNull();
    expect(section?.querySelector(":scope > .sw-status-cell")).toBeTruthy();
    expect(Array.from(container.querySelectorAll("h3"), (heading) => heading.textContent)).not.toContain(
      "What the offline states mean",
    );
    for (const row of container.querySelectorAll(".sw-legend-row")) {
      const icon = row.querySelector('[role="img"]');
      expect(icon?.getAttribute("aria-label")).toContain(": ");
      expect(icon?.getAttribute("title")).toBe(icon?.getAttribute("aria-label"));
      expect(icon?.querySelector("svg")).toBeTruthy();
      expect(icon?.textContent).toBe("");
      const description = row.querySelector(".sw-legend-description");
      expect(description?.textContent).toBeTruthy();
      expect(icon?.getAttribute("aria-label")).toContain(description?.textContent);
    }
    expect(container.querySelectorAll(".sw-legend-row[data-current]")).toHaveLength(1);
    expect(container.querySelector(".sw-legend-row[data-current] .sw-chip")?.getAttribute("data-sw")).toBe("disabled");
  });
});

describe("section list keyboard movement", () => {
  it("walks to the first and last section with Home and End", () => {
    const onTabChange = vi.fn();
    const { container } = renderDialog({ onTabChange });
    const rail = container.querySelector(".console-tabs") as HTMLElement;

    fireEvent.keyDown(rail, { key: "End" });
    expect(onTabChange).toHaveBeenLastCalledWith("about");

    fireEvent.keyDown(rail, { key: "Home" });
    expect(onTabChange).toHaveBeenLastCalledWith("settings");
  });

  it("ignores a key that moves nothing", () => {
    const onTabChange = vi.fn();
    const { container } = renderDialog({ onTabChange });

    fireEvent.keyDown(container.querySelector(".console-tabs") as HTMLElement, { key: "a" });

    expect(onTabChange).not.toHaveBeenCalled();
  });
});

describe("settings deep link", () => {
  it("turns Advanced on for a field it hides", async () => {
    const { container } = renderDialog({
      initialTab: "settings",
      settingsFocusHint: { fieldId: "settings-worker-threads", token: 1 },
      settingsPanel: <input id="settings-worker-threads" />,
    });

    await waitFor(() =>
      expect(container.querySelector("#console-advanced-desktop")?.getAttribute("aria-checked")).toBe("true"),
    );
  });

  it("focuses the field a deep link names", async () => {
    const { container } = renderDialog({
      initialTab: "settings",
      settingsFocusHint: { fieldId: "setting-thread-count", token: 1 },
      settingsPanel: (
        <div className="setrow">
          <input id="setting-thread-count" />
        </div>
      ),
    });

    await waitFor(() => expect(document.activeElement?.id).toBe("setting-thread-count"));
    expect(container.querySelector("#setting-thread-count")).not.toBeNull();
  });
});
