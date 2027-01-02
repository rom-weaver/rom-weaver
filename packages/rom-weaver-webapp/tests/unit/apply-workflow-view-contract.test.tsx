// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shouldIdentifySource } from "../../src/lib/input/input-identification-policy.ts";
import { openFindFromField } from "./find-request-fixture.ts";
import { ApplyDropAfter } from "../../src/public/react/apply-drop-after.tsx";
import { ApplyWorkflowFormView } from "../../src/public/react/apply-workflow-form-view.tsx";
import { notifyGuidedSampleView, requestGuidedSampleStart } from "../../src/public/react/guided-sample-start.ts";
import type {
  PatcherOutputController,
  PatcherStackController,
  PatcherUiController,
} from "../../src/public/react/patcher-form.ts";
import type { PatcherOutputState, PatchStackItemState } from "../../src/public/react/patcher-presentation.ts";
import type { PatcherUiState, RomInputRowState } from "../../src/public/react/patcher-ui-state.ts";
import { createEmptyPatcherUiState } from "../../src/public/react/patcher-ui-state.ts";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { createProgressViewModel } from "../../src/presentation/workflow-presentation.ts";
import {
  setPostApplyDownloadBehaviorOverride,
  setPostApplyTestBehaviorOverride,
} from "../../src/public/react/use-apply-download-orchestration.ts";
import type { PostApplyActionBehavior } from "../../src/types/settings.ts";
import type { PendingDrop } from "../../src/public/react/use-unified-apply-drop.ts";

// The checksum search is the shared expected-ROM lookup; stubbing it keeps
// this contract on markup, not on the identify data.
const {
  addEntry,
  applyMsu1Pack,
  getApplyEntry,
  loadEmulatorRom,
  prepareEmulatorAudioContext,
  prepareEntry,
  requestEmulatorStartFromUserAction,
  setCurrentGame,
  lookupExpectedRom,
} = vi.hoisted(() => ({
  addEntry: vi.fn(),
  applyMsu1Pack: vi.fn(),
  getApplyEntry: vi.fn().mockReturnValue(null),
  loadEmulatorRom: vi.fn(),
  lookupExpectedRom: vi.fn(),
  prepareEmulatorAudioContext: vi.fn(),
  prepareEntry: vi.fn(),
  requestEmulatorStartFromUserAction: vi.fn(),
  setCurrentGame: vi.fn(),
}));
vi.mock("../../src/lib/apply/expected-rom-lookup.ts", () => ({ lookupExpectedRom }));
vi.mock("../../src/public/react/components/emulator-load-rom.ts", () => ({
  loadEmulatorRom,
  releaseLoadedEmulatorRom: (loaded?: { release?: () => Promise<void> }) => void loaded?.release?.(),
  renameRomToOutput: (output: string, rom: string) =>
    `${output.replace(/\.[^.]+$/, "")}${rom.match(/\.[^.]+$/)?.[0] || ""}`,
}));
vi.mock("../../src/public/react/emulator-session-store.ts", () => ({
  addEntry,
  applyMsu1Pack,
  getApplyEntry,
  prepareEntry,
  releaseLargeEntries: () => undefined,
  setCurrentGame,
}));
vi.mock("../../src/public/react/emulator-audio-context.ts", () => ({
  prepareEmulatorAudioContext,
  requestEmulatorStartFromUserAction,
}));

const read = (relativePath: string) => readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), "utf8");
const WEAVE_FIELDS_CSS = read("../../src/webapp/design-system/fields.css");
const WEAVE_RESPONSIVE_CSS = read("../../src/webapp/design-system/responsive.css");

/**
 * Apply-view markup contract. The browser suites drive the form through
 * `rom-weaver-*` ids and a small set of structural classes; this renders the
 * view against inert controllers (no wasm, no staging) and pins that contract
 * for the empty and staged states, so a markup change that would break the
 * heavyweight suites fails here in milliseconds.
 */

const storeOf = <State,>(state: State) => ({
  getState: () => state,
  subscribe: () => () => undefined,
});

const outputState = (overrides: Partial<PatcherOutputState> = {}): PatcherOutputState =>
  ({
    applyButton: { disabled: true, label: "APPLY & DOWNLOAD", loading: false, progress: null, title: "" },
    applyTiming: "",
    compress: null,
    compressTiming: "",
    compressionFormat: "zip",
    disabled: true,
    displayFileName: "",
    downloadSummary: null,
    options: [{ label: ".zip", value: "zip" }],
    pendingDownloadFileName: null,
    resolvedOutputName: "",
    sizeSummary: {},
    totalTiming: "",
    ...overrides,
  }) as unknown as PatcherOutputState;

const romRow = (fileName: string): RomInputRowState => {
  return {
    groupId: "",
    id: `rom:${fileName}`,
    info: {
      archiveName: "",
      checksumsExpanded: true,
      checksumTiming: "",
      crc32: "C6FB1252",
      fileName,
      md5: "",
      romInfo: "",
      sha1: "",
      validationPhase: "idle",
    },
    kind: "rom",
    loading: false,
    order: 0,
    progress: null,
    size: 13,
  } as unknown as RomInputRowState;
};

const patchItem = (fileName: string): PatchStackItemState =>
  ({
    archiveFileName: "",
    fileName,
    fileSize: 14,
    format: "IPS",
    index: 0,
    sourceChecksumState: "unknown",
    validationActualValue: "",
    validationLabel: "",
    validationMessage: "",
    validationState: "valid",
    validationValues: [],
  }) as unknown as PatchStackItemState;

// A staged patch carries the run's patchable inputs as its target options.
const withTargets = (item: PatchStackItemState): PatchStackItemState => ({
  ...item,
  targetOptions: [{ label: "game.bin", value: "rom-1" }],
  targetValue: "rom-1",
});

// The only production caller (apply-patch-form) supplies the cheat card inside
// the Patches step, so the harness supplies a stand-in for that card.
const cheatsStep = <div data-testid="cheats-step">cheats</div>;

/** Picks a release in Find for whichever page's search field is on screen. */
const pickReleaseInFind = () => {
  const request = openFindFromField();
  expect(request.scope).toBe("apply");
  act(() =>
    request.deliver({
      checks: { checksums: { crc32: "3610a686" } },
      foundBy: "checksum",
      identification: {
        matches: [
          {
            algorithm: "crc32",
            database: "No-Intro",
            name: "Metroid Fusion (USA)",
            platform: "Nintendo - Game Boy Advance",
            variant: "raw",
          },
        ],
        status: "matched",
      },
    }),
  );
};

const renderView = ({
  cheatsOn,
  cheatsPage,
  cheatsPresent,
  weaveMetaById,
  weaveExpectedRomChecks,
  emulatorOutput,
  onWeaveMetaChange,
  onWeaveMetaBulkChange,
  onUnifiedDrop,
  mode,
  outputControllerOverrides,
  outputOverrides,
  notice,
  patches = [] as PatchStackItemState[],
  patchEnablement,
  pendingDrops,
  romLookupRequest,
  setPatchTarget,
  settings = { detailedViewEnabled: true },
  startup,
  ui,
}: {
  cheatsOn?: boolean;
  cheatsPage?: boolean;
  cheatsPresent?: boolean;
  weaveMetaById?: Parameters<typeof ApplyWorkflowFormView>[0]["weaveMetaById"];
  weaveExpectedRomChecks?: Parameters<typeof ApplyWorkflowFormView>[0]["weaveExpectedRomChecks"];
  emulatorOutput?: unknown;
  onWeaveMetaChange?: Parameters<typeof ApplyWorkflowFormView>[0]["onWeaveMetaChange"];
  onWeaveMetaBulkChange?: Parameters<typeof ApplyWorkflowFormView>[0]["onWeaveMetaBulkChange"];
  onUnifiedDrop?: Parameters<typeof ApplyWorkflowFormView>[0]["onUnifiedDrop"];
  mode?: Parameters<typeof ApplyWorkflowFormView>[0]["mode"];
  outputOverrides?: Partial<PatcherOutputState>;
  outputControllerOverrides?: Partial<PatcherOutputController>;
  notice?: Parameters<typeof ApplyWorkflowFormView>[0]["controllers"]["notice"];
  patches?: PatchStackItemState[];
  patchEnablement?: Parameters<typeof ApplyWorkflowFormView>[0]["patchEnablement"];
  pendingDrops?: Parameters<typeof ApplyWorkflowFormView>[0]["pendingDrops"];
  romLookupRequest?: Parameters<typeof ApplyWorkflowFormView>[0]["romLookupRequest"];
  setPatchTarget?: PatcherStackController["setPatchTarget"];
  settings?: Parameters<typeof RomWeaverSettingsProvider>[0]["settings"];
  startup?: Parameters<typeof ApplyWorkflowFormView>[0]["startup"];
  ui: PatcherUiState;
}) => {
  const controllers = {
    notice,
    output: storeOf(outputState(outputOverrides)) as unknown as PatcherOutputController,
    patchStack: {
      ...storeOf({ items: patches }),
      removeItem: () => undefined,
      reorder: () => undefined,
      setPatchTarget,
    } as unknown as PatcherStackController,
    ui: Object.assign(storeOf(ui), ui) as unknown as PatcherUiController,
  };
  Object.assign(controllers.output, outputControllerOverrides);
  const resolvedSettings = { detailedViewEnabled: true, ...settings };
  return render(
    <RomWeaverSettingsProvider settings={resolvedSettings}>
      <ApplyWorkflowFormView
        cheatsOn={cheatsOn}
        cheatsPage={cheatsPage}
        cheatsPresent={cheatsPresent}
        weaveMetaById={weaveMetaById}
        cheats={({ renderStack }) =>
          renderStack({
            cards: [],
            controls: cheatsStep,
            onOrderChange: () => undefined,
            renderCard: () => null,
          })
        }
        weaveExpectedRomChecks={weaveExpectedRomChecks}
        controllers={controllers}
        emulatorOutput={emulatorOutput as never}
        onWeaveMetaBulkChange={onWeaveMetaBulkChange}
        onWeaveMetaChange={onWeaveMetaChange}
        onUnifiedDrop={onUnifiedDrop}
        mode={mode}
        patchEnablement={patchEnablement}
        pendingDrops={pendingDrops}
        romLookupRequest={romLookupRequest}
        startup={startup}
      />
    </RomWeaverSettingsProvider>,
  );
};

// Guided Apply opens on an empty drop zone, where one button loads the practice files.
const pressUsePracticeFiles = async (dialog: HTMLElement) => {
  await waitFor(() => expect(dialog.hasAttribute("data-moving")).toBe(false));
  const button = within(dialog).getByRole("button", { name: "Use practice files" });
  expect(button.getAttribute("aria-disabled")).toBeNull();
  fireEvent.click(button);
};

describe("checksum mismatch recovery", () => {
  it("offers recovery before the override while leaving it unchecked", () => {
    const ui = createEmptyPatcherUiState();
    ui.romInputs = [romRow("game.bin")];
    ui.checksumOverride = { ...ui.checksumOverride, visible: true };
    const { container } = renderView({ ui, patches: [patchItem("fix.ips")] });
    const recovery = container.querySelector("a[href='/docs/fix-checksum-errors']");
    const override = container.querySelector("#rom-weaver-checkbox-checksum-override");
    expect(recovery?.textContent).toContain("Compare the expected ROM");
    expect(recovery?.getAttribute("target")).toBe("_blank");
    expect((recovery?.compareDocumentPosition(override as Node) ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect((override as HTMLInputElement).checked).toBe(false);
  });

  it("moves the recovery to the patch card when the ROM is the problem", () => {
    const setChecksumOverride = vi.fn();
    const ui = Object.assign(createEmptyPatcherUiState(), { setChecksumOverride });
    ui.romInputs = [romRow("game.bin")];
    ui.checksumOverride = { ...ui.checksumOverride, disabled: false, visible: true };
    const { container } = renderView({
      outputOverrides: {
        applyButton: { blocked: true, disabled: false, label: "", loading: false, progress: null, title: "" },
      } as Partial<PatcherOutputState>,
      patches: [
        {
          ...patchItem("fix.bps"),
          sourceChecksumState: "invalid",
          validationState: "invalid",
          validationValues: ["in crc32=dd88761c"],
        },
      ],
      ui,
    });
    const card = container.querySelector("#rom-weaver-list-patch-stack .file.bad");
    expect(card?.textContent).toContain("This patch needs a different ROM");
    expect(card?.textContent).toContain("a ROM with CRC32 DD88761C");
    // Step 4 says only what it waits for.
    expect(container.querySelector("#rom-weaver-checkbox-checksum-override")).toBeNull();
    expect(container.querySelector("#rom-weaver-apply-blocked-reason")?.textContent).toBe(
      "Waiting for a matching ROM.",
    );

    const pickerClick = vi.fn();
    container.querySelector("#rom-weaver-input-file-unified")?.addEventListener("click", pickerClick);
    fireEvent.click(container.querySelector("#rom-weaver-button-choose-another-rom") as HTMLElement);
    expect(pickerClick).toHaveBeenCalledTimes(1);
    fireEvent.click(container.querySelector("#rom-weaver-button-patch-anyway") as HTMLElement);
    expect(setChecksumOverride).not.toHaveBeenCalled();
    fireEvent.click(container.querySelector("#rom-weaver-button-patch-anyway-confirm") as HTMLElement);
    expect(setChecksumOverride).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("does not offer a mismatch override or recovery when checks pass", () => {
    const ui = createEmptyPatcherUiState();
    ui.romInputs = [romRow("game.bin")];
    const { container } = renderView({
      patches: [{ ...patchItem("fix.bps"), sourceChecksumState: "valid" }],
      ui,
    });
    expect(container.querySelector("#rom-weaver-list-patch-stack .file")).toBeTruthy();
    expect(container.querySelector("a[href='/docs/fix-checksum-errors']")).toBeNull();
    expect(container.querySelector("#rom-weaver-checkbox-checksum-override")).toBeNull();
    expect(container.querySelector("#rom-weaver-button-patch-anyway")).toBeNull();
  });
});

describe("ROM checks drawer default", () => {
  const drawerOpen = (detailedViewEnabled: boolean) => {
    const ui = createEmptyPatcherUiState();
    const row = romRow("game.bin");
    delete (row.info as { checksumsExpanded?: boolean }).checksumsExpanded;
    ui.romInputs = [row];
    const { container } = renderView({
      patches: [patchItem("fix.ips")],
      settings: { detailedViewEnabled },
      ui,
    });
    const romChecks = container.querySelector(".cks:not(.extract-d, .patch-checks, .optsblock)");
    return romChecks?.classList.contains("is-open");
  };

  it("follows the view until the reader toggles it", () => {
    expect(drawerOpen(false)).toBe(false);
    expect(drawerOpen(true)).toBe(true);
  });
});

describe("apply workflow view - empty bench", () => {
  beforeEach(() => window.history.replaceState(null, "", "/apply-patch"));
  afterEach(() => vi.unstubAllGlobals());

  it("renders only the step 1 hero", () => {
    const { container } = renderView({ ui: createEmptyPatcherUiState() });
    // Step 1 hero with the stable unified-input id
    expect(container.querySelector("section.step.is-input.is-empty")).toBeTruthy();
    expect(container.querySelector("#rom-weaver-input-file-unified")).toBeTruthy();
    expect(container.querySelector(".drop.hero .formats")).toBeNull();
    expect(container.querySelector(".hero-formats-help .info-support")).toBeTruthy();
    const chip = container.querySelector(".sample-tutorial-start .sample-tutorial-start-chip") as HTMLButtonElement;
    expect(chip.textContent).toContain("Patch a practice ROM");
    fireEvent.click(chip);
    expect(container.querySelector(".first-weave-demo")?.textContent).toContain("Start a practice run");
    expect(container.querySelector(".first-weave-demo")?.textContent).not.toContain("Start a practice weave");
    expect(document.querySelector(".sample-tutorial-dialog")).toBeNull();
    // The remaining workflow is progressively disclosed after staging begins.
    const numbers = Array.from(container.querySelectorAll(".step-num")).map((el) => el.textContent);
    expect(numbers).toEqual(["1"]);
    expect(container.querySelector("#rom-weaver-input-output-file-name")).toBeNull();
  });

  it.each([
    [
      "apply",
      "/apply-rom-patches?guide=apply",
      "Start a practice run",
      "/docs/apply-rom-patches",
      "Read the Apply guide",
    ],
    [
      "weave",
      "/weave-rom-patches?guide=weave",
      "Start a practice weave",
      "/docs/create-bundles",
      "Read the Weave guide",
    ],
  ] as const)("offers the %s guide and the test weave download", (mode, href, label, docsHref, docsLabel) => {
    const { container } = renderView({ mode, ui: createEmptyPatcherUiState() });
    const chip = container.querySelector(".sample-tutorial-start .sample-tutorial-start-chip") as HTMLButtonElement;
    expect(chip.querySelector(".hero-help-title")?.textContent).toBe(
      mode === "apply" ? "Patch a practice ROM" : "Share practice patches as a weave",
    );
    fireEvent.click(chip);
    const actions = container.querySelectorAll(".sample-tutorial-start-action");
    expect(actions).toHaveLength(mode === "apply" ? 6 : 4);
    expect(actions[0].getAttribute("href")).toBe(href);
    expect(actions[0].textContent).toContain(label);
    if (mode === "apply") {
      expect(actions[1].getAttribute("href")).toBe("/apply-rom-patches?guide=apply-cheats");
      expect(actions[1].textContent).toContain("Apply cheats to a ROM");
      expect(actions[2].getAttribute("href")).toBe("/apply-rom-patches?guide=apply-sample");
      expect(actions[2].textContent).toContain("Try with sample files");
    }
    expect(container.querySelector(".sample-tutorial-start-guide")?.getAttribute("href")).toBe(docsHref);
    expect(container.querySelector(".sample-tutorial-start-guide")?.textContent).toContain(docsLabel);
    expect(container.querySelector(".hero-guide")?.getAttribute("href")).toBe(docsHref);
    expect(container.querySelector(".hero-guide .hero-help-title")?.textContent).toBe(docsLabel);
    expect(container.querySelector(".sample-tutorial-start-download")?.getAttribute("href")).toContain(
      "first-weave.zip",
    );
    expect(container.querySelector(".sample-tutorial-start-dismiss")).toBeTruthy();
  });

  it("does not offer Apply's sample guides on Create", () => {
    const { container } = renderView({ mode: "create", ui: createEmptyPatcherUiState() });
    expect(container.querySelector(".sample-tutorial-start")).toBeNull();
  });

  it("keeps file input hooks unique when Apply and Weave stay mounted", () => {
    const apply = renderView({ ui: createEmptyPatcherUiState() });
    const weave = renderView({ mode: "weave", ui: createEmptyPatcherUiState() });

    expect(apply.container.querySelector("#rom-weaver-input-file-unified")).toBeTruthy();
    expect(weave.container.querySelector("#rom-weaver-input-file-unified-weave")).toBeTruthy();
    expect(document.querySelectorAll("#rom-weaver-input-file-unified")).toHaveLength(1);
    expect(document.querySelectorAll("#rom-weaver-input-file-unified-weave")).toHaveLength(1);
  });

  it("shows checksum search immediately, then fills the bench on a match", async () => {
    const { container } = renderView({ ui: createEmptyPatcherUiState() });
    // Apply keeps the optional checksum path out of the primary drop target.
    const step = container.querySelector("section.step.unified-drop-step") as HTMLElement;
    const search = step.querySelector("#rom-weaver-rom-search-form") as HTMLElement;
    const drop = step.querySelector("#rom-weaver-row-unified-drop") as HTMLElement;
    expect(search).toBeTruthy();
    expect(search.compareDocumentPosition(drop) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(container.querySelector(".drop.hero")).toBeTruthy();
    expect(search.closest(".cks-body")).toBeNull();
    expect(search.querySelector("button")?.textContent).toBe("Search by checksum or game name");

    pickReleaseInFind();
    await vi.waitFor(() => expect(container.querySelector("#rom-weaver-weave-rom-expectation")).toBeTruthy());
    // A match lays the whole run out, the way a patches-only weave does.
    expect(container.querySelector(".drop.hero")).toBeNull();
    expect(container.querySelector(".ghost-steps")).toBeNull();
    const numbers = Array.from(container.querySelectorAll(".step-num")).map((el) => el.textContent);
    expect(numbers).toEqual(["1", "2", "3", "4"]);
    expect(container.querySelector("#rom-weaver-weave-rom-expectation")?.textContent).toContain("Metroid Fusion (USA)");
    // The search moves into step 2 as the refine row.
    const romStep = container.querySelector("#rom-weaver-row-file-rom") as HTMLElement;
    const refine = romStep.querySelector("#rom-weaver-rom-search-form") as HTMLElement;
    expect(refine.classList.contains("identify-search--compact")).toBe(true);
    // The sample checksum would replace the picked ROM.
    expect(refine.querySelector(".identify-search-sample")).toBeNull();
    expect(step.querySelector("#rom-weaver-rom-search-form")).toBeNull();
    expect(step.textContent).toContain("Add the ROM or patches");

    // Clearing the card restores the hero.
    fireEvent.click(romStep.querySelector('button[aria-label="Clear the expected ROM"]') as HTMLButtonElement);
    await vi.waitFor(() => expect(container.querySelector(".drop.hero")).toBeTruthy());
  });

  it("starts with the expected ROM selected in Identify", async () => {
    lookupExpectedRom.mockClear();
    const carriedMatch = {
      algorithm: "components" as const,
      database: "No-Intro",
      expectedComponents: [{ crc32: "3610a686" }],
      name: "Metroid Fusion (USA)",
      platform: "Nintendo - Game Boy Advance",
      variant: "raw",
    };
    const { container } = renderView({
      romLookupRequest: {
        id: 1,
        result: {
          checks: { checksums: { crc32: "3610a686" } },
          foundBy: "name",
          identification: { matches: [carriedMatch], status: "matched" },
        },
      },
      ui: createEmptyPatcherUiState(),
    });

    await vi.waitFor(() => expect(container.querySelector("#rom-weaver-weave-rom-expectation")).toBeTruthy());
    expect(container.querySelector("#rom-weaver-weave-rom-expectation")?.textContent).toContain("Metroid Fusion (USA)");
    expect(lookupExpectedRom).not.toHaveBeenCalled();
  });

  it("clears an expected ROM that was cleared in Identify", async () => {
    const carriedMatch = {
      algorithm: "components" as const,
      database: "No-Intro",
      expectedComponents: [{ crc32: "3610a686" }],
      name: "Metroid Fusion (USA)",
      platform: "Nintendo - Game Boy Advance",
      variant: "raw",
    };
    const props = {
      romLookupRequest: {
        id: 1,
        result: {
          checks: { checksums: { crc32: "3610a686" } },
          foundBy: "name" as const,
          identification: { matches: [carriedMatch], status: "matched" as const },
        },
      },
      ui: createEmptyPatcherUiState(),
    };
    const view = renderView(props);
    await vi.waitFor(() => expect(view.container.querySelector("#rom-weaver-weave-rom-expectation")).toBeTruthy());

    view.rerender(
      <RomWeaverSettingsProvider settings={{}}>
        <ApplyWorkflowFormView
          controllers={{
            output: storeOf(outputState()) as unknown as PatcherOutputController,
            patchStack: { ...storeOf({ items: [] }), removeItem: () => undefined, reorder: () => undefined },
            ui: Object.assign(storeOf(props.ui), props.ui) as unknown as PatcherUiController,
          }}
          romLookupRequest={{ id: 2, result: undefined }}
        />
      </RomWeaverSettingsProvider>,
    );

    await vi.waitFor(() => expect(view.container.querySelector("#rom-weaver-weave-rom-expectation")).toBeNull());
  });

  it("keeps the checksum search open in step 2 while patches wait for a ROM", async () => {
    const { container } = renderView({ patches: [patchItem("change.ips")], ui: createEmptyPatcherUiState() });
    // Patches alone retire the hero, so the search lives in the empty ROM step.
    expect(container.querySelector(".drop.hero")).toBeNull();
    const romStep = container.querySelector("#rom-weaver-row-file-rom") as HTMLElement;
    expect(romStep.textContent).toContain("Choose your original ROM");
    const search = romStep.querySelector("#rom-weaver-rom-search-form") as HTMLElement;
    expect(search).toBeTruthy();
    // The search stands open, as in the hero: no drawer to click first.
    expect(search.closest(".cks-body")).toBeNull();
    expect(romStep.querySelector(".identify-search-disclosure")).toBeNull();
    expect(search.querySelector(".identify-search-open")?.textContent).toBe("Search by checksum or game name");

    pickReleaseInFind();
    await vi.waitFor(() => expect(container.querySelector("#rom-weaver-weave-rom-expectation")).toBeTruthy());
    expect(container.querySelector("#rom-weaver-weave-rom-expectation")?.textContent).toContain("Metroid Fusion (USA)");
    // The match replaces the open search with the refine row - one search per step.
    const forms = romStep.querySelectorAll("#rom-weaver-rom-search-form");
    expect(forms).toHaveLength(1);
    expect(forms[0]?.classList.contains("identify-search--compact")).toBe(true);
  });

  it("opens guided Apply on the drop zone and loads the practice files only when asked", async () => {
    const onUnifiedDrop = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue({
      blob: () => Promise.resolve(new Blob(["sample"], { type: "application/zip" })),
      ok: true,
    });
    vi.stubGlobal("fetch", fetchMock);
    const { container } = renderView({ onUnifiedDrop, ui: createEmptyPatcherUiState() });

    fireEvent.click(container.querySelector(".sample-tutorial-start .sample-tutorial-start-chip") as HTMLButtonElement);
    fireEvent.click(container.querySelector(".sample-tutorial-start-primary") as HTMLButtonElement);
    const dialog = document.querySelector(".sample-tutorial-dialog") as HTMLElement;
    expect(dialog.textContent).toContain("Add your files");
    expect(dialog.dataset.step).toBe("1");
    expect(dialog.dataset.stepCount).toBe("5");
    // Nothing reaches the bench the reader did not put there.
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onUnifiedDrop).not.toHaveBeenCalled();
    // The card frames the drop zone alone, not the page text under it.
    await waitFor(() =>
      expect(
        container.querySelector("#rom-weaver-row-unified-drop")?.classList.contains("sample-tutorial-target"),
      ).toBe(true),
    );
    // The practice files are offered as a download to add by hand...
    expect(within(dialog).getByRole("link", { name: "Download first-weave.zip" }).getAttribute("href")).toBe(
      "/first-weave.zip",
    );
    // ...or one press loads them onto the bench.
    await pressUsePracticeFiles(dialog);
    expect(dialog.dataset.step).toBe("1");
    await vi.waitFor(() => expect(onUnifiedDrop).toHaveBeenCalledOnce());
    const [files] = onUnifiedDrop.mock.calls[0] as [File[]];
    expect(fetchMock).toHaveBeenCalledWith("/first-weave.zip");
    expect(files[0]?.name).toBe("first-weave.zip");
    expect(shouldIdentifySource(files[0])).toBe(false);
  });

  it("moves guided Apply to the Identify search when only a patch is in", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ blob: () => Promise.resolve(new Blob(["sample"])), ok: true });
    vi.stubGlobal("fetch", fetchMock);
    const { container } = renderView({
      onUnifiedDrop: vi.fn(),
      patches: [patchItem("hack.ips")],
      ui: createEmptyPatcherUiState(),
    });

    act(() => requestGuidedSampleStart("apply"));
    const dialog = document.querySelector(".sample-tutorial-dialog") as HTMLElement;
    await waitFor(() => expect(dialog.hasAttribute("data-moving")).toBe(false));
    fireEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(dialog.dataset.step).toBe("2"));
    await waitFor(() => expect(dialog.hasAttribute("data-moving")).toBe(false));
    expect(dialog.textContent).toContain("Or identify your original ROM");
    await waitFor(() =>
      expect(container.querySelector("#rom-weaver-row-file-rom")?.classList.contains("sample-tutorial-target")).toBe(
        true,
      ),
    );
    // With a patch in, the search sits in the ROM step, so the card frames that.
    expect(container.querySelector("#rom-weaver-row-file-rom .identify-search")).not.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    // Continue there loads the practice files.
    fireEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
    expect(dialog.dataset.step).toBe("2");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/first-weave.zip"));
  });

  it("keeps guided Apply on its first step when the practice files fail to load", async () => {
    const onUnifiedDrop = vi.fn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    renderView({ onUnifiedDrop, ui: createEmptyPatcherUiState() });

    act(() => requestGuidedSampleStart("apply"));
    const dialog = document.querySelector(".sample-tutorial-dialog") as HTMLElement;
    await pressUsePracticeFiles(dialog);

    await waitFor(() => {
      expect(within(dialog).getByRole("status").textContent).toBe(
        "Couldn't load the practice files. Check your connection and try again.",
      );
      expect(within(dialog).getByRole("button", { name: "Use practice files" }).getAttribute("aria-busy")).toBeNull();
    });
    expect(document.querySelector(".sample-tutorial-dialog")).toBe(dialog);
    expect(dialog.dataset.step).toBe("1");
    expect(onUnifiedDrop).not.toHaveBeenCalled();
  });

  it("keeps guided Apply open when the reader adds their own files", () => {
    const onUnifiedDrop = vi.fn();
    vi.stubGlobal("fetch", vi.fn());
    const { container } = renderView({ onUnifiedDrop, ui: createEmptyPatcherUiState() });

    act(() => requestGuidedSampleStart("apply"));
    const rom = new File(["rom"], "game.nes");
    fireEvent.change(container.querySelector("#rom-weaver-input-file-unified") as HTMLInputElement, {
      target: { files: [rom] },
    });

    expect(onUnifiedDrop).toHaveBeenCalledOnce();
    expect((onUnifiedDrop.mock.calls[0] as [File[]])[0]).toEqual([rom]);
    expect(document.querySelector(".sample-tutorial-dialog")?.textContent).toContain("Add your files");
  });

  it("passes over the Identify search once the reader's own files are in", async () => {
    vi.stubGlobal("fetch", vi.fn());
    renderView({
      onUnifiedDrop: vi.fn(),
      patches: [patchItem("hack.ips")],
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.nes")] },
    });

    act(() => requestGuidedSampleStart("apply"));
    const dialog = document.querySelector(".sample-tutorial-dialog") as HTMLElement;
    const landed = () => waitFor(() => expect(dialog.hasAttribute("data-moving")).toBe(false));
    expect(document.querySelector(".identify-search")).toBeNull();
    await landed();
    fireEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(dialog.dataset.step).toBe("3"));
    expect(dialog.dataset.stepCount).toBe("5");
    await landed();
    fireEvent.click(within(dialog).getByRole("button", { name: "Back" }));
    await waitFor(() => expect(dialog.dataset.step).toBe("1"));
  });

  it("keeps guided Apply's first step waiting while a ROM has no patch yet", async () => {
    const onUnifiedDrop = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue({ blob: () => Promise.resolve(new Blob(["sample"])), ok: true });
    vi.stubGlobal("fetch", fetchMock);
    renderView({ onUnifiedDrop, ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.nes")] } });

    act(() => requestGuidedSampleStart("apply"));
    const dialog = document.querySelector(".sample-tutorial-dialog") as HTMLElement;
    await waitFor(() => expect(dialog.hasAttribute("data-moving")).toBe(false));
    // The ROM hides the Identify search, so Continue loads the practice files
    // here rather than moving to a step whose search is gone.
    expect(document.querySelector(".identify-search")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
    expect(dialog.dataset.step).toBe("1");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/first-weave.zip"));
  });

  it("starts the sample tutorial from a guided Apply URL", () => {
    window.history.replaceState(null, "", "/apply-patch?guide=apply");
    const onUnifiedDrop = vi.fn();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    renderView({ onUnifiedDrop, ui: createEmptyPatcherUiState() });

    expect(document.querySelector(".sample-tutorial-dialog")?.textContent).toContain("Add your files");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("starts a guide requested after the Apply workbench has mounted", () => {
    const onUnifiedDrop = vi.fn();
    vi.stubGlobal("fetch", vi.fn());
    renderView({ onUnifiedDrop, ui: createEmptyPatcherUiState() });

    act(() => requestGuidedSampleStart("apply"));

    expect(document.querySelector(".sample-tutorial-dialog")?.textContent).toContain("Add your files");
    expect(onUnifiedDrop).not.toHaveBeenCalled();

    act(() => notifyGuidedSampleView("docs"));
    expect(document.querySelector(".sample-tutorial-dialog")).toBeNull();
  });

  it("stages the practice files from the instant sample URL without opening the walkthrough", async () => {
    window.history.replaceState(null, "", "/apply-rom-patches?guide=apply-sample");
    const onUnifiedDrop = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        blob: () => Promise.resolve(new Blob(["sample"], { type: "application/zip" })),
        ok: true,
      }),
    );

    renderView({ onUnifiedDrop, ui: createEmptyPatcherUiState() });

    await vi.waitFor(() => expect(onUnifiedDrop).toHaveBeenCalledOnce());
    expect(onUnifiedDrop.mock.calls[0]?.[0]?.[0]?.name).toBe("first-weave.zip");
    expect(document.querySelector(".sample-tutorial-dialog")).toBeNull();
    expect(window.location.search).toBe("");
  });

  it("keeps the reader's files when the instant sample is requested over them", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const onUnifiedDrop = vi.fn();
    renderView({
      onUnifiedDrop,
      pendingDrops: [{ extracting: false, id: "own-drop", kind: "rom", name: "mine.gba" }],
      ui: createEmptyPatcherUiState(),
    });

    act(() => requestGuidedSampleStart("apply-sample"));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(onUnifiedDrop).not.toHaveBeenCalled();
    expect(document.querySelector(".sample-tutorial-dialog")?.textContent).toContain(
      "Your files are still on the bench",
    );
  });

  it("starts the weave tutorial and selects a patch-only ZIP from a guided Weave URL", async () => {
    window.history.replaceState(null, "", "/weave?guide=weave");
    const onUnifiedDrop = vi.fn();
    const setWeavePackage = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        blob: () => Promise.resolve(new Blob(["sample"], { type: "application/zip" })),
        ok: true,
      }),
    );
    const ui = createEmptyPatcherUiState();
    const controllers = {
      output: storeOf(outputState()) as unknown as PatcherOutputController,
      patchStack: storeOf({ items: [] }) as unknown as PatcherStackController,
      ui: storeOf(ui) as unknown as PatcherUiController,
    };

    render(
      <RomWeaverSettingsProvider settings={{}}>
        <ApplyWorkflowFormView
          weaveExport={{
            weaveRom: false,
            busy: false,
            cancelExport: () => undefined,
            downloadable: false,
            error: "",
            format: "zip",
            progress: null,
            ready: true,
            runExport: async () => undefined,
            setWeaveRom: () => undefined,
            setFormat: () => undefined,
          }}
          weaveTools={{
            hasOptionalEntries: false,
            outputVerification: null,
            setWeavePackage,
          }}
          controllers={controllers}
          mode="weave"
          onUnifiedDrop={onUnifiedDrop}
        />
      </RomWeaverSettingsProvider>,
    );

    expect(setWeavePackage).toHaveBeenCalledWith("patches");
    expect(document.querySelector(".sample-tutorial-dialog")?.textContent).toContain("Loading practice files");
    await vi.waitFor(() => expect(onUnifiedDrop).toHaveBeenCalledOnce());
  });

  it("shapes an identifying archive like the patch card it will most likely become", () => {
    const { container } = renderView({
      pendingDrops: [{ extracting: true, id: "pending-1", kind: "patch", name: "weave.zip" }],
      ui: createEmptyPatcherUiState(),
    });
    const card = container.querySelector(".rw-pending .card.pending-card");
    expect(card?.textContent).toContain("weave");
    expect(card?.textContent).toContain("Identifying");
    expect(card?.textContent).toContain("Files");
    // A still-identifying archive has no parsed requirements, so the skeleton
    // reserves no Options/Properties drawer that would then vanish or move.
    expect(card?.textContent).not.toContain("Options");
    expect(card?.textContent).not.toContain("Properties");
  });

  it("previews the disc sheet drawer when archive listing finds one", () => {
    const { container } = renderView({
      pendingDrops: [{ extracting: true, id: "pending-1", kind: "rom", name: "disc.zip", sheet: "CUE" }],
      ui: createEmptyPatcherUiState(),
    });
    const labels = Array.from(container.querySelectorAll(".rw-pending .cks-head .lab")).map((el) => el.textContent);
    // Identify sits between the sheet and Properties, exactly where the resolved
    // ROM card puts it, so the ghost card does not reorder on arrival.
    expect(labels).toEqual(["Files", "CUE", "Identify", "Properties"]);
  });

  it("shows the practice files as a loading card while they download", async () => {
    const onUnifiedDrop = vi.fn();
    let finishDownload: (response: unknown) => void = () => undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise((resolve) => {
            finishDownload = resolve;
          }),
      ),
    );
    const { container } = renderView({ onUnifiedDrop, ui: createEmptyPatcherUiState() });

    act(() => requestGuidedSampleStart("apply"));
    const dialog = document.querySelector(".sample-tutorial-dialog") as HTMLElement;
    await pressUsePracticeFiles(dialog);

    const card = container.querySelector("#rom-weaver-pending-drops .rw-pending .card.pending-card");
    expect(card?.textContent).toContain("first-weave");
    expect(card?.textContent).toContain("Loading practice files");
    expect(card?.textContent).toContain("Files");
    expect(card?.textContent).not.toContain("Properties");

    await act(async () => finishDownload({ blob: () => Promise.resolve(new Blob(["sample"])), ok: true }));
    await vi.waitFor(() => expect(onUnifiedDrop).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(container.querySelector("#rom-weaver-pending-drops")).toBeNull());
  });

  it("hands the practice card's element to the first real pending card", () => {
    const renderDrops = (pendingDrops: PendingDrop[]) => (
      <RomWeaverSettingsProvider settings={{ detailedViewEnabled: true }}>
        <ApplyDropAfter pendingDrops={pendingDrops} />
      </RomWeaverSettingsProvider>
    );
    const staged: PendingDrop = { extracting: true, id: "pending-1", kind: "patch", name: "first-weave.zip" };
    const { container, rerender } = render(renderDrops([{ ...staged, downloading: true, id: "practice-sample" }]));
    const row = container.querySelector(".rw-pending");
    expect(row?.textContent).toContain("Loading practice files");

    rerender(renderDrops([staged]));
    expect(container.querySelector(".rw-pending")).toBe(row);
    expect(row?.textContent).toContain("Identifying");

    rerender(renderDrops([staged, { extracting: true, id: "pending-2", kind: "patch", name: "more.zip" }]));
    const rows = container.querySelectorAll(".rw-pending");
    expect(rows[0]).toBe(row);
    expect(rows[1]).not.toBe(row);

    // Once the handed-off card resolves, a later drop mounts its own card.
    rerender(renderDrops([{ extracting: true, id: "pending-3", kind: "patch", name: "next.zip" }]));
    expect(container.querySelector(".rw-pending")).not.toBe(row);
  });
});

describe("apply workflow view - staged bench", () => {
  afterEach(cleanup);
  it("labels the first enabled patch input as the original ROM", () => {
    const { container } = renderView({
      weaveMetaById: new Map([
        ["patch-a", { id: "patch-a" }],
        ["patch-b", {}],
      ]),
      onWeaveMetaChange: vi.fn(),
      patchEnablement: {
        disabledIds: new Set(["patch-a"]),
        getPatchIds: () => ["patch-a", "patch-b"],
        onToggle: () => undefined,
      },
      patches: [withTargets(patchItem("disabled.ips")), withTargets(patchItem("enabled.ips"))],
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] },
    });

    // The second patch's only enabled predecessor is disabled, so its automatic
    // target is the ROM input rather than a patch output.
    const target = container.querySelector("#rom-weaver-select-patch-target-1") as HTMLSelectElement;
    expect(target.options[0]?.textContent).toBe("Original ROM (detected)");
  });

  it("labels the first patch in each target lane as the original ROM", () => {
    const first = withTargets(patchItem("first.ips"));
    first.targetOptions = [{ label: "a.bin", value: "rom-a" }];
    first.targetValue = "rom-a";
    const second = withTargets(patchItem("second.ips"));
    second.targetOptions = [{ label: "b.bin", value: "rom-b" }];
    second.targetValue = "rom-b";
    const { container } = renderView({
      weaveMetaById: new Map([
        ["patch-a", { id: "patch-a" }],
        ["patch-b", {}],
      ]),
      onWeaveMetaChange: vi.fn(),
      patchEnablement: {
        disabledIds: new Set(),
        getPatchIds: () => ["patch-a", "patch-b"],
        onToggle: () => undefined,
      },
      patches: [first, second],
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("a.bin"), romRow("b.bin")] },
    });

    // Each patch targets a different ROM, so neither has an enabled predecessor
    // in its own lane and both automatic targets read the original ROM.
    const target = container.querySelector("#rom-weaver-select-patch-target-1") as HTMLSelectElement;
    expect(target.options[0]?.textContent).toBe("Original ROM (detected)");
  });

  it("preserves a member when the patch input source changes", () => {
    const onWeaveMetaChange = vi.fn();
    const first = withTargets(patchItem("first.ips"));
    const second = withTargets(patchItem("second.ips"));
    const { container } = renderView({
      weaveMetaById: new Map([
        ["patch-a", { name: "First" }],
        ["patch-b", { input: { member: "track02.bin", rom: true }, name: "Second" }],
      ]),
      onWeaveMetaChange,
      patchEnablement: {
        disabledIds: new Set(),
        getPatchIds: () => ["patch-a", "patch-b"],
        onToggle: () => undefined,
      },
      patches: [first, second],
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.gdi")] },
    });

    const target = container.querySelector("#rom-weaver-select-patch-target-1") as HTMLSelectElement;
    expect(target.value).toBe("rom");
    fireEvent.change(target, { target: { value: "patch:patch-a" } });
    // A patch-output member selects an exact generated leaf in native weave
    // apply, so changing the source must not silently broaden the reference.
    expect(onWeaveMetaChange).toHaveBeenLastCalledWith("patch-b", {
      input: { member: "track02.bin", patch: "patch-a" },
    });

    fireEvent.change(target, { target: { value: "rom" } });
    expect(onWeaveMetaChange).toHaveBeenLastCalledWith("patch-b", {
      input: { member: "track02.bin", rom: true },
    });
  });

  it("offers the runs-on choice before a ROM is staged", () => {
    const patch = patchItem("add-on.bps");
    const { container } = renderView({
      weaveMetaById: new Map([["patch-a", {}]]),
      onWeaveMetaChange: vi.fn(),
      patchEnablement: {
        disabledIds: new Set(),
        getPatchIds: () => ["patch-a"],
        onToggle: () => undefined,
      },
      patches: [patch],
      ui: { ...createEmptyPatcherUiState(), romInputs: [] },
    });

    // A weave author can pin the basis before choosing a ROM, as the old basis select allowed.
    expect(container.querySelector("#rom-weaver-select-patch-target-0")).toBeInstanceOf(HTMLSelectElement);
  });

  it("edits shared patch details from the patches header", async () => {
    const onWeaveMetaBulkChange = vi.fn();
    const onToggle = vi.fn();
    const { container, getByLabelText, getByRole } = renderView({
      weaveMetaById: new Map([
        ["patch-a", { author: "Author", version: "1.0" }],
        ["patch-b", { author: "Author", version: "1.0" }],
      ]),
      onWeaveMetaBulkChange,
      patchEnablement: {
        disabledIds: new Set(["patch-b"]),
        getPatchIds: () => ["patch-a", "patch-b"],
        onToggle,
      },
      patches: [patchItem("first.ips"), patchItem("second.ips")],
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] },
    });

    const button = getByRole("button", { name: "Bulk edit" });
    expect(button.closest(".step-head")).toBe(container.querySelector("#rom-weaver-row-patch-stack .step-head"));
    fireEvent.click(button);
    expect((getByLabelText("Version") as HTMLInputElement).value).toBe("1.0");
    expect((getByLabelText("Author") as HTMLInputElement).value).toBe("Author");

    const versionInput = getByLabelText("Version");
    fireEvent.change(versionInput, { target: { value: "2.0" } });
    fireEvent.change(getByLabelText("Author"), { target: { value: "New author" } });
    fireEvent.change(getByLabelText("Default selection"), { target: { value: "none" } });
    fireEvent.submit(versionInput.closest("form") as HTMLFormElement);

    expect(onWeaveMetaBulkChange).toHaveBeenCalledWith(["patch-a", "patch-b"], {
      author: "New author",
      version: "2.0",
    });
    expect(onToggle).toHaveBeenCalledOnce();
    expect(onToggle).toHaveBeenCalledWith(0);
    await vi.waitFor(() => expect(document.activeElement).toBe(button));

    fireEvent.click(button);
    fireEvent.change(getByLabelText("Default selection"), { target: { value: "all" } });
    fireEvent.submit(getByLabelText("Version").closest("form") as HTMLFormElement);
    expect(onToggle).toHaveBeenCalledTimes(2);
    expect(onToggle).toHaveBeenNthCalledWith(2, 1);
    expect(onWeaveMetaBulkChange).toHaveBeenNthCalledWith(2, ["patch-a", "patch-b"], {});

    fireEvent.click(button);
    fireEvent.keyDown(getByLabelText("Version"), { key: "Escape" });
    expect(container.querySelector("#rom-weaver-bulk-patch-meta")).toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(button));
  });

  it("keeps mixed patch versions when only the shared author changes", () => {
    const onWeaveMetaBulkChange = vi.fn();
    const { getByLabelText, getByRole } = renderView({
      weaveMetaById: new Map([
        ["patch-a", { author: "First author", version: "1.0" }],
        ["patch-b", { author: "Second author", version: "2.0" }],
      ]),
      onWeaveMetaBulkChange,
      patchEnablement: {
        disabledIds: new Set(),
        getPatchIds: () => ["patch-a", "patch-b"],
        onToggle: () => undefined,
      },
      patches: [patchItem("first.ips"), patchItem("second.ips")],
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] },
    });

    fireEvent.click(getByRole("button", { name: "Bulk edit" }));
    expect((getByLabelText("Version") as HTMLInputElement).placeholder).toBe("Multiple values");
    fireEvent.change(getByLabelText("Author"), { target: { value: "Shared author" } });
    fireEvent.submit(getByLabelText("Author").closest("form") as HTMLFormElement);

    expect(onWeaveMetaBulkChange).toHaveBeenCalledWith(["patch-a", "patch-b"], {
      author: "Shared author",
    });
  });

  it("disables the emulator action when the input does not resolve to a supported core", () => {
    const output = {
      fileName: "game.nes",
      getBlob: async () => new Blob(["rom"]),
      id: "output-1",
    };
    const supported = renderView({
      emulatorOutput: output,
      outputOverrides: { pendingDownloadFileName: "game.nes" },
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.nes")] },
    });
    expect(supported.container.querySelector("#rom-weaver-button-test-emulator")).toBeTruthy();
    supported.unmount();

    const unsupported = renderView({
      emulatorOutput: output,
      outputOverrides: { pendingDownloadFileName: "game.bin" },
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] },
    });
    const unsupportedButton = unsupported.container.querySelector(
      "#rom-weaver-button-test-emulator",
    ) as HTMLButtonElement;
    expect(unsupportedButton.disabled).toBe(true);
    expect(unsupportedButton.textContent).toContain("Cannot test this ROM with EmulatorJS");
  });

  it("keeps likely drawers visible while ROMs and patches are still staging", () => {
    const rom = romRow("game.zip");
    rom.info.validationPhase = "extract";
    rom.progress = { label: "Extracting game.zip", percent: 20 } as RomInputRowState["progress"];
    const patch = patchItem("change.zip");
    patch.progress = { label: "Extracting change.zip", percent: 20 } as PatchStackItemState["progress"];
    const ui = { ...createEmptyPatcherUiState(), romInputs: [rom] };
    const { container } = renderView({ patches: [patch], ui });

    const romLabels = Array.from(container.querySelectorAll("#rom-weaver-list-input-stack .cks-head .lab")).map(
      (el) => el.textContent,
    );
    // The ROM's Identify drawer is reserved through staging too: the title
    // lookup only runs once the checksums land, and a drawer that appeared then
    // pushed Properties down mid-stage.
    expect(romLabels).toEqual(["Files", "Identify", "Properties"]);
    const identify = container.querySelector("#rom-weaver-list-input-stack .identify-drawer");
    // The placeholder says why it is empty; the resolved drawer carries no such line.
    expect(identify?.textContent).toContain("Identifying");
    expect(identify?.textContent).toContain("Looking this ROM up in the title database.");

    const patchLabels = Array.from(container.querySelectorAll("#rom-weaver-list-patch-stack .cks-head .lab")).map(
      (el) => el.textContent,
    );
    // The Properties drawer is reserved through staging (collapsed and empty until
    // requirements arrive) so the patch card holds its resolved height from
    // first paint, mirroring the ROM card. No Options drawer yet: a staging
    // patch offers no header choice.
    expect(patchLabels).toEqual(["Files", "Properties"]);
    // Detailed view stacks the drawers as flush sections of each card.
    expect(container.querySelectorAll("#rom-weaver-list-input-stack .cks:not(.is-integrated)")).toHaveLength(0);
    expect(container.querySelectorAll("#rom-weaver-list-patch-stack .cks:not(.is-integrated)")).toHaveLength(0);
  });

  it("renders a staging disc as one card with byte-weighted overall progress", () => {
    const first = romRow("track-01.bin");
    first.groupId = "disc-1";
    first.kind = "track";
    first.order = 0;
    first.size = 100;
    const second = romRow("track-02.bin");
    second.groupId = "disc-1";
    second.kind = "track";
    second.order = 1;
    second.size = 300;
    second.info = { ...second.info, crc32: "", md5: "", sha1: "", validationPhase: "checksum" };
    second.progress = { label: "Calculating checksums...", percent: 50 } as RomInputRowState["progress"];
    const ui = { ...createEmptyPatcherUiState(), romInputs: [first, second] };
    const { container } = renderView({ ui });

    const cards = container.querySelectorAll("#rom-weaver-list-input-stack .card.file");
    expect(cards).toHaveLength(1);
    expect(cards[0]?.querySelector(".stage-status")?.textContent).toContain("63%");
    const stageBar = cards[0]?.querySelector(".stage-bar") as HTMLElement | null;
    expect(stageBar?.style.width).toBe("62.5%");
  });

  it("keeps Properties on a staging patch once real requirements are known", () => {
    const patch = patchItem("change.bps");
    patch.format = "BPS";
    patch.progress = { label: "Reading change.bps", percent: 80 } as PatchStackItemState["progress"];
    patch.validationValues = ["in crc32=C6FB1252", "out crc32=12345678"];
    const ui = { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] };
    const { container } = renderView({ patches: [patch], ui });
    const patchLabels = Array.from(container.querySelectorAll("#rom-weaver-list-patch-stack .cks-head .lab")).map(
      (el) => el.textContent,
    );
    expect(patchLabels).toEqual(["Properties"]);
  });

  it("separates authored checks from stack input and repeats a named predecessor's output evidence", () => {
    const base = patchItem("base.ips");
    base.validationValues = ["out crc32=12345678"];
    const addOn = patchItem("add-on.bps");
    addOn.chainVerdict = {
      basis: "previous",
      basisSource: "declared",
      matched: { index: 0, kind: "patch_output" },
    };
    addOn.targetOptions = [{ label: "game.sfc / program.rom", value: "rom-1" }];
    addOn.targetValue = "rom-1";
    addOn.validationState = "deferred";
    addOn.validationValues = ["in crc32=12345678", "out crc32=87654321"];
    const onWeaveMetaChange = vi.fn();
    const { container } = renderView({
      weaveMetaById: new Map([
        ["patch-a", { name: "Base patch", outputChecks: { checksums: { crc32: "12345678" } } }],
        ["patch-b", { basis: "base", input: { patch: "patch-a" }, name: "Add-on" }],
      ]),
      onWeaveMetaChange,
      patchEnablement: {
        disabledIds: new Set(),
        getPatchIds: () => ["patch-a", "patch-b"],
        onToggle: () => undefined,
      },
      patches: [base, addOn],
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.sfc")] },
    });

    const addOnCard = container.querySelectorAll("#rom-weaver-list-patch-stack .card.patch")[1];
    expect(addOnCard?.textContent).toContain("Input: Original ROM");
    expect(addOnCard?.textContent).toContain("Patch result");
    expect(addOnCard?.textContent).toContain("Combined result");
    expect(addOnCard?.textContent).toContain("Shared input: Base patch");
    expect(addOnCard?.textContent).toContain("Checks during apply: Base patch");
    expect(addOnCard?.textContent).not.toContain("Verified: game.sfc / program.rom");

    // The target select writes the explicit choice; the automatic value stays unset.
    const target = addOnCard?.querySelector("#rom-weaver-select-patch-target-1") as HTMLSelectElement;
    expect(target.options[0]?.textContent).toBe("Previous patch's result (detected)");
    expect(target.value).toBe("patch:patch-a");
    fireEvent.change(target, { target: { value: "rom" } });
    expect(onWeaveMetaChange).toHaveBeenCalledWith("patch-b", { input: { rom: true } });
  });

  it("routes a track choice through the workflow target instead of a member path", () => {
    const onWeaveMetaChange = vi.fn();
    const setPatchTarget = vi.fn();
    const patch = patchItem("track.ips");
    patch.targetOptions = [
      { label: "disc (Track 1).bin", value: "disc (Track 1).bin" },
      { label: "disc (Track 2).bin", value: "disc (Track 2).bin" },
    ];
    patch.targetValue = "disc (Track 1).bin";
    const { container } = renderView({
      weaveMetaById: new Map([["patch-a", {}]]),
      onWeaveMetaChange,
      patchEnablement: {
        disabledIds: new Set(),
        getPatchIds: () => ["patch-a"],
        onToggle: () => undefined,
      },
      patches: [patch],
      setPatchTarget,
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("disc (Track 1).bin")] },
    });

    const track = container.querySelector("#rom-weaver-patch-track-0") as HTMLSelectElement;
    expect(track.value).toBe("disc (Track 1).bin");
    fireEvent.change(track, { target: { value: "disc (Track 2).bin" } });
    // The row value is a file name, not a member locator, so the workflow resolves
    // it to its input asset instead of the weave metadata storing it as a member.
    expect(setPatchTarget).toHaveBeenCalledWith(0, "disc (Track 2).bin");
    expect(onWeaveMetaChange).not.toHaveBeenCalled();
  });

  it("drops an imported track member when the user picks another track", () => {
    const onWeaveMetaChange = vi.fn();
    const setPatchTarget = vi.fn();
    const patch = patchItem("track.ips");
    patch.targetOptions = [
      { label: "disc (Track 1).bin", value: "disc (Track 1).bin" },
      { label: "disc (Track 2).bin", value: "disc (Track 2).bin" },
    ];
    patch.targetValue = "disc (Track 1).bin";
    const { container } = renderView({
      weaveMetaById: new Map([["patch-a", { input: { member: "disc (Track 1).bin", rom: true } }]]),
      onWeaveMetaChange,
      patchEnablement: {
        disabledIds: new Set(),
        getPatchIds: () => ["patch-a"],
        onToggle: () => undefined,
      },
      patches: [patch],
      setPatchTarget,
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("disc (Track 1).bin")] },
    });

    fireEvent.change(container.querySelector("#rom-weaver-patch-track-0") as HTMLSelectElement, {
      target: { value: "disc (Track 2).bin" },
    });
    // The stale member would re-resolve the old track on the next metadata sync.
    expect(onWeaveMetaChange).toHaveBeenCalledWith("patch-a", { input: { rom: true } });
    expect(setPatchTarget).toHaveBeenCalledWith(0, "disc (Track 2).bin");
  });

  it("hides original-ROM tracks for a patch-output source", () => {
    const onWeaveMetaChange = vi.fn();
    const first = patchItem("first.ips");
    const second = patchItem("second.ips");
    second.targetOptions = [
      { label: "track03.bin", value: "generated/track03.bin" },
      { label: "track04.bin", value: "generated/track04.bin" },
    ];
    const { container } = renderView({
      weaveMetaById: new Map([
        ["patch-a", { name: "First" }],
        ["patch-b", { input: { member: "generated/track03.bin", patch: "patch-a" }, name: "Second" }],
      ]),
      onWeaveMetaChange,
      patchEnablement: {
        disabledIds: new Set(),
        getPatchIds: () => ["patch-a", "patch-b"],
        onToggle: () => undefined,
      },
      patches: [first, second],
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.sfc")] },
    });

    const target = container.querySelector("#rom-weaver-select-patch-target-1") as HTMLSelectElement;
    expect(target.value).toBe("patch:patch-a");
    // The listed tracks belong to the original ROM. A member on a patch-output
    // source instead selects a generated output leaf, so these choices would
    // write a different meaning than the Track label promises.
    expect(container.querySelector("#rom-weaver-patch-track-1")).toBeNull();
    fireEvent.change(target, { target: { value: "rom" } });
    expect(onWeaveMetaChange).toHaveBeenLastCalledWith("patch-b", {
      input: { member: "generated/track03.bin", rom: true },
    });
  });

  it("shows an unavailable named stack input before Apply", () => {
    const { container } = renderView({
      weaveMetaById: new Map([["patch-a", { input: { patch: "missing-base" } }]]),
      patchEnablement: {
        disabledIds: new Set(),
        getPatchIds: () => ["patch-a"],
        onToggle: () => undefined,
      },
      patches: [patchItem("add-on.bps")],
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.sfc")] },
    });

    expect(container.textContent).toContain(
      "Patch patch-a requires output from missing-base. Enable that patch and place it first.",
    );
  });

  it("repeats root-ROM checks as evidence without marking an authored declaration verified", () => {
    const patch = patchItem("add-on.bps");
    patch.chainVerdict = { basis: "base", basisSource: "declared", matched: { kind: "base" } };
    patch.targetOptions = [{ label: "game.sfc", value: "rom-1" }];
    patch.targetValue = "rom-1";
    patch.validationValues = ["in crc32=C6FB1252"];
    const onWeaveMetaChange = vi.fn();
    const { container } = renderView({
      weaveExpectedRomChecks: { checksums: { crc32: "C6FB1252" } },
      weaveMetaById: new Map([["patch-a", { input: { member: "program.rom", rom: true } }]]),
      onWeaveMetaChange,
      patchEnablement: {
        disabledIds: new Set(),
        getPatchIds: () => ["patch-a"],
        onToggle: () => undefined,
      },
      patches: [patch],
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.sfc")] },
    });

    const sharedChecks = container.querySelector("#rom-weaver-patch-shared-input-checks-0");
    expect(sharedChecks?.textContent).toContain("Shared input: Original ROM / program.rom");
    expect(sharedChecks?.textContent).toContain("c6fb1252");
    expect(sharedChecks?.querySelector(".ck-mark")).toBeNull();

    // The automatic option names the resolved source; picking it clears the pin.
    const target = container.querySelector("#rom-weaver-select-patch-target-0") as HTMLSelectElement;
    expect(target.options[0]?.textContent).toBe("Original ROM (detected)");
    expect(target.options[1]?.textContent).toBe("Original ROM");
    expect(target.value).toBe("rom");
    fireEvent.change(target, { target: { value: "auto" } });
    expect(onWeaveMetaChange).toHaveBeenLastCalledWith("patch-a", { input: undefined });
  });

  it("renders ROM and patch cards with the structural classes the browser tests query", () => {
    const rom = romRow("game.bin");
    rom.info.romType = { platform: "Nintendo Entertainment System" };
    const ui = { ...createEmptyPatcherUiState(), romInputs: [rom] };
    const { container } = renderView({ patches: [patchItem("change.ips")], ui });
    // ROM card in the input stack
    const romCard = container.querySelector("#rom-weaver-list-input-stack .card.file");
    expect(romCard).toBeTruthy();
    // display name drops the extension; the full filename rides the title attr
    const nm = romCard?.querySelector(".card-name .nmline .nm");
    expect(nm?.textContent).toBe("game");
    expect(nm?.getAttribute("title")).toBe("game.bin");
    expect(romCard?.querySelector(".extract-d .lab")?.textContent).toBe("Files");
    expect(romCard?.querySelector(".extract-d .tree-name")?.textContent).toBe("game.bin");
    expect(Array.from(romCard?.querySelectorAll(".extract-d .rb") || []).map((el) => el.textContent)).toEqual(["13 B"]);
    // The system tag lives on the Identify drawer, not the Files drawer.
    expect(Array.from(romCard?.querySelectorAll(".identify-drawer .rb") || []).map((el) => el.textContent)).toContain(
      "NES",
    );
    // checksum rows use the .ck/.ck-k/.ck-v readout structure
    const checksumLabels = Array.from(romCard?.querySelectorAll(".ck .ck-k") || []).map((el) => el.textContent);
    expect(checksumLabels).toContain("CRC32");
    // patch card with verdict + format meta
    const patchCard = container.querySelector("#rom-weaver-list-patch-stack .card.patch");
    expect(patchCard).toBeTruthy();
    expect(patchCard?.classList.contains("ok")).toBe(true);
    expect(patchCard?.querySelector(".extract-d .lab")?.textContent).toBe("Files");
    expect(patchCard?.querySelector(".extract-d .tree-name")?.textContent).toBe("change.ips");
    expect(Array.from(patchCard?.querySelectorAll(".extract-d .rb") || []).map((el) => el.textContent)).toEqual([
      "14 B",
      "IPS",
    ]);
    expect(
      Array.from(patchCard?.querySelectorAll(".patch-checks .cks-head .rb") || []).map((el) => el.textContent),
    ).not.toContain("IPS");
    expect(patchCard?.querySelector(".card-meta .meta-fmt")).toBeNull();
    const patchPosition = patchCard?.querySelector("button.phandle") as HTMLButtonElement;
    expect(patchPosition.textContent).toContain("1");
    expect(patchPosition.disabled).toBe(true);
    expect(patchPosition.getAttribute("aria-label")).toBe("Patch 1 of 1. Reordering unavailable.");
    expect(container.querySelector("#rom-weaver-row-patch-stack [data-testid=cheats-step]")).toBeTruthy();
    expect(container.querySelector("[data-testid=cheats-step]")).toBeTruthy();
    expect(container.querySelector("#rom-weaver-row-file-rom [data-testid=cheats-step]")).toBeNull();
    // the patches step header counts staged files
    expect(container.querySelector("#rom-weaver-row-patch-stack .step-meta .rb")?.textContent).toContain("1 file");
    // no needs-input directives once content is staged
    expect(container.querySelectorAll("button.needs-input").length).toBe(0);
  });

  it("hides ROM and patch Files drawers in simple view but keeps Properties", () => {
    const ui = { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] };
    const { container } = renderView({
      patches: [patchItem("change.ips")],
      settings: { detailedViewEnabled: false },
      ui,
    });

    const romCard = container.querySelector("#rom-weaver-list-input-stack .card.file");
    const patchCard = container.querySelector("#rom-weaver-list-patch-stack .card.patch");
    expect(romCard?.querySelector(".extract-d")).toBeNull();
    expect(patchCard?.querySelector(".extract-d")).toBeNull();
    expect(romCard?.textContent).toContain("Properties");
    expect(patchCard?.textContent).toContain("Properties");
    expect(
      Array.from(patchCard?.querySelectorAll(".patch-checks .cks-head .rb") || []).map((el) => el.textContent),
    ).toContain("IPS");
    // Each card's only drawer joins the card instead of nesting inside it.
    expect(romCard?.querySelectorAll(".cks.is-integrated")).toHaveLength(1);
    expect(patchCard?.querySelectorAll(".patch-checks.is-integrated")).toHaveLength(1);
  });

  it("shows the cheats step below the patch drop zone", () => {
    const ui = { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] };
    const { container } = renderView({ ui });
    const patchStep = container.querySelector("#rom-weaver-row-patch-stack");
    const drop = patchStep?.querySelector(".needs-input");
    const cheats = container.querySelector("[data-testid=cheats-step]");
    expect(drop).toBeTruthy();
    expect(cheats).toBeTruthy();
    expect(drop?.compareDocumentPosition(cheats as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    { cheatsFirst: true, mode: "apply" as const, prompt: "Add your patch files (optional)" },
    { cheatsFirst: false, mode: "create" as const, prompt: "Add your patch files" },
  ])("orders the cheats page prompts in $mode mode", ({ cheatsFirst, mode, prompt }) => {
    const ui = { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] };
    const { container } = renderView({ cheatsPage: true, mode, ui });
    const patchStep = container.querySelector("#rom-weaver-row-patch-stack");
    const drop = patchStep?.querySelector(".needs-input");
    const cheats = container.querySelector("[data-testid=cheats-step]");
    expect(drop?.textContent).toBe(prompt);
    const position = cheats?.compareDocumentPosition(drop as Node) ?? 0;
    expect(Boolean(position & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(cheatsFirst);
  });

  it("uses a matched title on the ROM card and keeps it out of Properties", () => {
    const rom = romRow("game.bin");
    rom.info = {
      ...rom.info,
      identificationStatus: "matched",
      romInfo: "Advance Wars (USA)",
    };
    const ui = { ...createEmptyPatcherUiState(), romInputs: [rom] };
    const { container } = renderView({ ui });
    const romCard = container.querySelector("#rom-weaver-list-input-stack .card.file");

    expect(romCard?.classList.contains("ok")).toBe(true);
    expect(romCard?.querySelector(".card-name .nm")?.textContent).toBe("Advance Wars (USA)");
    expect(romCard?.querySelector(".card-meta")).toBeNull();
    expect(romCard?.querySelector(".card-name .sr-only")?.textContent).toBe(
      "Advance Wars (USA): game.bin · Identified",
    );
    expect(romCard?.querySelector(".card-name .nm-identified")).not.toBeNull();
    expect(romCard?.querySelector(".identify-drawer .rb")?.textContent).toBe("Identified");
    expect(romCard?.querySelector('.identify-drawer [aria-label^="Copy name "]')?.textContent).toContain(
      "Advance Wars (USA)",
    );
    expect(romCard?.querySelector(".cks:not(.identify-drawer)")?.textContent).not.toContain("Advance Wars (USA)");
    expect(romCard?.querySelector(".extract-d .tree-name")?.textContent).toBe("game.bin");
  });

  it("fills identified base and variant checks from the matched record", () => {
    const rom = romRow("game.nes");
    rom.info = {
      ...rom.info,
      checksumVariants: [
        {
          checksums: { crc32: "99887766" },
          id: "remove-header",
          label: "Headerless",
          transforms: { removeHeader: { strippedBytes: 8 } },
        },
      ],
      identification: {
        database: { packFormat: "rwfp5", source: "opengood" },
        evidence: { requiredComponentsMatched: 1, requiredComponentsTotal: 1 },
        matches: [
          {
            algorithm: "md5",
            database: "demo.pack",
            expectedComponents: [{ md5: "c".repeat(32), ordinal: 0, role: "rom", size: 5 }],
            name: "Headered Game (USA)",
            platform: "Nintendo Entertainment System",
            variant: "remove-header",
          },
        ],
        quality: "exact",
        status: "matched",
      },
      identificationStatus: "matched",
      romInfo: "Headered Game (USA)",
    };
    const ui = { ...createEmptyPatcherUiState(), romInputs: [rom] };
    const { container } = renderView({ ui });
    const romCard = container.querySelector("#rom-weaver-list-input-stack .card.file");

    const checks = Array.from(romCard?.querySelectorAll(".cks") || []).find((drawer) =>
      drawer.textContent?.includes("Properties"),
    );
    expect(checks?.textContent).toContain("Headerless");
    expect(checks?.textContent).toContain("c".repeat(32));
    expect(checks?.textContent).toContain("5");
    expect(checks?.querySelectorAll(".ck.ck-db")).toHaveLength(1);
    expect(romCard?.querySelector(".identify-drawer")?.textContent).toContain("OpenGood");
    expect(romCard?.querySelector(".identify-drawer")?.textContent).toContain("Headered Game (USA)");
  });

  it("uses a validated patch requirement to identify the ROM", () => {
    const rom = romRow("game.bin");
    const patch = patchItem("change.ips");
    patch.sourceTitles = ["Advance Wars (USA)"];
    patch.targetValue = rom.id;
    const ui = { ...createEmptyPatcherUiState(), romInputs: [rom] };
    const { container } = renderView({ patches: [patch], ui });
    const romCard = container.querySelector("#rom-weaver-list-input-stack .card.file");

    expect(romCard?.classList.contains("ok")).toBe(true);
    expect(romCard?.querySelector(".card-name .nm")?.textContent).toBe("Advance Wars (USA)");
    expect(romCard?.querySelector(".card-meta")).toBeNull();
    expect(romCard?.querySelector(".identify-drawer .rb")?.textContent).toBe("Identified");
  });

  it("reports an unloadable title database as a quiet note, not a ROM verdict", () => {
    const rom = romRow("game.bin");
    rom.info = {
      ...rom.info,
      identification: { matches: [], status: "unavailable", unavailableReason: "HTTP 503" },
      identificationStatus: "unavailable",
    };
    const ui = { ...createEmptyPatcherUiState(), romInputs: [rom] };
    const { container } = renderView({ ui });
    const romCard = container.querySelector("#rom-weaver-list-input-stack .card.file");

    expect(romCard?.querySelector(".card-meta")?.textContent).toBe("Title lookup unavailable");
    // Never a verdict border: the ROM itself was neither confirmed nor rejected.
    expect(romCard?.classList.contains("ok")).toBe(false);
    expect(romCard?.classList.contains("warn")).toBe(false);
    expect(romCard?.classList.contains("bad")).toBe(false);
    expect(romCard?.querySelector(".card-name .sr-only")?.textContent).toBe("game.bin");
    expect(romCard?.querySelector(".identify-drawer")).toBeNull();
  });

  it("names an ambiguous identification in text, not only in the card border", () => {
    const rom = romRow("game.bin");
    rom.info = {
      ...rom.info,
      identification: {
        matches: [
          { algorithm: "crc32", database: "pack", name: "Twin (USA)", platform: "GBA", variant: "raw" },
          { algorithm: "crc32", database: "pack", name: "Twin (Europe)", platform: "GBA", variant: "raw" },
        ],
        status: "ambiguous",
      },
      identificationStatus: "ambiguous",
    };
    const ui = { ...createEmptyPatcherUiState(), romInputs: [rom] };
    const { container } = renderView({ ui });
    const romCard = container.querySelector("#rom-weaver-list-input-stack .card.file");

    expect(romCard?.classList.contains("warn")).toBe(true);
    expect(romCard?.querySelector(".card-meta")?.textContent).toBe("Possible matches found");
    expect(Array.from(romCard?.querySelectorAll(".identify-drawer .rb") || []).map((el) => el.textContent)).toContain(
      "2 possible matches",
    );
  });

  it("does not show embedded sheet text as a separate file for a lone ROM", () => {
    const rom = romRow("game.bin");
    rom.cueText = 'FILE "game.bin" BINARY\n  TRACK 01 MODE1/2352';
    const ui = { ...createEmptyPatcherUiState(), romInputs: [rom] };
    const { container } = renderView({ ui });
    const romCard = container.querySelector("#rom-weaver-list-input-stack .card.file");

    expect(romCard?.querySelector(".extract-d .tree-name")?.textContent).toBe("game.bin");
    expect(romCard?.querySelector(".rw-cue-section")).toBeNull();
  });

  it("shows size and extraction time for synthesized CUE files", () => {
    const rom = romRow("game.bin");
    rom.kind = "track";
    rom.cueText = 'FILE "game.bin" BINARY\n  TRACK 01 MODE1/2352';
    rom.gdiText = "1\n";
    rom.decompressionTimeMs = 5190;
    const ui = { ...createEmptyPatcherUiState(), romInputs: [rom] };
    const { container } = renderView({ ui });
    const cueRow = container.querySelector(".extract-d .tree-row");

    expect(cueRow?.querySelector(".tree-name")?.textContent).toBe("game.cue");
    expect(cueRow?.querySelector(".tree-size")?.textContent).toBe("44 B");
    expect(cueRow?.querySelector(".tree-time")?.textContent).toBe("5.19s");
    expect(container.querySelector(".extract-d .tree-row:nth-child(2) .tree-name")?.textContent).toBe("game.gdi");
    expect(container.querySelector(".extract-d .tree-row:nth-child(2) .tree-size")?.textContent).toBe("2 B");
  });
});

describe("apply workflow view - post-apply behavior selects", () => {
  afterEach(() => {
    setPostApplyDownloadBehaviorOverride(null);
    setPostApplyTestBehaviorOverride(null);
  });

  it("defaults both selects from their settings", () => {
    const ui = { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] };
    const { container } = renderView({
      settings: { postApplyDownloadBehavior: "show", postApplyTestBehavior: "auto-show" },
      ui,
    });
    const download = container.querySelector("#rom-weaver-select-post-apply-download") as HTMLSelectElement;
    const test = container.querySelector("#rom-weaver-select-post-apply-test") as HTMLSelectElement;
    expect(download.value).toBe("show");
    expect(test.value).toBe("auto-show");
  });

  it("shows the defaults and all action options", () => {
    const ui = { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] };
    const { container } = renderView({ ui });
    const download = container.querySelector("#rom-weaver-select-post-apply-download") as HTMLSelectElement;
    const test = container.querySelector("#rom-weaver-select-post-apply-test") as HTMLSelectElement;
    expect(download.value).toBe("auto-show");
    expect(Array.from(download.options, (option) => option.textContent)).toEqual(["Automatically", "With a button"]);
    expect(test.value).toBe("show");
    expect(Array.from(test.options, (option) => option.textContent)).toEqual([
      "With a button",
      "Automatically",
      "Never",
    ]);
  });

  it("overrides both session values without changing the persisted settings", () => {
    const ui = { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] };
    const settings = { postApplyDownloadBehavior: "auto-show" as const, postApplyTestBehavior: "show" as const };
    const { container } = renderView({ settings, ui });
    const download = container.querySelector("#rom-weaver-select-post-apply-download") as HTMLSelectElement;
    const test = container.querySelector("#rom-weaver-select-post-apply-test") as HTMLSelectElement;
    fireEvent.change(download, { target: { value: "show" } });
    fireEvent.change(test, { target: { value: "hide" } });

    const { container: second } = renderView({ settings, ui });
    const secondDownload = second.querySelector("#rom-weaver-select-post-apply-download") as HTMLSelectElement;
    const secondTest = second.querySelector("#rom-weaver-select-post-apply-test") as HTMLSelectElement;
    expect(secondDownload.value).toBe("show");
    expect(secondTest.value).toBe("hide");
  });

  it("does not put emulator support warnings beside the setting", () => {
    const rom = romRow("game.iso");
    rom.info.romType = { platform: "Nintendo Wii" };
    const ui = { ...createEmptyPatcherUiState(), romInputs: [rom] };
    const { container } = renderView({ settings: { postApplyTestBehavior: "show" }, ui });
    const test = container.querySelector("#rom-weaver-select-post-apply-test") as HTMLSelectElement;
    expect(test.getAttribute("aria-describedby")).toBeNull();
    expect(container.querySelector("#rom-weaver-select-post-apply-test-warning")).toBeNull();
  });
});

describe("apply workflow view - output and diagnostics notices", () => {
  it("renders the startup failure without mounting the workflow steps", () => {
    const { container } = renderView({
      startup: { message: "WASM boot failed", status: "error" },
      ui: createEmptyPatcherUiState(),
    });

    expect(container.querySelector("#rom-weaver-container")?.textContent).toContain("WASM boot failed");
    expect(container.querySelector("#rom-weaver-row-unified-drop")).toBeNull();
  });

  it("shows and updates output-header choices for a strippable ROM", () => {
    const setOutputHeader = vi.fn();
    const rom = romRow("game.nes");
    rom.info.checksumVariants = [
      {
        applyCompatibility: { removeHeader: true },
        checksums: { crc32: "C6FB1252" },
        id: "raw",
        transforms: {
          removeHeader: { headeredExtension: ".nes", headerlessExtension: ".bin", retainOnOutput: false },
        },
      },
    ];
    const { container } = renderView({
      outputControllerOverrides: { setOutputHeader },
      outputOverrides: { disabled: false },
      ui: { ...createEmptyPatcherUiState(), romInputs: [rom] },
    });
    const select = container.querySelector("#rom-weaver-select-output-header") as HTMLSelectElement;

    expect(select.value).toBe("auto");
    expect(Array.from(select.options, (option) => option.textContent)).toEqual(["auto (strip)", "keep", "strip"]);
    fireEvent.change(select, { target: { value: "keep" } });
    expect(setOutputHeader).toHaveBeenCalledWith("keep");
  });

  it("accepts either header extension and a literal # in the ROM name for the output-name warning", () => {
    const warningFor = (romFileName: string, displayFileName: string) => {
      const rom = romRow(romFileName);
      rom.info.checksumVariants = [
        {
          applyCompatibility: { removeHeader: true },
          checksums: { crc32: "C6FB1252" },
          id: "raw",
          transforms: { removeHeader: { headeredExtension: ".smc", headerlessExtension: ".sfc" } },
        },
      ];
      const { container, unmount } = renderView({
        outputOverrides: { compressionFormat: "zip", disabled: false, displayFileName },
        ui: { ...createEmptyPatcherUiState(), romInputs: [rom] },
      });
      const text = container.querySelector(".outname-ext-warn")?.textContent ?? null;
      unmount();
      return text;
    };

    expect(warningFor("Super Mario World.smc", "My Hack.sfc")).toBeNull();
    expect(warningFor("Super Mario World.smc", "My Hack.smc")).toBeNull();
    expect(warningFor("Kaizo Mario #2.smc", "Kaizo 2.smc")).toBeNull();
    expect(warningFor("Super Mario World.smc", "My Hack.gba")).toBe("The name ends in .gba, but the output is .smc.");
  });

  it("renders apply and compression timing chips after completion", () => {
    const { container } = renderView({
      outputOverrides: {
        applyTiming: "1.2s",
        compressTiming: "2.3s",
        disabled: false,
        pendingDownloadFileName: "game.bin",
      },
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] },
    });

    expect(Array.from(container.querySelectorAll(".done-chip"), (chip) => chip.textContent)).toEqual([
      "Apply1.2s",
      "Compress2.3s",
    ]);
  });

  it("shows a dismissible apply error notice", () => {
    const dismiss = vi.fn();
    const notice = {
      ...storeOf({ dismissible: true, level: "error", message: "output failed", visible: true }),
      dismiss,
    } as unknown as Parameters<typeof ApplyWorkflowFormView>[0]["controllers"]["notice"];
    const { container } = renderView({
      notice,
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] },
    });

    expect(container.textContent).toContain("output failed");
    fireEvent.click(container.querySelector('[aria-label="Dismiss"]') as HTMLButtonElement);
    expect(dismiss).toHaveBeenCalledOnce();
  });

  it("reports malformed weave checksums before Apply can run", () => {
    const patch = patchItem("change.ips");
    const { container } = renderView({
      weaveMetaById: new Map([["patch-1", { inputChecks: { checksums: { crc32: "not-hex" } } }]]),
      patchEnablement: {
        disabledIds: new Set(),
        getPatchIds: () => ["patch-1"],
        onToggle: () => undefined,
      },
      patches: [patch],
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] },
    });

    expect(container.textContent).toContain("Patch 1 input CRC32 is malformed");
    expect((container.querySelector("#rom-weaver-button-apply") as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("apply workflow view - output options notice", () => {
  it("omits the defaults notice from output options", () => {
    const { container } = renderView({ ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.nes")] } });
    expect(container.querySelector(".outopts .optsnote")).toBeNull();
    expect(container.querySelector(".outopts .optsgrid")).toBeTruthy();
    expect(container.querySelector(".outopts .optsgrid")?.previousElementSibling).toBeNull();
  });
});

describe("apply workflow view - completed output actions", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getApplyEntry.mockReturnValue(null);
  });

  afterEach(() => {
    setPostApplyDownloadBehaviorOverride(null);
    setPostApplyTestBehaviorOverride(null);
  });

  const completedOutputView = (
    postApplyDownloadBehavior: PostApplyActionBehavior,
    postApplyTestBehavior: PostApplyActionBehavior,
    fileName = "game.nes",
    pendingDownloadSaved = false,
  ) =>
    renderView({
      emulatorOutput: { fileName, getBlob: async () => new Blob(["rom"]), id: "output-1" },
      outputOverrides: { disabled: false, pendingDownloadFileName: fileName, pendingDownloadSaved },
      settings: { postApplyDownloadBehavior, postApplyTestBehavior },
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow(fileName)] },
    });
  /** The finished step's buttons in order, each with whether it leads. */
  const finishedButtons = (container: HTMLElement) =>
    Array.from(container.querySelectorAll("#rom-weaver-button-apply, #rom-weaver-button-test-emulator"), (button) => [
      button.id,
      button.classList.contains("primary"),
    ]);

  const downloadBehaviorValues = ["auto-show", "show"] as const;
  const testBehaviorValues = ["show", "auto-show", "hide"] as const;
  const visibilityCases = downloadBehaviorValues.flatMap((downloadBehavior) =>
    testBehaviorValues.map((testBehavior) => [downloadBehavior, testBehavior, testBehavior !== "hide"] as const),
  );

  it.each(visibilityCases)("shows Download %s and Test %s", (downloadBehavior, testBehavior, showTest) => {
    const { container } = completedOutputView(downloadBehavior, testBehavior);
    expect(container.querySelector("#rom-weaver-button-apply")).toBeTruthy();
    expect(!!container.querySelector("#rom-weaver-button-test-emulator")).toBe(showTest);
    expect(container.querySelector("#rom-weaver-checkbox-play-button")).toBeNull();
  });

  it.each(["show", "auto-show"] as const)(
    "shows why Test is disabled when the %s setting would use it",
    (testBehavior) => {
      const { container } = completedOutputView("show", testBehavior, "game.bin");
      const button = container.querySelector("#rom-weaver-button-test-emulator") as HTMLButtonElement;

      expect(container.querySelector("#rom-weaver-button-apply")).toBeTruthy();
      expect(button.disabled).toBe(true);
      expect(button.textContent).toContain("Cannot test this ROM with EmulatorJS");
    },
  );

  it("hides an unsupported Test action when the setting hides it", () => {
    const { container } = completedOutputView("show", "hide", "game.bin");
    expect(container.querySelector("#rom-weaver-button-apply")).toBeTruthy();
    expect(container.querySelector("#rom-weaver-button-test-emulator")).toBeNull();
  });

  it("names the unsupported platform on the disabled Test button", () => {
    const rom = romRow("game.nes");
    rom.info.romType = { platform: "Sega Dreamcast" };
    const { container } = renderView({
      emulatorOutput: { fileName: "game.nes", getBlob: async () => new Blob(["rom"]), id: "output-1" },
      outputOverrides: { disabled: false, pendingDownloadFileName: "game.nes" },
      settings: { postApplyDownloadBehavior: "show", postApplyTestBehavior: "show" },
      ui: { ...createEmptyPatcherUiState(), romInputs: [rom] },
    });
    const button = container.querySelector("#rom-weaver-button-test-emulator") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.textContent).toContain("Cannot test Sega Dreamcast with EmulatorJS");
    expect(button.querySelector(".play-core")).toBeNull();
  });

  it("retires the Test action when Apply retires the completed output", () => {
    const { container } = renderView({
      emulatorOutput: { fileName: "game.nes", getBlob: async () => new Blob(["rom"]), id: "output-1" },
      outputOverrides: { disabled: false, pendingDownloadFileName: null },
      settings: { postApplyDownloadBehavior: "show", postApplyTestBehavior: "show" },
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.nes")] },
    });
    expect(container.querySelector("#rom-weaver-button-apply")).toBeTruthy();
    expect(container.querySelector("#rom-weaver-button-test-emulator")).toBeNull();
  });

  it("offers to play the finished ROM, after the download", () => {
    const { container } = completedOutputView("show", "show");
    const label = container.querySelector("#rom-weaver-button-test-emulator .result-btn-label");
    expect(label?.textContent).toBe("Play it");
    expect(finishedButtons(container)).toEqual([
      ["rom-weaver-button-apply", true],
      ["rom-weaver-button-test-emulator", false],
    ]);
    expect(container.querySelector(".finished-note")?.textContent).toBe("Done. game.nes is ready to download.");
  });

  it("keeps the download first once the finished ROM is saved", () => {
    const { container } = completedOutputView("show", "show", "game.nes", true);
    expect(finishedButtons(container)).toEqual([
      ["rom-weaver-button-apply", true],
      ["rom-weaver-button-test-emulator", false],
    ]);
    expect(container.querySelector(".finished-note")?.textContent).toBe("Done. game.nes is in your downloads.");
  });

  it("keeps the download first when the finished ROM cannot be played", () => {
    const { container } = completedOutputView("show", "show", "game.bin", true);
    expect(finishedButtons(container)[0]).toEqual(["rom-weaver-button-apply", true]);
  });

  it("loads a finished output into the emulator session", async () => {
    loadEmulatorRom.mockResolvedValue({
      blob: new Blob(["loaded"]),
      checksum: "a".repeat(40),
      fileName: "inner.nes",
    });
    const { container } = completedOutputView("show", "show", "game.nes");

    await act(async () => {
      fireEvent.click(container.querySelector("#rom-weaver-button-test-emulator") as HTMLButtonElement);
    });

    await vi.waitFor(() => expect(addEntry).toHaveBeenCalledOnce());
    expect(loadEmulatorRom).toHaveBeenCalledWith(expect.any(Blob), "game.nes");
    expect(addEntry).toHaveBeenCalledWith(
      expect.objectContaining({ checksum: "a".repeat(40), core: expect.any(String), fileName: "game.nes" }),
    );
    expect(setCurrentGame).toHaveBeenCalledWith("output-1");
  });

  it("prepares a retained emulator entry before opening it", async () => {
    getApplyEntry
      .mockReturnValueOnce({ fileName: "game.nes", id: "retained" })
      .mockReturnValueOnce({ checksum: "b".repeat(40), fileName: "game.nes", id: "retained" });
    prepareEntry.mockResolvedValue(new Blob(["retained"]));
    const { container } = completedOutputView("show", "show", "game.nes");
    const button = container.querySelector("#rom-weaver-button-test-emulator") as HTMLButtonElement;

    await act(async () => fireEvent.click(button));
    await vi.waitFor(() => expect(setCurrentGame).toHaveBeenCalledWith("retained"));
    expect(prepareEntry).toHaveBeenCalledWith("retained");
    expect(applyMsu1Pack).toHaveBeenCalledWith("retained", undefined);
    expect(addEntry).not.toHaveBeenCalled();
    expect(prepareEmulatorAudioContext).toHaveBeenCalled();
  });

  it("shows an emulator error when the finished output has no bytes", async () => {
    const { container } = renderView({
      emulatorOutput: { fileName: "game.nes", getBlob: async () => undefined, id: "output-1" },
      outputOverrides: { disabled: false, pendingDownloadFileName: "game.nes" },
      settings: { postApplyDownloadBehavior: "show", postApplyTestBehavior: "show" },
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.nes")] },
    });
    const outputButton = container.querySelector("#rom-weaver-button-test-emulator") as HTMLButtonElement;
    // The output controller has a file name but no blob. This is a recoverable
    // user-facing failure, not a reason to throw out of the click handler.
    await act(async () => fireEvent.click(outputButton));
    await vi.waitFor(() =>
      expect(container.querySelector(".emulatorjs-error")?.textContent).toContain("finished output"),
    );
  });
});

describe("apply workflow view - patch enable toggles", () => {
  it.each([
    { cheatsPresent: false, cheatsOn: false, disabled: false },
    { cheatsPresent: true, cheatsOn: false, disabled: true },
    { cheatsPresent: true, cheatsOn: true, disabled: false },
  ])("gates patchless Apply with cheat presence $cheatsPresent and selection $cheatsOn", (selection) => {
    const { container } = renderView({
      ...selection,
      outputOverrides: { applyButton: { ...outputState().applyButton, disabled: false } },
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.nes")] },
    });
    expect((container.querySelector("#rom-weaver-button-apply") as HTMLButtonElement).disabled).toBe(
      selection.disabled,
    );
  });

  it.each([
    [true, true],
    [true, false],
    [false, true],
    [false, false],
  ])("gates Apply with patch %s and cheat %s", (patchEnabled, cheatsOn) => {
    const { container } = renderView({
      cheatsOn,
      cheatsPresent: true,
      outputOverrides: { applyButton: { ...outputState().applyButton, disabled: false } },
      patchEnablement: {
        disabledIds: new Set(patchEnabled ? [] : ["patch-1"]),
        getPatchIds: () => ["patch-1"],
        onToggle: () => undefined,
      },
      patches: [patchItem("change.ips")],
      ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.nes")] },
    });
    expect((container.querySelector("#rom-weaver-button-apply") as HTMLButtonElement).disabled).toBe(
      !(patchEnabled || cheatsOn),
    );
  });

  it("collapses disabled patches, surfaces the off-note, and gates the run", () => {
    const ui = { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] };
    const { container } = renderView({
      patchEnablement: {
        disabledIds: new Set(["patch-1"]),
        getPatchIds: () => ["patch-1"],
        onToggle: () => undefined,
      },
      patches: [patchItem("change.ips")],
      ui,
    });
    const patchCard = container.querySelector("#rom-weaver-list-patch-stack .card");
    expect(patchCard?.classList.contains("is-disabled")).toBe(true);
    expect(patchCard?.querySelector(".patch-enable input")).toBeTruthy();
    expect(patchCard?.querySelector(".patch-body .patch-body-inner")).toBeTruthy();
    expect(container.querySelector(".patch-off-note")?.textContent).toContain("1 patch is off");
    const run = container.querySelector("#rom-weaver-button-apply") as HTMLButtonElement;
    expect(run.disabled).toBe(true);
    // the step header reports the enabled/disabled split
    expect(container.querySelector("#rom-weaver-row-patch-stack .step-meta")?.textContent).toContain("1 off");
  });
});

describe("apply workflow view - weave controls", () => {
  const weaveExport = (weaveRom = false, busy = false) => {
    const state = {
      weaveRom,
      format: "zip",
    };
    return {
      busy,
      cancelExport: () => undefined,
      downloadable: false,
      error: "",
      progress: busy ? createProgressViewModel({ label: "Creating weave", percent: 42 }) : null,
      ready: true,
      runExport: async () => undefined,
      setWeaveRom: (value: boolean) => {
        state.weaveRom = value;
      },
      setFormat: (value: string) => {
        state.format = value;
      },
      get weaveRom() {
        return state.weaveRom;
      },
      get format() {
        return state.format;
      },
    };
  };

  const weaveTools = (setWeavePackage: (value: string) => void) => ({
    hasOptionalEntries: false,
    outputVerification: null,
    setWeavePackage,
  });

  it("keeps the sharing action full width at every panel size", () => {
    const shareRule = WEAVE_FIELDS_CSS.match(/\.rw-app \.weave-share\s*\{([^}]*)\}/)?.[1];
    const fullRowRule = WEAVE_FIELDS_CSS.match(
      /\.rw-app \.weave-share,\s*\.rw-app \.weave-job-content > \.runprog\s*\{([^}]*)\}/,
    )?.[1];
    const romOptionRule = WEAVE_FIELDS_CSS.match(/\.rw-app \.weave-rom-option\s*\{([^}]*)\}/)?.[1];

    expect(romOptionRule).toContain("align-self: end");
    expect(WEAVE_FIELDS_CSS).not.toContain("grid-template-columns: minmax(160px, 0.85fr)");
    expect(WEAVE_RESPONSIVE_CSS).not.toContain(".weave-job-fields");
    expect(fullRowRule).toContain("width: 100%");
    expect(shareRule).toContain("min-height: 40px");
    expect(WEAVE_RESPONSIVE_CSS).not.toContain(".weave-job .weave-share");
  });

  it("persists ROM inclusion from the sharing controls", () => {
    const exported = weaveExport();
    const setWeavePackage = vi.fn((value: string) => {
      exported.setWeaveRom(value === "rom");
    });
    const ui = { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] };
    const view = () => (
      <RomWeaverSettingsProvider settings={{}}>
        <ApplyWorkflowFormView
          weaveExport={exported}
          weaveTools={weaveTools(setWeavePackage)}
          controllers={{
            output: storeOf(outputState()) as unknown as PatcherOutputController,
            patchStack: storeOf({ items: [patchItem("change.ips")] }) as unknown as PatcherStackController,
            ui: storeOf(ui) as unknown as PatcherUiController,
          }}
        />
      </RomWeaverSettingsProvider>
    );
    const { container, rerender } = render(view());

    rerender(view());
    fireEvent.click(container.querySelector("#rom-weaver-weave-export-weave-rom") as HTMLInputElement);
    expect(setWeavePackage).toHaveBeenCalledWith("rom");
  });

  it("names the export action when the ROM is included", () => {
    const ui = { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] };
    const { container } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <ApplyWorkflowFormView
          weaveExport={weaveExport(true)}
          weaveTools={weaveTools(() => undefined)}
          controllers={{
            output: storeOf(outputState()) as unknown as PatcherOutputController,
            patchStack: storeOf({ items: [patchItem("change.ips")] }) as unknown as PatcherStackController,
            ui: storeOf(ui) as unknown as PatcherUiController,
          }}
        />
      </RomWeaverSettingsProvider>,
    );

    const shareButton = container.querySelector("#rom-weaver-button-export-weave");
    expect(shareButton?.textContent).toContain("Share weave");
    expect(shareButton?.classList).toContain("weave-share");
    expect(shareButton?.parentElement?.classList).toContain("weave-job-content");
    expect(container.querySelector("#rom-weaver-weave-export-weave-rom")).toBeTruthy();
    expect(container.querySelector(".weave-rom-warning .notice")?.textContent).toContain("right to distribute it");
  });

  it("defaults each patch input to automatic and locks it during weave export", () => {
    const ui = { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] };
    const onPatchInputBasisChange = vi.fn();
    const compress = { fields: [], note: "Compression note" };
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ detailedViewEnabled: true }}>
        <ApplyWorkflowFormView
          weaveExport={{ ...weaveExport(), busy: true }}
          weaveTools={weaveTools(() => undefined)}
          controllers={{
            output: storeOf(
              outputState({ compress: compress as never, disabled: false }),
            ) as unknown as PatcherOutputController,
            patchStack: storeOf({
              items: [patchItem("first.ips"), patchItem("second.ips")],
            }) as unknown as PatcherStackController,
            ui: storeOf(ui) as unknown as PatcherUiController,
          }}
          onPatchInputBasisChange={onPatchInputBasisChange}
        />
      </RomWeaverSettingsProvider>,
    );

    const selects = Array.from(
      container.querySelectorAll<HTMLSelectElement>('select[id^="rom-weaver-select-patch-target-"]'),
    );
    expect(selects).toHaveLength(2);
    expect(selects.every((select) => select.value === "auto")).toBe(true);
    expect(selects.every((select) => select.disabled)).toBe(true);
    expect((container.querySelector("#rom-weaver-select-output-format") as HTMLSelectElement)?.disabled).toBe(true);
    fireEvent.change(selects[1] as HTMLSelectElement, { target: { value: "rom" } });
    expect(onPatchInputBasisChange).not.toHaveBeenCalled();
  });

  it("keeps the busy sharing action in the same full-row wrapper", () => {
    const ui = { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] };
    const { container } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <ApplyWorkflowFormView
          weaveExport={weaveExport(false, true)}
          weaveTools={weaveTools(() => undefined)}
          controllers={{
            output: storeOf(outputState()) as unknown as PatcherOutputController,
            patchStack: storeOf({ items: [patchItem("change.ips")] }) as unknown as PatcherStackController,
            ui: storeOf(ui) as unknown as PatcherUiController,
          }}
        />
      </RomWeaverSettingsProvider>,
    );

    const progress = container.querySelector("#rom-weaver-weave-export-progress");
    expect(progress?.classList).toContain("runprog");
    expect(progress?.parentElement?.classList).toContain("weave-job-content");
  });

  it("keeps weave settings out of ordinary Apply options", () => {
    const ui = { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] };
    const { container } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <ApplyWorkflowFormView
          weaveExport={weaveExport()}
          weaveTools={weaveTools(() => undefined)}
          controllers={{
            output: storeOf(outputState()) as unknown as PatcherOutputController,
            patchStack: storeOf({ items: [patchItem("change.ips")] }) as unknown as PatcherStackController,
            ui: storeOf(ui) as unknown as PatcherUiController,
          }}
        />
      </RomWeaverSettingsProvider>,
    );

    expect(container.querySelector(".outopts #rom-weaver-weave-export-format")).toBeNull();
    expect(container.querySelector("#rom-weaver-weave-job")).toBeTruthy();
    expect(container.querySelector("#rom-weaver-weave-export-format")).toBeNull();
    expect(container.querySelector("#rom-weaver-button-export-weave")).toBeTruthy();
  });

  it("offers sharing after a successful Apply, after the primary result controls", () => {
    const ui = { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] };
    const { container } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <ApplyWorkflowFormView
          weaveExport={weaveExport()}
          weaveTools={weaveTools(() => undefined)}
          controllers={{
            output: storeOf(outputState({ pendingDownloadFileName: "game.bin" })) as unknown as PatcherOutputController,
            patchStack: storeOf({ items: [patchItem("change.ips")] }) as unknown as PatcherStackController,
            ui: storeOf(ui) as unknown as PatcherUiController,
          }}
        />
      </RomWeaverSettingsProvider>,
    );

    const job = container.querySelector("#rom-weaver-weave-job");
    const toggle = job?.querySelector(".cks-head");
    expect(toggle?.textContent).toContain("Weave file");
    expect(job?.querySelector(".result-job-title")?.textContent).toBe("Download the weave");
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");
    expect(toggle?.closest(".result-jobs")).toBeTruthy();
    expect(job?.querySelector(".weave-job")?.classList).not.toContain("is-open");
    fireEvent.click(toggle as HTMLButtonElement);
    expect(toggle?.getAttribute("aria-expanded")).toBe("true");
    expect(job?.querySelector(".weave-job")?.classList).toContain("is-open");
    expect(container.querySelector("#rom-weaver-button-apply")?.compareDocumentPosition(job || container)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(job?.querySelector("#rom-weaver-weave-export-weave-rom")).toBeTruthy();
    expect(job?.querySelector("#rom-weaver-button-export-weave")).toBeTruthy();
  });

  it("presents Weave as step 4 with Apply as its optional alternate job", () => {
    const exported = weaveExport();
    const setOutputCompression = vi.fn();
    const rom = romRow("game.nes");
    rom.info.checksumVariants = [
      {
        applyCompatibility: { removeHeader: true },
        checksums: { crc32: "C6FB1252" },
        id: "raw",
        transforms: { removeHeader: { retainOnOutput: false } },
      },
    ];
    const ui = { ...createEmptyPatcherUiState(), romInputs: [rom] };
    const { container } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <ApplyWorkflowFormView
          weaveExport={exported}
          weaveTools={weaveTools(() => undefined)}
          controllers={{
            output: {
              ...storeOf(outputState()),
              setOutputCompression,
            } as unknown as PatcherOutputController,
            patchStack: storeOf({ items: [patchItem("change.ips")] }) as unknown as PatcherStackController,
            ui: storeOf(ui) as unknown as PatcherUiController,
          }}
          mode="weave"
        />
      </RomWeaverSettingsProvider>,
    );

    const job = container.querySelector("#rom-weaver-weave-job");
    const applyJob = container.querySelector("#rom-weaver-apply-job");
    expect(job?.querySelector(".step-num")?.textContent).toBe("4");
    expect(job?.querySelector(".step-title")?.textContent).toBe("Weave");
    expect(job?.querySelector("#rom-weaver-input-weave-file-name")).toBeTruthy();
    expect(job?.querySelector("#rom-weaver-weave-export-format")).toBeTruthy();
    expect(job?.querySelector("#rom-weaver-button-export-weave")).toBeTruthy();
    fireEvent.change(job?.querySelector("#rom-weaver-weave-export-format") as HTMLSelectElement, {
      target: { value: "7z" },
    });
    expect(exported.format).toBe("7z");
    expect(setOutputCompression).toHaveBeenCalledWith("7z");
    fireEvent.click(job?.querySelector(".outopts .cks-head") as HTMLButtonElement);
    expect(job?.querySelector("#rom-weaver-weave-export-weave-rom")).toBeTruthy();
    expect(job?.querySelector(".optsnote")).toBeNull();
    expect(job?.querySelectorAll("#rom-weaver-select-weave-output-header")).toHaveLength(1);
    expect(job?.contains(applyJob)).toBe(true);
    expect(applyJob?.querySelector(".cks-head")?.textContent).toContain("Patched ROM");
    expect(applyJob?.querySelector(".result-job-title")?.textContent).toBe("Download this ROM");
    expect(applyJob?.querySelector(".cks-head")?.getAttribute("aria-expanded")).toBe("false");
    expect(Array.from(container.querySelectorAll(".step-num"), (el) => el.textContent)).not.toContain("5");
    expect(applyJob?.querySelector(".weave-job")?.classList).not.toContain("is-open");
    fireEvent.click(applyJob?.querySelector(".cks-head") as HTMLButtonElement);
    expect(container.querySelectorAll("#rom-weaver-select-output-header")).toHaveLength(1);
    expect(container.querySelectorAll('[id="rom-weaver-select-weave-output-header"]')).toHaveLength(1);
  });

  it("labels Weave as step 4 in the empty route outline", () => {
    const { container } = renderView({ mode: "weave", ui: createEmptyPatcherUiState() });
    const weaveStep = Array.from(container.querySelectorAll(".ghost-next-step")).find(
      (step) => step.querySelector(".ghost-next-num")?.textContent === "4",
    );
    expect(weaveStep?.querySelector(".ghost-next-title")?.textContent).toBe("Weave");
  });

  it("opens the optional Apply section on weave pages", () => {
    const ui = { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] };
    const { container } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <ApplyWorkflowFormView
          weaveExport={weaveExport()}
          weaveTools={weaveTools(() => undefined)}
          controllers={{
            output: storeOf(outputState()) as unknown as PatcherOutputController,
            patchStack: storeOf({ items: [patchItem("change.ips")] }) as unknown as PatcherStackController,
            ui: storeOf(ui) as unknown as PatcherUiController,
          }}
          mode="weave"
        />
      </RomWeaverSettingsProvider>,
    );

    const applyJob = container.querySelector("#rom-weaver-apply-job");
    fireEvent.click(applyJob?.querySelector(".cks-head") as HTMLButtonElement);
    expect(applyJob?.querySelector(".cks-head")?.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector("#rom-weaver-button-apply")).toBeTruthy();
  });

  it("opens and focuses the weave step for a direct hash URL", async () => {
    window.location.hash = "#weave";
    const ui = { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] };
    const { container } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <ApplyWorkflowFormView
          weaveExport={weaveExport()}
          weaveTools={weaveTools(() => undefined)}
          controllers={{
            output: storeOf(outputState()) as unknown as PatcherOutputController,
            patchStack: storeOf({ items: [patchItem("change.ips")] }) as unknown as PatcherStackController,
            ui: storeOf(ui) as unknown as PatcherUiController,
          }}
        />
      </RomWeaverSettingsProvider>,
    );
    const toggle = container.querySelector("#rom-weaver-weave-job .cks-head") as HTMLButtonElement;
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    await act(async () => new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve())));
    expect(document.activeElement).toBe(toggle);
    window.location.hash = "";
  });

  it("reopens the weave step when the same hash is selected again", () => {
    window.location.hash = "";
    const ui = { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] };
    const { container } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <ApplyWorkflowFormView
          weaveExport={weaveExport()}
          weaveTools={weaveTools(() => undefined)}
          controllers={{
            output: storeOf(outputState()) as unknown as PatcherOutputController,
            patchStack: storeOf({ items: [patchItem("change.ips")] }) as unknown as PatcherStackController,
            ui: storeOf(ui) as unknown as PatcherUiController,
          }}
        />
      </RomWeaverSettingsProvider>,
    );
    const toggle = container.querySelector("#rom-weaver-weave-job .cks-head") as HTMLButtonElement;
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    act(() => {
      window.location.hash = "#weave";
      window.dispatchEvent(new Event("hashchange"));
    });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    window.location.hash = "";
  });
});

/**
 * The staging Properties skeleton exists to reserve the height the resolved drawer will occupy, so the
 * two layouts have to agree on their GROUPS - a head the reservation forgets (or invents) is a
 * layout shift at the exact moment the card is supposed to settle. These pin that agreement.
 */
describe("apply workflow view - staging checks reservation", () => {
  const checksHeads = (container: HTMLElement) =>
    Array.from(container.querySelectorAll("#rom-weaver-list-input-stack .ckrows .ck-group-head")).map(
      (el) => el.textContent,
    );

  const n64Variants = [
    { id: "raw", label: "Raw" },
    { id: "n64-byte-order:big-endian", label: "N64 byte order: big-endian" },
  ];

  const stagingN64Row = () => {
    const rom = romRow("game.n64");
    rom.info = { ...rom.info, checksumVariantPlan: n64Variants, crc32: "", validationPhase: "checksum" };
    rom.progress = { label: "Calculating checksums...", percent: 50 } as RomInputRowState["progress"];
    return rom;
  };

  it("reserves the same group heads the resolved drawer renders", () => {
    const staging = renderView({ ui: { ...createEmptyPatcherUiState(), romInputs: [stagingN64Row()] } });

    const resolved = romRow("game.n64");
    resolved.info = {
      ...resolved.info,
      checksumVariants: n64Variants.map((variant) => ({
        ...variant,
        checksums: { crc32: "C6FB1252", md5: "0".repeat(32), sha1: "0".repeat(40) },
      })),
      md5: "0".repeat(32),
      sha1: "0".repeat(40),
    } as RomInputRowState["info"];
    const settled = renderView({ ui: { ...createEmptyPatcherUiState(), romInputs: [resolved] } });

    // The base rows are bare only when they stand alone; a variant promotes them to "Unchanged".
    expect(checksHeads(staging.container)).toEqual(["Unchanged", "N64 byte order: big-endian"]);
    expect(checksHeads(settled.container)).toEqual(checksHeads(staging.container));
  });

  it("leaves the base rows bare on both sides when the ROM has no variants", () => {
    const rom = romRow("game.bin");
    rom.info = { ...rom.info, crc32: "", validationPhase: "checksum" };
    rom.progress = { label: "Calculating checksums...", percent: 50 } as RomInputRowState["progress"];
    const staging = renderView({ ui: { ...createEmptyPatcherUiState(), romInputs: [rom] } });
    const settled = renderView({ ui: { ...createEmptyPatcherUiState(), romInputs: [romRow("game.bin")] } });

    expect(checksHeads(staging.container)).toEqual([]);
    expect(checksHeads(settled.container)).toEqual([]);
  });

  it("renders the weave's Expected group while the ROM is still hashing", () => {
    const patch = patchItem("change.bps");
    patch.validationValues = ["in crc32=C6FB1252"];
    const { container } = renderView({
      patches: [patch],
      ui: { ...createEmptyPatcherUiState(), romInputs: [stagingN64Row()] },
    });

    // Expected slots between the base group and the variants, exactly where it resolves.
    expect(checksHeads(container)).toEqual(["Unchanged", "Expected", "N64 byte order: big-endian"]);
    // The weave supplies the value; only the match mark waits for the hash.
    const expectedGroup = container.querySelector("#rom-weaver-rom-expected-checks");
    expect(expectedGroup?.querySelector(".ck-v")?.textContent).toBe("C6FB1252");
    expect(expectedGroup?.querySelector(".ck-mark")).toBeNull();
  });

  it("folds patch base checks into the ROM expectation and reports conflicts", () => {
    const rom = romRow("game.bin");
    const patch = patchItem("change.ips");
    patch.chainVerdict = {
      basis: "base",
      basisSource: "inferred_base",
      matched: { kind: "base", variant: "raw" },
    };
    patch.sourceChecksumState = "valid";
    patch.targetValue = rom.id;
    patch.validateInputChecksum = "deadbeef";
    patch.validationValues = ["in crc32=deadbeef", "in size=13"];
    const { container } = renderView({
      weaveExpectedRomChecks: { checksums: { crc32: "C6FB1252" }, size: 13 },
      patches: [patch],
      ui: { ...createEmptyPatcherUiState(), romInputs: [rom] },
    });

    expect(container.querySelector("#rom-weaver-rom-expected-conflict")?.textContent).toContain("different ROMs");
    expect(container.querySelector("#rom-weaver-list-input-stack .card")?.classList).toContain("bad");
  });

  it("renders grouped disc sheets and removes every track when the disc is not alone", () => {
    const first = romRow("disc (Track 1).bin");
    first.groupId = "disc-1";
    first.kind = "track";
    first.cueText = 'FILE "disc (Track 1).bin" BINARY';
    first.gdiText = "1\\n";
    first.archivePathEntries = [{ fileName: "disc.zip" }];
    first.info = { ...first.info, romType: { platform: "Sony PlayStation", discFormat: "CD" } };
    const second = romRow("disc (Track 2).bin");
    second.groupId = "disc-1";
    second.kind = "track";
    second.sourceSize = 200;
    const removeRomInput = vi.fn();
    const clearRomInput = vi.fn();
    const { container } = renderView({
      ui: {
        ...createEmptyPatcherUiState(),
        clearRomInput,
        removeRomInput,
        romInputs: [first, second, romRow("other.bin")],
      },
    });
    const card = container.querySelector("#rom-weaver-list-input-stack .card.file");
    expect(card?.textContent).toContain("disc");
    expect(card?.textContent).toContain("disc (Track 1).cue");
    expect(card?.textContent).toContain("disc (Track 1).gdi");
    expect(card?.querySelector(".identify-drawer .rb")?.textContent).toContain("PSX");
    fireEvent.click(card?.querySelector('button[aria-label="Remove disc"]') as HTMLButtonElement);
    expect(removeRomInput).toHaveBeenCalledWith(first.id);
    expect(removeRomInput).toHaveBeenCalledWith(second.id);
    expect(clearRomInput).not.toHaveBeenCalled();
  });

  it("uses the clear action for a lone grouped track and exercises output callbacks", () => {
    const track = romRow("disc (Track 1).bin");
    track.groupId = "disc-1";
    track.kind = "track";
    const clearRomInput = vi.fn();
    const setDisplayFileName = vi.fn();
    const setOutputCompression = vi.fn();
    const setOutputCompressOption = vi.fn();
    const compress = {
      fields: [
        {
          chip: { label: "Compression level", value: "Fast" },
          key: "level",
          kind: "select",
          label: "Compression level",
          options: [{ label: "Fast", value: "fast" }],
          value: "fast",
        },
      ],
      note: "Compression note",
    };
    const { container } = renderView({
      outputControllerOverrides: { setDisplayFileName, setOutputCompression, setOutputCompressOption },
      outputOverrides: {
        compress: compress as never,
        disabled: false,
        options: [
          { label: ".zip", value: "zip" },
          { label: ".none", value: "none" },
        ],
      },
      ui: { ...createEmptyPatcherUiState(), clearRomInput, romInputs: [track] },
    });
    fireEvent.click(container.querySelector('button[aria-label="Remove ROM"]') as HTMLButtonElement);
    expect(clearRomInput).toHaveBeenCalledOnce();
    fireEvent.change(container.querySelector("#rom-weaver-input-output-file-name") as HTMLInputElement, {
      target: { value: "renamed" },
    });
    fireEvent.change(container.querySelector("#rom-weaver-select-output-format") as HTMLSelectElement, {
      target: { value: "none" },
    });
    fireEvent.change(container.querySelector('[aria-label="Compression level"]') as HTMLSelectElement, {
      target: { value: "fast" },
    });
    expect(setDisplayFileName).toHaveBeenCalledWith("renamed");
    expect(setOutputCompression).toHaveBeenCalledWith("none");
    expect(setOutputCompressOption).toHaveBeenCalledWith("level", "fast", { level: "fast" });
  });

  it("removes the staged ROM once for a pick that replaces it", () => {
    const clearRomInput = vi.fn();
    renderView({
      romLookupRequest: { id: 1, result: undefined, takeReplaceRom: () => true },
      ui: { ...createEmptyPatcherUiState(), clearRomInput, romInputs: [romRow("old.bin")] },
    });
    expect(clearRomInput).toHaveBeenCalledOnce();
  });

  const pickedGame = {
    checks: { checksums: { crc32: "3610a686" } },
    foundBy: "name" as const,
    identification: { matches: [], status: "matched" as const },
  };

  it("uses the picked game once the ROM it replaces has left", async () => {
    const request = { id: 1, result: pickedGame, takeReplaceRom: () => true };
    const view = renderView({
      romLookupRequest: request,
      ui: { ...createEmptyPatcherUiState(), clearRomInput: vi.fn(), romInputs: [romRow("old.bin")] },
    });
    const emptied = createEmptyPatcherUiState();
    view.rerender(
      <RomWeaverSettingsProvider settings={{}}>
        <ApplyWorkflowFormView
          controllers={{
            output: storeOf(outputState()) as unknown as PatcherOutputController,
            patchStack: {
              ...storeOf({ items: [] }),
              removeItem: () => undefined,
              reorder: () => undefined,
            } as unknown as PatcherStackController,
            ui: Object.assign(storeOf(emptied), emptied) as unknown as PatcherUiController,
          }}
          romLookupRequest={request}
        />
      </RomWeaverSettingsProvider>,
    );
    await vi.waitFor(() => expect(view.container.querySelector("#rom-weaver-weave-rom-expectation")).toBeTruthy());
  });

  it("uses the picked game at once when the ROM already left", async () => {
    const clearRomInput = vi.fn();
    const view = renderView({
      romLookupRequest: { id: 1, result: pickedGame, takeReplaceRom: () => true },
      ui: { ...createEmptyPatcherUiState(), clearRomInput },
    });
    await vi.waitFor(() => expect(view.container.querySelector("#rom-weaver-weave-rom-expectation")).toBeTruthy());
    expect(clearRomInput).not.toHaveBeenCalled();
  });
});
