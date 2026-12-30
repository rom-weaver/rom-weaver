import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { page } from "vitest/browser";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ServerFilesContext } from "../../src/public/react/components/ds/server-files-context.tsx";
import { UnifiedDropZone } from "../../src/public/react/components/ds/unified-drop-zone.tsx";
import "../../src/webapp/design-system/index.css";

// The link sits inside the file picker's label, so only a real browser shows which picker a tap opens.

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
  await expect.poll(() => container.querySelector(".several-files")).toBeTruthy();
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

  await page.getByRole("button", { name: "Choose several files" }).click();
  expect(opened).toEqual(["several"]);
  expect(onBrowseStart).toHaveBeenCalledTimes(1);

  await page.elementLocator(container.querySelector(addFiles)).click();
  expect(opened).toEqual(["several", "one"]);
  expect(onBrowseStart).toHaveBeenCalledTimes(2);
});

test("goes straight to the device from the link when a server is set up", async () => {
  await renderZone({ big: true }, SERVER);

  await page.getByRole("button", { name: "Choose several files" }).click();
  expect(opened).toEqual(["several"]);
  expect(container.querySelector('[role="dialog"]')).toBeNull();

  await page.elementLocator(container.querySelector(".main.bead")).click();
  expect(opened).toEqual(["several"]);
  await expect.poll(() => container.querySelector('[role="dialog"]')).toBeTruthy();
});

test("gives the link a full tap target inside the drop zone", async () => {
  await renderZone({ big: true });
  const link = container.querySelector(".several-files").getBoundingClientRect();
  const zone = container.querySelector(".drop").getBoundingClientRect();
  expect(link.height).toBeGreaterThanOrEqual(44);
  expect(link.bottom).toBeLessThanOrEqual(zone.bottom);
});
