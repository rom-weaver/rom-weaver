/**
 * The shell's Find, for a form mounted without the app around it: a page's search field opens it,
 * and these helpers type into it and pick a row the way a reader does.
 */
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { vi } from "vitest";

const { Masthead } = await import("../../src/webapp/components/shell.tsx");

const noop = () => undefined;
const PROPS = {
  currentTab: "patcher",
  homeHref: "/",
  onOpenLog: noop,
  onOpenSettings: noop,
  onOpenStatus: noop,
  onOpenWhatsNew: noop,
  onSelectTab: noop,
  tabs: [],
};

const waitFor = (predicate) => vi.waitUntil(predicate, { interval: 25, timeout: 5000 });

export const mountFindHost = (props = {}) => {
  const host = document.createElement("div");
  host.className = "rw-app";
  document.body.append(host);
  const root = createRoot(host);
  root.render(createElement(Masthead, { ...PROPS, ...props }));
  return () => {
    root.unmount();
    host.remove();
  };
};

export const findInput = () => document.querySelector(".find-input");
export const gameRows = () => [...document.querySelectorAll(".find-option.is-identify")];

// React tracks an input's value through the prototype setter, so assigning
// `input.value` directly leaves its onChange unfired and the state stale.
export const typeInFind = async (value) => {
  await waitFor(findInput);
  const input = findInput();
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

export const pickGame = async (name) => {
  const row = await waitFor(() => gameRows().find((option) => option.textContent.includes(name)));
  row.click();
};
