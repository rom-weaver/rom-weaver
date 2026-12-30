// @vitest-environment happy-dom
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveRemoteServer } from "../../../src/lib/remote/remote-server.ts";
import { ServerFilesContext } from "../../../src/public/react/components/ds/server-files-context.tsx";
import { UnifiedDropZone } from "../../../src/public/react/components/ds/unified-drop-zone.tsx";
import { SERVER_FILES } from "../../../src/public/react/server-files.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { navigatorWith } from "../navigator-test-utils.ts";

const listRemoteFolder = vi.hoisted(() => vi.fn());
const fetchRemoteFile = vi.hoisted(() => vi.fn());
vi.mock("../../../src/lib/remote/remote-directory.ts", () => ({ listRemoteFolder }));
vi.mock("../../../src/lib/remote/remote-file-fetch.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/lib/remote/remote-file-fetch.ts")>()),
  fetchRemoteFile,
}));

const entry = (name: string) => ({
  etag: null,
  kind: "file",
  modifiedAt: null,
  name,
  path: name,
  size: 3,
  url: `https://host.example/roms/${name}`,
});
const onFiles = vi.fn();
const dispose = vi.fn(async () => undefined);
const renderDropZone = (props: { accept?: string; multiple?: boolean } = {}) => {
  const view = render(
    <RomWeaverSettingsProvider settings={{}}>
      <ServerFilesContext.Provider value={SERVER_FILES}>
        <UnifiedDropZone
          addLabel="Add"
          heroLabel="Drop a file"
          heroLabelCoarse="Tap to add a file"
          inputId="rom-input"
          onFiles={onFiles}
          {...props}
        />
      </ServerFilesContext.Provider>
    </RomWeaverSettingsProvider>,
  );
  return view.container.querySelector("#rom-input") as HTMLInputElement;
};
/** Clicks the input and reports whether the file picker would open. */
const opensPicker = (input: HTMLInputElement) => fireEvent(input, createEvent.click(input));
const useServer = () => saveRemoteServer({ kind: "s3", rootUrl: "https://host.example/roms/", username: "" });

beforeEach(() => {
  listRemoteFolder.mockResolvedValue([entry("a.nes"), entry("b.bps"), entry("notes.txt")]);
  fetchRemoteFile.mockImplementation(async (url: string) => ({
    cleanup: dispose,
    file: new File(["ROM"], url.split("/").at(-1) ?? ""),
  }));
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("Add files with a server", () => {
  it("opens the file picker when no server is set up", () => {
    expect(opensPicker(renderDropZone())).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(listRemoteFolder).not.toHaveBeenCalled();
  });

  it("lists the server, and still reaches the file picker", async () => {
    useServer();
    const input = renderDropZone();
    expect(listRemoteFolder).not.toHaveBeenCalled();

    expect(opensPicker(input)).toBe(false);
    expect(await screen.findByRole("dialog")).toBeTruthy();
    await waitFor(() => expect(listRemoteFolder).toHaveBeenCalledOnce());

    const picked = vi.fn();
    // On window, after React's handler has had its say on the input's click.
    const listener = (event: Event) => event.target === input && picked(event.defaultPrevented);
    window.addEventListener("click", listener);
    fireEvent.click(screen.getByRole("button", { name: "Choose from this device" }));

    window.removeEventListener("click", listener);
    expect(picked.mock.calls).toEqual([[false]]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opensPicker(input)).toBe(false);
  });

  it("lets the iPhone link for several files go straight to the device", () => {
    vi.stubGlobal(
      "navigator",
      navigatorWith({
        maxTouchPoints: 5,
        platform: "iPhone",
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
      }),
    );
    useServer();
    renderDropZone();
    const several = document.querySelector(".several-files + input") as HTMLInputElement;

    expect(opensPicker(several)).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("adds server files in list order even when ticked in reverse", async () => {
    useServer();
    opensPicker(renderDropZone({ accept: ".nes,.bps" }));

    fireEvent.click(await screen.findByRole("button", { name: "Select b.bps" }));
    fireEvent.click(screen.getByRole("button", { name: "Select a.nes" }));
    expect(screen.queryByText("notes.txt")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add 2 files" }));

    await waitFor(() => expect(onFiles).toHaveBeenCalledOnce());
    expect(onFiles.mock.calls[0]?.[0].map((file: File) => file.name)).toEqual(["a.nes", "b.bps"]);
    expect(dispose).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("adds one file at a time to a page that takes one", async () => {
    useServer();
    opensPicker(renderDropZone({ multiple: false }));

    fireEvent.click(await screen.findByRole("button", { name: "Add notes.txt" }));

    await waitFor(() => expect(onFiles).toHaveBeenCalledOnce());
    expect(onFiles.mock.calls[0]?.[0].map((file: File) => file.name)).toEqual(["notes.txt"]);
  });

  it("frees what it downloaded when a later file fails", async () => {
    useServer();
    fetchRemoteFile.mockImplementationOnce(async () => ({ cleanup: dispose, file: new File(["ROM"], "a.nes") }));
    fetchRemoteFile.mockImplementationOnce(async () => {
      throw new Error("gone");
    });
    opensPicker(renderDropZone());

    fireEvent.click(await screen.findByRole("button", { name: "Select a.nes" }));
    fireEvent.click(screen.getByRole("button", { name: "Select b.bps" }));
    fireEvent.click(screen.getByRole("button", { name: "Add 2 files" }));

    expect(await screen.findByText(/gone/)).toBeTruthy();
    expect(dispose).toHaveBeenCalledOnce();
    expect(onFiles).not.toHaveBeenCalled();
  });

  it("draws the sidebar, a path and a footer on a wide screen", async () => {
    useServer();
    listRemoteFolder.mockResolvedValue([{ ...entry("gba/"), kind: "folder", modifiedAt: 0 }]);
    opensPicker(renderDropZone());

    expect(await screen.findByRole("button", { name: "Open gba/" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Change server" }).textContent).toBe("Change server");
    expect(screen.getByText("0 selected")).toBeTruthy();
    expect(
      (within(screen.getByRole("dialog")).getByRole("button", { name: "Add files" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    listRemoteFolder.mockResolvedValue([]);
    fireEvent.click(screen.getByRole("button", { name: "Open gba/" }));

    expect(await screen.findByText("Nothing to add here")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the compact list on a phone", async () => {
    useServer();
    vi.stubGlobal("matchMedia", () => ({
      addEventListener: () => undefined,
      matches: true,
      removeEventListener: () => undefined,
    }));
    opensPicker(renderDropZone({ accept: ".nes" }));

    fireEvent.click(await screen.findByRole("button", { name: "Select a.nes" }));

    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(screen.getByRole("button", { name: "Add 1 file" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Choose from this device" })).toBeTruthy();
  });

  it("keeps a download going when the dialog turns into the phone layout", async () => {
    useServer();
    let phone = false;
    const listeners = new Set<() => void>();
    vi.stubGlobal("matchMedia", () => ({
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      get matches() {
        return phone;
      },
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    }));
    let finish = () => undefined as void;
    let signal: AbortSignal | undefined;
    fetchRemoteFile.mockImplementation(
      (_url: string, options: { signal: AbortSignal }) =>
        new Promise((resolve) => {
          signal = options.signal;
          finish = () => resolve({ cleanup: dispose, file: new File(["ROM"], "a.nes") });
        }),
    );
    opensPicker(renderDropZone({ multiple: false }));
    fireEvent.click(await screen.findByRole("button", { name: "Add a.nes" }));

    act(() => {
      phone = true;
      for (const listener of listeners) listener();
    });

    expect(screen.getByRole("button", { name: "Choose from this device" })).toBeTruthy();
    expect(signal?.aborted).toBe(false);
    await act(async () => finish());
    await waitFor(() => expect(onFiles).toHaveBeenCalledOnce());
    expect(listRemoteFolder).toHaveBeenCalledOnce();
  });
});
