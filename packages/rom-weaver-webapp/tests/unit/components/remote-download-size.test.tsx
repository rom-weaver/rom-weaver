// @vitest-environment happy-dom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useRemoteRequests } from "../../../src/public/react/remote-download.tsx";

vi.mock("../../../src/platform/browser/workflow-runtime-vfs-cleanup.ts", () => ({
  browserVfs: {
    getFile: async () => new File(["x"], "stored.bin"),
    remove: async () => undefined,
    rootPath: "/work",
    truncate: async () => undefined,
    write: async () => undefined,
  },
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("useRemoteRequests", () => {
  it("downloads a server file larger than the 4 GiB link limit", async () => {
    const size = 4_699_979_776;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("x", { headers: { "content-length": String(size) } })),
    );
    const { result } = renderHook(() => useRemoteRequests("test"));

    const source = await result.current.fetchEntry(
      { password: "", server: { kind: "s3", rootUrl: "https://host.example/roms/", username: "" } },
      {
        etag: null,
        kind: "file",
        modifiedAt: null,
        name: "disc.iso",
        path: "disc.iso",
        size,
        url: "https://host.example/roms/disc.iso",
      },
      new AbortController().signal,
    );

    expect(source.file.name).toBe("disc.iso");
  });
});
