// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createLocalizer } from "../../src/presentation/localization/index.ts";
import { useExtractSession } from "../../src/webapp/use-extract-session.ts";

const rewrite = vi.hoisted(() => ({
  applyDiscLayout: vi.fn(async (outputs: unknown[], { split }: { split: boolean }) => {
    if (split) throw new Error("rewrite failed");
    return { created: [], outputs, warnings: [] };
  }),
  readOutputDiscs: vi.fn(async () => [{ name: "g" }]),
}));
vi.mock("../../src/lib/disc/disc-rewrite.ts", () => rewrite);
vi.mock("../../src/platform/browser/workflow-runtime.ts", () => ({
  browserRuntime: {
    compression: {
      extract: async () => ({
        outputs: [{ dispose: async () => undefined, fileName: "g.bin", path: "/work/g.bin" }],
      }),
    },
  },
}));

it("returns the split switch to the files' layout when rewriting them fails", async () => {
  const localizer = createLocalizer("en");
  const { result } = renderHook(() => useExtractSession(localizer));
  await act(() => result.current.extract(new File(["x"], "g.zip")));

  await act(() => result.current.setSplit(true));

  expect(result.current.error).toContain("rewrite failed");
  expect(result.current.split).toBe(false);
});
