// @vitest-environment happy-dom
import { act, cleanup, createEvent, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readRemoteIndex, scanRemoteIndex } from "../../../src/lib/remote/remote-index.ts";
import { readSaveExport, saveExportedFile } from "../../../src/lib/remote/save-export.ts";
import { saveRemoteServer } from "../../../src/lib/remote/remote-server.ts";
import { ServerFilesContext } from "../../../src/public/react/components/ds/server-files-context.tsx";
import type { MenuRow } from "../../../src/public/react/emulator-menu-features.ts";
import { MenuRows } from "../../../src/public/react/emulator-menu-row.tsx";
import { SaveToServerHost } from "../../../src/public/react/save-to-server-host.tsx";
import { SERVER_FILES } from "../../../src/public/react/server-files.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import type { PublicOutput } from "../../../src/types/workflow-runtime-types.ts";
import { useSaveDownload } from "../../../src/webapp/use-save-download.ts";

const triggerBrowserDownload = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("../../../src/platform/browser/browser-download.ts", () => ({ triggerBrowserDownload }));

const ROOT = "https://host.example/dav/";
const listing = (...files: string[]) =>
  `<d:multistatus xmlns:d="DAV:">${files
    .map((name) => `<d:response><d:href>/dav/${name}</d:href></d:response>`)
    .join(
      "",
    )}<d:response><d:href>/dav/saves/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response></d:multistatus>`;

/** A WebDAV folder that holds `files`, and records what is written to it. */
const serve = (files: string[] = [], putStatus = 201) => {
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    if (init?.method === "PUT") return new Response(null, { status: putStatus });
    const inFolder = String(input).endsWith("/saves/");
    return new Response(inFolder ? '<d:multistatus xmlns:d="DAV:"/>' : listing(...files), { status: 207 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};
const writes = (fetchMock: ReturnType<typeof serve>) =>
  fetchMock.mock.calls.filter(([, init]) => init?.method === "PUT");

const useWebDav = () => saveRemoteServer({ kind: "webdav", rootUrl: ROOT, username: "me" }, "secret");
const exportSave = () => saveExportedFile(new Blob(["SAVE"]), "Game.srm");
const renderHost = () =>
  render(
    <RomWeaverSettingsProvider settings={{}}>
      <SaveToServerHost />
    </RomWeaverSettingsProvider>,
  );
/** The folder has been listed once the button can be pressed. */
const readyButton = async (name: string) => {
  const button = await screen.findByRole("button", { name });
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
  return button;
};

beforeEach(() => {
  // Saving to a server is an alpha feature.
  document.documentElement.dataset.alphaToolsEnabled = "true";
  renderHost();
});

afterEach(() => {
  cleanup();
  readSaveExport()?.settle(false);
  localStorage.clear();
  sessionStorage.clear();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.alphaToolsEnabled;
});

describe("Exporting a save", () => {
  it.each(["s3", "http-index"] as const)("downloads when the %s server cannot be written to", async (kind) => {
    saveRemoteServer({ kind, rootUrl: ROOT, username: "" });
    await expect(exportSave()).resolves.toBe(true);
    expect(triggerBrowserDownload).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("downloads from a WebDAV server while alpha tools are off", async () => {
    delete document.documentElement.dataset.alphaToolsEnabled;
    useWebDav();
    await expect(exportSave()).resolves.toBe(true);
    expect(triggerBrowserDownload).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("drops the searched file list once a save adds to the server", async () => {
    useWebDav();
    serve();
    await scanRemoteIndex();
    expect(readRemoteIndex().status).toBe("ready");

    const saved = exportSave();
    fireEvent.click(await readyButton("Save here"));

    await waitFor(() => expect(readRemoteIndex().status).toBe("idle"));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await saved;
  });

  it("writes into the chosen WebDAV folder and opens there next time", async () => {
    useWebDav();
    const fetchMock = serve();
    const first = exportSave();
    fireEvent.click(await screen.findByRole("button", { name: "Open saves" }));
    await screen.findByText("This folder is empty.");
    fireEvent.click(await readyButton("Save here"));

    expect(await screen.findByText("Saved Game.srm to /saves/ on your server.")).toBeTruthy();
    const [url, init] = writes(fetchMock)[0] ?? [];
    expect(String(url)).toBe(`${ROOT}saves/Game.srm`);
    expect(new Headers(init?.headers).get("Authorization")).toBe(`Basic ${btoa("me:secret")}`);
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await expect(first).resolves.toBe(true);
    expect(triggerBrowserDownload).not.toHaveBeenCalled();

    fetchMock.mockClear();
    void exportSave();
    await waitFor(() => expect(String(fetchMock.mock.calls[0]?.[0])).toBe(`${ROOT}saves/`));
  });

  it("says a file is there before replacing it", async () => {
    useWebDav();
    const fetchMock = serve(["Game.srm"]);
    void exportSave();
    expect(await screen.findByText("Game.srm is already in this folder.")).toBeTruthy();
    fireEvent.click(await readyButton("Replace"));
    await waitFor(() => expect(writes(fetchMock)).toHaveLength(1));
  });

  it("asks again when the file appeared after the folder was listed", async () => {
    useWebDav();
    serve();
    void exportSave();
    const button = await readyButton("Save here");
    const changed = serve(["Game.srm"]);
    fireEvent.click(button);
    await readyButton("Replace");
    expect(writes(changed)).toHaveLength(0);
  });

  it("reports a server that refuses the write and keeps the download", async () => {
    useWebDav();
    serve([], 405);
    const result = exportSave();
    fireEvent.click(await readyButton("Save here"));
    expect(await screen.findByText("Your server does not allow writing to this folder.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Download to this device" }));
    await expect(result).resolves.toBe(true);
    expect(triggerBrowserDownload).toHaveBeenCalledOnce();
  });

  it("starts over when a second export replaces the first", async () => {
    useWebDav();
    serve();
    const first = exportSave();
    await readyButton("Save here");
    void saveExportedFile(new Blob(["NEW"]), "Other.srm");
    await expect(first).resolves.toBe(false);
    expect(await screen.findByText("File: Other.srm")).toBeTruthy();
  });

  it("resolves to false when closed without saving", async () => {
    useWebDav();
    serve();
    const result = exportSave();
    await readyButton("Save here");
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0] as HTMLElement);
    await expect(result).resolves.toBe(false);
  });
});

describe("Downloading an edited save", () => {
  const saveAs = vi.fn(async () => undefined);
  const written = {
    dispose: async () => undefined,
    fileName: "Game.srm",
    path: "/out/Game.srm",
    saveAs,
    size: 4,
    vfs: { getFile: async () => new File(["EDIT"], "Game.srm") },
  } as unknown as PublicOutput;
  const renderDownload = () =>
    renderHook(() => useSaveDownload({ compression: "none", outputName: "Game", saveName: "Game.srm" }), {
      wrapper: ({ children }) => <RomWeaverSettingsProvider settings={{}}>{children}</RomWeaverSettingsProvider>,
    });

  it("downloads as before without a server", async () => {
    const { result } = renderDownload();
    await expect(result.current.publish(written)).resolves.toBe(true);
    expect(saveAs).toHaveBeenCalledOnce();
  });

  it("writes to the server instead, and says when it was not saved", async () => {
    useWebDav();
    const fetchMock = serve();
    const { result } = renderDownload();
    let delivered: Promise<boolean> | undefined;
    act(() => {
      delivered = result.current.publish(written);
    });
    fireEvent.click(await readyButton("Save here"));
    await screen.findByRole("button", { name: "Done" });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await expect(delivered).resolves.toBe(true);
    const [, sent] = writes(fetchMock)[0] as [unknown, { body: Blob }];
    expect(await sent.body.text()).toBe("EDIT");
    expect(saveAs).not.toHaveBeenCalled();

    act(() => {
      delivered = result.current.download(written);
    });
    await readyButton("Save here");
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0] as HTMLElement);
    await expect(delivered).resolves.toBe(false);
  });
});

describe("Importing a save from the player menu", () => {
  const rows: MenuRow[] = [
    {
      control: { kind: "file", onFile: () => undefined, text: "Import" },
      ejsName: "",
      key: "importSave",
      label: "Save file",
      tab: "save",
    },
  ];
  const opensPicker = () => {
    const view = render(
      <RomWeaverSettingsProvider settings={{}}>
        <ServerFilesContext.Provider value={SERVER_FILES}>
          <MenuRows onOpenTab={() => undefined} rows={rows} stopped={false} />
        </ServerFilesContext.Provider>
      </RomWeaverSettingsProvider>,
    );
    const input = view.container.querySelector('input[type="file"]') as HTMLInputElement;
    return fireEvent(input, createEvent.click(input));
  };

  it("opens the file picker without a server", () => {
    expect(opensPicker()).toBe(true);
  });

  it("opens the file picker while alpha tools are off", () => {
    delete document.documentElement.dataset.alphaToolsEnabled;
    useWebDav();
    expect(opensPicker()).toBe(true);
  });

  it("offers the server once one is set up", async () => {
    useWebDav();
    serve(["Game.srm"]);
    expect(opensPicker()).toBe(false);
    expect(await screen.findByRole("button", { name: "Add Game.srm" })).toBeTruthy();
  });
});
