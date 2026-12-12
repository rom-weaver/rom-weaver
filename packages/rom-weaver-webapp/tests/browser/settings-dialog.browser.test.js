import { createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { preloadCatalog } from "../../src/presentation/localization/index.ts";
import { ConfirmDialog } from "../../src/public/react/components/ds/modal.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { LogDialog } from "../../src/webapp/components/log-dialog.tsx";
import { getDefaultSettings } from "../../src/webapp/settings/settings-state.ts";
import { SettingsPanel } from "../../src/webapp/webapp-settings.tsx";
import { createEmptyValidationState } from "../../src/webapp/webapp-state-types.ts";
import "../../src/webapp/design-system/index.css";
import "../../src/webapp/design-system/deferred.css";

let root;

const SettingsHarness = () => {
  const [open, setOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [slideOut, setSlideOut] = useState(false);
  const close = () => (dirty ? setConfirm(true) : setOpen(false));
  return createElement(
    "div",
    { className: "rw-app" },
    createElement("button", { onClick: () => setOpen(true), type: "button" }, "Open Settings"),
    open
      ? createElement(LogDialog, {
          closeAsksToDiscard: dirty,
          dockTabs: [{ dock: true, group: "patch", href: "#", icon: null, id: "apply", label: "Apply" }],
          initialTab: "settings",
          onClose: close,
          onSlideOutDone: () => {
            setSlideOut(false);
            setOpen(false);
          },
          slideOut,
          onLevelChange: () => undefined,
          open,
          settingsPanel: createElement("input", {
            "aria-label": "Detailed information",
            checked: dirty,
            onChange: (event) => setDirty(event.target.checked),
            type: "checkbox",
          }),
        })
      : null,
    createElement(ConfirmDialog, {
      body: "Your saved settings will be kept.",
      cancelLabel: "Keep editing",
      confirmLabel: "Discard changes",
      onCancel: () => setConfirm(false),
      onConfirm: () => {
        setConfirm(false);
        setDirty(false);
        setSlideOut(true);
      },
      open: confirm,
      title: "Discard settings changes?",
    }),
  );
};

beforeEach(() => {
  const host = document.createElement("div");
  document.body.replaceChildren(host);
  root = createRoot(host);
  root.render(createElement(SettingsHarness));
});

afterEach(async () => {
  root?.unmount();
  await page.viewport(1280, 900);
});

const settings = () => page.getByRole("dialog", { name: "Settings", exact: true });
const confirmation = () => page.getByRole("dialog", { name: "Discard settings changes?", exact: true });

const SettingsPanelHarness = ({ language = "en" }) => {
  const [draftSettings, setDraftSettings] = useState(() => ({ ...getDefaultSettings(), language }));
  return createElement(
    "div",
    { className: "rw-app" },
    createElement(
      RomWeaverSettingsProvider,
      { settings: draftSettings },
      createElement(LogDialog, {
        initialTab: "settings",
        onClose: () => undefined,
        onLevelChange: () => undefined,
        open: true,
        settingsPanel: createElement(SettingsPanel, {
          draftSettings,
          onDraftChange: (field, value) => setDraftSettings((draft) => ({ ...draft, [field]: value })),
          validation: createEmptyValidationState(),
        }),
      }),
    ),
  );
};

for (const [role, label] of [
  ["checkbox", "Store emulator saves on this device"],
  ["combobox", "File size units"],
]) {
  test(`Settings help for ${label} is hit-testable inside the native modal`, async () => {
    root.render(createElement(SettingsPanelHarness));
    const input = page.getByRole(role, { name: label, exact: true });
    await expect.element(input).toBeVisible();
    const trigger = page.getByRole("button", { name: `About ${label}`, exact: true });
    await trigger.click();
    await expect.element(trigger).toHaveAttribute("aria-expanded", "true");
    const panel = document.getElementById(trigger.element().getAttribute("aria-controls"));
    expect.soft(document.querySelector("dialog:modal").contains(panel)).toBe(true);
    await expect.element(page.elementLocator(panel)).toBeVisible();
    await expect
      .poll(() => {
        const rect = panel.getBoundingClientRect();
        return [0.1, 0.5, 0.9].every((fraction) =>
          panel.contains(document.elementFromPoint(rect.left + rect.width * fraction, rect.top + rect.height / 2)),
        );
      })
      .toBe(true);
    await trigger.click();
    await expect.element(trigger).toHaveAttribute("aria-expanded", "false");
    expect(document.getElementById(panel.id)).toBeNull();
  });
}

for (const width of [320, 1280]) {
  for (const language of ["en", "de", "es", "pt-br"]) {
    test(`Settings toggle targets do not overlap adjacent help at ${width}px in ${language}`, async () => {
      await page.viewport(width, 900);
      await preloadCatalog(language);
      root.render(createElement(SettingsPanelHarness, { language }));
      // The dialog opens in an effect. Until then its labels have no box.
      await expect.poll(() => document.querySelector("dialog:modal .setchecks label.popt.opt")).not.toBeNull();
      // A replaced hover transition rejects `finished`, which would fail `Promise.all`.
      await Promise.allSettled(
        document
          .getAnimations()
          .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
          .map((animation) => animation.finished),
      );
      const labels = [...document.querySelectorAll(".setchecks label.popt.opt")];
      expect(labels.length).toBeGreaterThan(0);
      for (const label of labels) {
        label.scrollIntoView({ block: "center" });
        const rect = label.getBoundingClientRect();
        expect.soft(rect.height, label.textContent).toBeGreaterThanOrEqual(44);
        const input = label.querySelector("input");
        expect(input.getBoundingClientRect().width).toBe(44);
        expect(input.getBoundingClientRect().height).toBe(26);
        const trigger = label.parentElement.querySelector(".info-btn");
        if (!trigger) continue;
        const hit = document.elementFromPoint(rect.right - 2, rect.top + rect.height / 2);
        expect.soft(label.contains(hit), label.textContent).toBe(true);
        const checked = input.checked;
        await page.elementLocator(label).click({ position: { x: rect.width - 2, y: rect.height / 2 } });
        await expect.poll(() => input.checked).toBe(!checked);
        await expect.element(page.elementLocator(trigger)).toHaveAttribute("aria-expanded", "false");
      }
    });
  }
}

test("Settings help does not intercept adjacent field edges", async () => {
  await page.viewport(320, 800);
  root.render(createElement(SettingsPanelHarness));
  const help = page.getByRole("button", { name: "About Log level", exact: true });
  await expect.element(help).toBeVisible();
  // A replaced hover transition rejects `finished`, which would fail `Promise.all`.
  await Promise.allSettled(
    document
      .getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
      .map((animation) => animation.finished),
  );
  help.element().focus();
  const input = document.getElementById("settings-byte-units");
  const fieldRect = input.getBoundingClientRect();
  const helpRect = help.element().getBoundingClientRect();
  const x = helpRect.left + helpRect.width / 2 - fieldRect.left;
  expect(x).toBeGreaterThanOrEqual(0);
  expect(x).toBeLessThan(fieldRect.width);
  expect(document.elementFromPoint(fieldRect.left + x, fieldRect.bottom - 5)).toBe(input);
  await page.elementLocator(input).click({ position: { x, y: fieldRect.height - 5 } });
  await expect.element(page.elementLocator(input)).toHaveFocus();
  await expect.element(help).toHaveAttribute("aria-expanded", "false");
  await userEvent.keyboard("{Escape}");
});

for (const method of ["Close", "Escape"]) {
  test(`dirty Settings ${method} keeps its confirmation interactive in the native top layer`, async () => {
    const opener = page.getByRole("button", { name: "Open Settings", exact: true });
    await opener.click();
    await page.getByRole("checkbox", { name: "Detailed information" }).click();
    const close = settings().getByRole("button", { name: "Close", exact: true });
    if (method === "Close") await close.click();
    else await userEvent.keyboard("{Escape}");

    await expect.element(confirmation()).toBeVisible();
    const native = document.querySelector("dialog:modal");
    const overlay = document.querySelector(".rw-modal");
    expect(native.contains(overlay), "confirmation must share the native dialog's top layer").toBe(true);
    expect(native.inert).toBe(false);
    await expect.poll(() => overlay.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard("{Tab}");
    await expect.element(confirmation().getByRole("button", { name: "Keep editing" })).toHaveFocus();
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    await expect.element(confirmation().getByRole("button", { name: "Discard changes" })).toHaveFocus();

    await confirmation().getByRole("button", { name: "Keep editing" }).click();
    await expect.element(confirmation()).not.toBeInTheDocument();
    await expect.element(settings()).toBeVisible();
    await expect.element(page.getByRole("checkbox", { name: "Detailed information" })).toBeChecked();
    await expect.poll(() => native.contains(document.activeElement)).toBe(true);
    expect(native.querySelector(".dlg-frame").inert).toBe(false);

    await close.click();
    await expect.element(confirmation()).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(confirmation()).not.toBeInTheDocument();
    await expect.element(settings()).toBeVisible();
    await expect.element(close).toHaveFocus();

    await close.click();
    await confirmation().getByRole("button", { name: "Discard changes" }).click();
    await expect.element(settings()).not.toBeInTheDocument();
    await expect.element(opener).toHaveFocus();
    await opener.click();
    await expect.element(page.getByRole("checkbox", { name: "Detailed information" })).not.toBeChecked();
  });
}

test("Close on a phone does not slide the page while it opens the discard prompt", async () => {
  await page.viewport(390, 800);
  await page.getByRole("button", { name: "Open Settings" }).click();
  const frame = document.querySelector(".dlg-frame");
  const close = settings().getByRole("button", { name: "Close", exact: true }).last();
  const slid = new Set();
  const observer = new MutationObserver(() => slid.add(frame.style.transform));
  observer.observe(frame, { attributeFilter: ["style"], attributes: true });

  await page.getByRole("checkbox", { name: "Detailed information" }).click();
  await close.click();
  await expect.element(confirmation()).toBeVisible();
  await new Promise((resolve) => setTimeout(resolve, 400));
  observer.disconnect();

  expect([...slid]).not.toContain("translateX(100%)");
  expect(frame.style.transform).toBe("");
});

test("Discarding on a phone slides the page out before closing", async () => {
  await page.viewport(390, 800);
  await page.getByRole("button", { name: "Open Settings" }).click();
  const frame = document.querySelector(".dlg-frame");

  await page.getByRole("checkbox", { name: "Detailed information" }).click();
  await settings().getByRole("button", { name: "Close", exact: true }).last().click();
  await expect.element(confirmation()).toBeVisible();
  expect(frame.style.transform).toBe("");

  await confirmation().getByRole("button", { name: "Discard changes" }).click();
  await expect.poll(() => frame.style.transform).toBe("translateX(100%)");
  await expect.element(settings()).not.toBeInTheDocument();
});

test("Close on a phone with nothing to discard slides the page out", async () => {
  await page.viewport(390, 800);
  await page.getByRole("button", { name: "Open Settings" }).click();
  const frame = document.querySelector(".dlg-frame");

  await settings().getByRole("button", { name: "Close", exact: true }).last().click();
  await expect.poll(() => frame.style.transform).toBe("translateX(100%)");
  await expect.element(settings()).not.toBeInTheDocument();
});

test("a phone's settings page has a Close button in the top right of its head", async () => {
  await page.viewport(390, 800);
  await page.getByRole("button", { name: "Open Settings" }).click();
  const close = settings().getByRole("button", { name: "Close", exact: true }).first();
  await expect.element(close).toBeVisible();

  const head = document.querySelector(".console-head").getBoundingClientRect();
  const x = close.element().getBoundingClientRect();
  expect(x.right).toBeLessThanOrEqual(head.right);
  expect(head.right - x.right).toBeLessThan(head.width / 4);
  expect(x.top - head.top).toBeLessThan(head.height / 2);

  await close.click();
  await expect.element(settings()).not.toBeInTheDocument();
});
