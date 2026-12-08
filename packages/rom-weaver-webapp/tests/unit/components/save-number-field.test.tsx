// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RomWeaverSettingsProvider, useUiLocalizer } from "../../../src/public/react/settings-context.tsx";
import type { SaveField } from "../../../src/wasm/generated/rom-weaver-rust-types.d.ts";
import { SaveNumberField } from "../../../src/webapp/components/save-number-field.tsx";

const field = (overrides: Partial<SaveField> = {}): SaveField => ({
  constraints: { choices: [], max: null, max_length: null, min: null },
  description: "",
  editable: true,
  encoding: null,
  id: "coins",
  kind: "unsigned_integer",
  label: "Coins",
  section_id: 0,
  step: 1,
  value: { u32: 2 },
  warnings: [],
  ...overrides,
});

const Harness = ({
  initial,
  source,
  onValue,
}: {
  initial: string;
  source: SaveField;
  onValue: (v: string) => void;
}) => {
  const localizer = useUiLocalizer();
  const [text, setText] = useState(initial);
  return (
    <>
      <label htmlFor="save-field-coins">Coins</label>
      <SaveNumberField
        disabled={false}
        field={source}
        id="save-field-coins"
        localizer={localizer}
        onChange={(value) => {
          setText(value);
          onValue(value);
        }}
        text={text}
      />
    </>
  );
};

const mount = (source: SaveField, initial: string) => {
  const onValue = vi.fn();
  render(
    <RomWeaverSettingsProvider settings={{}}>
      <Harness initial={initial} onValue={onValue} source={source} />
    </RomWeaverSettingsProvider>,
  );
  return onValue;
};

afterEach(cleanup);

describe("SaveNumberField", () => {
  it("never steps an unsigned field below zero when its schema has no minimum", () => {
    mount(field(), "1");
    const lower = screen.getByRole("button", { name: "Lower Coins by 1" });
    fireEvent.click(lower, { detail: 0 });
    expect((screen.getByLabelText("Coins") as HTMLInputElement).value).toBe("0");
    expect(lower.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(lower, { detail: 0 });
    expect((screen.getByLabelText("Coins") as HTMLInputElement).value).toBe("0");
  });

  it("steps a signed field with no minimum below zero", () => {
    mount(field({ kind: "signed_integer" }), "0");
    fireEvent.click(screen.getByRole("button", { name: "Lower Coins by 1" }), { detail: 0 });
    expect((screen.getByLabelText("Coins") as HTMLInputElement).value).toBe("-1");
  });

  it("shows no slider for a field without a range", () => {
    mount(field(), "5");
    expect(screen.queryByRole("slider")).toBeNull();
  });

  it("shows only the number box when the range has more than 1,024 steps", () => {
    mount(field({ constraints: { choices: [], max: 65535, max_length: null, min: 0 } }), "5");
    expect(screen.queryByRole("slider")).toBeNull();
    expect(screen.getByLabelText("Coins")).toBeTruthy();
  });

  it("keeps the slider at exactly 1,024 steps", () => {
    mount(field({ constraints: { choices: [], max: 1024, max_length: null, min: 0 } }), "0");
    expect(screen.getByRole("slider")).toBeTruthy();
  });

  it("counts steps, not the raw range, when deciding on the slider", () => {
    mount(field({ constraints: { choices: [], max: 8192, max_length: null, min: 0 }, step: 8 }), "0");
    expect(screen.getByRole("slider")).toBeTruthy();
  });

  it("drops the slider one step past 1,024", () => {
    mount(field({ constraints: { choices: [], max: 1025, max_length: null, min: 0 } }), "0");
    expect(screen.queryByRole("slider")).toBeNull();
  });

  it("shows the range at the ends of the slider and moves by the step with the keys", () => {
    const onValue = mount(field({ constraints: { choices: [], max: 160, max_length: null, min: 24 }, step: 8 }), "24");
    const slider = screen.getByRole("slider", { name: "Coins slider" });
    expect(slider.getAttribute("aria-valuemin")).toBe("24");
    expect(slider.getAttribute("aria-valuemax")).toBe("160");
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(onValue).toHaveBeenLastCalledWith("32");
    fireEvent.keyDown(slider, { key: "End" });
    expect(onValue).toHaveBeenLastCalledWith("160");
    fireEvent.keyDown(slider, { key: "Home" });
    expect(onValue).toHaveBeenLastCalledWith("24");
  });

  it("does not report a press that lands on the stored value", () => {
    const onValue = mount(field({ constraints: { choices: [], max: 10, max_length: null, min: 0 } }), "10");
    fireEvent.keyDown(screen.getByRole("slider"), { key: "End" });
    fireEvent.click(screen.getByRole("button", { name: "Raise Coins by 1" }), { detail: 0 });
    expect(onValue).not.toHaveBeenCalled();
  });

  describe("pointer presses", () => {
    const press = (type: string, pointerType: string) =>
      fireEvent(
        screen.getByRole("button", { name: "Raise Coins by 1" }),
        Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
          button: 0,
          pointerId: 1,
          pointerType,
        }),
      );

    it("steps a touch tap on release, and not when the browser cancels it to scroll", () => {
      vi.stubGlobal("PointerEvent", Event);
      Object.assign(HTMLElement.prototype, { setPointerCapture: () => undefined });
      const onValue = mount(field(), "5");
      press("pointerdown", "touch");
      press("pointercancel", "touch");
      expect(onValue).not.toHaveBeenCalled();
      press("pointerdown", "touch");
      press("pointerup", "touch");
      expect(onValue).toHaveBeenLastCalledWith("6");
      vi.unstubAllGlobals();
    });

    it("steps a mouse press at once", () => {
      Object.assign(HTMLElement.prototype, { setPointerCapture: () => undefined });
      const onValue = mount(field(), "5");
      press("pointerdown", "mouse");
      expect(onValue).toHaveBeenLastCalledWith("6");
      press("pointerup", "mouse");
    });
  });

  it("ends the slider at the last value the step reaches", () => {
    const onValue = mount(field({ constraints: { choices: [], max: 100, max_length: null, min: 0 }, step: 30 }), "0");
    const slider = screen.getByRole("slider");
    expect(slider.getAttribute("aria-valuemax")).toBe("90");
    fireEvent.keyDown(slider, { key: "End" });
    expect(onValue).toHaveBeenLastCalledWith("90");
  });

  it("settles a typed value between steps on the nearest step when the box loses focus", () => {
    const onValue = mount(field({ constraints: { choices: [], max: 160, max_length: null, min: 24 }, step: 8 }), "24");
    const input = screen.getByLabelText("Coins");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "50" } });
    expect(onValue).toHaveBeenLastCalledWith("50");
    fireEvent.blur(input);
    expect(onValue).toHaveBeenLastCalledWith("48");
  });

  it("disables the raise button at the last value the step reaches", () => {
    mount(field({ constraints: { choices: [], max: 100, max_length: null, min: 0 }, step: 30 }), "60");
    const raise = screen.getByRole("button", { name: "Raise Coins by 30" });
    expect(raise.getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(raise, { detail: 0 });
    expect(raise.getAttribute("aria-disabled")).toBe("true");
  });

  it("leaves a stored value off the step grid alone when the box is only focused and left", () => {
    const onValue = mount(field({ constraints: { choices: [], max: 160, max_length: null, min: 24 }, step: 8 }), "76");
    const input = screen.getByLabelText("Coins");
    fireEvent.focus(input);
    fireEvent.blur(input);
    expect(onValue).not.toHaveBeenCalled();
  });
});
