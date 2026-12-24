import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import "../../src/webapp/design-system/index.css";
import "../../src/webapp/design-system/deferred.css";
import { Drawer } from "../../src/public/react/components/ds/drawer.tsx";
import { FileProgress } from "../../src/public/react/components/ds/feedback.tsx";
import { ProgressActionButton } from "../../src/presentation/react/progress-action-button.tsx";
import { createProgressViewModel } from "../../src/presentation/workflow-presentation.ts";

let mountedRoot = null;

afterEach(async () => {
  mountedRoot?.unmount();
  mountedRoot = null;
  await page.viewport(1280, 900);
});

const LONG_LABEL = `Downloading ${"A Very Long Game Name (USA) (Disc 1) ".repeat(4)}.zip`;

const WeaveDrawer = () =>
  createElement(
    Drawer,
    { bodyClassName: "weave-job-content", className: "weave-job", label: "Weave", open: true },
    createElement(ProgressActionButton, {
      disabled: true,
      label: "Download weave",
      onCancel: () => undefined,
      onClick: () => undefined,
      progress: createProgressViewModel({ hasProgress: true, label: LONG_LABEL, percent: 50, stage: "download" }),
    }),
  );

const EmulatorView = () =>
  createElement(
    "div",
    { className: "emulator-test-view" },
    createElement(
      "div",
      null,
      createElement(FileProgress, { label: LONG_LABEL, onCancel: () => undefined, percent: 50, value: "50%" }),
    ),
  );

test.each([
  ["weave drawer", WeaveDrawer, ".weave-job-content"],
  ["emulator view", EmulatorView, ".emulator-test-view"],
])("phone progress with a long label stays inside the %s", async (_name, View, containerSelector) => {
  await page.viewport(390, 844);
  const rootElement = document.createElement("div");
  rootElement.className = "rw-app";
  document.body.replaceChildren(rootElement);
  mountedRoot = createRoot(rootElement);
  mountedRoot.render(createElement(View));
  await expect.poll(() => document.querySelector(".prog-panel .meter")).toBeTruthy();
  const label = document.querySelector(".prog-panel .what");
  const meterWidth = document.querySelector(".prog-panel .meter").getBoundingClientRect().width;
  expect(label.textContent).toContain("A Very Long Game Name");
  // A long label is cut short, never hidden.
  expect(label.getBoundingClientRect().width).toBeGreaterThan(meterWidth / 2);
  const containerRight = document.querySelector(containerSelector).getBoundingClientRect().right;
  for (const selector of [".prog-panel", ".prog-panel .meter", ".prog-panel .cancel"]) {
    const right = document.querySelector(selector).getBoundingClientRect().right;
    expect(right, selector).toBeLessThanOrEqual(containerRight);
  }
});
