import { expect, it, vi } from "vitest";
import { setFileNameSettings } from "../../src/lib/file-name-rule.ts";
import { invokeRomWeaverExtractAllWorker } from "../../src/lib/runtime/wasm-compression-commands.ts";

const runJson = vi.hoisted(() => vi.fn(async (_command: unknown) => ({ events: [], exitCode: 1, ok: false })));
vi.mock("../../src/lib/runtime/wasm-command-shared.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/runtime/wasm-command-shared.ts")>()),
  runRomWeaverJson: runJson,
}));

it.each([
  [true, true],
  [undefined, false],
])("sends clean_names to the CLI when cleanNames is %s", async (cleanNames, sent) => {
  await expect(
    invokeRomWeaverExtractAllWorker({ cleanNames, inputPath: "/work/g.zip", outDirPath: "/work/out" }),
  ).rejects.toThrow();

  expect(JSON.stringify(runJson.mock.lastCall?.[0]).includes('"clean_names":true')).toBe(sent);
});

it("sends the chosen replacement only when it asks for clean names", async () => {
  setFileNameSettings({ keepNames: false, replaceChar: "_" });
  for (const cleanNames of [true, undefined]) {
    await expect(
      invokeRomWeaverExtractAllWorker({ cleanNames, inputPath: "/work/g.zip", outDirPath: "/work/out" }),
    ).rejects.toThrow();
    expect(JSON.stringify(runJson.mock.lastCall?.[0]).includes('"replace_char":"_"')).toBe(cleanNames === true);
  }
});
