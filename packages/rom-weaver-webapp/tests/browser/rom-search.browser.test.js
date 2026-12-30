import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { page, userEvent } from "vitest/browser";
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

const { ROM_LOOKUP_MESSAGES, RomExpectationCard, RomSearch } =
  await import("../../src/public/react/components/ds/rom-expectation-card.tsx");
const { useRomLookup } = await import("../../src/public/react/use-rom-lookup.ts");
const { useUiLocalizer } = await import("../../src/public/react/settings-context.tsx");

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
    createElement(RomSearch, { localizer, lookup }),
  );
};

let root;
let host;

const waitFor = (predicate) => vi.waitUntil(predicate, { interval: 25, timeout: 5000 });

const getInput = () => document.getElementById("rom-weaver-rom-search");
const getForm = () => document.getElementById("rom-weaver-rom-search-form");
const getResults = () =>
  Array.from(document.querySelectorAll(".identify-search-result-btn")).map((button) => button.textContent);
const getError = () => document.querySelector(".identify-search-error");
const getStatus = () => document.querySelector(".identify-search-status");

// React tracks an input's value through the prototype setter, so assigning
// `input.value` directly leaves its onChange unfired and the state stale.
const type = (input, value) => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

const submit = (query) => {
  type(getInput(), query);
  getForm().dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
};

beforeEach(async () => {
  lookupExpectedRom.mockReset();
  searchExpectedRomByName.mockReset();
  searchExpectedRomTitles.mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  root.render(createElement(SearchHarness, {}));
  await waitFor(() => getInput() !== null);
});

afterEach(() => {
  root.unmount();
  host.remove();
});

test("one box takes a checksum or a name, with no platform to choose first", async () => {
  expect(getForm().querySelector("label").textContent).toBe("Identify by checksum or game name");
  expect(getInput().placeholder).toBe("Game, ID, system, or checksum");
  expect(getInput().disabled).toBe(false);
  expect(document.querySelector("select")).toBeNull();
  expect(getForm().querySelector('button[type="submit"]')).toBeNull();
});

test("typing searches after a pause without submitting the form", async () => {
  searchExpectedRomTitles.mockResolvedValue({ status: "ok", titles: [FUSION] });
  expect(getStatus()).toBeNull();
  expect(getInput().getAttribute("enterkeyhint")).toBe("search");
  type(getInput(), "metroid gba");
  expect(getStatus().textContent).toBe("Searching…");
  getInput().focus();
  expect(searchExpectedRomTitles).not.toHaveBeenCalled();

  await waitFor(() => getResults().length === 1);
  expect(getStatus()).toBeNull();
  expect(searchExpectedRomTitles).toHaveBeenCalledExactlyOnceWith("metroid gba", expect.anything());
  expect(getResults()[0]).toContain("Metroid Fusion");
  expect(getInput().disabled).toBe(false);
});

test("Enter retries the same query after a failed automatic search", async () => {
  searchExpectedRomTitles
    .mockRejectedValueOnce(new Error("Lookup unavailable"))
    .mockResolvedValueOnce({ status: "ok", titles: [FUSION] });
  getInput().focus();
  type(getInput(), "metroid");
  await waitFor(() => getError() !== null);
  expect(getError().textContent).toContain("Lookup unavailable");

  await userEvent.keyboard("{Enter}");
  await waitFor(() => getResults().length === 1);
  expect(searchExpectedRomTitles).toHaveBeenCalledTimes(2);
  expect(searchExpectedRomTitles.mock.calls[1][0]).toBe("metroid");
  expect(getError()).toBeNull();
});

test("focus retries the existing query without typing or submitting", async () => {
  searchExpectedRomTitles
    .mockRejectedValueOnce(new Error("Lookup unavailable"))
    .mockResolvedValueOnce({ status: "ok", titles: [FUSION] });
  type(getInput(), "metroid");
  await waitFor(() => getError() !== null);

  getInput().focus();
  await waitFor(() => getResults().length === 1);
  expect(searchExpectedRomTitles).toHaveBeenCalledTimes(2);
  expect(searchExpectedRomTitles.mock.calls[1][0]).toBe("metroid");
  expect(getError()).toBeNull();
  getInput().blur();
  getInput().focus();
  expect(searchExpectedRomTitles).toHaveBeenCalledTimes(2);
});

test("focus reopens choices after selecting a release", async () => {
  searchExpectedRomTitles.mockResolvedValue({ status: "ok", titles: [FUSION] });
  searchExpectedRomByName.mockResolvedValue({ status: "matched", matches: [FUSION_USA] });
  submit("metroid");
  await waitFor(() => getResults().length === 1);
  await page.getByRole("button", { name: /Metroid Fusion/u }).click();
  await waitFor(() => getResults()[0]?.includes("(USA)"));
  await page.getByRole("button", { name: /Metroid Fusion/u }).click();
  await waitFor(() => getResults().length === 0);

  getInput().focus();
  await waitFor(() => getResults().length === 1);
  expect(searchExpectedRomTitles).toHaveBeenCalledTimes(2);
  expect(getInput().value).toBe("metroid");
  expect(document.querySelector("#rom-weaver-weave-rom-expectation")).not.toBeNull();
});

test("a name search lists titles across every platform", async () => {
  searchExpectedRomTitles.mockResolvedValue({ status: "ok", titles: [FUSION, ZERO_MISSION, PRIME] });

  submit("metroid");
  await waitFor(() => getResults().length === 3);

  expect(searchExpectedRomTitles).toHaveBeenCalledTimes(1);
  expect(searchExpectedRomTitles.mock.calls[0][0]).toBe("metroid");
  expect(lookupExpectedRom).not.toHaveBeenCalled();
  // The platform is what separates two rows with the same title.
  expect(getResults()[0]).toContain("Metroid Fusion");
  expect(getResults()[0]).toContain("GBA");
  expect(document.querySelectorAll(".identify-search-result-meta [title]")[0].title).toBe(FUSION.platform);
  expect(getResults()[2]).toContain("GC");
  expect(document.querySelectorAll(".identify-search-result-meta [title]")[2].title).toBe(PRIME.platform);
  expect(document.querySelector(".identify-search-results-label").textContent).toBe("Choose the game you need");
});

test("the first result is selected and arrows choose a release", async () => {
  searchExpectedRomTitles.mockResolvedValue({ status: "ok", titles: [FUSION, ZERO_MISSION] });
  searchExpectedRomByName.mockResolvedValue({
    matches: [FUSION_USA, FUSION_EUROPE],
    status: "matched",
  });

  submit("metroid");
  await waitFor(() => getResults().length === 2);
  expect(document.querySelectorAll(".identify-search-result-btn")[0].getAttribute("aria-current")).toBe("true");

  getInput().focus();
  await userEvent.keyboard("{Enter}");
  await waitFor(() => getResults()[0]?.includes("(USA)"));
  expect(document.querySelectorAll(".identify-search-result-btn")[0].getAttribute("aria-current")).toBe("true");

  await userEvent.keyboard("{ArrowDown}");
  expect(document.querySelectorAll(".identify-search-result-btn")[0].getAttribute("aria-current")).toBeNull();
  expect(document.querySelectorAll(".identify-search-result-btn")[1].getAttribute("aria-current")).toBe("true");
  await userEvent.keyboard("{Enter}");
  await waitFor(() => document.querySelector("#rom-weaver-weave-rom-expectation") !== null);
  expect(document.querySelector("#rom-weaver-weave-rom-expectation").textContent).toContain("Metroid Fusion (Europe)");
});

test("returning to title results resets the keyboard selection", async () => {
  const fusionJapan = match("Metroid Fusion (Japan)", { region: "Japan" });
  searchExpectedRomTitles.mockResolvedValue({ status: "ok", titles: [FUSION] });
  searchExpectedRomByName.mockResolvedValue({
    matches: [FUSION_USA, FUSION_EUROPE, fusionJapan],
    status: "matched",
  });

  submit("fusion");
  await waitFor(() => getResults().length === 1);
  getInput().focus();
  await userEvent.keyboard("{Enter}");
  await waitFor(() => getResults().length === 3 && getResults()[0]?.includes("(USA)"));

  await userEvent.keyboard("{ArrowDown}");
  await userEvent.keyboard("{ArrowDown}");
  document.querySelector(".identify-search-back").click();
  await waitFor(() => getResults().length === 1 && getResults()[0]?.includes("Metroid Fusion"));

  getInput().focus();
  await userEvent.keyboard("{Enter}");
  await waitFor(() => getResults().length === 3 && getResults()[0]?.includes("(USA)"));
});

test("a checksum still short of a full length says which lengths are accepted", async () => {
  type(getInput(), "deadbeef123");
  await new Promise((resolve) => setTimeout(resolve, 400));

  expect(lookupExpectedRom).not.toHaveBeenCalled();
  expect(getError()).toBeNull();
  expect(getStatus().textContent).toContain("8 (CRC32), 32 (MD5), or 40 (SHA-1)");
});

test("a name shorter than two characters never reaches the lookup", async () => {
  submit("m");
  await waitFor(() => getError() !== null);

  expect(getError().textContent).toContain("at least 2 characters");
  expect(searchExpectedRomTitles).not.toHaveBeenCalled();
});

test("choosing a title lists its releases, and choosing one fills the expected-ROM card", async () => {
  searchExpectedRomTitles.mockResolvedValue({ status: "ok", titles: [FUSION, ZERO_MISSION] });
  searchExpectedRomByName.mockResolvedValue({
    matches: [FUSION_SEQUEL, FUSION_USA, FUSION_EUROPE],
    status: "matched",
  });

  submit("metroid");
  await waitFor(() => getResults().length === 2);
  document.querySelectorAll(".identify-search-result-btn")[0].click();
  await waitFor(() => getResults()[0]?.includes("(USA)"));
  expect(getResults()).toHaveLength(2);

  expect(searchExpectedRomByName).toHaveBeenCalledTimes(1);
  expect(searchExpectedRomByName.mock.calls[0][0]).toBe("nintendo-game-boy-advance");
  expect(searchExpectedRomByName.mock.calls[0][1]).toBe("Metroid Fusion");
  expect(document.querySelector(".identify-search-results-label").textContent).toContain("Metroid Fusion");
  expect(document.querySelector(".identify-search-results-label").textContent).toContain("Game Boy Advance");
  // Region, revision, and dump tags are what separate two releases of one game.
  expect(getResults()[0]).toContain("GBA");
  expect(document.querySelector(".identify-search-result-meta [title]").title).toBe(FUSION.platform);
  expect(getResults()[0]).toContain("USA");
  expect(getResults()[0]).toContain("Rev 1");
  // The pack's "!" code is decoded into the kind of dump it stands for.
  expect(getResults()[0]).toContain("Verified dump");
  expect(getResults()[0]).not.toContain("!");
  expect(getResults()[1]).toContain("Metroid Fusion (Europe)");

  await page.getByRole("checkbox", { name: "Show checksums" }).click();
  await waitFor(() => document.querySelectorAll(".identify-search-result-checksum").length === 4);
  expect(document.querySelectorAll('input[type="checkbox"]')).toHaveLength(1);
  await page.getByRole("checkbox", { name: "Show checksums" }).click();
  await waitFor(() => document.querySelectorAll(".identify-search-result-checksum").length === 0);
  await page.getByRole("checkbox", { name: "Show checksums" }).click();
  await waitFor(() => document.querySelectorAll(".identify-search-result-checksum").length === 4);
  host.style.width = "350px";
  for (const row of document.querySelectorAll(".identify-search-result")) {
    const bounds = row.getBoundingClientRect();
    for (const checksum of row.querySelectorAll(".identify-search-result-checksum")) {
      const checkBounds = checksum.getBoundingClientRect();
      expect(checkBounds.top).toBeGreaterThanOrEqual(bounds.top);
      expect(checkBounds.bottom).toBeLessThanOrEqual(bounds.bottom);
      expect(checkBounds.right).toBeLessThanOrEqual(bounds.right);
      expect(checksum.scrollWidth).toBeLessThanOrEqual(checksum.clientWidth + 1);
    }
  }

  // The way back keeps the titles found.
  document.querySelector(".identify-search-back").click();
  await waitFor(() => getResults().length === 2 && getResults()[1]?.includes("Zero Mission"));
  document.querySelectorAll(".identify-search-result-btn")[0].click();
  await waitFor(() => getResults()[0]?.includes("(USA)"));
  document.querySelectorAll(".identify-search-result-btn")[0].click();

  await waitFor(() => document.querySelector("#rom-weaver-weave-rom-expectation") !== null);
  const card = document.querySelector("#rom-weaver-weave-rom-expectation");
  expect(card.textContent).toContain("Metroid Fusion (USA)");
  const checks = Array.from(card.querySelectorAll(".ck")).map((row) => row.textContent || "");
  expect(checks.some((row) => row.includes("d7ae93df"))).toBe(true);
  expect(checks.some((row) => row.includes("8388608"))).toBe(true);
  expect(getResults()).toEqual([]);
});

test("a title with one release stays selectable", async () => {
  searchExpectedRomTitles.mockResolvedValue({ status: "ok", titles: [FUSION] });
  searchExpectedRomByName.mockResolvedValue({ matches: [FUSION_USA], status: "matched" });

  submit("fusion");
  await waitFor(() => getResults().length === 1);
  document.querySelector(".identify-search-result-btn").click();

  await waitFor(() => getResults().length === 1 && getResults()[0]?.includes("Metroid Fusion (USA)"));
  expect(getResults()[0]).not.toContain("d7ae93df");
  await page.getByRole("checkbox", { name: "Show checksums" }).click();
  expect(document.querySelector(".identify-search-result-checksum-details").textContent).toContain("d7ae93df");
  expect(document.querySelector("#rom-weaver-weave-rom-expectation")).toBeNull();
  document.querySelector(".identify-search-result-btn").click();

  await waitFor(() => document.querySelector("#rom-weaver-weave-rom-expectation") !== null);
  expect(document.querySelector("#rom-weaver-weave-rom-expectation").textContent).toContain("Metroid Fusion (USA)");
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

  submit("mario");
  await waitFor(() => getResults().length === 1);
  await page.getByRole("button", { name: /Super Mario Bros\./u }).click();
  await waitFor(() => getResults()[0]?.includes("Unheadered ROM"));

  expect(getResults()).toHaveLength(1);
  expect(getResults()[0]).toContain("Headered ROM");
  expect(getResults()[0]).not.toContain("abcd1234");
  expect(getResults()[0]).not.toContain("deadbeef");
  expect(getResults()[0]).not.toContain(".unh");
  expect(getResults()[0]).not.toContain(".nes");

  await page.getByRole("checkbox", { name: "Show checksums" }).click();
  expect(document.querySelector(".identify-search-result-checksum-details").textContent).toContain("abcd1234");
  expect(document.querySelector(".identify-search-result-checksum-details").textContent).toContain("deadbeef");

  const previousTheme = document.documentElement.getAttribute("data-theme");
  document.documentElement.setAttribute("data-theme", "dark");
  await page.viewport(390, 844);
  try {
    const button = document.querySelector(".identify-search-result-btn--version");
    for (const label of button.querySelectorAll(".identify-search-result-component-name")) {
      const bounds = label.getBoundingClientRect();
      expect(bounds.right).toBeLessThanOrEqual(button.getBoundingClientRect().right);
      expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
    }
    await page.screenshot({ path: "../../../../dist/ui-verify/rom-header-variants-dark-chromium-390.png" });
    await page.getByRole("button", { name: /Unheadered ROM/u }).click();
    await waitFor(() => document.querySelector("#rom-weaver-weave-rom-expectation") !== null);
    expect(document.querySelector("#rom-weaver-weave-rom-expectation").textContent).toContain("Super Mario Bros.");
  } finally {
    if (previousTheme === null) document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", previousTheme);
    await page.viewport(1280, 900);
  }
});

test("a checksum lists releases before the user selects one", async () => {
  lookupExpectedRom.mockResolvedValue({ matches: [FUSION_USA], status: "matched" });

  submit("D7AE93DF");
  await waitFor(() => getResults().length === 1 && getResults()[0]?.includes("Metroid Fusion (USA)"));

  expect(lookupExpectedRom).toHaveBeenCalledTimes(1);
  expect(lookupExpectedRom.mock.calls[0][0]).toEqual({ checksums: { crc32: "d7ae93df" } });
  expect(searchExpectedRomTitles).not.toHaveBeenCalled();
  expect(document.querySelector("#rom-weaver-weave-rom-expectation")).toBeNull();

  document.querySelector(".identify-search-result-btn").click();
  await waitFor(() => document.querySelector("#rom-weaver-weave-rom-expectation") !== null);
});

test("a phone lists the answer above the box, where the keyboard cannot cover it", async () => {
  searchExpectedRomTitles.mockResolvedValue({ status: "ok", titles: [FUSION, ZERO_MISSION] });
  await page.viewport(390, 844);
  try {
    submit("metroid");
    await waitFor(() => getResults().length === 2);
    const list = document.querySelector(".identify-search-results");
    expect(list.getBoundingClientRect().bottom).toBeLessThanOrEqual(getInput().getBoundingClientRect().top);
    expect(document.querySelector(".identify-search-results-head").getBoundingClientRect().bottom).toBeLessThanOrEqual(
      list.getBoundingClientRect().top,
    );
  } finally {
    await page.viewport(1280, 900);
  }
});

test("a phone shows a checksum's one match under the box, with a button that uses it", async () => {
  lookupExpectedRom.mockResolvedValue({ matches: [FUSION_USA], status: "matched" });
  await page.viewport(390, 844);
  try {
    submit("D7AE93DF");
    await waitFor(() => getResults().length === 1);
    const list = document.querySelector(".identify-search-results");
    expect(list.getBoundingClientRect().top).toBeGreaterThanOrEqual(getInput().getBoundingClientRect().bottom);
    const use = document.querySelector(".identify-search-use");
    expect(use.textContent).toBe("Use this game");
    use.click();
    await waitFor(() => document.querySelector("#rom-weaver-weave-rom-expectation") !== null);
  } finally {
    await page.viewport(1280, 900);
  }
});
