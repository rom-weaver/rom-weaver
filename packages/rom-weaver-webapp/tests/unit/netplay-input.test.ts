import { describe, expect, it } from "vitest";
import {
  changedInputs,
  decodeInputs,
  encodeInputs,
  keyInput,
  mergeInputs,
  pressInput,
  readGamepad,
  sameInputs,
} from "../../src/public/react/netplay-input.ts";

const held = (entries: [number, number][] = []) => new Map(entries);

describe("netplay inputs", () => {
  it("carries what is held through a message", () => {
    const inputs = held([
      [0, 1],
      [16, 20_000],
    ]);
    expect(decodeInputs(JSON.parse(JSON.stringify(encodeInputs(inputs))))).toEqual(inputs);
  });

  it("leaves out everything a friend may not press", () => {
    const message = [
      [3, 1],
      // EmulatorJS's own inputs: save state, load state and rewind.
      [24, 1],
      [25, 1],
      [28, 1],
      [-1, 1],
      [1.5, 1],
      ["4", 1],
      [5, 32_768],
      [6, -1],
      [7, 0],
      [8, Number.NaN],
      "9",
      null,
    ];
    expect(decodeInputs(message)).toEqual(held([[3, 1]]));
  });

  it.each([undefined, null, "pad", 7, { 0: [0, 1] }])("reads %j as nothing held", (message) => {
    expect(decodeInputs(message)).toEqual(held());
  });

  it("names releases, presses and changed amounts", () => {
    const before = held([
      [0, 1],
      [8, 1],
      [16, 100],
    ]);
    const after = held([
      [8, 1],
      [16, 200],
      [3, 1],
    ]);
    expect(changedInputs(before, after)).toEqual([
      [0, 0],
      [16, 200],
      [3, 1],
    ]);
    expect(changedInputs(after, after)).toEqual([]);
  });

  it("takes the furthest press when several sources hold an input", () => {
    expect(mergeInputs([held([[16, 100]]), held([[16, 300]]), held([[0, 1]])])).toEqual(
      held([
        [16, 300],
        [0, 1],
      ]),
    );
  });

  it("compares by input and amount", () => {
    expect(sameInputs(held([[0, 1]]), held([[0, 1]]))).toBe(true);
    expect(sameInputs(held([[16, 1]]), held([[16, 2]]))).toBe(false);
    expect(sameInputs(held([[0, 1]]), held())).toBe(false);
  });

  it("presses and releases one input at a time", () => {
    const pressed = pressInput(held(), 8, 1);
    expect(pressed).toEqual(held([[8, 1]]));
    expect(pressInput(pressed, 8, 0)).toEqual(held());
  });

  it("has no key for Tab, which moves the focus", () => {
    expect(keyInput("KeyX")).toEqual({ input: 0, value: 1 });
    expect(keyInput("KeyT")).toEqual({ input: 19, value: 32_767 });
    expect(keyInput("Tab")).toBeUndefined();
    expect(keyInput("constructor")).toBeUndefined();
  });

  it("reads a gamepad's buttons and sticks, without a stick's rest", () => {
    const buttons = Array.from({ length: 17 }, (_, index) => ({
      pressed: index === 0 || index === 15,
      touched: false,
      value: 0,
    }));
    expect(readGamepad({ axes: [-1, 0.1, 0, 0.5], buttons })).toEqual(
      held([
        [0, 1],
        [7, 1],
        [17, 32_767],
        [22, 16_384],
      ]),
    );
  });
});
