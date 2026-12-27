import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import "../../src/webapp/design-system/index.css";
// deferred.css ships lazily in production (webapp.ts loads it at boot); the drawer
// surfaces the identify results live in come from it.
import "../../src/webapp/design-system/deferred.css";

/* The wasm ingest is exercised end to end in tests/wasm/rom-identify.test.mjs
   against synthetic packs. This file drives the four RESULT STATES through the
   real DOM and the real stylesheets, which is where the reporting bugs were. */
const { identifyHash, identifyRom } = vi.hoisted(() => ({ identifyHash: vi.fn(), identifyRom: vi.fn() }));
vi.mock("../../src/platform/browser/browser-api.ts", () => ({ identifyHash, identifyRom }));
// The checksum search is the shared expected-ROM lookup, not a file identify
// run, so it answers through the identify-data seam both pages use.
const { lookupExpectedRom, searchExpectedRomByName, searchExpectedRomTitles } = vi.hoisted(() => ({
  lookupExpectedRom: vi.fn(),
  searchExpectedRomByName: vi.fn(),
  searchExpectedRomTitles: vi.fn(),
}));
vi.mock("../../src/lib/apply/expected-rom-lookup.ts", () => ({
  lookupExpectedRom,
  searchExpectedRomByName,
  searchExpectedRomTitles,
}));

const { IdentifyForm } = await import("../../src/webapp/components/identify-form.tsx");

const LONG_TITLE =
  "Legend of the Extremely Long Cartridge Dump Name Which Keeps Going (USA, Europe, Australia) (Rev 2) (Virtual Console)";

const gbaMatch = (name) => ({
  algorithm: "crc32",
  database: "nintendo-game-boy-advance.pack",
  name,
  platform: "Nintendo - Game Boy Advance",
  provenance: [{ source: "opengood", sourceName: "SnowflakePowered/opengood" }],
  variant: "raw",
});

const candidate = (path, status, matches = []) => ({
  checksums: { crc32: "abcd1234", md5: "0".repeat(32), sha1: "1".repeat(40) },
  checksumVariants: [],
  matches,
  path,
  status,
});

let root;
let host;

const settle = () => new Promise((resolve) => globalThis.setTimeout(resolve, 40));
const waitFor = (predicate) => vi.waitUntil(predicate, { interval: 25, timeout: 5000 });
const waitForText = async (text) => {
  try {
    await waitFor(() => host.textContent.includes(text));
  } catch (error) {
    throw new Error(`waiting for "${text}" timed out; DOM read: ${host.textContent}`, { cause: error });
  }
};
const buttonMatching = (pattern) =>
  [...host.querySelectorAll("button")].find((button) => pattern.test(button.textContent));
const submitSearch = () => {
  host.querySelector(".identify-search")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
};

const mountIdentifyForm = async () => {
  host = document.createElement("div");
  host.className = "rw-app";
  document.body.append(host);
  root = createRoot(host);
  root.render(
    createElement(
      RomWeaverSettingsProvider,
      { settings: { detailedViewEnabled: true } },
      createElement(IdentifyForm, {}),
    ),
  );
  await waitFor(() => host.querySelector("#identify-input-picker"));
};

const selectRom = async (fileName = "game.gba") => {
  // The expectation step mounts its own compact picker in place of the hero.
  const input = host.querySelector("#identify-input-picker, #identify-container-expected-picker");
  const transfer = new DataTransfer();
  transfer.items.add(new File([new Uint8Array([1, 2, 3, 4])], fileName));
  input.files = transfer.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await waitForText(fileName);
};

// Staging a ROM starts identification on its own; this only waits it out.
const runIdentify = async () => {
  await settle();
};

const openDrawers = async () => {
  for (const button of host.querySelectorAll("button")) {
    if (/Identify|Checksums/.test(button.textContent) && button.getAttribute("aria-expanded") === "false") {
      button.click();
    }
  }
  await settle();
};

beforeEach(async () => {
  await page.viewport(1280, 900);
  document.body.innerHTML = "";
  identifyHash.mockReset();
  identifyRom.mockReset();
  lookupExpectedRom.mockReset();
  searchExpectedRomByName.mockReset();
  searchExpectedRomTitles.mockReset();
});

afterEach(() => {
  root?.unmount();
  host?.remove();
});

test("a matched ROM shows its title, its evidence, and a colour-free identified marker", async () => {
  identifyRom.mockResolvedValue({
    candidates: [candidate("game.gba", "matched", [gbaMatch("Metroid Fusion (USA)")])],
    input: "game.gba",
    status: "matched",
  });
  await mountIdentifyForm();
  await selectRom();
  await runIdentify();
  await waitForText("Metroid Fusion (USA)");

  // The state reads without colour: a glyph plus a word, both in the DOM.
  expect(host.querySelector(".identify-state").textContent).toContain("Identified");
  expect(host.querySelector(".identify-state").textContent).toContain("✓");
  expect(host.querySelector(".card.ok")).not.toBeNull();

  await openDrawers();
  const evidence = host.querySelector(".identify-drawer-evidence").textContent;
  expect(evidence).toContain("GBA");
  expect(evidence).toContain("CRC32");
  expect(evidence).toContain("raw");
  // The record's own provenance names the source; the pack file name is not a
  // source and never reaches the drawer.
  expect(evidence).toContain("OpenGood");
  expect(evidence).not.toContain(".pack");
  expect(evidence).not.toContain("SnowflakePowered");
  expect(host.textContent).toContain("abcd1234");
});

test("an unknown ROM reports one calm no-match notice, never an error or failure", async () => {
  identifyRom.mockResolvedValue({
    candidates: [candidate("homebrew.gba", "unknown")],
    input: "homebrew.gba",
    status: "unknown",
  });
  await mountIdentifyForm();
  await selectRom("homebrew.gba");
  await runIdentify();
  await waitForText("Unknown does not mean corrupt");

  expect(host.textContent).toContain("homebrew, modified, or an unlisted revision");
  expect(host.textContent).not.toContain("Identification data could not be loaded");
  expect(host.textContent).not.toContain("Identification unavailable");
  // One neutral info notice: no error notice, no extra chip or card line.
  expect(host.querySelector(".notice.info")).not.toBeNull();
  expect(host.querySelector(".notice.error")).toBeNull();
  expect(host.querySelector(".identify-state")).toBeNull();
  expect(host.querySelector(".identify-unknown-lead")).toBeNull();
  expect(host.textContent).not.toContain("No checksum match");
  expect(host.textContent).not.toContain("Unidentified");
  expect(host.querySelector(".notice.info a").getAttribute("href")).toContain("docs/identify-roms-browser");
  // Checksums open on their own: they are all a no-match result can still offer.
  expect(host.textContent).toContain("abcd1234");
});

test("several dropped ROMs are each identified and get their own card", async () => {
  identifyRom.mockImplementation(async (file) => ({
    candidates: [
      candidate(file.name, file.name === "metroid.gba" ? "matched" : "ambiguous", [gbaMatch(`${file.name} title`)]),
    ],
    input: file.name,
    status: file.name === "metroid.gba" ? "matched" : "ambiguous",
  }));
  await mountIdentifyForm();
  const input = host.querySelector("#identify-input-picker");
  expect(input.multiple).toBe(true);
  const transfer = new DataTransfer();
  transfer.items.add(new File([new Uint8Array([1])], "metroid.gba"));
  transfer.items.add(new File([new Uint8Array([2])], "twin.gba"));
  input.files = transfer.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await waitForText("metroid.gba title");
  await waitForText("twin.gba title");

  expect(identifyRom).toHaveBeenCalledTimes(2);
  expect(host.querySelectorAll(".workflow-file-list > *")).toHaveLength(2);
});

test("a dropped ROM and a checksum search both show the match's hack links", async () => {
  // The lookups leave the links out unless the page asks for them.
  const matchesFor = (options, url) => [
    {
      ...gbaMatch("Tetris (World) (Rev 1)"),
      ...(options.includeHackLinks
        ? { hackLinks: [{ kind: "direct", label: "Tetris: hacks", site: "Site", url }] }
        : {}),
    },
  ];
  const checksumUrl = "https://example.com/checksum";
  const fileUrl = "https://example.com/file";
  const isLinked = (url) => host.querySelector(`a[href="${url}"]`) !== null;
  lookupExpectedRom.mockImplementation(async (_checks, options) => ({
    matches: matchesFor(options, checksumUrl),
    status: "matched",
  }));
  identifyRom.mockImplementation(async (file, _name, options) => ({
    candidates: [candidate(file.name, "matched", matchesFor(options, fileUrl))],
    input: file.name,
    status: "matched",
  }));
  await mountIdentifyForm();
  setHashInput("3610A686");
  submitSearch();
  await chooseRelease("Tetris (World) (Rev 1)");
  await waitFor(() => isLinked(checksumUrl));

  const input = host.querySelector("#identify-input-picker");
  const transfer = new DataTransfer();
  transfer.items.add(new File([new Uint8Array([1])], "tetris.gba"));
  input.files = transfer.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => isLinked(fileUrl));
});

test("several unknown ROMs each show one calm no-match notice and no error", async () => {
  identifyRom.mockImplementation(async (file) => ({
    candidates: [candidate(file.name, "unknown")],
    input: file.name,
    status: "unknown",
  }));
  await mountIdentifyForm();
  const input = host.querySelector("#identify-input-picker");
  const transfer = new DataTransfer();
  transfer.items.add(new File([new Uint8Array([1])], "one.gba"));
  transfer.items.add(new File([new Uint8Array([2])], "two.gba"));
  input.files = transfer.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => host.querySelectorAll(".notice.info").length === 2);

  expect(host.querySelectorAll(".workflow-file-list > *")).toHaveLength(2);
  expect(host.querySelector(".notice.error")).toBeNull();
  expect(host.querySelector(".identify-state")).toBeNull();
  expect(host.textContent).not.toContain("No checksum match");
  for (const card of host.querySelectorAll(".workflow-file-list > *")) {
    expect(card.querySelectorAll(".notice.info")).toHaveLength(1);
  }
});

test("a cancelled identification can be retried", async () => {
  identifyRom.mockImplementationOnce(() => new Promise(() => undefined));
  await mountIdentifyForm();
  await selectRom("later.gba");
  const cancel = () => host.querySelector('[aria-label="Cancel identification"]');
  await waitFor(cancel);
  cancel().click();
  await waitFor(() => buttonMatching(/Retry identification/));

  identifyRom.mockResolvedValue({
    candidates: [candidate("later.gba", "matched", [gbaMatch("Later Game (USA)")])],
    input: "later.gba",
    status: "matched",
  });
  buttonMatching(/Retry identification/).click();
  await waitForText("Later Game (USA)");
  expect(identifyRom).toHaveBeenCalledTimes(2);
});

test("an ambiguous ROM names the count and lists every candidate", async () => {
  identifyRom.mockResolvedValue({
    candidates: [candidate("twin.gba", "ambiguous", [gbaMatch("Twin Game (USA)"), gbaMatch("Twin Game (Europe)")])],
    input: "twin.gba",
    status: "ambiguous",
  });
  await mountIdentifyForm();
  await selectRom("twin.gba");
  await runIdentify();
  await waitForText("2 possible matches");

  expect(host.textContent).toContain("Twin Game (USA)");
  expect(host.textContent).toContain("Twin Game (Europe)");
  expect(host.querySelector(".identify-state").textContent).toContain("Possible match");
  expect(host.textContent).not.toContain("ROM identified");
  expect(host.querySelector(".card.warn")).not.toBeNull();
});

test("a matched ROM stays visible beside a ROM whose identify data is unavailable", async () => {
  identifyRom.mockResolvedValue({
    candidates: [
      candidate("known.gba", "matched", [gbaMatch("Metroid Fusion (USA)")]),
      candidate("mystery.sg", "unavailable"),
    ],
    input: "pair.zip",
    status: "matched",
    unavailableReason: "Optional ROM identify pack is not available offline: Sega - SG-1000",
  });
  await mountIdentifyForm();
  await selectRom();
  await runIdentify();
  await waitForText("Metroid Fusion (USA)");

  expect(host.querySelector(".identify-state").textContent).toContain("Identified");
  expect(host.textContent).toContain(
    "The identification data for this ROM is not available on this device, so it was not classified.",
  );
  expect(host.textContent).not.toContain("Identification data could not be loaded");

  // Retry runs the archive again so the missing ROM can be classified once its data loads.
  const calls = identifyRom.mock.calls.length;
  await page.getByRole("button", { name: "Retry identification" }).click();
  await waitFor(() => identifyRom.mock.calls.length > calls);
});

test("an unloadable database reports unavailable, and the retry succeeds", async () => {
  identifyRom
    .mockResolvedValueOnce({
      candidates: [candidate("game.gba", "unavailable")],
      input: "game.gba",
      status: "unavailable",
      unavailableReason: "ROM identify index request failed with HTTP 503",
    })
    .mockResolvedValueOnce({
      candidates: [candidate("game.gba", "matched", [gbaMatch("Metroid Fusion (USA)")])],
      input: "game.gba",
      status: "matched",
    });
  await mountIdentifyForm();
  await selectRom();
  await runIdentify();
  await waitForText("Identification data could not be loaded.");

  expect(host.textContent).toContain("Your ROM was not classified.");
  // It must not read as a verdict about the ROM.
  expect(host.textContent).not.toContain("No exact title match found");
  expect(host.textContent).not.toContain("No title in the local database matched");

  buttonMatching(/Retry identification/).click();
  await waitForText("Metroid Fusion (USA)");
  expect(host.textContent).not.toContain("Identification data could not be loaded");
});

test("a multi-ROM archive reports every member instead of one arbitrary winner", async () => {
  identifyRom.mockResolvedValue({
    archiveName: "collection.zip",
    candidates: [
      candidate("Games/GBA/Metroid Fusion (USA).gba", "matched", [gbaMatch("Metroid Fusion (USA)")]),
      candidate("Games/GBA/Twin Game.gba", "ambiguous", [gbaMatch("Twin Game (USA)"), gbaMatch("Twin Game (Europe)")]),
      candidate("Games/GBA/homebrew.gba", "unknown"),
    ],
    input: "collection.zip",
    status: "ambiguous",
  });
  await mountIdentifyForm();
  await selectRom("collection.zip");
  await runIdentify();
  await waitForText("Games/GBA/Metroid Fusion (USA).gba");

  // Every member is identified on the staged ROM card; the archive itself is
  // not listed as its own row.
  expect(host.textContent).not.toContain("Archive:");
  expect(host.textContent).toContain("Games/GBA/homebrew.gba");
  expect(host.querySelectorAll(".identify-member")).toHaveLength(3);
});

test("a late result from a replaced file cannot repopulate the form", async () => {
  let resolveFirst;
  identifyRom.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveFirst = resolve;
      }),
  );
  await mountIdentifyForm();
  await selectRom("first.gba");
  await runIdentify();
  await waitForText("Identifying first.gba");

  // Replace the file mid-run, then let the stale operation finish.
  await selectRom("second.gba");
  resolveFirst({
    candidates: [candidate("first.gba", "matched", [gbaMatch("Stale Game (USA)")])],
    input: "first.gba",
    status: "matched",
  });
  await settle();
  await settle();

  expect(host.textContent).not.toContain("Stale Game (USA)");
  expect(host.textContent).toContain("second.gba");
});

for (const [width, height] of [
  [390, 844],
  [320, 640],
]) {
  test(`result states stay readable and never scroll sideways at ${width}x${height}`, async () => {
    identifyRom.mockResolvedValue({
      archiveName: "collection.zip",
      candidates: [
        candidate("Games/GBA/Some Very Deeply Nested Folder Name/Long.gba", "matched", [gbaMatch(LONG_TITLE)]),
      ],
      input: "collection.zip",
      status: "matched",
    });
    await page.viewport(width, height);
    await mountIdentifyForm();
    await selectRom("collection.zip");
    await runIdentify();
    await waitForText(LONG_TITLE);
    await openDrawers();

    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(document.documentElement.clientWidth);
    expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth + 1);
    // The deep member path stays inside the card too.
    for (const value of host.querySelectorAll(".identify-member")) {
      expect(value.scrollWidth).toBeLessThanOrEqual(value.clientWidth + 1);
    }
  });
}

const setHashInput = (value) => {
  const input = host.querySelector(".identify-search-input");
  const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

const chooseRelease = async (name) => {
  await waitFor(() =>
    [...host.querySelectorAll(".identify-search-result-btn")].find((button) => button.textContent.includes(name)),
  );
  [...host.querySelectorAll(".identify-search-result-btn")].find((button) => button.textContent.includes(name)).click();
};

test("an empty form shows the ghost steps next to the ROM search", async () => {
  await mountIdentifyForm();
  expect(host.querySelector(".ghost-steps")).not.toBeNull();
  expect(host.querySelector(".identify-search-input")).not.toBeNull();
  expect(host.querySelector(".identify-search-label")?.textContent).toBe("Identify by checksum or game name");
});

test("the sample checksum searches and opens a match without a ROM", async () => {
  lookupExpectedRom.mockResolvedValue({ matches: [gbaMatch("Tetris (World) (Rev 1)")], status: "matched" });
  await mountIdentifyForm();
  await page.getByRole("button", { name: "Try a checksum lookup" }).click();
  await waitFor(() => lookupExpectedRom.mock.calls.length > 0);
  expect(host.querySelector(".identify-search-input").value).toBe("46df91ad");
  expect(lookupExpectedRom).toHaveBeenCalledWith({ checksums: { crc32: "46df91ad" } }, expect.anything());
  expect(identifyRom).not.toHaveBeenCalled();
  await chooseRelease("Tetris (World) (Rev 1)");
  await waitFor(() => host.querySelector("#identify-container-expected-rom"));
  expect(buttonMatching(/Try a checksum lookup/)).toBeUndefined();
});

test("a pasted checksum raises the expected-ROM card without a file", async () => {
  lookupExpectedRom.mockResolvedValue({ matches: [gbaMatch("Metroid Fusion (USA)")], status: "matched" });
  await mountIdentifyForm();
  setHashInput("3610A686");
  submitSearch();
  await chooseRelease("Metroid Fusion (USA)");
  await waitFor(() => host.querySelector("#identify-container-expected-rom"));

  expect(lookupExpectedRom).toHaveBeenCalledWith({ checksums: { crc32: "3610a686" } }, expect.anything());
  const card = host.querySelector("#identify-container-expected-rom");
  expect(card).not.toBeNull();
  expect(card.textContent).toContain("Found by checksum - add the ROM to verify it");
  // The database fills the card out under ONE Expected head that names it.
  expect(card.querySelector(".ck-head-note").textContent).toContain("your checksum");
  // The step opens for the optional ROM, so the ghost steps step aside.
  expect(host.querySelector(".ghost-steps")).toBeNull();
  expect(host.textContent).toContain("Add the ROM to verify it");
});

test("a multi-component identified ROM fills every expected check group", async () => {
  lookupExpectedRom.mockResolvedValue({
    matches: [
      {
        ...gbaMatch("Disc Game (USA)"),
        expectedComponents: [
          { crc32: "11111111", filename: "disc (Track 1).bin", ordinal: 0, role: "data_track", size: 2352 },
          { crc32: "22222222", filename: "disc (Track 2).bin", ordinal: 1, role: "audio_track", size: 4704 },
        ],
      },
    ],
    status: "matched",
  });
  await mountIdentifyForm();
  setHashInput("abcd1234");
  submitSearch();
  await chooseRelease("Disc Game (USA)");
  await waitFor(() => host.querySelector("#identify-container-expected-rom"));
  const card = host.querySelector("#identify-container-expected-rom");
  expect(card).not.toBeNull();

  expect(card.textContent).toContain("disc (Track 1).bin");
  expect(card.textContent).toContain("11111111");
  expect(card.textContent).toContain("2352");
  expect(card.textContent).toContain("disc (Track 2).bin");
  expect(card.textContent).toContain("22222222");
  expect(card.textContent).toContain("4704");
});

test("text that is not a checksum searches the titles, and no title is not an answer", async () => {
  searchExpectedRomTitles.mockResolvedValue({ status: "ok", titles: [] });
  await mountIdentifyForm();
  setHashInput("not-a-hash");
  submitSearch();
  await waitForText("No game in the identification data");

  expect(lookupExpectedRom).not.toHaveBeenCalled();
  expect(searchExpectedRomTitles).toHaveBeenCalledWith("not-a-hash", expect.anything());
  expect(host.querySelector(".identify-search-error")).not.toBeNull();
  // A non-answer never opens step 2: the hero and its ghost steps stay put.
  expect(host.querySelector(".ghost-steps")).not.toBeNull();
  expect(host.querySelector(".unified-drop-step--hero")).not.toBeNull();
});

test("reopening title results keeps the selected game visible", async () => {
  searchExpectedRomTitles.mockResolvedValue({
    status: "ok",
    titles: Array.from({ length: 50 }, (_, index) => ({
      name: `Game ${index}`,
      platform: "Nintendo - Game Boy Advance",
      slug: `game-${index}`,
    })),
  });
  await mountIdentifyForm();
  setHashInput("games");
  submitSearch();
  await waitFor(() => host.querySelectorAll('[role="option"]').length === 50);
  const input = host.querySelector(".identify-search-input");
  input.focus();
  const press = (key) => input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key }));
  const selectedVisible = () => {
    const selected = host.querySelector('[role="option"][aria-selected="true"]');
    const list = host.querySelector('[role="listbox"]');
    if (!(selected && list)) return false;
    const row = selected.getBoundingClientRect();
    const viewport = list.getBoundingClientRect();
    return row.top >= viewport.top - 1 && row.bottom <= viewport.bottom + 1;
  };

  press("ArrowUp");
  await waitFor(selectedVisible);
  expect(host.querySelector('[role="option"][aria-selected="true"]').textContent).toContain("Game 49");
  press("Escape");
  await waitFor(() => !host.querySelector('[role="listbox"]'));
  press("ArrowUp");
  await waitFor(() => host.querySelector('[role="listbox"]'));
  await waitFor(selectedVisible);
  expect(host.querySelector('[role="option"][aria-selected="true"]').textContent).toContain("Game 49");
});

test.each(["Pokemon Emerald", "Metroid Fusion"])(
  "an external title handoff reopens dismissed results for %s",
  async (nextTitle) => {
    const renderRequest = (id, name) => {
      searchExpectedRomByName.mockResolvedValue({ status: "matched", matches: [gbaMatch(`${name} (USA)`)] });
      root.render(
        createElement(
          RomWeaverSettingsProvider,
          { settings: { detailedViewEnabled: true } },
          createElement(IdentifyForm, {
            lookupRequest: {
              id,
              selection: {
                kind: "title",
                query: name,
                title: { name, platform: "Nintendo - Game Boy Advance", slug: "nintendo-game-boy-advance" },
              },
            },
          }),
        ),
      );
    };
    await mountIdentifyForm();
    renderRequest(1, "Metroid Fusion");
    await waitFor(() => host.querySelector('[role="option"]'));
    const input = host.querySelector('[role="combobox"]');
    input.focus();
    input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Escape" }));
    await waitFor(() => !host.querySelector('[role="listbox"]'));
    expect(input.value).toBe("Metroid Fusion");
    input.blur();

    renderRequest(2, nextTitle);
    // The handoff calls the search before React commits the new text. The call count alone can pass before the text renders.
    await waitFor(
      () =>
        searchExpectedRomByName.mock.calls.length === 2 &&
        !host.querySelector('[aria-busy="true"]') &&
        host.querySelector('[role="option"]')?.textContent.includes(`${nextTitle} (USA)`),
    );
    const nextInput = host.querySelector('[role="combobox"]');
    expect(nextInput.value).toBe(nextTitle);
    expect(nextInput.getAttribute("aria-expanded")).toBe("true");
    expect(host.querySelector('[role="option"]').textContent).toContain(`${nextTitle} (USA)`);
  },
);

test("a wrong-length checksum names the accepted lengths", async () => {
  await mountIdentifyForm();
  setHashInput("abc123abc123");
  submitSearch();
  await waitForText("40 (SHA-1)");

  expect(lookupExpectedRom).not.toHaveBeenCalled();
  expect(host.querySelector(".identify-search-error")).not.toBeNull();
});

test("staging a file keeps the expectation and verifies the ROM against it", async () => {
  lookupExpectedRom.mockResolvedValue({ matches: [gbaMatch("Metroid Fusion (USA)")], status: "matched" });
  identifyRom.mockResolvedValue({
    candidates: [candidate("other.gba", "matched", [gbaMatch("Metroid Fusion (USA)")])],
    input: "other.gba",
    status: "matched",
  });
  await mountIdentifyForm();
  // The staged candidate carries crc32 abcd1234, so this is the matching paste.
  setHashInput("abcd1234");
  submitSearch();
  await chooseRelease("Metroid Fusion (USA)");
  await waitFor(() => host.querySelector("#identify-container-expected-rom"));

  await selectRom("other.gba");
  await runIdentify();
  await openDrawers();
  // A staged ROM answers step 1, so the search steps aside the way it does on
  // apply; the expectation it found survives as Expected rows on the card.
  expect(host.querySelector(".identify-search-input")).toBeNull();
  await waitFor(() => host.querySelector("#rom-weaver-rom-expected-checks"));
  expect(host.querySelector(".card.ok")).not.toBeNull();
});

test("a staged ROM that misses the pasted checksum faults the step", async () => {
  lookupExpectedRom.mockResolvedValue({ matches: [gbaMatch("Metroid Fusion (USA)")], status: "matched" });
  identifyRom.mockResolvedValue({
    candidates: [candidate("other.gba", "matched", [gbaMatch("Metroid Fusion (USA)")])],
    input: "other.gba",
    status: "matched",
  });
  await mountIdentifyForm();
  setHashInput("deadbeef");
  submitSearch();
  await chooseRelease("Metroid Fusion (USA)");
  await waitFor(() => host.querySelector("#identify-container-expected-rom"));

  await selectRom("other.gba");
  await runIdentify();
  await waitFor(() => host.querySelector(".card.bad"));
  expect(host.querySelector(".card.bad")).not.toBeNull();
});

/* A record knows every algorithm and the exact size before a byte is hashed, so
   an identified ROM never has to show an empty check row - and a value nobody
   measured has to stay distinguishable from one that was. */
test("an identified ROM fills the rows the run did not compute from the record", async () => {
  identifyRom.mockResolvedValue({
    candidates: [
      {
        ...candidate("game.gba", "matched", [
          {
            ...gbaMatch("Metroid Fusion (USA)"),
            expectedComponents: [
              {
                crc32: "abcd1234",
                md5: "a".repeat(32),
                ordinal: 0,
                role: "rom",
                sha1: "b".repeat(40),
                size: 8388608,
              },
            ],
          },
        ]),
        checksums: { crc32: "abcd1234" },
      },
    ],
    input: "game.gba",
    status: "matched",
  });
  await mountIdentifyForm();
  await selectRom();
  await runIdentify();
  await waitForText("Metroid Fusion (USA)");
  await openDrawers();

  expect(host.textContent).toContain("a".repeat(32));
  expect(host.textContent).toContain("b".repeat(40));
  expect(host.textContent).toContain("8388608");
  // The measured CRC32 stays a measurement; only the three filled rows are
  // marked as the database's claim.
  const filled = [...host.querySelectorAll(".ck.ck-db")].map((row) => row.querySelector(".ck-k").textContent);
  expect(filled).toEqual(["BYTES", "MD5", "SHA-1"]);
});

/* A record matched through a transform describes the transformed bytes. Filling
   the base rows with it would claim the staged file hashes to values it does
   not have. */
test("a record matched through a transform fills that variant's group, not the base rows", async () => {
  identifyRom.mockResolvedValue({
    candidates: [
      {
        ...candidate("game.nes", "matched", [
          {
            ...gbaMatch("Headered Game (USA)"),
            expectedComponents: [{ md5: "c".repeat(32), ordinal: 0, role: "rom", size: 40960 }],
            variant: "remove-header",
          },
        ]),
        checksumVariants: [{ checksums: { crc32: "99887766" }, id: "remove-header", label: "Headerless" }],
        checksums: { crc32: "abcd1234" },
      },
    ],
    input: "game.nes",
    status: "matched",
  });
  await mountIdentifyForm();
  await selectRom("game.nes");
  await runIdentify();
  await waitForText("Headered Game (USA)");
  await openDrawers();

  const groups = [...host.querySelectorAll(".ck-group")];
  const headerless = groups.find((group) => group.textContent.includes("Headerless"));
  expect(headerless.textContent).toContain("c".repeat(32));
  // The record's size is part of the fill, and every filled row is marked.
  expect(headerless.textContent).toContain("40960");
  expect([...headerless.querySelectorAll(".ck.ck-db")].map((row) => row.querySelector(".ck-k").textContent)).toEqual([
    "BYTES",
    "MD5",
  ]);
  const unchanged = groups.find((group) => group.querySelector(".ck-group-head").textContent === "Unchanged");
  expect(unchanged.textContent).not.toContain("c".repeat(32));
  expect(unchanged.textContent).not.toContain("40960");
  expect(unchanged.querySelector(".ck.ck-db")).toBeNull();
});

/* A partial match means a required component did not match, or the artifact
   carries components the record does not explain. The record then describes a
   dump this file demonstrably is not, so none of it may fill the drawer. */
test("a partial match never fills the drawer from the record", async () => {
  identifyRom.mockResolvedValue({
    candidates: [
      {
        ...candidate("game.gba", "matched", [
          {
            ...gbaMatch("Metroid Fusion (USA)"),
            expectedComponents: [{ md5: "d".repeat(32), ordinal: 0, role: "rom", size: 4194304 }],
          },
        ]),
        checksums: { crc32: "abcd1234" },
        quality: "partial",
      },
    ],
    input: "game.gba",
    status: "matched",
  });
  await mountIdentifyForm();
  await selectRom();
  await runIdentify();
  await waitForText("Metroid Fusion (USA)");
  await openDrawers();

  expect(host.textContent).not.toContain("d".repeat(32));
  expect(host.textContent).not.toContain("4194304");
  expect(host.querySelector(".ck.ck-db")).toBeNull();
});
