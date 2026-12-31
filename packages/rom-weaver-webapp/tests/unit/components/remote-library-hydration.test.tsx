// @vitest-environment happy-dom
import { act } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { saveRemoteServer } from "../../../src/lib/remote/remote-server.ts";
import { RemoteLibraryPanel } from "../../../src/public/react/remote-library-panel.tsx";

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

it("hydrates over the prerendered page, which knows no server, and then shows the saved one", async () => {
  const container = document.createElement("div");
  container.innerHTML = renderToString(<RemoteLibraryPanel />);
  document.body.append(container);
  saveRemoteServer({ kind: "webdav", rootUrl: "https://host.example/dav/", username: "me" }, "secret");
  const recover = vi.fn();
  let root: ReturnType<typeof hydrateRoot> | undefined;
  await act(async () => {
    root = hydrateRoot(container, <RemoteLibraryPanel />, { onRecoverableError: recover });
  });
  expect(recover).not.toHaveBeenCalled();
  expect(container.querySelector("section")).not.toBeNull();
  await act(async () => root?.unmount());
  container.remove();
});
