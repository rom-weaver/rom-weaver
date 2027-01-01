// @vitest-environment happy-dom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import type { ConversionDestination, DropEntry } from "../../src/public/react/drop-destination.ts";
import { DropRouteDialog } from "../../src/webapp/components/drop-route-dialog.tsx";
import type { WebappView } from "../../src/webapp/webapp-state-types.ts";

/** The menu names that the app passes in, for the tools these tests look up by name. */
const TOOL_NAMES: Partial<Record<WebappView, string>> = {
  creator: "Create Patch",
  patcher: "Apply Patches",
  test: "ROM Emulator",
  trim: "Trim ROM",
  weave: "Weave Patches",
};

const files = (...names: string[]) => names.map((name) => new File(["x"], name));

const renderDialog = (
  from: WebappView,
  dropped: File[],
  {
    conversion,
    entries,
    wrongPage,
  }: { conversion?: ConversionDestination; entries?: DropEntry[]; wrongPage?: boolean } = {},
) => {
  const delivered: { files: string[]; view: WebappView }[] = [];
  render(
    <RomWeaverSettingsProvider settings={{ language: "en" }}>
      <DropRouteDialog
        labelFor={(view) => TOOL_NAMES[view] ?? view}
        onCancel={() => undefined}
        onDeliver={(view, chosen) => delivered.push({ files: chosen.map((file) => file.name), view })}
        request={{ chooseDestination: wrongPage, conversion, entries, files: dropped, from, id: 1, wrongPage }}
      />
    </RomWeaverSettingsProvider>,
  );
  return delivered;
};

/** The chooser's rows, top to bottom. */
const choices = () => [...document.querySelectorAll(".pick-name")].map((row) => row.textContent);

describe("DropRouteDialog", () => {
  it.each([
    ["Apply Patches", "patcher"],
    ["ROM Emulator", "test"],
    ["Weave Patches", "weave"],
  ])("delivers a packaged weave to %s", (label, view) => {
    const delivered = renderDialog("home", files("release.zip"), {
      entries: [{ name: "release.zip", archiveBucket: "patch", weave: true }],
    });
    expect(screen.getByText("What do you want to do with this weave?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(label) }));
    expect(delivered).toEqual([{ files: ["release.zip"], view }]);
  });

  it.each([
    ["game.chd", "extract"],
    ["game.iso", "compress"],
  ] as const)("puts Convert first for %s and opens the Convert page", (name, conversion) => {
    const delivered = renderDialog("home", files(name), { conversion });
    expect(screen.getByText("What do you want to do with this disc?")).toBeTruthy();
    expect(choices()).toEqual(["Convert", "Patch it", "Emulate", "Identify it"]);
    fireEvent.click(screen.getByRole("button", { name: /^Convert / }));
    expect(delivered).toEqual([{ files: [name], view: "convert" }]);
  });

  it("brings a cue sheet's tracks along to the page that was picked", () => {
    const delivered = renderDialog("home", files("game.cue", "game.bin"), { conversion: "compress" });
    expect(choices()).toEqual(["Convert", "Patch it", "Emulate"]);
    fireEvent.click(screen.getByRole("button", { name: /^Convert / }));
    expect(delivered).toEqual([{ files: ["game.cue", "game.bin"], view: "convert" }]);
  });

  it.each([
    ["Edit the save", "save-editor"],
    ["Convert the save", "convert"],
    ["Play with it", "test"],
  ] as const)("asks about a save dropped alone and sends %s to %s", (label, view) => {
    const delivered = renderDialog("home", files("game.sav"));
    expect(screen.getByText("What do you want to do with this save?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${label} `) }));
    expect(delivered).toEqual([{ files: ["game.sav"], view }]);
  });

  it("offers a playlist first for the discs of one game", () => {
    const names = ["Moon (Disc 1).chd", "Moon (Disc 2).chd"];
    const delivered = renderDialog("home", files(...names));
    expect(choices()).toEqual(["Make a playlist", "Make a patch"]);
    fireEvent.click(screen.getByRole("button", { name: /^Make a playlist / }));
    expect(delivered).toEqual([{ files: names, view: "playlist" }]);
  });

  it("offers no Convert choice for an ordinary ROM", () => {
    renderDialog("home", files("game.sfc"));
    expect(screen.queryByRole("button", { name: /^Convert/ })).toBeNull();
  });

  it("delivers every file when the picked page can use them all", () => {
    const delivered = renderDialog("home", files("game.sfc"));
    expect(screen.getByText("What do you want to do with this ROM?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Emulate/ }));
    expect(delivered).toEqual([{ files: ["game.sfc"], view: "test" }]);
  });

  it("names the destination page, not the row, after choosing to stay", () => {
    const delivered = renderDialog("trim", files("game.sfc", "hack.ips"));
    fireEvent.click(screen.getByRole("button", { name: /Stay on Trim ROM/ }));
    const submit = screen.getByRole("button", { name: "Open 1 file in Trim ROM" });
    expect(screen.queryByText(/Open .* in Stay on/)).toBeNull();
    fireEvent.click(submit);
    expect(delivered).toEqual([{ files: ["game.sfc"], view: "trim" }]);
  });

  it("re-checks the files a page uses when the visitor switches page", () => {
    const delivered = renderDialog("test", files("game.sfc", "fix.ips", "game.sav"));
    expect(screen.getByRole("button", { name: "Open 2 files in Apply Patches" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Stay on ROM Emulator/ }));
    fireEvent.click(screen.getByRole("button", { name: "Open 2 files in ROM Emulator" }));
    expect(delivered).toEqual([{ files: ["game.sfc", "game.sav"], view: "test" }]);
  });

  it("delivers all ROM and patch files directly when Create can use the whole drop", () => {
    const delivered = renderDialog("home", files("original.sfc", "my-hack.sfc", "fix.ips"));
    fireEvent.click(screen.getByRole("button", { name: /^Create Patch / }));
    expect(delivered).toEqual([{ files: ["original.sfc", "my-hack.sfc", "fix.ips"], view: "creator" }]);
  });

  it("lets the visitor bring files the page would not use", () => {
    const delivered = renderDialog("home", files("original.sfc", "my-hack.sfc", "fix.ips", "game.sav"));
    expect(screen.getByRole("button", { name: "Create Patch", pressed: true })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open 3 files in Create Patch" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    fireEvent.click(screen.getByRole("button", { name: "Open 4 files in Create Patch" }));
    expect(delivered).toEqual([{ files: ["original.sfc", "my-hack.sfc", "fix.ips", "game.sav"], view: "creator" }]);
  });

  it("offers the landing page's jobs on a page that can't use a ROM, with staying last", () => {
    const delivered = renderDialog("extract", files("moon.gba"), { wrongPage: true });
    expect(screen.getByText("What do you want to do with this ROM?")).toBeTruthy();
    expect(screen.getByText("This page can't use this file.")).toBeTruthy();
    expect(choices()).toEqual(["Patch it", "Emulate", "Identify it", "Trim it", "Stay on extract"]);
    fireEvent.click(screen.getByRole("button", { name: /^Stay on extract / }));
    expect(delivered).toEqual([{ files: ["moon.gba"], view: "extract" }]);
  });

  it("never offers the page that can't use the file as a job", () => {
    renderDialog("identify", files("moon.sav"), { wrongPage: true });
    expect(choices()).toEqual(["Edit the save", "Convert the save", "Play with it", "Stay on identify"]);
  });

  it("asks before leaving a tool even when one other tool fits", () => {
    const delivered = renderDialog("identify", files("a.ips", "b.bps"), { wrongPage: true });
    expect(screen.getByText("Where should these go?")).toBeTruthy();
    expect(screen.getByText("This page can't use these files.")).toBeTruthy();
    expect(choices()).toEqual(["Apply Patches", "Stay on identify"]);
    fireEvent.click(screen.getByRole("button", { name: /^Apply Patches / }));
    expect(delivered).toEqual([{ files: ["a.ips", "b.bps"], view: "patcher" }]);
  });
});
