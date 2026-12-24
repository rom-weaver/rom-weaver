import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import "../../src/webapp/design-system/index.css";
import "../../src/webapp/design-system/deferred.css";
import { Drawer } from "../../src/public/react/components/ds/drawer.tsx";
import { FileProgress, InlineProgress } from "../../src/public/react/components/ds/feedback.tsx";

let mountedRoot = null;

afterEach(async () => {
  mountedRoot?.unmount();
  mountedRoot = null;
  await page.viewport(1280, 900);
});

const WeaveDrawer = ({ children }) =>
  createElement(
    Drawer,
    { bodyClassName: "weave-job-content", className: "weave-job", label: "Weave", open: true },
    children,
  );

const LONG_LABEL = `Extracting ${"A Very Long Game Name (USA) (Disc 1) ".repeat(4)}.chd`;

test.each([
  ["weave drawer", WeaveDrawer, FileProgress, { run: true }],
  ["output card", "card", FileProgress, { run: true }],
  ["file list", "cards", FileProgress, {}],
  ["emulator view", "emulator-test-view", FileProgress, { nested: true }],
  ["step", "step-body", InlineProgress, {}],
])("phone progress with a long label stays inside the %s", async (_name, parent, Progress, { nested, ...props }) => {
  await page.viewport(390, 844);
  const rootElement = document.createElement("div");
  rootElement.className = "rw-app";
  document.body.replaceChildren(rootElement);
  mountedRoot = createRoot(rootElement);
  const progress = createElement(Progress, {
    label: LONG_LABEL,
    onCancel: () => undefined,
    percent: 100,
    value: "100%",
    ...props,
  });
  mountedRoot.render(
    createElement(
      typeof parent === "string" ? "div" : parent,
      typeof parent === "string" ? { className: parent } : null,
      nested ? createElement("div", null, progress) : progress,
    ),
  );
  await expect.poll(() => document.querySelector(".prog-panel .meter")).toBeTruthy();
  // The label is cut short, never hidden: it fills the room beside the cancel button.
  const meterWidth = document.querySelector(".meter").getBoundingClientRect().width;
  expect(document.querySelector(".prog-panel .what").getBoundingClientRect().width).toBeGreaterThan(meterWidth / 2);
  const parentRight = rootElement.getBoundingClientRect().right;
  for (const selector of [".prog-panel", ".meter", ".cancel"]) {
    expect(document.querySelector(selector).getBoundingClientRect().right, selector).toBeLessThanOrEqual(parentRight);
  }
});
