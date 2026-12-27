// @vitest-environment happy-dom
/** The whole page: a `?rom=` link that finishes after the visitor added a ROM of their own. */
import { act, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { createEmptyVitePageUpdateState, getPageUpdateState } from "../../src/webapp/page-update-state.ts";
import { createServiceWorkerCacheState } from "../../src/webapp/pwa/service-worker-cache-state.ts";
import { createWebappRootController } from "../../src/webapp/webapp-controller.ts";
import { createEmptyConfirmationDialogState, type WebappRootProps } from "../../src/webapp/webapp-root-types.ts";
import { WebappRoot } from "../../src/webapp/webapp-root.tsx";
import { preloadWorkflowRoute } from "../../src/webapp/workflow-routes.tsx";
import { emptyIdentifyDeployment } from "./empty-identify-deployment.ts";

const mocks = vi.hoisted(() => ({ fetchRemoteFiles: vi.fn() }));
vi.mock("../../src/lib/remote/remote-file-fetch.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/remote/remote-file-fetch.ts")>()),
  fetchRemoteFiles: mocks.fetchRemoteFiles,
}));
vi.mock("../../src/platform/browser/identify-packs.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/platform/browser/identify-packs.ts")>()),
  loadIdentifyIndexAndCatalog: vi.fn(async () => emptyIdentifyDeployment),
}));
vi.mock("../../src/webapp/components/changelog-panel.tsx", () => ({ ChangelogPanel: () => null }));

const noop = () => undefined;
const WAIT = { timeout: 10_000 };
const KEPT = "The ROM you added was kept.";
const remote = (name: string) => ({ cleanup: vi.fn(async () => undefined), file: new File([name], name) });
const fileNames = (list: string) =>
  [...document.querySelectorAll(`#${list} [data-file-name]`)].map((row) => row.getAttribute("data-file-name"));
const romNames = () => fileNames("rom-weaver-list-input-stack");
const patchNames = () => fileNames("rom-weaver-list-patch-stack");

/** Drops a ROM on the page. The returned function lets the browser finish reading it. */
const dropOnPage = (file: File) => {
  let read: () => void = noop;
  const entry = {
    file: (done: (file: File) => void) => (read = () => done(file)),
    isDirectory: false,
    isFile: true,
    name: file.name,
  };
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", {
    value: {
      files: [file],
      items: [{ getAsFile: () => file, kind: "file", webkitGetAsEntry: () => entry }],
      types: ["Files"],
    },
  });
  act(() => void document.dispatchEvent(event));
  return () => act(async () => read());
};

let finishLink: (files: unknown[]) => void;
beforeEach(async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  mocks.fetchRemoteFiles.mockReturnValue(new Promise((resolve) => (finishLink = resolve)));
  await preloadWorkflowRoute("patcher");
  const controller = createWebappRootController({
    onApplySettings: noop,
    onCreatorViewRequested: () => true,
    onFocusField: noop,
    onLocalizationChange: noop,
    storage: undefined,
  });
  render(
    <WebappRoot
      actions={new Proxy({}, { get: () => noop }) as WebappRootProps["actions"]}
      confirmationDialog={createEmptyConfirmationDialogState()}
      pageUpdate={getPageUpdateState(createEmptyVitePageUpdateState())}
      serviceWorkerCache={createServiceWorkerCacheState()}
      state={{ ...controller.getState(), currentView: "patcher", startup: { message: "", status: "ready" } }}
      urlSession={{
        request: { kind: "direct", patchUrls: ["https://a.test/linked.ips"], romUrl: "https://a.test/linked.nes" },
        warnings: [],
      }}
    />,
  );
  await vi.waitFor(() => expect(mocks.fetchRemoteFiles).toHaveBeenCalled(), WAIT);
});

it("keeps the ROM added while the link loads, and adds the link's patch", async () => {
  await dropOnPage(new File(["mine"], "mine.nes"))();
  await vi.waitFor(() => expect(romNames()).toEqual(["mine.nes"]), WAIT);
  const [rom, patch] = [remote("linked.nes"), remote("linked.ips")];
  await act(async () => finishLink([rom, patch]));

  await vi.waitFor(() => expect(patchNames()).toEqual(["linked.ips"]), WAIT);
  await vi.waitFor(() => expect(romNames()).toEqual(["mine.nes"]), WAIT);
  expect(screen.getByText(KEPT)).toBeTruthy();
  expect(rom.cleanup).toHaveBeenCalledOnce();
  expect(patch.cleanup).not.toHaveBeenCalled();
});

it("keeps a ROM that the browser is still reading when the link ends", async () => {
  const finishReading = dropOnPage(new File(["mine"], "mine.nes"));
  await act(async () => finishLink([remote("linked.nes"), remote("linked.ips")]));
  await finishReading();

  await vi.waitFor(() => expect(patchNames()).toEqual(["linked.ips"]), WAIT);
  await vi.waitFor(() => expect(romNames()).toEqual(["mine.nes"]), WAIT);
  expect(screen.getByText(KEPT)).toBeTruthy();
});

it("loads the link's ROM when none was added", async () => {
  await act(async () => finishLink([remote("linked.nes"), remote("linked.ips")]));

  await vi.waitFor(() => expect(patchNames()).toEqual(["linked.ips"]), WAIT);
  await vi.waitFor(() => expect(romNames()).toEqual(["linked.nes"]), WAIT);
  expect(screen.queryByText(KEPT)).toBeNull();
});
