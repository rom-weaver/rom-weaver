/** Known-good and known-bad controls for the shared touch-target check. */
import { afterEach, expect, test } from "vitest";
import { findTouchTargetProblems } from "./touch-targets-shared.js";

afterEach(() => document.body.replaceChildren());

const button = (style, name = "Target") =>
  `<button aria-label="${name}" style="position:absolute;padding:0;border:0;${style}"></button>`;
const HALO = "<style>.halo::after{content:'';position:absolute;inset:-6px}</style>";

test.each([
  ["a 24px control", button("left:50px;top:50px;width:24px;height:24px")],
  ["a round 24px control", button("left:50px;top:50px;width:24px;height:24px;border-radius:50%")],
  [
    "a 14px control with a 6px halo",
    HALO + button("left:50px;top:50px;width:14px;height:14px").replace("<button", '<button class="halo"'),
  ],
  [
    "a small checkbox inside a tall label",
    '<label style="display:flex;height:30px;width:200px"><input type="checkbox">Name</label>',
  ],
  ["a link inside a sentence", '<p style="font-size:12px;line-height:14px">Read <a href="#a">the guide</a> first.</p>'],
  ["an input hidden behind a button", '<input type="file" style="position:absolute;width:1px;height:1px">'],
  [
    "a neighbor that trims an edge but leaves 24px clear",
    button("left:50px;top:50px;width:100px;height:40px") +
      button("left:50px;top:20px;width:100px;height:34px", "Other"),
  ],
])("accepts %s", (_name, html) => {
  document.body.innerHTML = html;
  expect(findTouchTargetProblems()).toEqual([]);
});

test.each([
  [
    "a 16px tall control with empty space around it",
    button("left:50px;top:50px;width:200px;height:16px"),
    'needs 24px: button "Target"',
  ],
  [
    "a standalone 14px link",
    '<a href="#a" style="display:block;width:80px;height:14px">Guide</a>',
    'needs 24px: a "Guide"',
  ],
  [
    "a neighbor that covers part of a 24px control",
    button("left:50px;top:50px;width:100px;height:24px") +
      button("left:50px;top:20px;width:100px;height:36px", "Other"),
    'needs 24px: button "Target"',
  ],
  [
    "a neighbor that covers only a corner",
    button("left:50px;top:50px;width:24px;height:24px") + button("left:20px;top:20px;width:40px;height:40px", "Other"),
    'covered by button "Other"',
  ],
  [
    "a short label that takes taps for its hidden input",
    '<label style="display:block;height:16px;width:200px"><input type="checkbox" style="position:absolute;width:1px;height:1px;pointer-events:none">Name</label>',
    "needs 24px: input",
  ],
  [
    "a small link next to only an arrow",
    '<p style="font-size:12px;line-height:14px"><a href="#a">Version one</a> →</p>',
    'needs 24px: a "Version one"',
  ],
])("reports %s", (_name, html, problem) => {
  document.body.innerHTML = html;
  expect(findTouchTargetProblems()).toEqual([expect.stringContaining(problem)]);
});
