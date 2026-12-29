// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PageFileDrop } from "../../../src/public/react/public-types.ts";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { ConvertTool, type ConvertToolProps } from "../../../src/webapp/components/convert-tool.tsx";

vi.mock("../../../src/platform/browser/browser-save-convert-api.ts", () => ({ convertSaves: vi.fn() }));
vi.mock("../../../src/platform/browser/workflow-runtime.ts", () => ({
  browserRuntime: { compression: { create: vi.fn(), extract: vi.fn(), probe: vi.fn() } },
}));

const file = (name: string) => new File(["data"], name);
const onSessionChange = vi.fn();
const tree = (props: ConvertToolProps) => (
  <RomWeaverSettingsProvider initialSettings={{}}>
    <ConvertTool onSessionChange={onSessionChange} {...props} />
  </RomWeaverSettingsProvider>
);
const open = (props: ConvertToolProps = {}) => render(tree(props));
/** Holds a page drop the way the app does: it goes away once a form takes it. */
const Page = () => {
  const [pageDrop, setPageDrop] = useState<PageFileDrop | null>(null);
  dropOnPage = (...files) =>
    act(() => {
      dropCount += 1;
      setPageDrop({ files, id: dropCount, onConsumed: () => setPageDrop(null) });
    });
  return tree({ pageDrop });
};
let dropCount = 0;
let dropOnPage: (...files: File[]) => void;
const pick = (inputId: string, ...files: File[]) =>
  fireEvent.change(document.getElementById(inputId) as HTMLInputElement, { target: { files } });
const choose = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const shown = () =>
  ["ROMs and files", "Saves"].filter(
    (name) => screen.getByRole("button", { name }).getAttribute("aria-pressed") === "true",
  );
const cardsIn = (inputId: string) => {
  const form = document.getElementById(inputId)?.closest(".convert-tool > div");
  return [...(form?.querySelectorAll(".nm") ?? [])].map((card) => card.textContent);
};
const FILES_INPUT = "convert-input-picker";
const SAVES_INPUT = "save-converter-input-picker";

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("ConvertTool", () => {
  it("opens the converter the page's URL asks for, with one page heading", () => {
    open();
    expect(shown()).toEqual(["ROMs and files"]);
    expect(document.getElementById(SAVES_INPUT)).toBeNull();
    cleanup();

    const { rerender } = open({ entry: "saves" });
    expect(shown()).toEqual(["Saves"]);
    expect(screen.getByRole("heading", { level: 1, name: /between emulators and flashcarts/ })).toBeTruthy();
    rerender(tree({}));
    expect(shown()).toEqual(["ROMs and files"]);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("moves a save dropped on the page to the save converter once", () => {
    render(<Page />);
    dropOnPage(file("game.dsv"));
    expect(shown()).toEqual(["Saves"]);
    expect(cardsIn(SAVES_INPUT)).toEqual(["game.dsv"]);
    expect(cardsIn(FILES_INPUT)).toEqual([]);
    expect(onSessionChange).toHaveBeenLastCalledWith(true);

    dropOnPage(file("game.sav"));
    expect(cardsIn(SAVES_INPUT)).toEqual(["game.dsv", "game.sav"]);
  });

  it.each(["game.gcs", "game.max", "game.psu", "game.mcs", "game.duc", "card.raw"])(
    "moves the wrapped save %s to the save converter",
    (name) => {
      render(<Page />);
      dropOnPage(file(name));
      expect(shown()).toEqual(["Saves"]);
      expect(cardsIn(SAVES_INPUT)).toEqual([name]);
    },
  );

  it("does not stage a handed-over drop again while the page still holds it", () => {
    const pageDrop = { files: [file("game.sav")], id: 1 };
    const { rerender } = render(tree({ pageDrop }));
    rerender(tree({ pageDrop }));
    expect(cardsIn(SAVES_INPUT)).toEqual(["game.sav"]);
  });

  it("moves a ROM or patch added under Saves to the file converter", () => {
    open({ entry: "saves" });
    pick(SAVES_INPUT, file("game.iso"));
    expect(shown()).toEqual(["ROMs and files"]);
    expect(cardsIn(FILES_INPUT)).toEqual(["game.iso"]);
    expect(cardsIn(SAVES_INPUT)).toEqual([]);
  });

  it("keeps files where they were added when their kind is mixed or unknown", () => {
    open();
    pick(FILES_INPUT, file("game.sav"), file("game.nes"));
    expect(shown()).toEqual(["ROMs and files"]);
    expect(cardsIn(FILES_INPUT)).toEqual(["game.sav", "game.nes"]);
    cleanup();

    open({ entry: "saves" });
    pick(SAVES_INPUT, file("backup.xyz"));
    expect(cardsIn(SAVES_INPUT)).toEqual(["backup.xyz"]);
  });

  it("keeps later files with the ones already added", () => {
    open();
    pick(FILES_INPUT, file("game.nes"));
    pick(FILES_INPUT, file("game.sav"));
    expect(cardsIn(FILES_INPUT)).toEqual(["game.nes", "game.sav"]);
  });

  it("stays on the converter the visitor picked, and keeps the other one's files", () => {
    open({ entry: "saves" });
    pick(SAVES_INPUT, file("game.srm"));
    choose("ROMs and files");
    pick(FILES_INPUT, file("game.sav"));
    expect(shown()).toEqual(["ROMs and files"]);
    expect(cardsIn(FILES_INPUT)).toEqual(["game.sav"]);
    choose("Saves");
    expect(cardsIn(SAVES_INPUT)).toEqual(["game.srm"]);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it.each([
    ["before the save converter has opened", () => pick(FILES_INPUT, file("game.nes"))],
    [
      "after the visitor picked the other converter",
      () => {
        choose("Saves");
        choose("ROMs and files");
        pick(FILES_INPUT, file("game.nes"));
      },
    ],
  ])("takes a drop that names the save converter %s", (_label, arrange) => {
    const { rerender } = open();
    arrange();
    const onConsumed = vi.fn();
    rerender(tree({ pageDrop: { convertMode: "saves", files: [file("game.sav")], id: 1, onConsumed } }));
    expect(shown()).toEqual(["Saves"]);
    expect(cardsIn(SAVES_INPUT)).toEqual(["game.sav"]);
    expect(cardsIn(FILES_INPUT)).toEqual(["game.nes"]);
    expect(onConsumed).toHaveBeenCalledTimes(1);
  });

  it("sends page drops to the save converter while it shows", () => {
    render(<Page />);
    choose("Saves");
    dropOnPage(file("game.dsv"));
    expect(cardsIn(SAVES_INPUT)).toEqual(["game.dsv"]);
    expect(cardsIn(FILES_INPUT)).toEqual([]);
    expect(onSessionChange).toHaveBeenLastCalledWith(true);
  });
});
