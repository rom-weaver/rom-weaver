// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlayerCheat, PlayerMenuData } from "../../../src/public/react/components/emulator-player-menu-script.ts";
import { CheatsEditor, needsValue } from "../../../src/public/react/emulator-menu-cheats.tsx";

const record = (id: string, description: string, rawCode: string | null) => ({ description, id, rawCode });

const found = vi.hoisted(() => ({ matched: true, setManualGameId: vi.fn() }));

vi.mock("../../../src/public/react/components/use-cheat-database-records.ts", () => ({
  useCheatDatabaseRecords: () => ({
    activeIndex: { entries: [] },
    entry: { cheatSystem: "nes", platform: "Nintendo Entertainment System" },
    game: found.matched && {
      cheats: [
        record("1", "Infinite lives", "SXIOPO"),
        record("2", "Start on any level", "00??"),
        record("3", "Handled by RetroArch", null),
      ],
      title: "Homebrew Game",
    },
    loadError: "",
    loading: false,
    manualGameId: "",
    match: { kind: found.matched ? "exact" : "none" },
    setManualGameId: found.setManualGameId,
    shard: { games: [{ id: "g1", regions: ["World"], revisions: [], title: "Homebrew Game" }] },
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
  found.matched = true;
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

  it("searches by name and code, and locks a code that needs a value", () => {
    start();
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: /Start on any level/ }).disabled).toBe(true);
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

  it("edits a custom cheat in place", () => {
    const send = start([{ code: "AAAA", enabled: true, name: "Speed", removable: true }]);
    fireEvent.click(screen.getByRole("button", { name: "Edit Speed" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Code" }), { target: { value: " BBBB " } });
    fireEvent.click(screen.getByRole("button", { name: "Save cheat" }));
    expect(send).toHaveBeenLastCalledWith("cheat-update", { code: "BBBB", index: 0, name: "Speed" });
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name" }).value).toBe("");
  });

  it("tells a placeholder from a Game Genie letter", () => {
    expect(needsValue("00??", "snes")).toBe(true);
    expect(needsValue("0100XXD1", "gameboy")).toBe(true);
    expect(needsValue("XXAPZL", "nes")).toBe(false);
    expect(needsValue("00FF:XX", "nes")).toBe(true);
    expect(needsValue("SXIOPO", "nes")).toBe(false);
  });
});
