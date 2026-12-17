// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StartOverButton, StartOverProvider } from "../../../src/public/react/components/ds/start-over.tsx";
import { createWebappRootController } from "../../../src/webapp/webapp-controller.ts";

afterEach(cleanup);

describe("StartOverButton", () => {
  it("renders nothing when hidden or without a handler", () => {
    const { rerender } = render(<StartOverButton show={false} />);
    expect(screen.queryByRole("button")).toBeNull();

    rerender(<StartOverButton show />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  const renderWithHandler = () => {
    const onStartOver = vi.fn();
    render(
      <StartOverProvider onStartOver={onStartOver}>
        <StartOverButton show />
      </StartOverProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear and start over" }));
    return { dialog: within(screen.getByRole("dialog")), onStartOver };
  };

  it("asks for confirmation and invokes the StartOverProvider handler only when confirmed", () => {
    const { dialog, onStartOver } = renderWithHandler();
    expect(onStartOver).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole("button", { name: "Clear and start over" }));
    expect(onStartOver).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps everything when the confirmation is cancelled", () => {
    const { dialog, onStartOver } = renderWithHandler();
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(onStartOver).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("resets confirmation state when hidden and shown again", () => {
    const onStartOver = vi.fn();
    const { rerender } = render(
      <StartOverProvider onStartOver={onStartOver}>
        <StartOverButton show />
      </StartOverProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear and start over" }));
    expect(screen.getByRole("dialog")).toBeTruthy();

    rerender(
      <StartOverProvider onStartOver={onStartOver}>
        <StartOverButton show={false} />
      </StartOverProvider>,
    );
    rerender(
      <StartOverProvider onStartOver={onStartOver}>
        <StartOverButton show />
      </StartOverProvider>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("webappController.resetView", () => {
  it("resets only the requested view session and leaves other sessions intact", () => {
    const controller = createWebappRootController({ storage: null });
    controller.setCompressSessionState(true);
    controller.setConvertSessionState(true);
    controller.setPatcherInputState([{ fileName: "game.sfc" }]);

    controller.resetView("convert");
    expect(controller.getState().convertSession.active).toBe(false);
    expect(controller.getState().compressSession.active).toBe(true);
    expect(controller.getState().patcherSession.romFilePresent).toBe(true);

    controller.resetView("weave");
    expect(controller.getState().patcherSession.romFilePresent).toBe(false);
    expect(controller.getState().compressSession.active).toBe(true);
  });
});
