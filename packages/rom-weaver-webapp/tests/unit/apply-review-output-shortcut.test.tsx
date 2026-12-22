// @vitest-environment happy-dom
import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReviewOutputShortcut } from "../../src/public/react/apply-review-output-shortcut.tsx";

/**
 * The phone "Review output" shortcut: it shows only while the phone dock is up
 * and the Apply button sits below it, and a tap moves to the output step and
 * focuses the Apply button without pressing it.
 */

const rect = (top: number, height: number) =>
  ({ bottom: top + height, height, left: 0, right: 0, top, width: 0, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;

const stagePage = ({ applyTop, dock }: { applyTop: number; dock: number }) => {
  const app = document.createElement("div");
  app.className = "rw-app";
  const apply = document.createElement("button");
  apply.id = "rom-weaver-button-apply";
  apply.getBoundingClientRect = () => rect(applyTop, 46);
  const onApply = vi.fn();
  apply.addEventListener("click", onApply);
  const scrollIntoView = vi.fn();
  apply.scrollIntoView = scrollIntoView;
  const pad = document.createElement("div");
  pad.className = "dock-pad";
  pad.getBoundingClientRect = () => rect(0, dock);
  app.append(apply, pad);
  document.body.append(app);
  return { apply, onApply, scrollIntoView };
};

afterEach(() => {
  document.body.innerHTML = "";
});

describe("ReviewOutputShortcut", () => {
  it("shows above the dock while the Apply button is below it", () => {
    stagePage({ applyTop: window.innerHeight + 100, dock: 56 });
    const { container } = render(<ReviewOutputShortcut ready />);
    expect(container.querySelector("#rom-weaver-button-review-output")?.textContent).toBe("Review output");
  });

  it("stays hidden while the Apply button is already in view", () => {
    stagePage({ applyTop: 200, dock: 56 });
    const { container } = render(<ReviewOutputShortcut ready />);
    expect(container.querySelector("#rom-weaver-button-review-output")).toBeNull();
  });

  it("stays hidden without the phone dock or before the files are ready", () => {
    stagePage({ applyTop: window.innerHeight + 100, dock: 0 });
    expect(render(<ReviewOutputShortcut ready />).container.querySelector("button")).toBeNull();
    document.body.innerHTML = "";
    stagePage({ applyTop: window.innerHeight + 100, dock: 56 });
    expect(render(<ReviewOutputShortcut ready={false} />).container.querySelector("button")).toBeNull();
  });

  it("moves to the Apply button and focuses it without applying", () => {
    const { apply, onApply, scrollIntoView } = stagePage({ applyTop: window.innerHeight + 100, dock: 56 });
    const { container } = render(<ReviewOutputShortcut ready />);
    const shortcut = container.querySelector("#rom-weaver-button-review-output") as HTMLButtonElement;
    act(() => {
      fireEvent.click(shortcut);
    });
    expect(scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: "end" }));
    expect(document.activeElement).toBe(apply);
    expect(onApply).not.toHaveBeenCalled();
    expect(container.querySelector("#rom-weaver-button-review-output")).toBeNull();
  });
});
