// @vitest-environment happy-dom
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BrowserPlaylistPlanRequest } from "../../src/platform/browser/browser-playlist-api.ts";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { PlaylistForm } from "../../src/webapp/components/playlist-form.tsx";

let zipNumbers = [1, 2];

// The planner runs the engine in WASM; this stands in for its two answers: a plain playlist
// lists the numbered disc first, and a renaming ZIP gives the unnumbered disc number 1.
vi.mock("../../src/platform/browser/browser-playlist-api.ts", () => ({
  planBrowserPlaylist: async ({ zip }: BrowserPlaylistPlanRequest) => {
    const [first, second] = zipNumbers;
    const numbered = { game: "Game", path: "Game (Disc 2).chd" };
    const unnumbered = { game: "Game", path: "Game.chd" };
    return {
      bundle: [],
      discs: zip?.rename
        ? [
            { ...unnumbered, number: first },
            { ...numbered, number: second },
          ]
        : [numbered, unnumbered],
      entries: [],
      file_name: "Game.m3u",
      renames: [],
      text: "",
    };
  },
}));

const cards = () =>
  [...document.querySelectorAll(".meta-fmt")].map((label) => {
    const card = label.closest("li, article, .file-card, .fcard") ?? label.parentElement?.parentElement?.parentElement;
    return `${label.textContent}: ${card?.querySelector(".nm")?.textContent}`;
  });

const DISCS = ["Game (Disc 2).chd", "Game.chd"];

const renderForm = () =>
  render(
    <RomWeaverSettingsProvider settings={{ language: "en" }}>
      <PlaylistForm onSessionChange={() => undefined} />
    </RomWeaverSettingsProvider>,
  );

afterEach(() => {
  cleanup();
  zipNumbers = [1, 2];
});

describe("playlist disc numbers", () => {
  it("labels and orders discs by the numbers a renaming ZIP gives them", async () => {
    renderForm();
    const picker = document.querySelector<HTMLInputElement>("#playlist-input-picker");
    if (!picker) throw new Error("no disc picker");
    fireEvent.change(picker, {
      target: { files: DISCS.map((name) => new File(["x"], name)) },
    });

    await waitFor(() => expect(cards()).toEqual(["Disc 1: Game.chd", "Disc 2: Game (Disc 2).chd"]), {
      timeout: 4000,
    });
  });

  it("labels a disc numbered 0 as Disc 0", async () => {
    zipNumbers = [0, 1];
    renderForm();
    const picker = document.querySelector<HTMLInputElement>("#playlist-input-picker");
    if (!picker) throw new Error("no disc picker");
    fireEvent.change(picker, {
      target: { files: DISCS.map((name) => new File(["x"], name)) },
    });

    await waitFor(() => expect(cards()).toEqual(["Disc 0: Game.chd", "Disc 1: Game (Disc 2).chd"]), {
      timeout: 4000,
    });
  });

  it("notes the same numbers in the opened folder's file list", async () => {
    renderForm();
    const picker = document.querySelector<HTMLInputElement>("input[webkitdirectory]");
    if (!picker) throw new Error("no folder picker");
    const files = DISCS.map((name) =>
      Object.defineProperty(new File(["x"], name), "webkitRelativePath", { value: `Game/${name}` }),
    );
    fireEvent.change(picker, { target: { files } });

    await waitFor(() => expect(document.body.textContent).toContain("Game.chdDisc 1"), { timeout: 4000 });
    expect(document.body.textContent).toContain("Game (Disc 2).chdDisc 2");
  });
});
