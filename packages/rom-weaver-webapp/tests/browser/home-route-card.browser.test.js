import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import "../../src/webapp/design-system/index.css";
import { loadCatalog } from "../../src/presentation/localization/catalog.ts";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { HomePage } from "../../src/webapp/components/home-page.tsx";

let host;
let root;

afterEach(() => {
  root?.unmount();
  host?.remove();
});

const renderHome = ({ language = "en", width = "560px" } = {}) => {
  host = document.createElement("div");
  host.className = "rw-app";
  host.style.width = width;
  document.body.append(host);
  root = createRoot(host);
  root.render(
    createElement(
      RomWeaverSettingsProvider,
      { settings: { language } },
      createElement(HomePage, { baseUrl: "https://example.com/" }),
    ),
  );
};

test("a tool tile opens its workflow from anywhere on the tile", async () => {
  renderHome();
  await expect.poll(() => host.querySelector(".home-tile")).not.toBeNull();
  const tile = host.querySelector(".home-tile");
  const opened = [];
  tile.addEventListener("click", (event) => {
    event.preventDefault();
    opened.push(tile.getAttribute("href"));
  });

  // The press lands on the description, not the title, so the whole tile MUST be the link.
  const tileBox = tile.getBoundingClientRect();
  const body = tile.querySelector(".home-tile-body").getBoundingClientRect();
  await userEvent.click(tile, {
    position: { x: body.left - tileBox.left + 10, y: body.top - tileBox.top + body.height / 2 },
  });
  expect(opened).toEqual(["/apply-rom-patches"]);
});

test.each([
  { groupsPerRow: 1, tilesPerRow: 1, width: 358 },
  { groupsPerRow: 1, tilesPerRow: 2, width: 760 },
  { groupsPerRow: 2, tilesPerRow: 2, width: 1000 },
])("tool groups read in tab order at $width px", async ({ groupsPerRow, tilesPerRow, width }) => {
  renderHome({ width: `${width}px` });
  await expect.poll(() => host.querySelectorAll(".home-tile").length).toBe(16);
  const columns = (selector) =>
    getComputedStyle(host.querySelector(selector)).gridTemplateColumns.split(" ").filter(Boolean).length;
  expect(columns(".home-tool-groups")).toBe(groupsPerRow);
  expect(columns(".home-tile-list")).toBe(tilesPerRow);

  // Within a group, each tile sits after the one before it, by row and then by column.
  for (const list of host.querySelectorAll(".home-tile-list")) {
    const boxes = Array.from(list.querySelectorAll(".home-tile"), (tile) => tile.getBoundingClientRect());
    for (const [index, box] of boxes.entries()) {
      const before = boxes[index - 1];
      if (!before) continue;
      expect(box.top >= before.bottom || (box.top === before.top && box.left >= before.right)).toBe(true);
    }
  }
  const tiles = [...host.querySelectorAll(".home-tile")];
  tiles[0].focus();
  for (const tile of tiles.slice(1)) {
    await userEvent.tab();
    expect(document.activeElement).toBe(tile);
  }
});

test.each(["en", "de", "es", "fr", "id", "pt-br"])(
  "the %s tool labels fit their tiles at every width",
  async (language) => {
    await loadCatalog(language);
    renderHome({ language });
    await expect.poll(() => host.querySelectorAll(".home-tile").length).toBe(16);
    for (const width of [320, 358, 620, 900]) {
      host.style.width = `${width}px`;
      for (const tile of host.querySelectorAll(".home-tile")) {
        expect(tile.scrollWidth).toBeLessThanOrEqual(tile.clientWidth);
        // A tile grows to fit its label, so compare it with the column that holds it.
        expect(tile.getBoundingClientRect().width).toBeLessThanOrEqual(
          tile.parentElement.getBoundingClientRect().width,
        );
        expect(tile.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
      }
    }
  },
);

test("a how-to guide link opens the guide, not a tool tile", async () => {
  renderHome();
  await expect.poll(() => host.querySelector('.home-guides a[href="/docs/apply-bps-patch"]')).not.toBeNull();
  const guideLink = host.querySelector('.home-guides a[href="/docs/apply-bps-patch"]');
  expect(guideLink.closest(".home-tile")).toBeNull();
  const opened = [];
  guideLink.addEventListener("click", (event) => {
    event.preventDefault();
    opened.push(guideLink.getAttribute("href"));
  });
  await userEvent.click(guideLink);
  expect(opened).toEqual(["/docs/apply-bps-patch"]);
});
