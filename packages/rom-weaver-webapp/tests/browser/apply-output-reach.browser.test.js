import { createElement } from "react";
import { expect, onTestFinished, test } from "vitest";
import { page } from "vitest/browser";
import { ApplyPatchForm } from "../../src/public/react/index.tsx";
import "../../src/webapp/design-system/index.css";
// The patch cards' Properties headers are styled here; without it their readouts wrap and move Apply.
import "../../src/webapp/design-system/deferred.css";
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
 * A long patch list pushes Apply below the screen or behind the phone dock.
 * A floating "Review output" shortcut moves to it. On every screen the
 * Apply button spans the output card.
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

test("offers 'Review output' in the corner on a wide screen, clear of an open patch menu", async () => {
  useRwApp();
  await page.viewport(1280, 700);
  await stageRomAndPatches(6);
  const shortcut = () => document.getElementById("rom-weaver-button-review-output");
  await expect.poll(shortcut, { timeout: 10000 }).toBeTruthy();
  await expect.element(page.elementLocator(shortcut())).toBeVisible();
  const corner = shortcut().getBoundingClientRect();
  expect(corner.left).toBeGreaterThan(window.innerWidth / 2);
  expect(corner.top).toBeGreaterThan(window.innerHeight / 2);
  expect(corner.bottom).toBeLessThanOrEqual(window.innerHeight);

  const menuButton = document.querySelector("#rom-weaver-list-patch-stack .patch-menu-btn");
  menuButton.click();
  await expect.poll(() => getComputedStyle(shortcut()).visibility).toBe("hidden");
  menuButton.click();
  await expect.poll(() => getComputedStyle(shortcut()).visibility).toBe("visible");

  shortcut().click();
  await expect
    .poll(() => {
      const button = applyButton().getBoundingClientRect();
      return button.top >= 0 && button.bottom <= window.innerHeight;
    })
    .toBe(true);
  expect(document.activeElement).toBe(applyButton());
});

test("the Apply button spans the output card on a wide screen", async () => {
  useRwApp();
  await page.viewport(1280, 900);
  await stageRomAndPatches(1);
  // The filename row spans the card, as does the Play it button after a run.
  const row = document.querySelector(".apply-output .outbar").getBoundingClientRect();
  const button = applyButton().getBoundingClientRect();
  expect(row.width).toBeGreaterThan(600);
  expect(Math.abs(button.width - row.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(button.left - row.left)).toBeLessThanOrEqual(1);
});
