import { createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { preloadCatalog } from "../../src/presentation/localization/index.ts";
import { ConfirmDialog } from "../../src/public/react/components/ds/modal.tsx";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { LogDialog } from "../../src/webapp/components/log-dialog.tsx";
import { getDefaultSettings } from "../../src/webapp/settings/settings-state.ts";
import { SettingsPanel, SettingsSwitch } from "../../src/webapp/webapp-settings.tsx";
import { createEmptyValidationState } from "../../src/webapp/webapp-state-types.ts";
import "../../src/webapp/design-system/index.css";
import "../../src/webapp/design-system/deferred.css";

let root;

const SettingsHarness = () => {
  const [open, setOpen] = useState(false);
  const [detailed, setDetailed] = useState(false);
  const [confirm, setConfirm] = useState(false);
  return createElement(
    "div",
    { className: "rw-app" },
    createElement("button", { onClick: () => setOpen(true), type: "button" }, "Open Settings"),
    open
      ? createElement(LogDialog, {
          dockTabs: [{ dock: true, group: "patch", href: "#", icon: null, id: "apply", label: "Apply" }],
          initialTab: "settings",
          onClose: () => setOpen(false),
          onLevelChange: () => undefined,
          onRestoreDefaults: () => setConfirm(true),
          open,
          settingsPanel: createElement("input", {
            "aria-label": "Detailed information",
            checked: detailed,
            onChange: (event) => setDetailed(event.target.checked),
            type: "checkbox",
          }),
        })
      : null,
    createElement(ConfirmDialog, {
      body: "The settings here return to their defaults.",
      cancelLabel: "Cancel",
      confirmLabel: "Reset settings",
      onCancel: () => setConfirm(false),
      onConfirm: () => {
        setConfirm(false);
        setDetailed(false);
      },
      open: confirm,
      title: "Reset settings?",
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
const confirmation = () => page.getByRole("dialog", { name: "Reset settings?", exact: true });

const SettingsPanelHarness = ({ language = "en", tab = "settings" }) => {
  const [draftSettings, setDraftSettings] = useState(() => ({ ...getDefaultSettings(), language }));
  const shared = {
    draftSettings,
    onDraftChange: (field, value) => setDraftSettings((draft) => ({ ...draft, [field]: value })),
    validation: createEmptyValidationState(),
  };
  return createElement(
    "div",
    { className: "rw-app" },
    createElement(
      RomWeaverSettingsProvider,
      { settings: draftSettings },
      createElement(LogDialog, {
        initialTab: tab,
        onClose: () => undefined,
        onLevelChange: () => undefined,
        open: true,
        renderSetting: (fieldKey) => createElement(SettingsSwitch, { fieldKey, ...shared }),
        settingsPanel: createElement(SettingsPanel, shared),
      }),
    ),
  );
};

for (const [role, label, tab] of [
  ["checkbox", "Store emulator saves on this device", "storage"],
  ["combobox", "File size units", "settings"],
]) {
  test(`Settings help for ${label} is hit-testable inside the native modal`, async () => {
    root.render(createElement(SettingsPanelHarness, { tab }));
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

for (const width of [390, 600, 1280]) {
  test(`Settings shows one title and one Advanced control, with its rows apart, at ${width}px`, async () => {
    await page.viewport(width, 900);
    root.render(createElement(SettingsPanelHarness));
    await expect.poll(() => document.querySelector("dialog:modal .setrow")).not.toBeNull();
    const visible = (selector) =>
      [...document.querySelectorAll(selector)].filter((element) => element.getClientRects().length > 0);
    expect(visible(".log-dlg h2").map((heading) => heading.textContent)).toEqual(["Settings"]);
    const advanced = visible(".log-dlg button").filter((button) => /advanced/i.test(button.textContent));
    expect(advanced.map((button) => button.getAttribute("role"))).toEqual(["switch"]);
    for (const row of document.querySelectorAll(".setrow + .setrow")) {
      // Layout offsets skip the opening animation's scale. They are whole pixels, so an 8px gap can read 7.
      const gap = row.offsetTop - row.previousElementSibling.offsetTop - row.previousElementSibling.offsetHeight;
      expect.soft(gap, row.textContent).toBeGreaterThanOrEqual(7);
    }
  });
}

for (const [width, list] of [
  [390, ".settings-sections-bar"],
  [1280, ".console-sections"],
]) {
  test(`Settings lists its groups and reads as one scrolling column at ${width}px`, async () => {
    await page.viewport(width, 800);
    root.render(createElement(SettingsPanelHarness));
    const links = () =>
      [...document.querySelectorAll(".settings-section-link")].filter((link) => link.getClientRects().length > 0);
    const groups = () => [...document.querySelectorAll("dialog:modal .settings-panel > .setgroup")];
    await expect.poll(() => links().length).toBeGreaterThan(3);
    await expect
      .poll(() => links().map((link) => link.textContent))
      .toEqual(groups().map((group) => group.querySelector(".gtitle").textContent));
    expect(links().every((link) => link.closest(list))).toBe(true);
    expect(new Set(groups().map((group) => group.offsetLeft)).size).toBe(1);
    expect(getComputedStyle(document.documentElement).overflow).toBe("hidden");
    const dialog = document.querySelector("dialog:modal");
    expect(dialog.scrollHeight).toBeLessThanOrEqual(dialog.clientHeight + 1);
    for (const input of document.querySelectorAll(".settings-panel .setchecks .slabel input[type='checkbox']")) {
      const row = input.closest(".slabel").getBoundingClientRect();
      expect.soft(row.right - input.getBoundingClientRect().right).toBeLessThan(2);
    }

    const behavior = links().find((link) => link.textContent === "Behavior");
    expect(links()[0].getAttribute("aria-current")).toBe("true");
    behavior.click();
    const body = document.querySelector("dialog:modal .settings-body");
    const group = document.querySelector("#settings-group-behavior");
    await expect
      .poll(() => Math.abs(group.getBoundingClientRect().top - body.getBoundingClientRect().top))
      .toBeLessThan(32);
    await expect.poll(() => behavior.getAttribute("aria-current")).toBe("true");
    expect(links().filter((link) => link.hasAttribute("aria-current"))).toEqual([behavior]);

    // On a tall window the second-to-last group cannot reach the top.
    await page.viewport(width, 2000);
    body.scrollTop = body.scrollHeight;
    const beforeLast = links().at(-2);
    await expect.poll(() => links().at(-1).getAttribute("aria-current")).toBe("true");
    body.scrollTop = 0;
    await expect.poll(() => links()[0].getAttribute("aria-current")).toBe("true");
    beforeLast.click();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(links().filter((link) => link.hasAttribute("aria-current"))).toEqual([beforeLast]);
  });
}

test("an open codec list stays on screen when the window changes size", async () => {
  await page.viewport(1280, 720);
  root.render(createElement(SettingsPanelHarness));
  const advanced = page.getByRole("switch", { name: /advanced/i });
  await expect.element(advanced).toBeVisible();
  // The preference outlives the test in localStorage.
  const wasOn = advanced.element().getAttribute("aria-checked") === "true";
  if (!wasOn) await advanced.click();
  try {
    await expect.poll(() => document.querySelector(".codec-combobox input")).not.toBeNull();
    const input = document.querySelector(".codec-combobox input");
    await page.elementLocator(input).click();
    await expect.poll(() => document.querySelector(".codec-combobox-option")).not.toBeNull();
    await page.viewport(390, 844);
    // Safari scrolls the dialog back to its top here, which leaves the field below the window's edge.
    const scroller = input.closest(".settings-body");
    scroller.scrollTop = 0;
    scroller.style.paddingTop = "720px";
    await page.viewport(1280, 720);
    await expect
      .poll(
        () => {
          const rect = document.querySelector(".codec-combobox-option")?.getBoundingClientRect();
          return !!rect && innerWidth === 1280 && rect.top >= 0 && rect.bottom <= innerHeight;
        },
        { timeout: 5_000 },
      )
      .toBe(true);
  } finally {
    if (!wasOn) await advanced.click();
  }
});

for (const width of [320, 1280]) {
  for (const [language, tab] of ["en", "de", "es", "pt-br"].flatMap((name) => [
    [name, "settings"],
    [name, "storage"],
  ])) {
    test(`The ${tab} toggle targets do not overlap adjacent help at ${width}px in ${language}`, async () => {
      await page.viewport(width, 900);
      await preloadCatalog(language);
      root.render(createElement(SettingsPanelHarness, { language, tab }));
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
  test(`changed Settings closes on ${method} without asking`, async () => {
    const opener = page.getByRole("button", { name: "Open Settings", exact: true });
    await opener.click();
    await page.getByRole("checkbox", { name: "Detailed information" }).click();
    if (method === "Close") await settings().getByRole("button", { name: "Close", exact: true }).click();
    else await userEvent.keyboard("{Escape}");

    await expect.element(settings()).not.toBeInTheDocument();
    await expect.element(confirmation()).not.toBeInTheDocument();
    await expect.element(opener).toHaveFocus();
    await opener.click();
    await expect.element(page.getByRole("checkbox", { name: "Detailed information" })).toBeChecked();
  });
}

test("Defaults keeps its confirmation interactive in the native top layer", async () => {
  await page.getByRole("button", { name: "Open Settings", exact: true }).click();
  await page.getByRole("checkbox", { name: "Detailed information" }).click();
  const defaults = settings().getByRole("button", { name: "Defaults", exact: true });
  await defaults.click();

  await expect.element(confirmation()).toBeVisible();
  const native = document.querySelector("dialog:modal");
  const overlay = document.querySelector(".rw-modal");
  expect(native.contains(overlay), "confirmation must share the native dialog's top layer").toBe(true);
  expect(native.inert).toBe(false);
  await expect.poll(() => overlay.contains(document.activeElement)).toBe(true);
  await userEvent.keyboard("{Tab}");
  await expect.element(confirmation().getByRole("button", { name: "Cancel" })).toHaveFocus();
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  await expect.element(confirmation().getByRole("button", { name: "Reset settings" })).toHaveFocus();

  await confirmation().getByRole("button", { name: "Cancel" }).click();
  await expect.element(confirmation()).not.toBeInTheDocument();
  await expect.element(settings()).toBeVisible();
  await expect.element(page.getByRole("checkbox", { name: "Detailed information" })).toBeChecked();
  await expect.poll(() => native.contains(document.activeElement)).toBe(true);
  expect(native.querySelector(".dlg-frame").inert).toBe(false);

  await defaults.click();
  await expect.element(confirmation()).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(confirmation()).not.toBeInTheDocument();
  await expect.element(settings()).toBeVisible();
  await expect.element(defaults).toHaveFocus();

  await defaults.click();
  await confirmation().getByRole("button", { name: "Reset settings" }).click();
  await expect.element(confirmation()).not.toBeInTheDocument();
  await expect.element(settings()).toBeVisible();
  await expect.element(page.getByRole("checkbox", { name: "Detailed information" })).not.toBeChecked();
});

// Records every transform the page takes, so a close that animates first is caught.
const watchTransforms = (frame) => {
  const seen = new Set();
  const observer = new MutationObserver(() => seen.add(frame.style.transform));
  observer.observe(frame, { attributeFilter: ["style"], attributes: true });
  return () => {
    for (const record of observer.takeRecords()) seen.add(record.target.style.transform);
    observer.disconnect();
    return [...seen];
  };
};
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

test("Defaults on a phone leaves the page in place while it asks", async () => {
  await page.viewport(390, 800);
  await page.getByRole("button", { name: "Open Settings" }).click();
  const transforms = watchTransforms(document.querySelector(".dlg-frame"));

  await settings().getByRole("button", { name: "Defaults", exact: true }).click();
  await expect.element(confirmation()).toBeVisible();
  await expect.element(settings()).toBeVisible();
  expect(transforms()).toEqual([]);
});

test("Close on a phone closes the page with no animation", async () => {
  await page.viewport(390, 800);
  await page.getByRole("button", { name: "Open Settings" }).click();
  const transforms = watchTransforms(document.querySelector(".dlg-frame"));

  settings().getByRole("button", { name: "Close", exact: true }).last().element().click();
  await nextFrame();
  expect(document.querySelector(".log-dlg")).toBeNull();
  expect(transforms()).toEqual([]);
});

test("a touch swipe that closes the page cancels the tap on the page underneath", async () => {
  await page.viewport(390, 800);
  await page.getByRole("button", { name: "Open Settings" }).click();
  const edge = document.querySelector(".console-edge");
  const send = (type, clientX) =>
    edge.dispatchEvent(
      new PointerEvent(type, { bubbles: true, button: 0, clientX, clientY: 400, pointerId: 1, pointerType: "touch" }),
    );
  // Synthetic pointers cannot be captured.
  document.querySelector(".dlg-frame").setPointerCapture = () => undefined;
  send("pointerdown", 8);
  // Past a quarter of the width closes the page unless the finger moves back fast.
  send("pointermove", 120);
  send("pointerup", 120);
  await expect.element(settings()).not.toBeInTheDocument();

  const end = new Event("touchend", { bubbles: true, cancelable: true });
  edge.dispatchEvent(end);
  expect(end.defaultPrevented).toBe(true);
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

for (const width of [320, 740, 1280]) {
  test(`the compression slider is a full touch target, clear of its help, at ${width}px`, async () => {
    await page.viewport(width, width === 740 ? 430 : 900);
    root.render(createElement(SettingsPanelHarness));
    const help = page.getByRole("button", { name: "About Compression level", exact: true });
    await expect.element(help).toBeVisible();
    // A replaced hover transition rejects `finished`, which would fail `Promise.all`.
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished),
    );
    const slider = document.getElementById("settings-compression-profile");
    slider.scrollIntoView({ block: "center" });
    const rect = slider.getBoundingClientRect();
    // Checked directly: the axe rule passes a short slider when the system font keeps the help button off its center.
    expect(rect.height).toBeGreaterThanOrEqual(24);
    const helpRect = help.element().getBoundingClientRect();
    expect(helpRect.bottom).toBeLessThanOrEqual(rect.top);
    const helpCenter = helpRect.left + helpRect.width / 2;
    for (const x of [rect.left + 2, helpCenter, rect.right - 2]) {
      for (const y of [rect.top + 1, rect.bottom - 1]) expect.soft(document.elementFromPoint(x, y)).toBe(slider);
    }
  });
}
