// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTimedDismiss } from "../../../src/public/react/use-timed-dismiss.ts";

const onDismiss = vi.fn();
const Row = ({ subject }: { subject?: string }) => {
  const ref = useTimedDismiss<HTMLDivElement>(onDismiss, subject);
  return (
    <div data-testid="row" ref={ref}>
      <button type="button">Undo</button>
    </div>
  );
};
const wait = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

beforeEach(() => {
  onDismiss.mockReset();
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a notice that closes by itself", () => {
  it("closes after 10 seconds", () => {
    render(<Row subject="copied" />);
    wait(9999);
    expect(onDismiss).not.toHaveBeenCalled();
    wait(1);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("stays without a subject, and starts over for a new one", () => {
    const { rerender } = render(<Row />);
    wait(60_000);
    rerender(<Row subject="question" />);
    wait(9000);
    rerender(<Row subject="copied" />);
    wait(9999);
    expect(onDismiss).not.toHaveBeenCalled();
    wait(1);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("starts over when the pointer moves over it", () => {
    render(<Row subject="copied" />);
    wait(9000);
    fireEvent.pointerMove(screen.getByTestId("row"));
    wait(9999);
    expect(onDismiss).not.toHaveBeenCalled();
    wait(1);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("stays while the keyboard focus is in it", () => {
    render(<Row subject="copied" />);
    const button = screen.getByRole("button");
    act(() => button.focus());
    wait(30_000);
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => button.blur());
    wait(10_000);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("waits for a hidden page to show again", () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    render(<Row subject="copied" />);
    wait(60_000);
    expect(onDismiss).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    wait(9999);
    expect(onDismiss).not.toHaveBeenCalled();
    wait(1);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("closes on time in a player that goes idle without a fade", async () => {
    render(
      <div className="emulator-player-shell" data-testid="player">
        <Row subject="copied" />
      </div>,
    );
    wait(6000);
    screen.getByTestId("player").toggleAttribute("data-idle", true);
    await act(() => vi.advanceTimersByTimeAsync(0));
    wait(4000);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it.each([
    { hidden: "an idle fullscreen player fades it out", name: "data-idle", on: "", testId: "player" },
    { hidden: "the menu covers it", name: "class", on: "emulator-player-stage has-menu", testId: "stage" },
  ])("waits while $hidden", async ({ name, on, testId }) => {
    render(
      <div className="emulator-player-shell" data-testid="player">
        <div className="emulator-player-stage" data-testid="stage">
          <Row subject="copied" />
        </div>
      </div>,
    );
    const target = screen.getByTestId(testId);
    const before = target.getAttribute(name);
    const row = screen.getByTestId("row");
    const setHidden = async (isHidden: boolean) => {
      row.style.pointerEvents = isHidden ? "none" : "";
      if (isHidden) target.setAttribute(name, on);
      else if (before === null) target.removeAttribute(name);
      else target.setAttribute(name, before);
      await act(() => vi.advanceTimersByTimeAsync(0));
    };
    wait(3000);
    await setHidden(true);
    wait(60_000);
    expect(onDismiss).not.toHaveBeenCalled();
    await setHidden(false);
    wait(9990);
    expect(onDismiss).not.toHaveBeenCalled();
    wait(10);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("counts only while it is in view", () => {
    let report: (isIntersecting: boolean) => void = () => undefined;
    const disconnect = vi.fn();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        disconnect = disconnect;
        observe = vi.fn();
        constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
          report = (isIntersecting) => callback([{ isIntersecting }]);
        }
      },
    );
    const { unmount } = render(<Row subject="copied" />);
    wait(60_000);
    report(true);
    wait(5000);
    report(false);
    wait(60_000);
    expect(onDismiss).not.toHaveBeenCalled();
    report(true);
    wait(10_000);
    expect(onDismiss).toHaveBeenCalledOnce();
    unmount();
    expect(disconnect).toHaveBeenCalledOnce();
  });
});
