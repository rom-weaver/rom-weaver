import { afterEach, describe, expect, it, vi } from "vitest";
import { wrapPublicOutput } from "../../src/lib/output/index.ts";

const blob = new Blob(["copy"]);
const file = new Blob(["file"]);

const setup = (adapter: Record<string, unknown> = {}) => {
  const output = { dispose: vi.fn(async () => undefined), fileName: "game.sfc", prepareDownload: vi.fn() };
  const publicOutput = {
    getBlob: vi.fn(async () => blob),
    getSize: vi.fn(() => 12),
    getStorage: vi.fn(() => "opfs"),
    saveAs: vi.fn(async () => "saved"),
    ...adapter,
  };
  const wrap = (index?: number) => wrapPublicOutput(output as never, { publicOutput } as never, index);
  return { output, publicOutput, wrap };
};

afterEach(() => vi.unstubAllGlobals());

describe("wrapPublicOutput", () => {
  it("describes the output", () => {
    const { output, wrap } = setup();
    expect(wrap()).toMatchObject({
      fileName: "game.sfc",
      id: "output-0-game.sfc",
      prepareDownload: output.prepareDownload,
      size: 12,
      storage: "opfs",
    });
    expect(wrap(2).id).toBe("output-2-game.sfc");
  });

  it("saves to the chosen destination and disposes the output", async () => {
    const { output, publicOutput, wrap } = setup();
    const destination = { fileName: "renamed.sfc" };
    await expect(wrap().saveAs(destination)).resolves.toBe("saved");
    expect(publicOutput.saveAs).toHaveBeenCalledWith(output, destination);
    await wrap().dispose();
    expect(output.dispose).toHaveBeenCalledOnce();
  });

  it("passes a failed save or dispose on to the caller", async () => {
    const { output, wrap } = setup({
      saveAs: () => {
        throw new Error("disk full");
      },
    });
    output.dispose.mockRejectedValue(new Error("busy"));
    await expect(wrap().saveAs()).rejects.toThrow("disk full");
    await expect(wrap().dispose()).rejects.toThrow("busy");
  });

  it("offers the disk-backed file only when the runtime has one", async () => {
    const withFile = setup({ getFile: vi.fn(async () => file) });
    await expect(withFile.wrap().getFile?.()).resolves.toBe(file);
    await expect(withFile.wrap().getBlob?.()).resolves.toBe(blob);
    expect(withFile.publicOutput.getFile).toHaveBeenCalledWith(withFile.output);
    expect(setup().wrap()).not.toHaveProperty("getFile");
  });

  it("offers no blobs where the runtime has no Blob", () => {
    const { wrap } = setup({ getFile: vi.fn() });
    vi.stubGlobal("Blob", undefined);
    expect(wrap().getBlob).toBeUndefined();
    expect(wrap()).not.toHaveProperty("getFile");
  });
});
