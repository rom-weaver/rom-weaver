import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import "../../src/webapp/design-system/index.css";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { HomePage } from "../../src/webapp/components/home-page.tsx";

let host;
let root;

afterEach(() => {
  root?.unmount();
  host?.remove();
});

const renderHome = () => {
  host = document.createElement("div");
  host.className = "rw-app";
  host.style.width = "560px";
  document.body.append(host);
  root = createRoot(host);
  root.render(
    createElement(
      RomWeaverSettingsProvider,
      { settings: { language: "en" } },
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

  // The press lands on the description, not the title, so the whole tile must be the link.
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
