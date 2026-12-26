// @vitest-environment happy-dom
import { act, render, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

type Report = (progress: { label: string; percent: number; stage: string }) => void;
const work = vi.hoisted(() => ({ progress: new Map<string, unknown>(), rendered: [] as string[] }));
const checksums = { crc32: "a1b2c3d4", md5: "0".repeat(32), sha1: "0".repeat(40) };

/** Records each render of a file's result and leaves the rest of the page as it is. */
vi.mock("../../../src/public/react/components/ds/checksum-list.tsx", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../../src/public/react/components/ds/checksum-list.tsx")>();
  return {
    ...original,
    ChecksumList: (props: Parameters<typeof original.ChecksumList>[0]) => {
      work.rendered.push("result");
      return <original.ChecksumList {...props} />;
    },
  };
});
// Every file finishes at once, except `slow.sfc`, which keeps reporting progress.
vi.mock("../../../src/platform/browser/browser-api.ts", () => ({
  identifyRom: async (_file: File, name: string, { onProgress }: { onProgress: Report }) => {
    if (name === "slow.sfc") {
      work.progress.set(name, onProgress);
      return new Promise(() => undefined);
    }
    const candidate = { checksums, checksumVariants: [], matches: [], path: name, sizeBytes: 3, status: "unknown" };
    return { candidates: [candidate], input: name, status: "unknown" };
  },
}));
vi.mock("../../../src/public/react/workflow-loader.ts", () => {
  class ChecksumWorkflow {
    private input: unknown = null;
    private report?: Report;
    dispose = async () => undefined;
    getInput = () => this.input;
    off = () => undefined;
    on = (_event: string, report: Report) => {
      this.report = report;
    };
    setInput = async ({ name }: File) => {
      if (name === "slow.sfc") {
        work.progress.set(name, this.report);
        return new Promise(() => undefined);
      }
      this.input = { fileName: name, files: [{ checksums, fileName: name, id: "input", size: 3 }], status: "ready" };
      return undefined;
    };
  }
  return { loadBrowserApi: async () => ({ ChecksumWorkflow }) };
});

const { ChecksumForm } = await import("../../../src/webapp/components/checksum-form.tsx");
const { IdentifyForm } = await import("../../../src/webapp/components/identify-form.tsx");

beforeEach(() => work.progress.clear());

it.each([
  ["Checksum", ChecksumForm],
  ["Identify", IdentifyForm],
] as const)("%s draws only the busy file again when its progress changes", async (_name, Form) => {
  const files = ["one.sfc", "two.sfc", "slow.sfc"].map((name) => new File([name], name));
  const view = render(<Form pageDrop={{ files, id: 1 }} />);
  await waitFor(() => expect(view.container.textContent?.match(/a1b2c3d4/g)).toHaveLength(2));
  await waitFor(() => expect(work.progress.has("slow.sfc")).toBe(true));
  work.rendered.length = 0;
  const report = work.progress.get("slow.sfc") as Report;
  await act(async () => report({ label: "Hashing", percent: 42, stage: "checksum" }));
  expect(view.container.textContent).toContain("42%");
  expect(work.rendered).toEqual([]);
  view.unmount();
});
