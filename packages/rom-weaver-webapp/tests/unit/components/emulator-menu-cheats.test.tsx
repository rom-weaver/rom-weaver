// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlayerCheat, PlayerMenuData } from "../../../src/public/react/components/emulator-player-menu-script.ts";
import { CheatsEditor } from "../../../src/public/react/emulator-menu-cheats.tsx";

const record = (id: string, description: string, rawCode: string | null) => ({ description, id, rawCode });

const found = vi.hoisted(() => ({
  loaded: true,
  matched: true,
  supported: true,
  system: "nes",
  setManualGameId: vi.fn(),
}));

vi.mock("../../../src/public/react/components/use-cheat-database-records.ts", () => ({
  useCheatDatabaseRecords: () => ({
    activeIndex: { entries: [] },
    entry: found.supported ? { cheatSystem: found.system, platform: "Nintendo Entertainment System" } : undefined,
    game: found.matched && {
      cheats: [
        record("1", "Infinite lives", "SXIOPO"),
        record("2", "Start on any level", "AAAAAA"),
        record("3", "Handled by RetroArch", null),
        record("4", "", "SZLXYA"),
        record("5", "Very long code", "A".repeat(256)),
      ],
      title: "Homebrew Game",
    },
    loadError: "",
    loading: false,
    manualGameId: "",
    match: { kind: found.matched ? "exact" : "none" },
    setManualGameId: found.setManualGameId,
    shard: found.loaded
      ? { games: [{ id: "g1", regions: ["World"], revisions: [], title: "Homebrew Game" }] }
      : undefined,
  }),
}));

const rom = { checksum: "a".repeat(40), fileName: "game.nes" };

const start = (cheats: PlayerCheat[] = []) => {
  const send = vi.fn();
  const data = { cheats } as PlayerMenuData;
  render(<CheatsEditor data={data} rom={rom} send={send} />);
  return send;
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  found.setManualGameId.mockClear();
  found.loaded = true;
  found.matched = true;
  found.supported = true;
  found.system = "nes";
});

describe("player cheat database", () => {
  it("adds a database cheat when it is selected", () => {
    const send = start();
    expect(screen.getByText("Homebrew Game")).toBeTruthy();
    expect(screen.queryByText("Handled by RetroArch")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /Infinite lives/ }));
    expect(send).toHaveBeenLastCalledWith("cheat-add", { code: "SXIOPO", name: "Infinite lives" });
  });

  it("removes a listed database cheat when it is cleared", () => {
    const send = start([{ code: "SXIOPO", enabled: true, name: "Infinite lives", removable: true }]);
    const [, database] = screen.getAllByRole("checkbox", { name: /Infinite lives/ });
    fireEvent.click(database as HTMLElement);
    expect(send).toHaveBeenLastCalledWith("cheat-remove", 0);
  });

  it("switches a listed, disabled database cheat back on", () => {
    const send = start([{ code: "SXIOPO", enabled: false, name: "Infinite lives", removable: true }]);
    const [, database] = screen.getAllByRole("checkbox", { name: /Infinite lives/ });
    fireEvent.click(database as HTMLElement);
    expect(send).toHaveBeenLastCalledWith("cheat-toggle", { index: 0, value: true });
  });

  it("searches by name and code", () => {
    start();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "sxio" } });
    expect(screen.queryByRole("checkbox", { name: /Start on any level/ })).toBeNull();
    expect(screen.getByRole("checkbox", { name: /Infinite lives/ })).toBeTruthy();
  });

  it("asks for the game when the ROM matches none", () => {
    found.matched = false;
    start();
    expect(screen.getByText(/matches this ROM/)).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "g1" } });
    expect(found.setManualGameId).toHaveBeenLastCalledWith("g1");
  });

  const pick = (value: string) => fireEvent.change(screen.getByRole("combobox"), { target: { value } });
  const pickedKey = `rom-weaver-cheat-game:${rom.checksum}`;

  it("opens on the game picked before, once the database has loaded", () => {
    found.matched = false;
    start();
    pick("g1");
    cleanup();
    found.setManualGameId.mockClear();
    found.loaded = false;
    const data = { cheats: [] as PlayerCheat[] } as PlayerMenuData;
    const view = render(<CheatsEditor data={data} rom={rom} send={vi.fn()} />);
    expect(found.setManualGameId).not.toHaveBeenCalled();
    found.loaded = true;
    view.rerender(<CheatsEditor data={data} rom={rom} send={vi.fn()} />);
    expect(found.setManualGameId).toHaveBeenLastCalledWith("g1");
  });

  it("forgets the pick when the automatic match is chosen", () => {
    found.matched = false;
    localStorage.setItem(pickedKey, "g1");
    start();
    pick("g1");
    pick("");
    expect(localStorage.getItem(pickedKey)).toBeNull();
  });

  it.each([
    ["an exact match", true, "g1"],
    ["a game the database no longer has", false, "gone"],
  ])("does not restore a pick over %s", (_case, matched, saved) => {
    found.matched = matched;
    localStorage.setItem(pickedKey, saved);
    start();
    expect(found.setManualGameId).not.toHaveBeenCalled();
  });

  it("edits a custom cheat in place", () => {
    const send = start([{ code: "AAAA", enabled: true, name: "Speed", removable: true }]);
    fireEvent.click(screen.getByRole("button", { name: "Edit Speed" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Code" }), { target: { value: " BBBB " } });
    fireEvent.click(screen.getByRole("button", { name: "Save cheat" }));
    expect(send).toHaveBeenLastCalledWith("cheat-update", { code: "BBBB", index: 0, name: "Speed" });
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name" }).value).toBe("");
  });

  it("does not call cheats unsupported on a system without database records", () => {
    found.supported = false;
    start();
    expect(screen.getByText("No cheats available.")).toBeTruthy();
  });

  it.each([
    ["snes", false],
    ["genesis", false],
    ["nes", true],
  ])("lists a code over 255 characters on %s: %s", (system, listed) => {
    found.system = system;
    start();
    expect(screen.queryByRole("checkbox", { name: /Very long code/ }) !== null).toBe(listed);
  });

  it("names a record without a description by its code", () => {
    const send = start();
    fireEvent.click(screen.getByRole("checkbox", { name: /SZLXYA/ }));
    expect(send).toHaveBeenLastCalledWith("cheat-add", { code: "SZLXYA", name: "SZLXYA" });
  });
});
