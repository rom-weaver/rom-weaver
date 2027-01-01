import { describe, expect, it } from "vitest";

import {
  type PatchOption,
  writePatchIdentityOptions,
  writePatchVerificationOptions,
} from "../../src/lib/workflow/apply-patch-options.ts";
import type { InternalSourceState } from "../../src/lib/workflow/apply-workflow-state.ts";

const makeState = (overrides: Partial<InternalSourceState> = {}): InternalSourceState => ({
  candidates: [],
  id: "source-1",
  order: 0,
  role: "patch",
  status: "ready",
  warnings: [],
  ...overrides,
});

describe("writePatchIdentityOptions", () => {
  it("leaves fields the option does not name untouched", () => {
    const state = makeState({ inputChecks: "crc32=1", patchId: "a" });
    expect(writePatchIdentityOptions(state, {})).toBe(false);
    expect(state).toEqual(makeState({ inputChecks: "crc32=1", patchId: "a" }));
  });

  it("stores trimmed values and reports a change in either one", () => {
    const state = makeState({ inputChecks: "crc32=1", patchId: "a" });
    expect(writePatchIdentityOptions(state, { id: "a", inputChecks: " crc32=2 " })).toBe(true);
    expect(writePatchIdentityOptions(state, { id: " b ", inputChecks: "crc32=2" })).toBe(true);
    expect(state).toMatchObject({ inputChecks: "crc32=2", patchId: "b" });
    expect(writePatchIdentityOptions(state, { inputChecks: "crc32=3" })).toBe(true);
    expect(writePatchIdentityOptions(state, { id: "c" })).toBe(true);
    expect(state).toMatchObject({ inputChecks: "crc32=3", patchId: "c" });
  });

  it("reports no change when the values differ only in surrounding space", () => {
    const state = makeState({ inputChecks: "crc32=1", patchId: "a" });
    expect(writePatchIdentityOptions(state, { id: " a ", inputChecks: " crc32=1 " })).toBe(false);
    expect(state).toMatchObject({ inputChecks: "crc32=1", patchId: "a" });
  });

  it("clears values set to undefined or blank", () => {
    const state = makeState({ inputChecks: "crc32=1", patchId: "a" });
    expect(writePatchIdentityOptions(state, { id: undefined, inputChecks: " " })).toBe(true);
    expect(state.patchId).toBeUndefined();
    expect(state.inputChecks).toBeUndefined();
    expect(writePatchIdentityOptions(state, { id: undefined })).toBe(false);
  });
});

describe("writePatchVerificationOptions", () => {
  const stored = {
    basisChoice: "base",
    headerChoice: "keep",
    n64ByteOrderChoice: "keep",
    outputChecks: "crc32=1",
    validateInputChecksum: "aa",
    validateOutputChecksum: "bb",
  } satisfies Partial<InternalSourceState>;
  const unchanged = {
    basis: "base",
    header: "keep",
    n64ByteOrder: "keep",
    outputChecks: " crc32=1 ",
    validateInputChecksum: " aa ",
    validateOutputChecksum: " bb ",
  } satisfies PatchOption;

  it("leaves fields the option does not name untouched", () => {
    const state = makeState(stored);
    expect(writePatchVerificationOptions(state, {})).toBe(false);
    expect(state).toEqual(makeState(stored));
  });

  it("reports no change when every value is already stored", () => {
    const state = makeState(stored);
    expect(writePatchVerificationOptions(state, unchanged)).toBe(false);
    expect(state).toEqual(makeState(stored));
  });

  it.each<{ expected: Partial<InternalSourceState>; option: PatchOption }>([
    { expected: { outputChecks: "crc32=2" }, option: { outputChecks: " crc32=2 " } },
    { expected: { basisChoice: "previous" }, option: { basis: "previous" } },
    { expected: { validateInputChecksum: "cc" }, option: { validateInputChecksum: " cc " } },
    { expected: { validateOutputChecksum: "dd" }, option: { validateOutputChecksum: " dd " } },
    { expected: { headerChoice: "strip" }, option: { header: "strip" } },
    { expected: { n64ByteOrderChoice: "big-endian" }, option: { n64ByteOrder: "big-endian" } },
  ])("stores $option and reports the change, alone or among unchanged values", ({ expected, option }) => {
    const alone = makeState(stored);
    expect(writePatchVerificationOptions(alone, option)).toBe(true);
    expect(alone).toEqual(makeState({ ...stored, ...expected }));

    const among = makeState(stored);
    expect(writePatchVerificationOptions(among, { ...unchanged, ...option })).toBe(true);
    expect(among).toEqual(makeState({ ...stored, ...expected }));
  });

  it("clears a choice set back to undefined", () => {
    const state = makeState(stored);
    expect(writePatchVerificationOptions(state, { header: undefined, outputChecks: "" })).toBe(true);
    expect(state.headerChoice).toBeUndefined();
    expect(state.outputChecks).toBeUndefined();
  });
});
