// @vitest-environment happy-dom
/** A run finishing on Apply while a game plays in Test: both real views, with a fake engine. */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { UncompressedOutputRetentionRequest } from "../../src/types/workflow-runtime-types.ts";
import { emptyIdentifyDeployment } from "./empty-identify-deployment.ts";

const mocks = vi.hoisted(() => ({ runApplyWorkflow: vi.fn() }));
vi.mock("../../src/platform/browser/identify-packs.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/platform/browser/identify-packs.ts")>()),
  loadIdentifyIndexAndCatalog: vi.fn(async () => emptyIdentifyDeployment),
}));
vi.mock("../../src/storage/browser/browser-opfs-cleanup.ts", () => ({
  waitForBrowserOpfsBootCleanup: async () => undefined,
}));
vi.mock("../../src/lib/apply/workflow.ts", () => ({ runApplyWorkflow: mocks.runApplyWorkflow }));
const prepared = (fileName: string) => ({
  _sourceRef: { fileName, size: 8, source: `/work/${fileName}` },
  checksums: { crc32: "00000000", md5: "0".repeat(32), sha1: "0".repeat(40) },
  fileName,
  fileSize: 8,
});
vi.mock("../../src/lib/input/input-preparation-service.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/input/input-preparation-service.ts")>()),
  prepareInputAssets: async (input: File | File[]) => {
    const name = (Array.isArray(input) ? input[0] : input)?.name ?? "";
    return [{ file: prepared(name), fileName: name, id: `asset-${name}`, kind: "rom", patchable: true, size: 8 }];
  },
  prepareInputFile: async (patch: File) => ({
    file: prepared(patch.name),
    parentCompressions: [],
    sourceSize: 8,
    wasDecompressed: false,
  }),
}));
vi.mock("../../src/lib/apply/patch-apply-service.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/apply/patch-apply-service.ts")>()),
  getPatchProbeRequirements: () => ({ format: "IPS" }),
  parsePatchForApply: async () => ({ format: "IPS" }),
}));
vi.mock("../../src/platform/browser/browser-api.ts", async () => {
  const { ApplyWorkflowController } = await import("../../src/lib/workflow/apply-workflow-controller.ts");
  return {
    ApplyWorkflow: class extends ApplyWorkflowController<File, unknown> {
      constructor(options: never) {
        const validatePatch = async ({ patches }: { patches: unknown[] }) => ({
          message: "ok",
          perPatch: patches.map((_, index) => ({ index, status: "valid" })),
          status: "valid",
        });
        super(
          {
            name: "browser",
            patch: { validatePatch },
            publicOutput: { getSize: () => 8, getStorage: () => "memory", saveAs: async () => undefined },
            workerIo: {},
          } as never,
          options,
        );
      }
    },
  };
});
vi.mock("../../src/public/react/components/emulator-load-rom.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/public/react/components/emulator-load-rom.ts")>()),
  loadEmulatorRom: async (blob: Blob, fileName: string) => ({ blob, checksum: "b".repeat(40), fileName }),
}));
vi.mock("../../src/public/react/emulator-game-urls.ts", () => ({
  createEmulatorGameUrl: () => "blob:game",
  revokeEmulatorGameUrl: () => undefined,
}));
vi.mock("../../src/storage/browser/emulator-saves.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/storage/browser/emulator-saves.ts")>()),
  readPendingTestSaves: async () => [],
}));

const { ApplyPatchForm } = await import("../../src/public/react/apply-patch-form.tsx");
const { EmulatorTestView } = await import("../../src/public/react/emulator-test-view.tsx");
const { RomWeaverSettingsProvider } = await import("../../src/public/react/settings-context.tsx");
const { addEntry, disposeEntry, getEmulatorSessionState } =
  await import("../../src/public/react/emulator-session-store.ts");

const PLAYING = "EmulatorJS test for mine.nes";
const RESULT = "EmulatorJS test for patched.sfc";
/** The first run also loads the modules it needs, which can take longer than the default 1 s. */
const WAIT = { timeout: 10_000 };
const applyButton = () => document.querySelector("#rom-weaver-button-apply") as HTMLButtonElement;

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as WebGL2RenderingContext);
  Reflect.get(window, "happyDOM").settings.handleDisabledFileLoadingAsSuccess = true;
  mocks.runApplyWorkflow.mockImplementation(
    async ({
      options,
    }: {
      options: { retainUncompressedOutput: (request: UncompressedOutputRetentionRequest) => Promise<void> };
    }) => {
      await options.retainUncompressedOutput({
        fileName: "patched.sfc",
        platform: "Nintendo Super Nintendo Entertainment System",
        retain: async () => ({
          dispose: async () => undefined,
          getBlob: async () => new Blob(["patched"]),
          size: 8,
        }),
        size: 8,
      } as unknown as UncompressedOutputRetentionRequest);
      return {
        inputs: [{ fileName: "rom.sfc", size: 8 }],
        outputs: [{ dispose: async () => undefined, fileName: "patched.zip", size: 8 }],
        patches: [],
      };
    },
  );
});

afterEach(() => {
  for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
  vi.restoreAllMocks();
});

const renderViews = () => {
  render(
    <RomWeaverSettingsProvider settings={{ postApplyDownloadBehavior: "show", postApplyTestBehavior: "show" }}>
      <ApplyPatchForm />
      <EmulatorTestView />
    </RomWeaverSettingsProvider>,
  );
};
/** Drop a ROM and a patch and let Apply finish. */
const apply = async () => {
  const picker = document.querySelector("#rom-weaver-input-file-unified") as HTMLInputElement;
  await act(async () => {
    const files = [new File(["rom"], "rom.sfc"), new File(["patch"], "one.ips")];
    Object.defineProperty(picker, "files", { configurable: true, value: files });
    fireEvent.change(picker);
  });
  await vi.waitFor(() => expect(applyButton()?.disabled).toBe(false), WAIT);
  await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
  await act(async () => fireEvent.click(applyButton()));
  await screen.findByRole("button", { name: /Play it/ }, WAIT);
};

it("keeps the game being played, and opens the result only when it is asked for", async () => {
  addEntry({
    blob: new Blob(["game"]),
    checksum: "a".repeat(40),
    core: "nes",
    fileName: "mine.nes",
    id: "mine",
    sizeBytes: 4,
    source: "local",
  });
  renderViews();
  const playing = await screen.findByTitle(PLAYING, {}, WAIT);
  await apply();
  expect(getEmulatorSessionState().entries.map(({ fileName }) => fileName)).toContain("patched.sfc");
  expect(screen.getByTitle(PLAYING)).toBe(playing);

  await act(async () => fireEvent.click(screen.getByRole("button", { name: /Play it/ })));
  expect(await screen.findByTitle(RESULT, {}, WAIT)).toBeTruthy();
  expect(playing.isConnected).toBe(false);
});

it("has the result ready in Test when no game is open", async () => {
  renderViews();
  await apply();
  expect(await screen.findByTitle(RESULT, {}, WAIT)).toBeTruthy();
});
