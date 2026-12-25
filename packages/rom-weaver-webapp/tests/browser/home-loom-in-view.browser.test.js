import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, test } from "vitest";
import "../../src/webapp/design-system/index.css";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { HomeLoom } from "../../src/webapp/components/home-loom.tsx";

let host;
let root;

const loom = () => createElement(RomWeaverSettingsProvider, { settings: { language: "en" } }, createElement(HomeLoom));

const mountHost = () => {
  host = document.createElement("div");
  host.className = "rw-app";
  host.style.cssText = "width: 560px; padding-block: 200vh";
  document.body.append(host);
};

const playStates = () =>
  Array.from(
    host.querySelectorAll(".home-loom-band, .home-loom-thread"),
    (node) => getComputedStyle(node).animationPlayState,
  );

/** Scrolls until `ratio` of the figure shows above the bottom edge. Then lets the observer report. */
const reveal = async (ratio) => {
  const box = host.querySelector(".home-loom").getBoundingClientRect();
  window.scrollBy({ behavior: "instant", top: box.top + box.height * ratio - window.innerHeight });
  for (let frame = 0; frame < 5; frame += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
};

afterEach(() => {
  root?.unmount();
  root = undefined;
  host?.remove();
  window.scrollTo(0, 0);
});

test("the prerendered loom holds its weave before any script runs", () => {
  mountHost();
  host.innerHTML = renderToString(loom());
  expect(playStates()).toEqual(Array(6).fill("paused"));
});

test("the loom weaves only once half of it is in view", async () => {
  mountHost();
  root = createRoot(host);
  root.render(loom());
  await expect.poll(() => host.querySelectorAll(".home-loom-band").length).toBe(3);
  await reveal(0.25);
  expect(playStates()).toEqual(Array(6).fill("paused"));
  await reveal(0.75);
  await expect.poll(playStates).toEqual(Array(6).fill("running"));
});
