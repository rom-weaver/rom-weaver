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

test.each(["en", "de", "es"])("the %s game search stays inside the picker card on a narrow phone", async (language) => {
  await loadCatalog(language);
  renderHome({ language, width: "320px" });
  await expect.poll(() => host.querySelector("#home-search")).not.toBeNull();
  const card = host.querySelector(".home-drop").getBoundingClientRect();
  const button = host.querySelector("#home-search");
  const box = button.getBoundingClientRect();
  expect(box.left).toBeGreaterThanOrEqual(card.left);
  expect(box.right).toBeLessThanOrEqual(card.right);
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
});
