// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { copyToClipboard } from "../../src/lib/clipboard.ts";
import { navigatorWith } from "./navigator-test-utils.ts";

/**
 * The fallback textarea MUST be inside the active modal dialog so it remains selectable while the page is inert.
 */

const stubNoAsyncClipboard = () => {
  vi.stubGlobal("navigator", navigatorWith({ clipboard: undefined }));
};

const stubAsyncClipboard = (impl: (text: string) => Promise<void>) => {
  const writeText = vi.fn(impl);
  vi.stubGlobal("navigator", navigatorWith({ clipboard: { writeText } }));
  return writeText;
};

// happy-dom does not implement document.execCommand, so install a mock the
// fallback path can call and return its result.
const stubExecCommand = (impl: () => boolean) => {
  const exec = vi.fn(impl);
  Object.defineProperty(document, "execCommand", { configurable: true, value: exec });
  return exec;
};

const stubDocumentFocus = (focused: boolean) => {
  Object.defineProperty(document, "hasFocus", { configurable: true, value: vi.fn(() => focused) });
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  // hasFocus is defined as an own property in the focus tests; drop it so the
  // prototype implementation is restored for the next test.
  delete (document as { hasFocus?: () => boolean }).hasFocus;
  document.body.replaceChildren();
});

describe("copyToClipboard execCommand fallback host", () => {
  it("mounts the scratch textarea inside an open dialog, not the inert body", async () => {
    stubNoAsyncClipboard();
    const dialog = document.createElement("dialog");
    document.body.appendChild(dialog);
    dialog.showModal();

    let host: Node | null = null;
    stubExecCommand(() => {
      host = document.querySelector("textarea")?.parentNode ?? null;
      return true;
    });

    await expect(copyToClipboard("payload")).resolves.toBeUndefined();
    expect(host).toBe(dialog);
  });

  it("falls back to document.body when no dialog is open", async () => {
    stubNoAsyncClipboard();
    let host: Node | null = null;
    stubExecCommand(() => {
      host = document.querySelector("textarea")?.parentNode ?? null;
      return true;
    });

    await expect(copyToClipboard("payload")).resolves.toBeUndefined();
    expect(host).toBe(document.body);
  });

  it("rejects when execCommand reports failure", async () => {
    stubNoAsyncClipboard();
    stubExecCommand(() => false);
    await expect(copyToClipboard("payload")).rejects.toThrow("Clipboard unavailable");
  });

  it("removes the scratch textarea after copying", async () => {
    stubNoAsyncClipboard();
    stubExecCommand(() => true);
    await copyToClipboard("payload");
    expect(document.querySelector("textarea")).toBeNull();
  });
});

/**
 * When the document is unfocused, try synchronous copying during the user gesture instead of awaiting an async rejection.
 */
describe("copyToClipboard focus handling", () => {
  it("uses the async clipboard API when the document is focused", async () => {
    stubDocumentFocus(true);
    const writeText = stubAsyncClipboard(() => Promise.resolve());
    const exec = stubExecCommand(() => true);
    await expect(copyToClipboard("payload")).resolves.toBeUndefined();
    expect(writeText).toHaveBeenCalledWith("payload");
    expect(exec).not.toHaveBeenCalled();
  });

  it("skips the async API and copies synchronously when the document is not focused", async () => {
    stubDocumentFocus(false);
    const writeText = stubAsyncClipboard(() => Promise.resolve());
    const exec = stubExecCommand(() => true);
    await expect(copyToClipboard("payload")).resolves.toBeUndefined();
    expect(writeText).not.toHaveBeenCalled();
    expect(exec).toHaveBeenCalled();
  });

  it("falls back to execCommand when a focused async write rejects", async () => {
    stubDocumentFocus(true);
    const writeText = stubAsyncClipboard(() => Promise.reject(new Error("Document is not focused")));
    const exec = stubExecCommand(() => true);
    await expect(copyToClipboard("payload")).resolves.toBeUndefined();
    expect(writeText).toHaveBeenCalledWith("payload");
    expect(exec).toHaveBeenCalled();
  });
});

/** happy-dom has no top layer, so say which dialogs the browser would match as `:modal`. */
const addDialog = ({ modal, open }: { modal: boolean | Error; open: boolean }) => {
  const dialog = document.createElement("dialog");
  document.body.appendChild(dialog);
  if (open) dialog.show();
  dialog.matches = (selector: string) => {
    if (modal instanceof Error) throw modal;
    return modal && selector === ":modal";
  };
  return dialog;
};

/** Copy through the fallback, and return what `read` sees at the moment of the copy command. */
const readAtCopy = async <T>(read: (textarea: HTMLTextAreaElement) => T, text = "payload"): Promise<T> => {
  stubNoAsyncClipboard();
  const seen: T[] = [];
  stubExecCommand(() => {
    const textarea = document.querySelector("textarea");
    if (textarea) seen.push(read(textarea));
    return true;
  });
  await copyToClipboard(text);
  expect(seen).toHaveLength(1);
  return seen[0] as T;
};

describe("copyToClipboard dialog choice", () => {
  const hostAtCopy = () => readAtCopy((textarea) => textarea.parentNode);

  it("prefers the modal dialog over a later dialog that is only open", async () => {
    const modal = addDialog({ modal: true, open: true });
    addDialog({ modal: false, open: true });
    expect(await hostAtCopy()).toBe(modal);
  });

  it("uses the last of several modal dialogs", async () => {
    addDialog({ modal: true, open: true });
    const top = addDialog({ modal: true, open: true });
    expect(await hostAtCopy()).toBe(top);
  });

  it("uses the last open dialog when none is modal", async () => {
    addDialog({ modal: false, open: true });
    const top = addDialog({ modal: false, open: true });
    addDialog({ modal: false, open: false });
    expect(await hostAtCopy()).toBe(top);
  });

  it("ignores closed dialogs", async () => {
    addDialog({ modal: false, open: false });
    expect(await hostAtCopy()).toBe(document.body);
  });

  it("falls back to the open dialog when the browser does not know :modal", async () => {
    const unsupported = new Error("unknown pseudo-class");
    const open = addDialog({ modal: unsupported, open: true });
    addDialog({ modal: unsupported, open: false });
    expect(await hostAtCopy()).toBe(open);
  });
});

describe("copyToClipboard scratch textarea", () => {
  it("is focused, editable, and fully selected when the copy command runs", async () => {
    const seen = await readAtCopy((textarea) => ({
      contentEditable: textarea.contentEditable,
      end: textarea.selectionEnd,
      focused: document.activeElement === textarea,
      readOnly: textarea.readOnly,
      start: textarea.selectionStart,
      value: textarea.value,
    }));
    expect(seen).toEqual({
      contentEditable: "true",
      end: "payload".length,
      focused: true,
      readOnly: false,
      start: 0,
      value: "payload",
    });
  });

  it("stays out of sight with a font size that does not make iOS zoom", async () => {
    const style = await readAtCopy((textarea) => ({
      fontSize: textarea.style.fontSize,
      opacity: textarea.style.opacity,
      position: textarea.style.position,
    }));
    expect(style).toEqual({ fontSize: "16px", opacity: "0", position: "fixed" });
  });

  it("replaces the page selection with the textarea's contents, then clears it", async () => {
    const paragraph = document.createElement("p");
    paragraph.textContent = "selected before";
    document.body.appendChild(paragraph);
    const before = document.createRange();
    before.selectNodeContents(paragraph);
    window.getSelection()?.addRange(before);
    const selectNodeContents = vi.spyOn(Range.prototype, "selectNodeContents");
    const removeAllRanges = vi.spyOn(Selection.prototype, "removeAllRanges");
    const addRange = vi.spyOn(Selection.prototype, "addRange");

    const seen = await readAtCopy((textarea) => ({
      added: addRange.mock.calls.length,
      cleared: removeAllRanges.mock.calls.length,
      selected: selectNodeContents.mock.calls.map(([node]) => node === textarea),
    }));

    expect(seen).toEqual({ added: 1, cleared: 1, selected: [true] });
    expect(window.getSelection()?.rangeCount).toBe(0);
  });

  it("selects with select() when the browser refuses ranges", async () => {
    vi.spyOn(document, "createRange").mockImplementation(() => {
      throw new Error("ranges unavailable");
    });
    const select = vi.spyOn(HTMLTextAreaElement.prototype, "select");
    await readAtCopy(() => undefined);
    expect(select).toHaveBeenCalledOnce();
  });

  it("selects the text and copies without a selection object", async () => {
    vi.spyOn(window, "getSelection").mockReturnValue(null as never);
    const setSelectionRange = vi.spyOn(HTMLTextAreaElement.prototype, "setSelectionRange");
    await readAtCopy(() => undefined);
    expect(setSelectionRange).toHaveBeenCalledWith(0, "payload".length);
  });

  it("asks for a copy, and rejects and cleans up when the command throws", async () => {
    stubNoAsyncClipboard();
    const exec = stubExecCommand(() => {
      throw new Error("denied");
    });
    await expect(copyToClipboard("payload")).rejects.toThrow("Clipboard unavailable");
    expect(exec).toHaveBeenCalledWith("copy");
    expect(document.querySelector("textarea")).toBeNull();
  });
});

describe("copyToClipboard outside a page", () => {
  it("uses the async API when there is no document", async () => {
    const writeText = stubAsyncClipboard(() => Promise.resolve());
    vi.stubGlobal("document", undefined);
    await expect(copyToClipboard("payload")).resolves.toBeUndefined();
    expect(writeText).toHaveBeenCalledWith("payload");
  });

  it("rejects when there is neither a document nor an async API", async () => {
    stubNoAsyncClipboard();
    vi.stubGlobal("document", undefined);
    await expect(copyToClipboard("payload")).rejects.toThrow("Clipboard unavailable");
  });

  it("copies with the command when there is no navigator", async () => {
    vi.stubGlobal("navigator", undefined);
    const exec = stubExecCommand(() => true);
    await expect(copyToClipboard("payload")).resolves.toBeUndefined();
    expect(exec).toHaveBeenCalledOnce();
  });
});
