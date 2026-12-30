// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmulatorPad } from "../../src/public/react/emulator-pad.tsx";
import { readPadPreferences } from "../../src/public/react/emulator-pad-preferences.ts";

afterEach(cleanup);

const renderHidden = (pending: boolean) => {
  const frame = document.createElement("div");
  const host = document.createElement("div");
  frame.append(host);
  render(
    <EmulatorPad
      analog
      host={host}
      keys={new Map()}
      lit={new Set()}
      pending={pending}
      preferences={readPadPreferences()}
      send={vi.fn()}
      shown={false}
      system="snes"
      touch
    />,
  );
  return frame;
};

describe("the room the pad takes in the player's frame", () => {
  it("stays as the stylesheet has it while the pad waits for the game", () => {
    expect(renderHidden(true).hasAttribute("data-pad")).toBe(false);
  });

  it("is given up once the pad is off", () => {
    expect(renderHidden(false).getAttribute("data-pad")).toBe("off");
  });
});
