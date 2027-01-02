import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { page } from "vitest/browser";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { ServerFilesContext } from "../../src/public/react/components/ds/server-files-context.tsx";
import { UnifiedDropZone } from "../../src/public/react/components/ds/unified-drop-zone.tsx";
import "../../src/webapp/design-system/index.css";

// The button sits inside the file picker's label, so only a real browser shows which picker a tap opens.

const SERVER = {
  Dialog: () => createElement("div", { role: "dialog" }, "Server files"),
  hasServer: () => true,
};

/** Copies out the rules that only iPhone and iPad apply, so this browser applies them. Returns the undo. */
const applyIosRules = () => {
  const added = [];
  const visit = (parent) => {
    for (const rule of parent.cssRules) {
      if (rule instanceof CSSSupportsRule && rule.cssText.includes(".single-file")) {
        for (const inner of rule.cssRules) {
          const index = parent.insertRule(inner.cssText, parent.cssRules.length);
          added.push([parent, parent.cssRules[index]]);
        }
      } else if (rule.cssRules && "insertRule" in rule && !(rule instanceof CSSStyleRule)) visit(rule);
    }
  };
  for (const sheet of document.styleSheets) visit(sheet);
  return () => {
    for (const [parent, rule] of added) parent.deleteRule([...parent.cssRules].indexOf(rule));
  };
};

let root;
let container;
let opened;

/** Records each picker the page would open, then keeps it closed. */
const recordPicker = (event) => {
  if (!(event.target instanceof HTMLInputElement && event.target.type === "file")) return;
  if (!event.defaultPrevented) opened.push(event.target.multiple ? "several" : "one");
  event.preventDefault();
};

const box = (selector) => container.querySelector(selector).getBoundingClientRect();
const tapSingle = () => page.elementLocator(container.querySelector(".single-file")).click();

const renderZone = async (props, server = null) => {
  root.render(
    createElement(
      ServerFilesContext.Provider,
      { value: server },
      createElement(
        "div",
        { className: "rw-app" },
        createElement(UnifiedDropZone, {
          addLabel: "Add more",
          heroLabel: "Drop files",
          heroLabelCoarse: "Tap to add files",
          onFiles: () => undefined,
          ...props,
        }),
      ),
    ),
  );
  await expect.poll(() => container.querySelector(".single-file")).toBeTruthy();
};

beforeEach(async () => {
  await page.viewport(393, 852);
  opened = [];
  window.addEventListener("click", recordPicker);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  root.unmount();
  container.remove();
  window.removeEventListener("click", recordPicker);
});

test.each([true, false])("stays hidden away from iPhone and iPad (empty zone: %s)", async (big) => {
  await renderZone({ big });
  expect(getComputedStyle(container.querySelector(".single-file")).display).toBe("none");
});

describe("on iPhone and iPad", () => {
  let undo;
  beforeAll(() => {
    undo = applyIosRules();
  });
  afterAll(() => undo());

  test.each([
    ["empty", true, ".main.bead"],
    ["filled", false, ".main.btnish"],
  ])("opens one picker per tap in an %s drop zone", async (_state, big, addFiles) => {
    const onBrowseStart = vi.fn();
    await renderZone({ big, onBrowseStart });

    await tapSingle();
    expect(opened).toEqual(["one"]);
    expect(onBrowseStart).toHaveBeenCalledTimes(1);

    await page.elementLocator(container.querySelector(addFiles)).click();
    expect(opened).toEqual(["one", "several"]);
    expect(onBrowseStart).toHaveBeenCalledTimes(2);
  });

  test("goes straight to the device from the single-file button when a server is set up", async () => {
    await renderZone({ big: true }, SERVER);

    await tapSingle();
    expect(opened).toEqual(["one"]);
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    await page.elementLocator(container.querySelector(".main.bead")).click();
    expect(opened).toEqual(["one"]);
    await expect.poll(() => container.querySelector('[role="dialog"]')).toBeTruthy();
  });

  test.each([375, 393, 1024])("puts the link under a wide add button in the empty zone at %ipx", async (width) => {
    await page.viewport(width, 852);
    await renderZone({ big: true });
    const add = box(".main.bead");
    const single = box(".single-file");
    const zone = box(".drop");
    expect(single.top).toBeGreaterThanOrEqual(add.bottom);
    expect(single.bottom).toBeLessThanOrEqual(zone.bottom);
    expect(add.width).toBeGreaterThanOrEqual(Math.min(zone.width * 0.75, 360) - 1);
    expect(add.left).toBeGreaterThanOrEqual(zone.left);
    expect(add.right).toBeLessThanOrEqual(zone.right);
    expect(single.height).toBeGreaterThanOrEqual(44);
    // Blank space beside the link MUST NOT open the one-file picker.
    expect(single.width).toBeLessThan(add.width);
  });

  test("puts the button under the add row once files are added", async () => {
    await renderZone({ big: false });
    const single = box(".single-file");
    expect(single.top).toBeGreaterThanOrEqual(box(".main.btnish").bottom);
    expect(single.bottom).toBeLessThanOrEqual(box(".drop").bottom);
    expect(single.height).toBeGreaterThanOrEqual(44);
  });
});
