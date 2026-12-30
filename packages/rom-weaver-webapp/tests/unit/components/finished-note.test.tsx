// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OutputRunAction } from "../../../src/public/react/components/ds/workflow-output-step.tsx";

const stubInstalledIosApp = () =>
  vi.stubGlobal("navigator", {
    maxTouchPoints: 5,
    platform: "iPhone",
    standalone: true,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
  });

const renderFinished = (saveStarted: boolean, onNext = vi.fn()) =>
  render(
    <OutputRunAction
      download={{ format: "Patch .bps", size: "64 B" }}
      finished={{
        fileName: "hack.bps",
        next: { icon: null, id: "next", label: "Try the patch", onClick: onNext },
        saveStarted,
      }}
      id="download"
    >
      Create
    </OutputRunAction>,
  );

const buttonIds = (container: HTMLElement) =>
  Array.from(container.querySelectorAll("button"), (button) => [button.id, button.classList.contains("primary")]);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a finished run", () => {
  it("says where the saved file is, and leads with another download", () => {
    const onNext = vi.fn();
    const { container } = renderFinished(true, onNext);
    expect(screen.getByRole("status").textContent).toBe("Done. hack.bps is in your downloads.");
    expect(buttonIds(container)).toEqual([
      ["download", true],
      ["next", false],
    ]);
    const again = screen.getByRole("button", { name: "Download hack.bps again" });
    expect(again.querySelector(".dl-fmt")?.textContent).toBe("Download again");
    expect(again.querySelector(".dl-name")?.textContent).toBe("Patch .bps");
    expect(again.querySelector(".dl-size, .dl-total")?.textContent).toBe("64 B");
    fireEvent.click(screen.getByRole("button", { name: /^Try the patch/ }));
    expect(onNext).toHaveBeenCalledOnce();
  });

  it("offers the first download until a save has started", () => {
    const { container } = renderFinished(false);
    expect(screen.getByRole("status").textContent).toBe("Done. hack.bps is ready to download.");
    expect(buttonIds(container)).toEqual([
      ["download", true],
      ["next", false],
    ]);
    expect(screen.getByRole("button", { name: /^Download Patch \.bps/ })).toBeTruthy();
  });

  it("does not claim a save in an installed iOS app, which saves only from a fresh tap", () => {
    stubInstalledIosApp();
    renderFinished(true);
    expect(screen.getByRole("status").textContent).toBe("Done. hack.bps is ready to download.");
    expect(screen.queryByText("Download again")).toBeNull();
  });
});
