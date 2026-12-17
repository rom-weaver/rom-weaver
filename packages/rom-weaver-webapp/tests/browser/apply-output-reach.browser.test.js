import { createElement } from "react";
import { expect, onTestFinished, test } from "vitest";
import { page } from "vitest/browser";
import { ApplyPatchForm } from "../../src/public/react/index.tsx";
import "../../src/webapp/design-system/index.css";
import {
  installPatcherTestHooks,
  loadFixtureFile,
  mount,
  RAW_PATCH,
  RAW_ROM,
  waitForApplyButtonEnabled,
} from "./patcher-test-shared.js";

installPatcherTestHooks();

/**
 * The Apply button stays within reach of a long patch list: on a wide screen the
 * output step sits beside the game and patches and stays pinned while the list
 * scrolls, and on a phone a "Review output" shortcut above the dock moves to it.
 */

const stageRomAndPatches = async (patchCount) => {
  const [romFile, patchFile] = await Promise.all([loadFixtureFile(RAW_ROM), loadFixtureFile(RAW_PATCH)]);
  const bytes = await patchFile.arrayBuffer();
  const patches = Array.from(
    { length: patchCount },
    (_, index) => new File([bytes], `change-${index + 1}.ips`, { type: "application/octet-stream" }),
  );
  mount(createElement(ApplyPatchForm, { pageDrop: { files: [romFile, ...patches], id: 1 } }));
  await expect
    .poll(() => document.querySelectorAll("#rom-weaver-list-patch-stack > .card.patch").length, { timeout: 30000 })
    .toBe(patchCount);
  await waitForApplyButtonEnabled();
};

const useRwApp = () => {
  // The design-system selectors hang off .rw-app; the harness mounts bare.
  document.body.classList.add("rw-app");
  onTestFinished(async () => {
    document.body.classList.remove("rw-app");
    window.scrollTo(0, 0);
    await page.viewport(1280, 900);
  });
};

const applyButton = () => document.getElementById("rom-weaver-button-apply");

test("keeps the output step beside the patch list and in view on a wide screen", async () => {
  useRwApp();
  await page.viewport(1366, 768);
  await stageRomAndPatches(3);

  const container = document.getElementById("rom-weaver-container");
  expect(container.classList.contains("apply-split")).toBe(true);
  const output = document.getElementById("rom-weaver-row-output-file-name");
  const patchStep = document.getElementById("rom-weaver-row-patch-stack");
  // Beside the patches rather than below them.
  expect(output.getBoundingClientRect().left).toBeGreaterThanOrEqual(patchStep.getBoundingClientRect().right);
  expect(output.getBoundingClientRect().top).toBeLessThan(patchStep.getBoundingClientRect().top);
  // The narrower patch column stacks the cards instead of pairing them.
  const cards = Array.from(document.querySelectorAll("#rom-weaver-list-patch-stack > .card.patch"));
  expect(new Set(cards.map((card) => Math.round(card.getBoundingClientRect().left))).size).toBe(1);
  // Filename, format and Apply are on screen without scrolling.
  const filename = document.getElementById("rom-weaver-input-output-file-name");
  expect(filename.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  expect(applyButton().getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
});

test("keeps the Apply button reachable while a long patch list scrolls on a wide screen", async () => {
  useRwApp();
  await page.viewport(1366, 768);
  await stageRomAndPatches(9);

  const patchStep = document.getElementById("rom-weaver-row-patch-stack");
  const rect = patchStep.getBoundingClientRect();
  expect(rect.bottom).toBeGreaterThan(window.innerHeight);
  // Scroll halfway down the patch list: the pinned output step comes along.
  window.scrollTo(0, window.scrollY + rect.top + rect.height / 2 - window.innerHeight / 2);
  await expect
    .poll(() => {
      const button = applyButton().getBoundingClientRect();
      return button.top >= 0 && button.bottom <= window.innerHeight;
    })
    .toBe(true);
});

test("offers 'Review output' above the phone dock and only moves to the Apply button", async () => {
  useRwApp();
  await page.viewport(390, 844);
  // The full app carries the fixed dock's height in this in-flow spacer.
  const dockPad = document.createElement("div");
  dockPad.className = "dock-pad";
  document.body.append(dockPad);
  onTestFinished(() => dockPad.remove());
  await stageRomAndPatches(6);

  const dockHeight = () => dockPad.getBoundingClientRect().height;
  expect(dockHeight()).toBeGreaterThan(0);
  expect(applyButton().getBoundingClientRect().top).toBeGreaterThan(window.innerHeight - dockHeight());
  await expect.poll(() => document.getElementById("rom-weaver-button-review-output"), { timeout: 10000 }).toBeTruthy();
  const shortcut = document.getElementById("rom-weaver-button-review-output");
  expect(shortcut.textContent).toContain("Review output");
  // It floats above the dock rather than under it.
  expect(shortcut.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight - dockHeight());
  // A tap target a finger can hit.
  expect(shortcut.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);

  shortcut.click();
  await expect
    .poll(() => {
      const button = applyButton().getBoundingClientRect();
      return button.top >= 0 && button.bottom <= window.innerHeight - dockHeight();
    })
    .toBe(true);
  expect(document.activeElement).toBe(applyButton());
  // The filename field sits in view just above the button.
  const filename = document.getElementById("rom-weaver-input-output-file-name").getBoundingClientRect();
  expect(filename.top).toBeGreaterThanOrEqual(0);
  // Moving to the step never applies: no run has started and no output exists.
  expect(document.getElementById("rom-weaver-progress-apply")).toBeNull();
  expect(applyButton().textContent).not.toContain("Download");
  await expect.poll(() => document.getElementById("rom-weaver-button-review-output")).toBeNull();
});
