// @vitest-environment happy-dom
import { cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { saveRemoteServer } from "../../../src/lib/remote/remote-server.ts";
import { AddFilesDialog, useServerAddFiles } from "../../../src/public/react/remote-add-files.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";

const listRemoteFolder = vi.hoisted(() => vi.fn(async () => []));
vi.mock("../../../src/lib/remote/remote-directory.ts", () => ({ listRemoteFolder }));

const AddFiles = () => {
  const addFiles = useServerAddFiles("rom-input");
  return (
    <>
      <input id="rom-input" type="file" onClick={addFiles.onBrowseStart} />
      <AddFilesDialog {...addFiles} onPlay={async () => true} />
    </>
  );
};
const renderAddFiles = () => {
  const view = render(
    <RomWeaverSettingsProvider settings={{}}>
      <AddFiles />
    </RomWeaverSettingsProvider>,
  );
  return view.container.querySelector("#rom-input") as HTMLInputElement;
};
/** Clicks the input and reports whether the file picker would open. */
const opensPicker = (input: HTMLInputElement) => fireEvent(input, createEvent.click(input));

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
});

describe("Add files with a server", () => {
  it("opens the file picker when no server is set up", () => {
    expect(opensPicker(renderAddFiles())).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(listRemoteFolder).not.toHaveBeenCalled();
  });

  it("lists the server, and still reaches the file picker", () => {
    saveRemoteServer({ kind: "s3", rootUrl: "https://host.example/roms/", username: "" });
    const input = renderAddFiles();
    expect(listRemoteFolder).not.toHaveBeenCalled();

    expect(opensPicker(input)).toBe(false);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(listRemoteFolder).toHaveBeenCalledOnce();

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
});
