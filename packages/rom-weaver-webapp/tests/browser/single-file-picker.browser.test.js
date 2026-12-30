import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { page } from "vitest/browser";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ServerFilesContext } from "../../src/public/react/components/ds/server-files-context.tsx";
import { UnifiedDropZone } from "../../src/public/react/components/ds/unified-drop-zone.tsx";
import "../../src/webapp/design-system/index.css";

// The button sits inside the file picker's label, so only a real browser shows which picker a tap opens.

const IPHONE_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
const SERVER = {
  Dialog: () => createElement("div", { role: "dialog" }, "Server files"),
  hasServer: () => true,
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
const tapSingle = () => page.getByRole("button", { name: "Add single file" }).click();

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
  Object.defineProperty(navigator, "userAgent", { configurable: true, value: IPHONE_AGENT });
  window.addEventListener("click", recordPicker);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  root.unmount();
  container.remove();
  window.removeEventListener("click", recordPicker);
  delete navigator.userAgent;
});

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

test.each([375, 393, 1024])("puts both buttons on one row of the empty drop zone at %ipx", async (width) => {
  await page.viewport(width, 852);
  await renderZone({ big: true });
  const add = box(".main.bead");
  const single = box(".single-file");
  const zone = box(".drop");
  expect(Math.abs(single.top - add.top)).toBeLessThan(2);
  expect(single.left).toBeGreaterThan(add.right);
  expect(single.right).toBeLessThanOrEqual(zone.right);
  expect(add.left).toBeGreaterThanOrEqual(zone.left);
  expect(single.height).toBeGreaterThanOrEqual(44);
});

test("puts the button under the add row once files are added", async () => {
  await renderZone({ big: false });
  const single = box(".single-file");
  expect(single.top).toBeGreaterThanOrEqual(box(".main.btnish").bottom);
  expect(single.bottom).toBeLessThanOrEqual(box(".drop").bottom);
  expect(single.height).toBeGreaterThanOrEqual(44);
});
