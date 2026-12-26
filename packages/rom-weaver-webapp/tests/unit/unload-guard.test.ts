import { describe, expect, it } from "vitest";
import {
  getUnloadConfirmationMessageId,
  shouldConfirmDiscardSettings,
  shouldWarnBeforeUnload,
} from "../../src/webapp/unload-guard.ts";

describe("settingsDraftHasChanges (numeric-aware equality)", () => {
  it("does not flag a retyped-identical numeric draft", () => {
    const webappState = { draftSettings: { threads: "8" }, settings: { threads: 8 } };
    expect(shouldConfirmDiscardSettings(webappState)).toBe(false);
    expect(shouldWarnBeforeUnload({ webappState })).toBe(false);
  });

  it("flags a genuine numeric change", () => {
    const webappState = { draftSettings: { threads: "6" }, settings: { threads: 8 } };
    expect(shouldConfirmDiscardSettings(webappState)).toBe(true);
  });

  it("flags an active PPF undo session", () => {
    expect(shouldWarnBeforeUnload({ ppfUndoActive: true })).toBe(true);
  });

  it("flags an active Save Editor session", () => {
    expect(shouldWarnBeforeUnload({ saveEditorActive: true })).toBe(true);
  });

  it("flags an active compression session", () => {
    expect(shouldWarnBeforeUnload({ compressActive: true })).toBe(true);
  });
});

describe("getUnloadConfirmationMessageId", () => {
  it("names the settings or the playlist when they are at risk, and any other open work together", () => {
    const webappState = { draftSettings: { threads: "6" }, settings: { threads: 8 } };
    expect(getUnloadConfirmationMessageId({ compressActive: true, webappState })).toBe("ui.confirm.reloadSettings");
    expect(getUnloadConfirmationMessageId({ playlistActive: true })).toBe("ui.confirm.reloadPlaylist");
    expect(getUnloadConfirmationMessageId({ saveEditorActive: true })).toBe("ui.confirm.reloadWork");
  });
});
