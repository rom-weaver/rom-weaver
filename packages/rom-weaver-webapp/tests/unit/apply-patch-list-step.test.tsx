// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApplyPatchListStep } from "../../src/public/react/apply-patch-list-step.tsx";
import type { CheatStackRenderState } from "../../src/public/react/components/cheat-database-section.tsx";
import type { PatcherStackController } from "../../src/public/react/patcher-form.ts";
import type { PatchStackItemState } from "../../src/public/react/patcher-presentation.ts";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";

const item = (index: number, overrides: Partial<PatchStackItemState> = {}): PatchStackItemState =>
  ({
    key: `patch-${index}`,
    index,
    fileName: index === 0 ? "folder/first.ips" : "second.bps",
    fileSize: index === 0 ? 1024 : 2048,
    archiveFileName: index === 0 ? "patches.zip" : "",
    archivePathEntries:
      index === 0
        ? [
            { fileName: "patches.zip", sourceSize: 4096, outputSize: 1024, decompressionTimeMs: 12 },
            { fileName: "folder" },
          ]
        : undefined,
    decompressionTimeMs: 8,
    validationState: "valid",
    sourceChecksumState: "valid",
    validationValues: ["in crc32=1234abcd", "in size=2048", "out sha1=0123456789abcdef0123456789abcdef01234567"],
    validationLabel: "Properties",
    validationMessage: "",
    validationActualValue: "",
    targetOptions: [
      { value: "rom-a", label: "Game A" },
      { value: "rom-b", label: "Game B" },
    ],
    targetValue: "rom-a",
    showHeaderOption: true,
    headerStrippedBytes: 512,
    headerAutoDecided: true,
    headerAutoMode: "strip",
    showN64ByteOrderOption: false,
    canMoveUp: index > 0,
    canMoveDown: index === 0,
    canRemove: true,
    ...overrides,
  }) as PatchStackItemState;

const stack = (overrides: Partial<PatcherStackController> = {}): PatcherStackController =>
  ({
    removeItem: vi.fn(),
    reorder: vi.fn(),
    replaceItem: vi.fn(),
    setPatchOption: vi.fn(),
    setPatchTarget: vi.fn(),
    ...overrides,
  }) as PatcherStackController;

const DETAILED = { detailedViewEnabled: true };

const renderList = (
  overrides: Partial<Parameters<typeof ApplyPatchListStep>[0]> = {},
  settings: { detailedViewEnabled?: boolean } = {},
) => {
  const patchStack = overrides.patchStack || stack();
  return render(
    <RomWeaverSettingsProvider settings={settings}>
      <ApplyPatchListStep patches={overrides.patches || [item(0), item(1)]} patchStack={patchStack} {...overrides} />
    </RomWeaverSettingsProvider>,
  );
};

describe("ApplyPatchListStep", () => {
  it("reorders cheats across patches in the shared apply list", async () => {
    const onOrderChange = vi.fn();
    const cheat = { record: { id: "cheat-one" } } as CheatStackRenderState["cards"][number];
    const cheats: CheatStackRenderState = {
      cards: [cheat],
      controls: <p>Cheat controls</p>,
      onOrderChange,
      renderCard: (entry, position, _canReorder, handleProps, rowProps) => (
        <div className="cheat-test-card" ref={rowProps.rootRef}>
          <button {...handleProps} type="button">
            Cheat {position}
          </button>
          {entry.record.id}
        </div>
      ),
    };
    const { container } = renderList({ cheats, disabledFlags: [true, false] });
    const cardNames = () =>
      Array.from(container.querySelector("#rom-weaver-list-patch-stack")?.children || []).map((card) =>
        card.classList.contains("cheat-test-card") ? "cheat" : "patch",
      );

    expect(cardNames()).toEqual(["patch", "patch", "cheat"]);
    const list = container.querySelector("#rom-weaver-list-patch-stack");
    const controls = screen.getByText("Cheat controls");
    expect(list?.compareDocumentPosition(controls) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("button", { name: "Cheat 3" }), { key: "ArrowUp" });
    await waitFor(() => expect(cardNames()).toEqual(["patch", "cheat", "patch"]));
    expect(onOrderChange).toHaveBeenLastCalledWith([{ id: "cheat-one", position: 0, weavePosition: 1 }]);
    fireEvent.keyDown(screen.getByRole("button", { name: "Cheat 2" }), { key: "ArrowUp" });
    await waitFor(() => expect(cardNames()).toEqual(["cheat", "patch", "patch"]));
    expect(onOrderChange).toHaveBeenLastCalledWith([{ id: "cheat-one", position: 0, weavePosition: 0 }]);
  });

  it("renders an empty stack with its supplied empty state", () => {
    const { container } = renderList({ patches: [], emptyState: <p>Drop a patch here</p> });

    expect(container.querySelector("#rom-weaver-row-patch-stack")).toBeTruthy();
    expect(container.textContent).toContain("Drop a patch here");
    expect(container.querySelector(".step-num")?.textContent).toBe("3");
  });

  it("renders patch metadata, verification details, chain warnings, and disabled totals", () => {
    const first = item(0, {
      chainVerdict: {
        basis: "base",
        basisSource: "inferred_base",
        matched: { kind: "base", variant: "raw" },
      },
      validationState: "invalid",
      validationMessage: "validation failed: patch does not match",
    });
    const second = item(1, {
      chainVerdict: {
        basis: "previous",
        basisSource: "inferred_chain",
        matched: { kind: "patch_output", index: 0 },
      },
    });
    const { container } = renderList({
      patches: [first, second],
      weaveOutputCheckHint: true,
      weaveSessionMatches: true,
      disabledFlags: [false, true],
      fault: true,
      notice: <p id="list-notice">Patch source loaded</p>,
      overrideAvailable: true,
      weaveMeta: [
        {
          id: "patch-0",
          name: "First update",
          version: "1.0",
          author: "Tester",
          label: "optional",
          description: "Changes the title screen",
          inputChecks: { checksums: {}, size: undefined },
          outputChecks: { checksums: {}, size: undefined },
        },
        undefined,
      ],
    });

    expect(container.textContent).toContain("1 file");
    expect(container.textContent).toContain("1 off");
    expect(container.textContent).toContain("First update");
    expect(container.textContent).toContain("Tester");
    expect(container.textContent).toContain("Checks failed");
    expect(container.textContent).toContain("Patch does not match");
    expect(container.textContent).toContain("CRC32");
    expect(container.textContent).toContain("SHA-1");
    expect(container.textContent).toContain(
      "The expected output is verified only when every patch in the weave is applied.",
    );
    expect(container.textContent).toContain("Patch source loaded");
  });

  it("shows the check mark and no chip for a successful preflight with no compared checksum", () => {
    const appliedWithoutChecksum = item(0, {
      chainVerdict: {
        basis: "base",
        basisSource: "default",
        matched: { kind: "none" },
      },
    });
    const { container } = renderList({ patches: [appliedWithoutChecksum] });

    expect(container.querySelector("#rom-weaver-patch-chain-chip-0")).toBeNull();
    expect(container.querySelectorAll('button[title^="Ready to apply"]')).toHaveLength(1);
  });

  it("shows the check mark and no chip for a successful preflight when a checksum was compared or matched", () => {
    const compared = item(0, { checksumCompared: true });
    const matched = item(1, {
      chainVerdict: { basis: "base", basisSource: "declared", matched: { kind: "base", variant: "raw" } },
    });
    const { container } = renderList({ patches: [compared, matched] });

    expect(container.querySelector("#rom-weaver-patch-chain-chip-0")).toBeNull();
    expect(container.querySelector("#rom-weaver-patch-chain-chip-1")).toBeNull();
    expect(container.querySelectorAll('button[title^="Ready to apply"]')).toHaveLength(2);
  });

  const APPLIED_ONLY_LINE = "The patch applies, but it has no checksum to compare.";

  it.each([
    [
      "the input matches",
      {
        chainVerdict: { basis: "base", basisSource: "declared", matched: { kind: "base", variant: "raw" } },
        checksumCompared: true,
      },
      "The input matches what this patch was made for.",
    ],
    [
      "a reverse patch's input matches",
      {
        chainVerdict: {
          basis: "base",
          basisSource: "declared",
          direction: "reverse",
          matched: { kind: "base", variant: "raw" },
        },
        checksumCompared: true,
      },
      "The input matches what this patch produces.",
    ],
    [
      "a source checksum was compared",
      { checksumCompared: true },
      "The patch's source checksum was compared and passed.",
    ],
    ["the patch only applied", {}, APPLIED_ONLY_LINE],
  ] as [string, Partial<PatchStackItemState>, string][])(
    "tells in the check mark popover when %s",
    (_name, overrides, expected) => {
      const { container } = renderList({ patches: [item(0, overrides)] });

      const mark = container.querySelector('button[title^="Ready to apply"]') as HTMLButtonElement;
      fireEvent.click(mark);

      const appliedOnly = expected === APPLIED_ONLY_LINE;
      expect(mark.getAttribute("title")).toBe(appliedOnly ? "Ready to apply, not checked" : "Ready to apply");
      expect(mark.getAttribute("aria-label")).toBe(appliedOnly ? "Ready, not checked" : "Ready to apply");
      expect(mark.textContent).toBe(appliedOnly ? "Ready, not checked" : "");
      expect(mark.querySelector("svg")?.classList.contains("lucide-circle-dashed")).toBe(
        expected === APPLIED_ONLY_LINE,
      );
      const shown = [
        "The input matches what this patch was made for.",
        "The input matches what this patch produces.",
        "The patch's source checksum was compared and passed.",
        APPLIED_ONLY_LINE,
      ].filter((text) => screen.queryByText(text));
      expect(shown).toEqual([expected]);
    },
  );

  it("labels a failed preflight as a failed check instead of not checked yet", () => {
    const failedWithoutVerdict = item(0, { validationState: "invalid" });
    const { container } = renderList({ patches: [failedWithoutVerdict] });

    expect(container.querySelector("#rom-weaver-patch-chain-chip-0")?.textContent).toContain("Check failed: Game A");

    for (const matched of [{ kind: "base" }, { index: 0, kind: "patch_output" }] as const) {
      const failedAfterMatch = item(0, {
        chainVerdict: { basis: "base", basisSource: "chain", matched },
        validationState: "invalid",
      });
      const matchedRender = renderList({ patches: [failedAfterMatch] });
      expect(matchedRender.container.querySelector("#rom-weaver-patch-chain-chip-0")?.textContent).toContain(
        "Check failed",
      );
    }

    const failedWithDefaultVerdict = item(0, {
      chainVerdict: { basis: "base", basisSource: "default", matched: { kind: "none" } },
      validationState: "invalid",
    });
    const rendered = renderList({ patches: [failedWithDefaultVerdict] });
    expect(rendered.container.querySelector("#rom-weaver-patch-chain-chip-0")?.textContent).toContain("Check failed");
  });

  it("labels a failed preflight as a failed check instead of not checked yet", () => {
    const failedWithoutVerdict = item(0, { validationState: "invalid" });
    const { container } = renderList({ patches: [failedWithoutVerdict] });

    expect(container.querySelector("#rom-weaver-patch-chain-chip-0")?.textContent).toContain("Check failed: Game A");

    for (const matched of [{ kind: "base" }, { index: 0, kind: "patch_output" }] as const) {
      const failedAfterMatch = item(0, {
        chainVerdict: { basis: "base", basisSource: "chain", matched },
        validationState: "invalid",
      });
      const matchedRender = renderList({ patches: [failedAfterMatch] });
      expect(matchedRender.container.querySelector("#rom-weaver-patch-chain-chip-0")?.textContent).toContain(
        "Check failed",
      );
    }

    const failedWithDefaultVerdict = item(0, {
      chainVerdict: { basis: "base", basisSource: "default", matched: { kind: "none" } },
      validationState: "invalid",
    });
    const rendered = renderList({ patches: [failedWithDefaultVerdict] });
    expect(rendered.container.querySelector("#rom-weaver-patch-chain-chip-0")?.textContent).toContain("Check failed");
  });

  it("names each patch menu on the card", () => {
    const { container } = renderList({ patches: [item(0, { showN64ByteOrderOption: true })] }, DETAILED);

    const labels = Array.from(container.querySelectorAll<HTMLLabelElement>(".card-meta label.target-lab"), (label) => [
      label.textContent,
      label.htmlFor,
    ]);
    expect(labels).toEqual([
      ["Applies to", "rom-weaver-select-patch-target-0"],
      ["Track", "rom-weaver-patch-track-0"],
      ["ROM header", "rom-weaver-patch-header-mode-0"],
      ["Byte order", "rom-weaver-patch-n64-byte-order-0"],
    ]);
    // The spoken names say which patch and when, and hold the words on screen.
    expect(screen.getByRole("combobox", { name: "Patch 1 applies to" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "ROM header handling before patching" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "N64 byte order before patching" })).toBeTruthy();
  });

  it("offers the target in Simple view only when a patch has more than one input", () => {
    const target = (container: HTMLElement, index: number) =>
      container.querySelector(`#rom-weaver-select-patch-target-${index}`);
    const simple = renderList().container;
    expect(target(simple, 0)).toBeNull();
    expect(target(simple, 1)).not.toBeNull();
    cleanup();

    // With the first patch off, the second has only the ROM to run on.
    const firstOff = renderList({ disabledFlags: [true, false] }).container;
    expect(target(firstOff, 1)).toBeNull();
    cleanup();

    const detailed = renderList({}, DETAILED).container;
    expect(target(detailed, 0)).not.toBeNull();
    expect(target(detailed, 1)).not.toBeNull();
  });

  it("keeps a lone patch's target in Simple view when a weave names a patch output", () => {
    const { container } = renderList({
      patches: [item(0)],
      weaveMeta: [{ input: { patch: "missing" } }],
      onWeaveMetaChange: vi.fn(),
    });
    expect(container.querySelector("#rom-weaver-select-patch-target-0")).not.toBeNull();
  });

  it.each([
    ["a passed check with nothing to compare", {}, "Patch has no checksum"],
    ["a pending check", { validationState: "pending" }, undefined],
    ["a check still running", { validationState: "verifying" }, undefined],
    ["a failed check", { validationState: "invalid" }, undefined],
    ["a compared checksum", { checksumCompared: true }, undefined],
    ["a patch that may hold a checksum", { noChecksum: false }, undefined],
  ] as [string, Partial<PatchStackItemState>, string | undefined][])(
    "explains a missing checksum in the Properties header only for %s",
    (_name, overrides, expected) => {
      const { container } = renderList({ patches: [item(0, { noChecksum: true, ...overrides })] });
      expect(container.querySelector("#rom-weaver-patch-no-checksum-0")?.textContent).toBe(expected);
    },
  );

  it("takes the strip header option away while cheats are on", () => {
    const offered = renderList().container.querySelector(
      "#rom-weaver-patch-header-mode-0 option[value='strip']",
    ) as HTMLOptionElement;
    expect(offered.disabled).toBe(false);

    const guarded = renderList({ stripDisabled: true }).container.querySelector(
      "#rom-weaver-patch-header-mode-0 option[value='strip']",
    ) as HTMLOptionElement;
    expect(guarded.disabled).toBe(true);
    expect(guarded.title).toContain("header");
  });

  it("updates patch options, metadata, replacement, removal, and toggles", async () => {
    const patchStack = stack();
    const onWeaveMetaChange = vi.fn();
    const onTogglePatch = vi.fn();
    const { container } = renderList({ patchStack, onWeaveMetaChange, onTogglePatch }, DETAILED);

    fireEvent.change(container.querySelector("#rom-weaver-select-patch-target-0") as HTMLSelectElement, {
      target: { value: "rom" },
    });
    expect(onWeaveMetaChange).toHaveBeenCalledWith(0, { input: { rom: true } });
    expect(patchStack.setPatchOption).toHaveBeenCalledWith(0, { basis: "base", revalidate: true });
    fireEvent.change(container.querySelector("#rom-weaver-patch-track-0") as HTMLSelectElement, {
      target: { value: "rom-b" },
    });
    expect(patchStack.setPatchTarget).toHaveBeenCalledWith(0, "rom-b");
    fireEvent.change(container.querySelector("#rom-weaver-patch-header-mode-0") as HTMLSelectElement, {
      target: { value: "keep" },
    });
    expect(patchStack.setPatchOption).toHaveBeenCalledWith(0, { header: "keep", revalidate: true });

    fireEvent.click(screen.getByRole("checkbox", { name: "Include folder/first" }));
    expect(onTogglePatch).toHaveBeenCalledWith(0);
    fireEvent.click(container.querySelector("#rom-weaver-patch-menu-0") as HTMLButtonElement);
    fireEvent.click(screen.getByRole("menuitem", { name: "Replace patch" }));
    const replacement = new File(["patch"], "replacement.ips", { type: "application/octet-stream" });
    fireEvent.change(container.querySelector("#rom-weaver-patch-replace-input-0") as HTMLInputElement, {
      target: { files: [replacement] },
    });
    expect(patchStack.replaceItem).toHaveBeenCalledWith(0, replacement);
    expect(screen.queryByRole("menu")).toBeNull();

    fireEvent.click(container.querySelector("#rom-weaver-patch-menu-1") as HTMLButtonElement);
    fireEvent.click(container.querySelector("#rom-weaver-patch-menu-remove-1") as HTMLButtonElement);
    expect(patchStack.removeItem).toHaveBeenCalledWith(1);

    fireEvent.click(container.querySelector("#rom-weaver-patch-menu-0") as HTMLButtonElement);
    fireEvent.click(container.querySelector("#rom-weaver-patch-meta-edit-0") as HTMLButtonElement);
    const name = container.querySelector("#rom-weaver-patch-name-0") as HTMLInputElement;
    fireEvent.change(name, { target: { value: " Renamed " } });
    fireEvent.blur(name);
    expect(onWeaveMetaChange).toHaveBeenCalledWith(0, { name: "Renamed" });
    fireEvent.click(container.querySelector("#rom-weaver-patch-meta-edit-0") as HTMLButtonElement);

    const checkAdd = container.querySelector("#rom-weaver-patch-input-add-check-0") as HTMLSelectElement;
    fireEvent.change(checkAdd, { target: { value: "md5" } });
    const check = container.querySelector("#rom-weaver-patch-input-md5-0") as HTMLInputElement;
    fireEvent.change(check, { target: { value: "bad" } });
    fireEvent.blur(check);
    expect(container.querySelector("#rom-weaver-patch-input-md5-0-err")?.textContent).toContain("hex characters");
    fireEvent.change(check, { target: { value: "0123456789abcdef0123456789abcdef" } });
    fireEvent.blur(check);
    expect(onWeaveMetaChange).toHaveBeenCalledWith(
      0,
      expect.objectContaining({ inputChecks: expect.objectContaining({ checksums: expect.any(Object) }) }),
    );
    await waitFor(() => expect(container.querySelector("#rom-weaver-patch-input-md5-0")).toBeNull());
  });

  it("keeps patch actions in the menu and disables impossible or busy moves", () => {
    const patchStack = stack();
    const { container, rerender } = renderList({ patchStack });

    expect(screen.queryByRole("menuitem", { name: "Move up" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Move down" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Replace patch" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Move up" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Move down" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Replace patch" })).toBeNull();
    fireEvent.click(container.querySelector("#rom-weaver-patch-menu-0") as HTMLButtonElement);
    expect(screen.getByRole("menuitem", { name: "Move up" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Move down" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Replace patch" })).toBeTruthy();
    expect(container.querySelector("#rom-weaver-patch-move-up-0")?.hasAttribute("disabled")).toBe(true);
    expect(container.querySelector("#rom-weaver-patch-move-down-0")?.hasAttribute("disabled")).toBe(false);
    expect(container.querySelector("#rom-weaver-patch-move-up-1")?.hasAttribute("disabled")).toBe(false);
    expect(container.querySelector("#rom-weaver-patch-move-down-1")?.hasAttribute("disabled")).toBe(true);

    fireEvent.click(screen.getByRole("menuitem", { name: "Move down" }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(container.querySelector("#rom-weaver-patch-menu-0"));
    fireEvent.click(container.querySelector("#rom-weaver-patch-menu-1") as HTMLButtonElement);
    fireEvent.click(screen.getByRole("menuitem", { name: "Move up" }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(patchStack.reorder).toHaveBeenNthCalledWith(1, 0, 1);
    expect(patchStack.reorder).toHaveBeenNthCalledWith(2, 1, 0);

    rerender(
      <RomWeaverSettingsProvider settings={{}}>
        <ApplyPatchListStep patches={[item(0, { canRemove: false }), item(1)]} patchStack={patchStack} />
      </RomWeaverSettingsProvider>,
    );
    expect(container.querySelector("#rom-weaver-patch-move-down-0")?.hasAttribute("disabled")).toBe(true);
    expect(container.querySelector("#rom-weaver-patch-move-up-1")?.hasAttribute("disabled")).toBe(true);
  });

  it("supports bulk metadata, order editing, and an order repair action", () => {
    const patchStack = stack();
    const onWeaveMetaBulkChange = vi.fn();
    const onTogglePatch = vi.fn();
    const { container } = renderList({
      patchStack,
      onWeaveMetaBulkChange,
      onTogglePatch,
      disabledFlags: [false, false],
      patches: [
        item(0),
        item(1, {
          chainVerdict: {
            basis: "previous",
            basisSource: "declared",
            matched: { kind: "patch_output", index: 0 },
            expectedPredecessor: 0,
          },
        }),
      ],
      weaveMeta: [{ version: "1" }, { version: "2" }],
    });

    fireEvent.click(container.querySelector(".patch-bulk-edit-button") as HTMLButtonElement);
    const version = container.querySelector("#rom-weaver-shared-patch-version") as HTMLInputElement;
    const author = container.querySelector("#rom-weaver-shared-patch-author") as HTMLInputElement;
    fireEvent.change(version, { target: { value: "3.0" } });
    fireEvent.change(author, { target: { value: "Team" } });
    fireEvent.change(container.querySelector("#rom-weaver-shared-patch-enablement") as HTMLSelectElement, {
      target: { value: "none" },
    });
    fireEvent.submit(container.querySelector("#rom-weaver-bulk-patch-meta") as HTMLFormElement);
    expect(onWeaveMetaBulkChange).toHaveBeenCalledWith({ author: "Team", version: "3.0" });
    expect(onTogglePatch).toHaveBeenCalledWith(0);
    expect(onTogglePatch).toHaveBeenCalledWith(1);

    const handles = container.querySelectorAll(".phandle:not(.phandle-input)");
    fireEvent.click(handles[0] as HTMLButtonElement);
    const position = container.querySelector(".phandle-input") as HTMLInputElement;
    fireEvent.change(position, { target: { value: "2" } });
    fireEvent.keyDown(position, { key: "Enter" });
    fireEvent.blur(position);
    expect(patchStack.reorder).toHaveBeenCalledWith(0, 1);
    expect(container.querySelector("#rom-weaver-patch-order-note")).toBeTruthy();
    fireEvent.click(container.querySelector("#rom-weaver-button-fix-patch-order") as HTMLButtonElement);
    expect(patchStack.reorder).toHaveBeenCalledWith(1, 1);
  });

  it("edits N64 order and both sides of user verification checks", async () => {
    const patchStack = stack();
    const onWeaveMetaChange = vi.fn();
    const n64 = item(0, {
      fileName: "game.bps",
      format: "BPS",
      n64AutoMode: "big-endian",
      n64ByteOrderChoice: "auto",
      n64SourceOrder: "byte-swapped",
      showHeaderOption: false,
      showN64ByteOrderOption: true,
      validationValues: [
        "preflight passed",
        "in min size=10",
        "out size=20",
        "out sha1=0123456789abcdef0123456789abcdef01234567",
      ],
    });
    const { container } = renderList({
      weaveMeta: [{}, undefined],
      onWeaveMetaChange,
      patches: [n64, item(1)],
      patchStack,
      romActuals: { bytes: 2048, crc32: "1234abcd", md5: "0".repeat(32) },
    });

    const order = container.querySelector("#rom-weaver-patch-n64-byte-order-0") as HTMLSelectElement;
    expect(order.options[0]?.textContent).toContain("Big endian");
    fireEvent.change(order, { target: { value: "little-endian" } });
    expect(patchStack.setPatchOption).toHaveBeenCalledWith(0, {
      n64ByteOrder: "little-endian",
      revalidate: true,
    });

    const addInputCheck = container.querySelector("#rom-weaver-patch-input-add-check-0") as HTMLSelectElement;
    fireEvent.change(addInputCheck, { target: { value: "md5" } });
    const inputCheck = container.querySelector("#rom-weaver-patch-input-md5-0") as HTMLInputElement;
    fireEvent.change(inputCheck, { target: { value: "0".repeat(32) } });
    fireEvent.keyDown(inputCheck, { key: "Enter" });
    await waitFor(() => expect(container.querySelector("#rom-weaver-patch-input-md5-0")).toBeNull());
    expect(container.querySelector("#rom-weaver-patch-input-md5-0-open")).toBeTruthy();
    expect(onWeaveMetaChange).toHaveBeenCalledWith(
      0,
      expect.objectContaining({ inputChecks: expect.objectContaining({ checksums: { md5: "0".repeat(32) } }) }),
    );

    const addOutputCheck = container.querySelector("#rom-weaver-patch-output-add-check-1") as HTMLSelectElement;
    fireEvent.change(addOutputCheck, { target: { value: "bytes" } });
    const outputSize = container.querySelector("#rom-weaver-patch-output-bytes-1") as HTMLInputElement;
    fireEvent.change(outputSize, { target: { value: "not bytes" } });
    fireEvent.blur(outputSize);
    expect(container.querySelector("#rom-weaver-patch-output-bytes-1-err")?.textContent).toContain("whole number");
    fireEvent.change(outputSize, { target: { value: "2048" } });
    fireEvent.blur(outputSize);
    expect(onWeaveMetaChange).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ outputChecks: expect.objectContaining({ size: 2048 }) }),
    );
    fireEvent.click(container.querySelector('[aria-label="Remove BYTES check"]') as HTMLButtonElement);
  });
});
