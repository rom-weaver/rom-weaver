import { describe, expect, it } from "vitest";
import { getUnloadConfirmationMessageId, shouldWarnBeforeUnload } from "../../src/webapp/unload-guard.ts";

describe("shouldWarnBeforeUnload", () => {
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
  it("names the playlist when it is at risk, and any other open work together", () => {
    expect(getUnloadConfirmationMessageId({ playlistActive: true })).toBe("ui.confirm.reloadPlaylist");
    expect(getUnloadConfirmationMessageId({ saveEditorActive: true })).toBe("ui.confirm.reloadWork");
  });
});
