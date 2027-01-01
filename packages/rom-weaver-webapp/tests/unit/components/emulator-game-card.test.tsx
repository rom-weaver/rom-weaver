// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EmulatorGameCard } from "../../../src/public/react/emulator-game-card.tsx";
import { PlayerHeading } from "../../../src/public/react/emulator-player-title.tsx";
import type { EmulatorSessionEntry } from "../../../src/public/react/emulator-session-store.ts";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";

const SHA1 = "a".repeat(40);
const DISC_BYTES = 65 * 1024 * 1024;

const mocks = vi.hoisted(() => ({
  identifyRom: vi.fn(),
  lookupExpectedRom: vi.fn(),
  readSaveTime: vi.fn(),
}));
vi.mock("../../../src/platform/browser/browser-api.ts", () => ({ identifyRom: mocks.identifyRom }));
vi.mock("../../../src/lib/apply/expected-rom-lookup.ts", () => ({ lookupExpectedRom: mocks.lookupExpectedRom }));
vi.mock("../../../src/storage/browser/emulator-saves.ts", () => ({
  getRunningSaveId: (saveId: string) => saveId,
  readEmulatorRecentSaveTime: mocks.readSaveTime,
}));

const match = {
  algorithm: "sha1",
  database: "No-Intro",
  expectedComponents: [{ crc32: "12345678", ordinal: 0, role: "rom", sha1: SHA1, size: 16 }],
  name: "Example Game (USA)",
  platform: "Nintendo Entertainment System",
  variant: "raw",
};

const candidate = (overrides: object = {}) => ({
  checksums: { crc32: "12345678", md5: "b".repeat(32), sha1: SHA1 },
  checksumVariants: [],
  matches: [match],
  path: "dump.nes",
  sizeBytes: 16,
  status: "matched",
  ...overrides,
});

const game = (overrides: Partial<EmulatorSessionEntry> = {}): EmulatorSessionEntry => ({
  blob: new Blob(["game"]),
  checksum: SHA1,
  core: "nes",
  fileName: "dump.nes",
  id: "game",
  platform: "Nintendo Entertainment System",
  sizeBytes: 4,
  source: "local",
  ...overrides,
});

const largeBlob = () => {
  const blob = new Blob(["disc"]);
  Object.defineProperty(blob, "size", { value: DISC_BYTES });
  return blob;
};

const show = (entry: EmulatorSessionEntry, settings: { detailedViewEnabled?: boolean } = {}) =>
  render(
    <RomWeaverSettingsProvider settings={settings}>
      <EmulatorGameCard game={entry} saveAgeSlotRef={() => undefined} />
    </RomWeaverSettingsProvider>,
  );
const shownName = () => document.querySelector(".emulator-game-card .nm")?.textContent;
const checks = () => screen.getByRole("button", { name: /^Properties/ });
const copyButton = (name: string) => screen.queryByRole("button", { name });

beforeEach(() => {
  mocks.identifyRom.mockReset().mockResolvedValue({ candidates: [candidate()] });
  mocks.lookupExpectedRom.mockReset().mockResolvedValue(undefined);
  mocks.readSaveTime.mockReset().mockResolvedValue(undefined);
});

afterEach(cleanup);

describe("the game card", () => {
  it("shows the file name at once, then the title the databases give the game", async () => {
    show(game());
    expect(shownName()).toBe("dump");
    await waitFor(() => expect(shownName()).toBe("Example Game (USA)"));
    expect(document.querySelector(".emulator-game-card.ok")).toBeTruthy();
    expect(checks().textContent).toContain("NES");
    expect(mocks.lookupExpectedRom).not.toHaveBeenCalled();
  });

  it("keeps Properties closed, and open once opened while the game is still being identified", async () => {
    let finish: (result: object) => void = () => undefined;
    mocks.identifyRom.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    show(game());
    expect(checks().getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(checks());
    expect(copyButton(`Copy SHA-1 ${SHA1}`)).toBeTruthy();
    checks().focus();
    finish({ candidates: [candidate()] });
    await waitFor(() => expect(copyButton("Copy CRC32 12345678")).toBeTruthy());
    expect(checks().getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(checks());
  });

  it("keeps the file name of a game that no database lists, with its checksums", async () => {
    mocks.identifyRom.mockResolvedValue({ candidates: [candidate({ matches: [], status: "unknown" })] });
    show(game());
    fireEvent.click(checks());
    await waitFor(() => expect(copyButton("Copy CRC32 12345678")).toBeTruthy());
    expect(shownName()).toBe("dump");
    expect(document.querySelector(".emulator-game-card.ok")).toBeNull();
  });

  it("names the game after the entry that was loaded, not the first one in its archive", async () => {
    const other = candidate({
      checksums: { sha1: "c".repeat(40) },
      matches: [{ ...match, name: "Other Game (USA)" }],
    });
    mocks.identifyRom.mockResolvedValue({ candidates: [other, candidate()] });
    show(game());
    await waitFor(() => expect(shownName()).toBe("Example Game (USA)"));
  });

  it("looks a small game up by its SHA-1 when no entry read from it has that SHA-1", async () => {
    mocks.identifyRom.mockResolvedValue({ candidates: [candidate({ checksums: { sha1: "c".repeat(40) } })] });
    mocks.lookupExpectedRom.mockResolvedValue({
      matches: [{ ...match, name: "Found By SHA-1 (USA)" }],
      status: "matched",
    });
    show(game());
    await waitFor(() => expect(shownName()).toBe("Found By SHA-1 (USA)"));
  });

  it("leaves the system to the Identify drawer in Detailed view", () => {
    show(game({ fileName: "game.chd", platform: "Sony PlayStation", saveIds: async () => [SHA1] }), {
      detailedViewEnabled: true,
    });
    expect(checks().textContent).not.toContain("PSX");
    expect(screen.getByRole("button", { name: /^Identify/ }).textContent).toContain("PSX");
  });

  it("looks a large game up by its SHA-1, without reading it again", async () => {
    mocks.lookupExpectedRom.mockResolvedValue({ matches: [match], status: "matched" });
    show(game({ blob: largeBlob(), fileName: "game.iso" }));
    await waitFor(() => expect(shownName()).toBe("Example Game (USA)"));
    expect(mocks.identifyRom).not.toHaveBeenCalled();
    expect(mocks.lookupExpectedRom.mock.calls[0]?.[0]).toEqual({ checksums: { sha1: SHA1 } });
  });

  it("shows a shared disc's save ID as such and never looks it up", async () => {
    show(game({ fileName: "game.chd", platform: "Sony PlayStation", saveIds: async () => [SHA1] }));
    fireEvent.click(checks());
    expect(copyButton(`Copy Save ID ${SHA1}`)).toBeTruthy();
    expect(screen.queryByText("SHA-1")).toBeNull();
    expect(mocks.identifyRom).not.toHaveBeenCalled();
    expect(mocks.lookupExpectedRom).not.toHaveBeenCalled();
  });

  it("still names the game when the lookup fails", async () => {
    mocks.identifyRom.mockRejectedValue(new Error("offline"));
    show(game());
    await waitFor(() => expect(checks().textContent).not.toContain("Identifying"));
    expect(shownName()).toBe("dump");
    fireEvent.click(checks());
    expect(copyButton(`Copy SHA-1 ${SHA1}`)).toBeTruthy();
  });
});

describe("the save age", () => {
  const heading = (fullscreen: boolean, slot: HTMLElement, onOpenSaves = vi.fn()) => (
    <RomWeaverSettingsProvider settings={{}}>
      <PlayerHeading
        fullscreen={fullscreen}
        hasSaveList
        onOpenSaves={onOpenSaves}
        saveAgeSlot={slot}
        saveId={SHA1}
        system="NES"
        title="dump.nes"
      />
    </RomWeaverSettingsProvider>
  );
  const addSlot = () => document.body.appendChild(document.createElement("span"));

  it("opens the saves from the game card, and leaves the player without a title of its own", async () => {
    mocks.readSaveTime.mockResolvedValue(Date.now() - 120_000);
    const slot = addSlot();
    const onOpenSaves = vi.fn();
    render(heading(false, slot, onOpenSaves));
    await waitFor(() => expect(slot.querySelector("button")?.textContent).toMatch(/^Saved 2 min/));
    fireEvent.click(slot.querySelector("button") as HTMLElement);
    expect(onOpenSaves).toHaveBeenCalledOnce();
    expect(document.querySelector(".emulator-player-title")).toBeNull();
    slot.remove();
  });

  it("moves to the player's title in fullscreen, where the card is out of view", async () => {
    mocks.readSaveTime.mockResolvedValue(Date.now() - 120_000);
    const slot = addSlot();
    render(heading(true, slot));
    await waitFor(() => expect(document.querySelector(".emulator-player-title .emulator-save-age")).toBeTruthy());
    expect(screen.getByText("dump.nes", { selector: ".emulator-player-title b" })).toBeTruthy();
    expect(slot.childElementCount).toBe(0);
    slot.remove();
  });
});
