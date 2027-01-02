import { createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { page, userEvent } from "vitest/browser";
import { findInput, gameRows, mountFindHost, pickGame, typeInFind } from "./find-host.js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import "../../src/webapp/design-system/index.css";
// deferred.css ships lazily in production (webapp.ts loads it at boot); the
// drawers the expectation card renders come from it.
import "../../src/webapp/design-system/deferred.css";

/* The identify data seam every route shares. Stubbing it drives the search's
   real DOM and real stylesheets without the wasm runtime. Mounting the whole
   apply form here instead would make Vitest re-instrument its import graph,
   which deadlocks the browser runner (see expected-rom-card.browser.test.js). */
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

const { RomExpectationCard, RomSearchButton } =
  await import("../../src/public/react/components/ds/rom-expectation-card.tsx");
const { ROM_LOOKUP_MESSAGES, useRomLookup } = await import("../../src/public/react/use-rom-lookup.ts");
const { useUiLocalizer } = await import("../../src/public/react/settings-context.tsx");
const { AddCheatsDialog } = await import("../../src/public/react/components/cheat-database-section.tsx");

const FUSION = { name: "Metroid Fusion", platform: "Nintendo - Game Boy Advance", slug: "nintendo-game-boy-advance" };
const ZERO_MISSION = {
  name: "Metroid - Zero Mission",
  platform: "Nintendo - Game Boy Advance",
  slug: "nintendo-game-boy-advance",
};
const PRIME = { name: "Metroid Prime", platform: "Nintendo - GameCube", slug: "nintendo-gamecube" };

const match = (name, extra = {}) => ({
  algorithm: "name",
  database: "nintendo-game-boy-advance.pack",
  name,
  platform: "Nintendo - Game Boy Advance",
  variant: "raw",
  ...extra,
});

const FUSION_USA = match("Metroid Fusion (USA)", {
  dumpTags: ["!"],
  expectedComponents: [{ crc32: "d7ae93df", md5: "0".repeat(32), sha1: "1".repeat(40), size: 8388608 }],
  region: "USA",
  revision: "Rev 1",
});
const FUSION_EUROPE = match("Metroid Fusion (Europe)", {
  expectedComponents: [{ crc32: "aabbccdd", size: 8388608 }],
  region: "Europe",
});
// The pack search also returns superstrings of the title; they are not releases.
const FUSION_SEQUEL = match("Metroid Fusion 2 (USA)", { region: "USA" });

const SearchHarness = () => {
  const localizer = useUiLocalizer();
  const lookup = useRomLookup(ROM_LOOKUP_MESSAGES(localizer));
  return createElement(
    "div",
    { className: "rw-app" },
    lookup.result
      ? createElement(RomExpectationCard, {
          expectation: { checks: lookup.result.checks, source: "manual" },
          identification: lookup.result.identification,
        })
      : null,
    createElement(RomSearchButton, { localizer, lookup, scope: "apply" }),
  );
};

const CheatsDialogHarness = () => {
  const [open, setOpen] = useState(true);
  return createElement(AddCheatsDialog, {
    addedIds: new Set(),
    gamePicker: createElement(SearchHarness),
    onAdd: () => undefined,
    onClose: () => setOpen(false),
    onRemove: () => undefined,
    open,
    records: [],
    stackCount: 0,
    title: "Cheats",
  });
};

let root;
let host;
let unmountFind;

const waitFor = (predicate) => vi.waitUntil(predicate, { interval: 25, timeout: 5000 });

const getField = () => document.getElementById("rom-weaver-rom-search");
const getResults = () => gameRows().map((row) => row.textContent);
const getCard = () => document.querySelector("#rom-weaver-weave-rom-expectation");
const box = (selector) => document.querySelector(selector).getBoundingClientRect();

const openFind = async () => {
  getField().click();
  await waitFor(findInput);
};

beforeEach(async () => {
  lookupExpectedRom.mockReset();
  searchExpectedRomByName.mockReset();
  searchExpectedRomTitles.mockReset();
  unmountFind = mountFindHost();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  root.render(createElement(SearchHarness, {}));
  await waitFor(() => getField() !== null);
});

afterEach(() => {
  root.unmount();
  host.remove();
  unmountFind();
});

test("the page's search is a button that opens Find with the page's chip and the box focused", async () => {
  expect(getField().tagName).toBe("BUTTON");
  expect(getField().textContent).toBe("Search by checksum or game name");
  expect(document.querySelector("#rom-weaver-rom-search-form input")).toBeNull();
  // It wears the app's plain button look: not a text field's, and not the hero's accent.
  const plain = document.createElement("button");
  plain.className = "btn";
  getField().parentElement.append(plain);
  expect(getComputedStyle(getField()).backgroundColor).toBe(getComputedStyle(plain).backgroundColor);
  expect(getComputedStyle(getField()).borderTopColor).toBe(getComputedStyle(plain).borderTopColor);
  plain.remove();

  await openFind();
  await waitFor(() => document.querySelector(".find-chip")?.textContent === "Apply");
  expect(document.activeElement).toBe(findInput());
});

test("Enter retries the same query after a failed search", async () => {
  searchExpectedRomTitles
    .mockRejectedValueOnce(new Error("Lookup unavailable"))
    .mockResolvedValueOnce({ status: "ok", titles: [FUSION] });
  await openFind();
  await typeInFind("metroid");
  await waitFor(() => document.querySelector('.find-empty[role="alert"]'));
  expect(document.querySelector(".find-empty").textContent).toContain("Lookup unavailable");

  await userEvent.keyboard("{Enter}");
  await waitFor(() => gameRows().length === 1);
  expect(searchExpectedRomTitles.mock.calls[1][0]).toBe("metroid");
});

test("picking a title and then a release fills the expected-ROM card", async () => {
  searchExpectedRomTitles.mockResolvedValue({ status: "ok", titles: [FUSION, ZERO_MISSION, PRIME] });
  searchExpectedRomByName.mockResolvedValue({
    matches: [FUSION_SEQUEL, FUSION_USA, FUSION_EUROPE],
    status: "matched",
  });
  await openFind();
  await typeInFind("metroid");
  await waitFor(() => gameRows().length === 3);
  expect(document.querySelectorAll(".identify-search-result-meta [title]")[2].title).toBe(PRIME.platform);

  await pickGame("Metroid Fusion");
  await waitFor(() => getResults()[0]?.includes("USA"));
  expect(gameRows()).toHaveLength(2);
  expect(document.querySelector(".find-head").textContent).toContain("Metroid Fusion");
  expect(getResults()[0]).toContain("Rev 1");
  // The pack's "!" code is decoded into the kind of dump it stands for.
  expect(getResults()[0]).toContain("Verified dump");
  expect(getResults()[0]).not.toContain("d7ae93df");

  await pickGame("Rev 1");
  await waitFor(getCard);
  expect(findInput()).toBeNull();
  expect(getCard().textContent).toContain("Metroid Fusion (USA)");
  expect(Array.from(getCard().querySelectorAll(".ck"), (row) => row.textContent).join(" ")).toContain("d7ae93df");
});

test("a checksum result wraps the one checksum searched inside its row on a narrow phone", async () => {
  const sha1 = "1".repeat(40);
  lookupExpectedRom.mockResolvedValue({ matches: [FUSION_USA], status: "matched" });
  await page.viewport(350, 800);
  try {
    await openFind();
    await typeInFind(sha1);
    await waitFor(() => gameRows().length === 1);
    const row = box(".find-option.is-identify");
    const checksum = document.querySelector(".identify-search-result-checksum");
    expect(checksum.textContent).toBe(`SHA-1 ${sha1}`);
    expect(checksum.getBoundingClientRect().right).toBeLessThanOrEqual(row.right);
    expect(checksum.getBoundingClientRect().bottom).toBeLessThanOrEqual(row.bottom);
    expect(checksum.scrollWidth).toBeLessThanOrEqual(checksum.clientWidth + 1);
  } finally {
    await page.viewport(1280, 900);
  }
});

test("a NES release names its header variants without showing the DAT extension", async () => {
  const title = {
    name: "Super Mario Bros.",
    platform: "Nintendo - Nintendo Entertainment System",
    slug: "nintendo-nintendo-entertainment-system",
  };
  const release = match("Super Mario Bros. (USA)", {
    expectedComponents: [
      { crc32: "abcd1234", filename: "Super Mario Bros. (USA).unh", ordinal: 0, size: 40960 },
      { crc32: "deadbeef", filename: "Super Mario Bros. (USA).nes", ordinal: 1, size: 40976 },
    ],
    platform: title.platform,
  });
  searchExpectedRomTitles.mockResolvedValue({ status: "ok", titles: [title] });
  searchExpectedRomByName.mockResolvedValue({ matches: [release], status: "matched" });
  await openFind();
  await typeInFind("mario");
  await pickGame("Super Mario Bros.");
  await waitFor(() => getResults()[0]?.includes("Unheadered ROM"));

  expect(getResults()).toHaveLength(1);
  expect(getResults()[0]).toContain("Headered ROM");
  for (const hidden of ["abcd1234", "deadbeef", ".unh", ".nes"]) expect(getResults()[0]).not.toContain(hidden);
});

test("a phone puts the box below its games, with the head and Show more at the far end", async () => {
  const titles = Array.from({ length: 12 }, (_, index) => ({ ...FUSION, name: `Metroid ${index + 1}` }));
  searchExpectedRomTitles.mockResolvedValue({ status: "ok", titles });
  searchExpectedRomByName.mockResolvedValue({ matches: [match("Metroid 1 (USA)")], status: "matched" });
  await page.viewport(390, 844);
  try {
    await openFind();
    expect(document.querySelector("#menu-sheet .find-input")).toBe(findInput());
    expect(document.activeElement).toBe(findInput());
    await typeInFind("metroid");
    await waitFor(() => gameRows().length === 10);
    const [best, second] = gameRows().map((row) => row.getBoundingClientRect());
    expect(best.bottom).toBeLessThanOrEqual(box(".find-box").top + 1);
    expect(second.bottom).toBeLessThanOrEqual(best.top + 1);
    const more = document.querySelector(".find-option.is-more");
    more.scrollIntoView({ block: "nearest" });
    expect(more.getBoundingClientRect().bottom).toBeLessThanOrEqual(gameRows().at(-1).getBoundingClientRect().top + 1);

    await userEvent.click(more);
    await waitFor(() => gameRows().length === 12);
    expect(document.activeElement).toBe(findInput());

    await pickGame("Metroid 1");
    await waitFor(() => gameRows()[0]?.textContent.includes("USA"));
    expect(box(".find-head").bottom).toBeLessThanOrEqual(box(".find-results").top + 1);
    await userEvent.click(document.querySelector(".find-close"));
    expect(findInput().value).toBe("");
    expect(document.activeElement).toBe(findInput());
  } finally {
    await page.viewport(1280, 900);
  }
});

test("a search field inside a dialog gets Find over that dialog, above the keyboard", async () => {
  searchExpectedRomTitles.mockResolvedValue({ status: "ok", titles: [FUSION] });
  host.setAttribute("role", "dialog");
  await page.viewport(390, 844);
  try {
    await openFind();
    expect(document.querySelector(".find-modal .find-input")).toBe(findInput());
    expect(document.activeElement).toBe(findInput());
    await typeInFind("metroid");
    await waitFor(() => gameRows().length === 1);
    const card = box(".find-modal .rw-modal-card");
    const field = box(".find-modal .find-box");
    expect(card.bottom).toBeLessThanOrEqual(844);
    expect(field.bottom).toBeLessThanOrEqual(card.bottom);
    expect(field.bottom).toBeGreaterThan(card.bottom - 24);
    expect(box(".find-option.is-identify").bottom).toBeLessThanOrEqual(field.top + 1);
  } finally {
    await page.viewport(1280, 900);
  }
});

test.each([
  ["a game", "metroid", () => pickGame("Metroid Fusion")],
  ["a row", "settings", async () => (await waitFor(() => document.querySelector(".find-option"))).click()],
])("leaving a dialog's Find through %s closes that dialog", async (_, query, leave) => {
  searchExpectedRomTitles.mockResolvedValue({ status: "ok", titles: [FUSION] });
  searchExpectedRomByName.mockResolvedValue({ status: "ok", matches: [match("Metroid Fusion (USA)")] });
  root.render(createElement(CheatsDialogHarness));
  await waitFor(() => document.querySelector("dialog:modal") && getField());
  await openFind();
  (await waitFor(() => document.querySelector(".find-chip"))).click();
  await waitFor(() => !document.querySelector(".find-chip"));
  await typeInFind(query);
  await leave();
  // A title lists its releases first; picking one is what leaves.
  if (query === "metroid") await pickGame("Metroid Fusion (USA)");
  await waitFor(() => !document.querySelector(".find-modal"));
  await waitFor(() => !document.querySelector("dialog:modal"));
});

test("a dialog is already closed when its Find opens another one", async () => {
  unmountFind();
  let modalAtOpen;
  unmountFind = mountFindHost({
    onOpenSettings: () => {
      modalAtOpen = document.querySelector("dialog:modal");
    },
  });
  root.render(createElement(CheatsDialogHarness));
  await waitFor(() => document.querySelector("dialog:modal") && getField());
  await openFind();
  (await waitFor(() => document.querySelector(".find-chip"))).click();
  await waitFor(() => !document.querySelector(".find-chip"));
  await typeInFind("settings");
  (await waitFor(() => document.querySelector(".find-option"))).click();
  await waitFor(() => modalAtOpen !== undefined);
  expect(modalAtOpen).toBeNull();
});
