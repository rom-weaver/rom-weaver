// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StartOverButton, StartOverProvider } from "../../../src/public/react/components/ds/start-over.tsx";

afterEach(cleanup);

describe("StartOverButton", () => {
  it("renders nothing when hidden or without a handler", () => {
    const { rerender } = render(<StartOverButton show={false} />);
    expect(screen.queryByRole("button")).toBeNull();

    rerender(<StartOverButton show />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("invokes the StartOverProvider handler when clicked", () => {
    const onStartOver = vi.fn();
    render(
      <StartOverProvider onStartOver={onStartOver}>
        <StartOverButton show />
      </StartOverProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear and start over" }));
    expect(onStartOver).toHaveBeenCalledOnce();
  });
});
