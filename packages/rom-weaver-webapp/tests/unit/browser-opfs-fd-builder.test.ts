import * as wasiShim from "@bjorn3/browser_wasi_shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { buildBrowserOpfsWasiFds } from "../../src/wasm/browser-opfs-fd-builder.ts";
import { BrowserOpfsMount } from "../../src/wasm/browser-opfs-mount.ts";
import { OpfsProxyError, type OpfsProxyClient } from "../../src/wasm/browser-opfs-proxy-client.ts";
import type { BrowserOpfsMountCache } from "../../src/wasm/browser-opfs-mounts.ts";
import type { FileSystemDirectoryHandleLike, RomWeaverRunInput } from "../../src/wasm/browser-opfs-runtime-types.ts";
import { type RandomAccessFileLike, WasiRandomAccessFileInode } from "../../src/wasm/browser-opfs-wasi-file-inode.ts";

const wasi = wasiShim.wasi;

type PreopenLike = wasiShim.Fd & {
  path_create_directory(pathStr: string): number;
  path_link(pathStr: string, inode: wasiShim.Inode, allowDir: boolean): number;
  path_open(
    dirflags: number,
    pathStr: string,
    oflags: number,
    fsRightsBase: bigint,
    fsRightsInheriting: bigint,
    fdFlags: number,
  ): { fd_obj: wasiShim.Fd | null; ret: number };
  path_remove_directory(pathStr: string): number;
  path_unlink(pathStr: string): { inode_obj: wasiShim.Inode | null; ret: number };
  path_unlink_file(pathStr: string): number;
  renameFile(oldPath: string, newPath: string): number;
};

/** Minimal OpfsProxyClient stand-in: an in-memory byte store keyed by handle id. */
function makeProxyClient() {
  const files = new Map<string, Uint8Array>();
  const handles = new Map<number, string>();
  const unlinked: string[] = [];
  const events: string[] = [];
  const moved: Array<[string, string]> = [];
  let nextHandle = 1;
  let unlinkError: Error | null = null;
  let moveError: Error | null = null;
  const client = {
    close: vi.fn((handleId: number) => {
      events.push("close");
      return handles.delete(handleId);
    }),
    flush: vi.fn(),
    handleVersion: vi.fn(() => 1),
    open: vi.fn((guestPath: string, options: { create?: boolean } = {}) => {
      if (!files.has(guestPath)) {
        if (!options.create) throw new Error(`missing ${guestPath}`);
        files.set(guestPath, new Uint8Array(0));
      }
      const id = nextHandle;
      nextHandle += 1;
      handles.set(id, guestPath);
      return id;
    }),
    readInto: vi.fn((handleId: number, offset: number, dst: Uint8Array) => {
      const bytes = files.get(handles.get(handleId) ?? "") ?? new Uint8Array(0);
      const length = Math.max(0, Math.min(dst.byteLength, bytes.byteLength - offset));
      if (length <= 0) return 0;
      dst.set(bytes.subarray(offset, offset + length));
      return length;
    }),
    size: vi.fn((handleId: number) => (files.get(handles.get(handleId) ?? "") ?? new Uint8Array(0)).byteLength),
    truncate: vi.fn((handleId: number, size: number) => {
      const path = handles.get(handleId) ?? "";
      const next = new Uint8Array(size);
      next.set((files.get(path) ?? new Uint8Array(0)).subarray(0, size));
      files.set(path, next);
    }),
    move: vi.fn((from: string, to: string) => {
      if (moveError) throw moveError;
      moved.push([from, to]);
      files.set(to, files.get(from) ?? new Uint8Array(0));
      files.delete(from);
    }),
    unlink: vi.fn((guestPath: string) => {
      if (unlinkError) throw unlinkError;
      events.push("unlink");
      unlinked.push(guestPath);
      files.delete(guestPath);
    }),
    write: vi.fn((handleId: number, offset: number, data: Uint8Array) => {
      const path = handles.get(handleId) ?? "";
      const current = files.get(path) ?? new Uint8Array(0);
      const next =
        offset + data.byteLength > current.byteLength ? new Uint8Array(offset + data.byteLength) : current.slice();
      next.set(current.subarray(0, Math.min(current.byteLength, next.byteLength)));
      next.set(data, offset);
      files.set(path, next);
      return data.byteLength;
    }),
  };
  return {
    client: client as unknown as OpfsProxyClient,
    events,
    files,
    mocks: client,
    moved,
    setMoveError(error: Error | null) {
      moveError = error;
    },
    setUnlinkError(error: Error | null) {
      unlinkError = error;
    },
    unlinked,
  };
}

const directoryHandle = { kind: "directory" } as unknown as FileSystemDirectoryHandleLike;

function makeMount(options: {
  contents?: Map<string, wasiShim.Inode>;
  mountPath?: string;
  proxyClient: OpfsProxyClient;
  writableRoots?: string[];
}) {
  const mountPath = options.mountPath ?? "/work";
  return new BrowserOpfsMount({
    contents: options.contents ?? new Map<string, wasiShim.Inode>(),
    directoryHandle,
    mountPath,
    ownedFiles: [],
    proxyClient: options.proxyClient,
    virtualOnly: false,
    writableRoots: options.writableRoots ?? [mountPath],
  });
}

function makeMountCache(mounts: Record<string, BrowserOpfsMount>, onAcquire?: (mountPath: string) => void) {
  return {
    acquire: vi.fn(async ({ mountPath }: { mountPath: string }) => {
      onAcquire?.(mountPath);
      const mount = mounts[mountPath];
      if (!mount) throw new Error(`no fixture mount for ${mountPath}`);
      return mount;
    }),
    dispose: vi.fn(async () => undefined),
    invalidateMountPaths: vi.fn(async () => undefined),
    invalidateMounts: vi.fn(async () => undefined),
  } as unknown as BrowserOpfsMountCache;
}

const probeRequest: RomWeaverRunInput = { args: {}, type: "probe" };

let proxy: ReturnType<typeof makeProxyClient>;
let trace: string[];

beforeEach(() => {
  proxy = makeProxyClient();
  trace = [];
});

async function build(overrides: Partial<Parameters<typeof buildBrowserOpfsWasiFds>[0]> = {}) {
  const mount = makeMount({ proxyClient: proxy.client });
  return {
    mount,
    result: await buildBrowserOpfsWasiFds({
      cwdMountPath: "/work",
      mountCache: makeMountCache({ "/work": mount }),
      mountHandles: { "/work": directoryHandle },
      proxyClient: proxy.client,
      request: probeRequest,
      runCloseables: [],
      runtimeMounts: ["/work"],
      trace: (line) => trace.push(line),
      writableRoots: ["/work"],
      ...overrides,
    }),
  };
}

describe("buildBrowserOpfsWasiFds", () => {
  it.each(["close", "mount", "both"])("preserves fd-build errors when %s cleanup fails", async (failure) => {
    const primary = new Error("mount acquisition failed");
    const first = makeMount({ proxyClient: proxy.client });
    const finishRun = vi.spyOn(first, "finishRun");
    if (failure !== "close")
      finishRun
        .mockImplementationOnce(() => undefined)
        .mockImplementation(() => {
          throw new Error("mount cleanup failed");
        });
    const close = vi.fn(() => {
      if (failure !== "mount") throw new Error("close cleanup failed");
    });
    const cache = makeMountCache({ "/work": first }, (path) => {
      if (path === "/cache") throw primary;
    });
    await expect(
      build({
        mountCache: cache,
        mountHandles: { "/work": directoryHandle, "/cache": directoryHandle },
        runCloseables: [{ close }],
        runtimeMounts: ["/work", "/cache"],
      }),
    ).rejects.toBe(primary);
    expect(close).toHaveBeenCalledOnce();
    expect(finishRun).toHaveBeenCalledTimes(2);
    expect(trace.some((line) => line.includes("cleanup failed"))).toBe(true);
  });

  it("returns stdio plus one preopen per mount and a cwd preopen", async () => {
    const { result } = await build();

    // stdin, stdout, stderr, /work preopen, "." preopen
    expect(result.fds).toHaveLength(5);
    expect(result.mounts).toHaveLength(1);
    expect(trace.some((line) => line.includes("build fds leave fds=5 mounts=1"))).toBe(true);
  });

  it("omits the cwd preopen when no mount matches the guest cwd", async () => {
    const { result } = await build({ cwdMountPath: "/other" });
    expect(result.fds).toHaveLength(4);
  });

  it("feeds the request to the guest through the stdin fd", async () => {
    const { result } = await build({ stdin: "hello stdin\n" });

    const stdinFd = result.fds[0] as wasiShim.OpenFile;
    expect(new TextDecoder().decode(stdinFd.fd_read(64).data)).toBe("hello stdin\n");
  });

  it("rejects an unsupported stdin type", async () => {
    await expect(build({ stdin: 42 })).rejects.toThrow("stdin must be a string, Uint8Array, ArrayBuffer, or undefined");
  });

  it("routes guest stdout and stderr through the line collectors", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];
    const { result } = await build({
      stderrLineHandler: (line) => stderr.push(line),
      stdoutLineHandler: (line) => stdout.push(line),
    });

    result.fds[1]?.fd_write(new TextEncoder().encode("out line\n"));
    result.fds[2]?.fd_write(new TextEncoder().encode("err line\n"));

    expect(stdout).toEqual(["out line"]);
    expect(stderr).toEqual(["err line"]);
    expect(result.stdoutChunks).toHaveLength(1);
    expect(result.stderrChunks).toHaveLength(1);
  });

  it("fails with a pointed message when a runtime mount has no directory handle", async () => {
    await expect(build({ mountHandles: {} })).rejects.toThrow("No directory handle provided for runtime mount /work");
    expect(trace.some((line) => line.includes("build fds failed"))).toBe(true);
  });

  it("cleans up the mounts it already acquired when a later one fails", async () => {
    const first = makeMount({ mountPath: "/work", proxyClient: proxy.client });
    const finishRun = vi.spyOn(first, "finishRun");
    const cache = makeMountCache({ "/work": first });

    await expect(
      buildBrowserOpfsWasiFds({
        mountCache: cache,
        mountHandles: { "/cache": directoryHandle, "/work": directoryHandle },
        proxyClient: proxy.client,
        request: probeRequest,
        runCloseables: [],
        runtimeMounts: ["/work", "/cache"],
        trace: (line) => trace.push(line),
        writableRoots: ["/work"],
      }),
    ).rejects.toThrow("no fixture mount for /cache");

    // startRun calls finishRun once; the failure path adds the cleanup call.
    expect(finishRun).toHaveBeenCalledTimes(2);
  });

  it("traces the virtual-only hydration summary", async () => {
    await build({ virtualOnlyMounts: true });

    expect(trace.some((line) => line.includes("sync mounted input paths start for virtual-only mount"))).toBe(true);
    expect(trace.some((line) => line.includes("sync mounted input paths done for virtual-only mount paths=0"))).toBe(
      true,
    );
  });
});

describe("PreparedWasiPreopenDirectory path_open", () => {
  async function preopen(overrides: Partial<Parameters<typeof buildBrowserOpfsWasiFds>[0]> = {}) {
    const { mount, result } = await build(overrides);
    const fd = result.fds[3];
    if (!fd) throw new Error("build must return a mount preopen");
    return { fd: fd as PreopenLike, mount };
  }

  it("rejects an absolute or NUL-bearing path", async () => {
    const { fd } = await preopen();

    expect(fd.path_open(0, "/abs", 0, 0n, 0n, 0)).toEqual({ fd_obj: null, ret: wasi.ERRNO_NOTCAPABLE });
    expect(fd.path_open(0, "a\0b", 0, 0n, 0n, 0)).toEqual({ fd_obj: null, ret: wasi.ERRNO_INVAL });
  });

  it("returns ENOENT for a missing path and caps the miss trace", async () => {
    const { fd } = await preopen();

    expect(fd.path_open(0, "missing.bin", 0, 0n, 0n, 0)).toEqual({ fd_obj: null, ret: wasi.ERRNO_NOENT });
    const misses = () => trace.filter((line) => line.includes("path open missing")).length;
    expect(misses()).toBe(1);

    for (let index = 0; index < 30; index += 1) fd.path_open(0, `missing-${index}.bin`, 0, 0n, 0n, 0);
    expect(misses()).toBe(20);
  });

  it("creates a proxy-backed output file on OFLAGS_CREAT", async () => {
    const { fd, mount } = await preopen();

    const opened = fd.path_open(0, "out.bin", wasi.OFLAGS_CREAT, wasi.RIGHTS_FD_WRITE, 0n, 0);
    expect(opened.ret).toBe(wasi.ERRNO_SUCCESS);
    expect(mount.contents.get("out.bin")).toBeInstanceOf(WasiRandomAccessFileInode);
    expect(mount.ownedFiles).toHaveLength(1);

    // The proxy handle is opened lazily, on the first write.
    expect(proxy.files.has("/work/out.bin")).toBe(false);
    opened.fd_obj?.fd_write(new Uint8Array([1, 2, 3]));
    // The adapter coalesces writes, so the bytes only reach the proxy on fd_sync.
    opened.fd_obj?.fd_sync();
    expect(proxy.files.get("/work/out.bin")).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("refuses to create outside the writable roots", async () => {
    const mount = makeMount({ proxyClient: proxy.client, writableRoots: ["/work/out"] });
    const { result } = await build({
      mountCache: makeMountCache({ "/work": mount }),
    });
    const fd = result.fds[3] as PreopenLike;

    expect(fd.path_open(0, "blocked.bin", wasi.OFLAGS_CREAT, 0n, 0n, 0)).toEqual({
      fd_obj: null,
      ret: wasi.ERRNO_ROFS,
    });
  });

  it("reports the create errno when the parent directory is missing", async () => {
    const { fd } = await preopen();

    expect(fd.path_open(0, "nope/out.bin", wasi.OFLAGS_CREAT, 0n, 0n, 0)).toEqual({
      fd_obj: null,
      ret: wasi.ERRNO_NOENT,
    });
    expect(trace.some((line) => line.includes("path create failed"))).toBe(true);
  });

  it("returns EEXIST when OFLAGS_EXCL meets an existing entry", async () => {
    const { fd } = await preopen();
    fd.path_open(0, "out.bin", wasi.OFLAGS_CREAT, wasi.RIGHTS_FD_WRITE, 0n, 0);

    expect(fd.path_open(0, "out.bin", wasi.OFLAGS_CREAT | wasi.OFLAGS_EXCL, 0n, 0n, 0)).toEqual({
      fd_obj: null,
      ret: wasi.ERRNO_EXIST,
    });
  });

  it("returns EPERM for write rights on a read-only path", async () => {
    const contents = new Map<string, wasiShim.Inode>([["rom.bin", new wasiShim.File(new Uint8Array([1]))]]);
    const mount = makeMount({ contents, proxyClient: proxy.client, writableRoots: [] });
    const { result } = await build({ mountCache: makeMountCache({ "/work": mount }) });
    const fd = result.fds[3] as PreopenLike;

    expect(fd.path_open(0, "rom.bin", 0, wasi.RIGHTS_FD_WRITE, 0n, 0)).toEqual({
      fd_obj: null,
      ret: wasi.ERRNO_PERM,
    });
  });

  it("returns ENOTDIR when a directory open lands on a file", async () => {
    const contents = new Map<string, wasiShim.Inode>([["rom.bin", new wasiShim.File(new Uint8Array([1]))]]);
    const mount = makeMount({ contents, proxyClient: proxy.client });
    const { result } = await build({ mountCache: makeMountCache({ "/work": mount }) });
    const fd = result.fds[3] as PreopenLike;

    expect(fd.path_open(0, "rom.bin", wasi.OFLAGS_DIRECTORY, 0n, 0n, 0)).toEqual({
      fd_obj: null,
      ret: wasi.ERRNO_NOTDIR,
    });
  });

  it("traces the errno when the inode itself refuses the open", async () => {
    const contents = new Map<string, wasiShim.Inode>();
    const mount = makeMount({ contents, proxyClient: proxy.client });
    contents.set(
      "ro.bin",
      new WasiRandomAccessFileInode(
        {
          flush: () => undefined,
          readAt: () => 0,
          size: () => 0,
          truncate: () => undefined,
          writeAt: () => 0,
        },
        { readonly: true },
      ),
    );
    const { result } = await build({ mountCache: makeMountCache({ "/work": mount }) });
    const fd = result.fds[3] as PreopenLike;

    expect(fd.path_open(0, "ro.bin", 0, wasi.RIGHTS_FD_WRITE, 0n, 0).ret).toBe(wasi.ERRNO_PERM);
    expect(trace.some((line) => line.includes("path open failed path=ro.bin"))).toBe(true);
  });
});

describe("PreparedWasiPreopenDirectory namespace operations", () => {
  async function preopen(mount: BrowserOpfsMount) {
    const { result } = await build({ mountCache: makeMountCache({ "/work": mount }) });
    const fd = result.fds[3];
    if (!fd) throw new Error("build must return a mount preopen");
    return fd as PreopenLike;
  }

  it("creates directories, treats an existing one as success and refuses read-only roots", async () => {
    const mount = makeMount({ proxyClient: proxy.client });
    const fd = await preopen(mount);

    expect(fd.path_create_directory("nested")).toBe(wasi.ERRNO_SUCCESS);
    expect(mount.contents.get("nested")).toBeInstanceOf(wasiShim.Directory);
    expect(fd.path_create_directory("nested")).toBe(wasi.ERRNO_SUCCESS);
    expect(fd.path_create_directory("/abs")).toBe(wasi.ERRNO_NOTCAPABLE);

    const readOnly = makeMount({ proxyClient: proxy.client, writableRoots: [] });
    expect((await preopen(readOnly)).path_create_directory("nested")).toBe(wasi.ERRNO_ROFS);
  });

  it("links an inode into the mount and refuses read-only roots", async () => {
    const mount = makeMount({ proxyClient: proxy.client });
    const fd = await preopen(mount);
    const inode = new wasiShim.File(new Uint8Array([7]));

    expect(fd.path_link("linked.bin", inode, false)).toBe(wasi.ERRNO_SUCCESS);
    expect(mount.contents.get("linked.bin")).toBe(inode);
    expect(fd.path_link("/abs", inode, false)).toBe(wasi.ERRNO_NOTCAPABLE);

    const readOnly = makeMount({ proxyClient: proxy.client, writableRoots: [] });
    expect((await preopen(readOnly)).path_link("linked.bin", inode, false)).toBe(wasi.ERRNO_ROFS);
  });

  it("copies bytes into an existing random-access inode instead of replacing it", async () => {
    const mount = makeMount({ proxyClient: proxy.client });
    const fd = await preopen(mount);
    fd.path_open(0, "out.bin", wasi.OFLAGS_CREAT, wasi.RIGHTS_FD_WRITE, 0n, 0);
    const target = mount.contents.get("out.bin");

    expect(fd.path_link("out.bin", new wasiShim.File(new Uint8Array([1, 2, 3])), false)).toBe(wasi.ERRNO_SUCCESS);
    expect(mount.contents.get("out.bin")).toBe(target);
    expect(proxy.files.get("/work/out.bin")).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("copies between two random-access inodes", async () => {
    const mount = makeMount({ proxyClient: proxy.client });
    const fd = await preopen(mount);
    fd.path_open(0, "src.bin", wasi.OFLAGS_CREAT, wasi.RIGHTS_FD_WRITE, 0n, 0);
    fd.path_open(0, "dst.bin", wasi.OFLAGS_CREAT, wasi.RIGHTS_FD_WRITE, 0n, 0);
    proxy.files.set("/work/src.bin", new Uint8Array([4, 5, 6, 7]));

    const source = mount.contents.get("src.bin");
    if (!source) throw new Error("source inode must exist");
    expect(fd.path_link("dst.bin", source, false)).toBe(wasi.ERRNO_SUCCESS);
    expect(proxy.files.get("/work/dst.bin")).toEqual(new Uint8Array([4, 5, 6, 7]));
  });

  it("replaces an existing inode when the source carries no bytes to copy", async () => {
    const mount = makeMount({ proxyClient: proxy.client });
    const fd = await preopen(mount);
    fd.path_open(0, "out.bin", wasi.OFLAGS_CREAT, wasi.RIGHTS_FD_WRITE, 0n, 0);
    const replacement = new wasiShim.Directory(new Map());

    expect(fd.path_link("out.bin", replacement, true)).toBe(wasi.ERRNO_SUCCESS);
    expect(mount.contents.get("out.bin")).toBe(replacement);
  });

  it("unlinks a file from both the inode tree and OPFS", async () => {
    const mount = makeMount({ proxyClient: proxy.client });
    const fd = await preopen(mount);
    fd.path_open(0, "out.bin", wasi.OFLAGS_CREAT, wasi.RIGHTS_FD_WRITE, 0n, 0);

    expect(fd.path_unlink_file("out.bin")).toBe(wasi.ERRNO_SUCCESS);
    expect(mount.contents.has("out.bin")).toBe(false);
    expect(proxy.unlinked).toEqual(["/work/out.bin"]);
  });

  it("closes a parked output handle before unlinking so OPFS removes the file at once", async () => {
    const mount = makeMount({ proxyClient: proxy.client });
    const fd = await preopen(mount);
    const opened = fd.path_open(0, "out.bin", wasi.OFLAGS_CREAT, wasi.RIGHTS_FD_WRITE, 0n, 0);
    opened.fd_obj?.fd_write(new Uint8Array([1, 2, 3]));
    opened.fd_obj?.fd_close();
    expect(proxy.events).toEqual([]);

    expect(fd.path_unlink_file("out.bin")).toBe(wasi.ERRNO_SUCCESS);

    expect(proxy.events).toEqual(["close", "unlink"]);
  });

  it("survives a proxy unlink failure", async () => {
    const mount = makeMount({ proxyClient: proxy.client });
    const fd = await preopen(mount);
    fd.path_open(0, "out.bin", wasi.OFLAGS_CREAT, wasi.RIGHTS_FD_WRITE, 0n, 0);
    proxy.setUnlinkError(new Error("already gone"));

    expect(fd.path_unlink("out.bin").ret).toBe(wasi.ERRNO_SUCCESS);
    expect(mount.contents.has("out.bin")).toBe(false);
  });

  describe("directory fds opened under the mount", () => {
    type DirectoryFdLike = Pick<PreopenLike, "path_open" | "path_remove_directory" | "path_unlink_file">;

    function openDirectory(parent: Pick<PreopenLike, "path_open">, pathStr: string) {
      const { fd_obj: fdObj, ret } = parent.path_open(0, pathStr, wasi.OFLAGS_DIRECTORY, 0n, 0n, 0);
      if (ret !== wasi.ERRNO_SUCCESS || !fdObj) throw new Error(`cannot open directory ${pathStr}: errno ${ret}`);
      return fdObj as unknown as DirectoryFdLike;
    }

    it("remove files and directories from OPFS too, as remove_dir_all does", async () => {
      const mount = makeMount({ proxyClient: proxy.client });
      const fd = await preopen(mount);
      fd.path_create_directory("staging");
      fd.path_create_directory("staging/old");
      fd.path_open(0, "staging/old/3", wasi.OFLAGS_CREAT, wasi.RIGHTS_FD_WRITE, 0n, 0);

      const staging = openDirectory(fd, "staging");
      const old = openDirectory(staging, "old");
      expect(old.path_unlink_file("3")).toBe(wasi.ERRNO_SUCCESS);
      expect(staging.path_remove_directory("old")).toBe(wasi.ERRNO_SUCCESS);
      expect(fd.path_remove_directory("staging")).toBe(wasi.ERRNO_SUCCESS);

      expect(proxy.unlinked).toEqual(["/work/staging/old/3", "/work/staging/old", "/work/staging"]);
      expect(mount.contents.has("staging")).toBe(false);
    });

    it("refuse removal under a read-only root", async () => {
      const contents = new Map<string, wasiShim.Inode>([
        ["in", new wasiShim.Directory(new Map([["a.bin", new wasiShim.File(new Uint8Array(1))]]))],
      ]);
      const mount = makeMount({ contents, proxyClient: proxy.client, writableRoots: [] });
      const fd = await preopen(mount);

      expect(openDirectory(fd, "in").path_unlink_file("a.bin")).toBe(wasi.ERRNO_ROFS);
      expect(mount.contents.get("in")).toBeInstanceOf(wasiShim.Directory);
      expect((mount.contents.get("in") as wasiShim.Directory).contents.has("a.bin")).toBe(true);
      expect(proxy.unlinked).toEqual([]);
    });
  });

  describe("renameFile", () => {
    function createClosedOutput(fd: PreopenLike, name: string, bytes: number[]) {
      const opened = fd.path_open(0, name, wasi.OFLAGS_CREAT, wasi.RIGHTS_FD_WRITE, 0n, 0);
      opened.fd_obj?.fd_write(new Uint8Array(bytes));
      opened.fd_obj?.fd_close();
      return opened;
    }

    it("moves a closed output through the proxy and keeps its bytes readable at the new name", async () => {
      const mount = makeMount({ proxyClient: proxy.client });
      const fd = await preopen(mount);
      createClosedOutput(fd, "staged.bin", [1, 2, 3]);

      expect(fd.renameFile("staged.bin", "final.bin")).toBe(wasi.ERRNO_SUCCESS);
      expect(proxy.moved).toEqual([["/work/staged.bin", "/work/final.bin"]]);
      expect(proxy.unlinked).toEqual([]);
      expect(mount.contents.has("staged.bin")).toBe(false);
      const reopened = fd.path_open(0, "final.bin", 0, 0n, 0n, 0);
      expect(reopened.ret).toBe(wasi.ERRNO_SUCCESS);
      expect(reopened.fd_obj?.fd_read(8).data).toEqual(new Uint8Array([1, 2, 3]));
    });

    it("moves into a directory that already exists", async () => {
      const mount = makeMount({ proxyClient: proxy.client });
      const fd = await preopen(mount);
      fd.path_create_directory("out");
      createClosedOutput(fd, "staged.bin", [9]);

      expect(fd.renameFile("staged.bin", "out/final.bin")).toBe(wasi.ERRNO_SUCCESS);
      expect(proxy.moved).toEqual([["/work/staged.bin", "/work/out/final.bin"]]);
    });

    it.each([
      { errno: wasi.ERRNO_BUSY, name: "a file with an open fd", oldPath: "open.bin", newPath: "final.bin" },
      { errno: wasi.ERRNO_EXIST, name: "an existing destination", oldPath: "staged.bin", newPath: "taken.bin" },
      { errno: wasi.ERRNO_NOENT, name: "a missing source", oldPath: "gone.bin", newPath: "final.bin" },
      {
        errno: wasi.ERRNO_NOENT,
        name: "a missing destination directory",
        oldPath: "staged.bin",
        newPath: "no/final.bin",
      },
      { errno: wasi.ERRNO_BUSY, name: "a directory", oldPath: "dir", newPath: "final" },
      { errno: wasi.ERRNO_NOTCAPABLE, name: "an absolute path", oldPath: "staged.bin", newPath: "/final.bin" },
    ])("refuses $name without touching OPFS", async ({ errno, oldPath, newPath }) => {
      const mount = makeMount({ proxyClient: proxy.client });
      const fd = await preopen(mount);
      createClosedOutput(fd, "staged.bin", [1]);
      createClosedOutput(fd, "taken.bin", [2]);
      fd.path_open(0, "open.bin", wasi.OFLAGS_CREAT, wasi.RIGHTS_FD_WRITE, 0n, 0);
      fd.path_create_directory("dir");

      expect(fd.renameFile(oldPath, newPath)).toBe(errno);
      expect(proxy.moved).toEqual([]);
      expect(mount.contents.has(oldPath)).toBe(oldPath !== "gone.bin");
    });

    it("refuses a read-only root", async () => {
      const readOnly = makeMount({ proxyClient: proxy.client, writableRoots: [] });
      expect((await preopen(readOnly)).renameFile("a.bin", "b.bin")).toBe(wasi.ERRNO_ROFS);
    });

    it("leaves the file in place and usable when the proxy move fails", async () => {
      const mount = makeMount({ proxyClient: proxy.client });
      const fd = await preopen(mount);
      createClosedOutput(fd, "staged.bin", [5, 6]);
      proxy.setMoveError(new OpfsProxyError("move unsupported", wasi.ERRNO_NOTSUP));

      expect(fd.renameFile("staged.bin", "final.bin")).toBe(wasi.ERRNO_NOTSUP);
      expect(mount.contents.has("final.bin")).toBe(false);
      const reopened = fd.path_open(0, "staged.bin", 0, 0n, 0n, 0);
      expect(reopened.fd_obj?.fd_read(8).data).toEqual(new Uint8Array([5, 6]));
    });
  });

  it("reports the right errno for unlink edge cases", async () => {
    const mount = makeMount({ proxyClient: proxy.client });
    const fd = await preopen(mount);
    fd.path_create_directory("dir");

    expect(fd.path_unlink_file("/abs")).toBe(wasi.ERRNO_NOTCAPABLE);
    expect(fd.path_unlink_file("gone.bin")).toBe(wasi.ERRNO_NOENT);
    expect(fd.path_unlink_file("dir")).toBe(wasi.ERRNO_ISDIR);
    expect(fd.path_unlink("/abs")).toEqual({ inode_obj: null, ret: wasi.ERRNO_NOTCAPABLE });

    const readOnly = makeMount({ proxyClient: proxy.client, writableRoots: [] });
    expect((await preopen(readOnly)).path_unlink("x.bin")).toEqual({ inode_obj: null, ret: wasi.ERRNO_ROFS });
  });

  it("removes only empty directories", async () => {
    const mount = makeMount({ proxyClient: proxy.client });
    const fd = await preopen(mount);
    fd.path_create_directory("empty");
    fd.path_create_directory("full");
    fd.path_open(0, "full/out.bin", wasi.OFLAGS_CREAT, wasi.RIGHTS_FD_WRITE, 0n, 0);

    expect(fd.path_remove_directory("/abs")).toBe(wasi.ERRNO_NOTCAPABLE);
    expect(fd.path_remove_directory("missing")).toBe(wasi.ERRNO_NOTDIR);
    expect(fd.path_remove_directory("full")).toBe(wasi.ERRNO_NOTEMPTY);
    expect(fd.path_remove_directory("empty")).toBe(wasi.ERRNO_SUCCESS);
    expect(mount.contents.has("empty")).toBe(false);
  });
});

/** An adapter over a byte array, as an input file has: no idle pool, no lazy open. */
function makeMemoryFile(initial: number[] = []) {
  let bytes = Uint8Array.from(initial);
  const file = {
    close: vi.fn(),
    flush: vi.fn(),
    readAt: vi.fn((offset: number | bigint, dst: Uint8Array) => {
      const chunk = bytes.subarray(Number(offset), Number(offset) + dst.byteLength);
      dst.set(chunk);
      return chunk.byteLength;
    }),
    size: vi.fn(() => bytes.byteLength),
    truncate: vi.fn((size: number) => {
      const next = new Uint8Array(size);
      next.set(bytes.subarray(0, size));
      bytes = next;
    }),
    writeAt: vi.fn((offset: number | bigint, data: Uint8Array) => {
      const start = Number(offset);
      const next = new Uint8Array(Math.max(bytes.byteLength, start + data.byteLength));
      next.set(bytes);
      next.set(data, start);
      bytes = next;
      return data.byteLength;
    }),
  } satisfies RandomAccessFileLike;
  return { bytes: () => [...bytes], file };
}

/** Builds the fds of one `/work` mount that holds `entries`. */
async function buildMount({
  entries = {},
  overrides = {},
  writableRoots,
}: {
  entries?: Record<string, wasiShim.Inode>;
  overrides?: Partial<Parameters<typeof buildBrowserOpfsWasiFds>[0]>;
  writableRoots?: string[];
} = {}) {
  const mount = makeMount({
    contents: new Map(Object.entries(entries)),
    proxyClient: proxy.client,
    ...(writableRoots ? { writableRoots } : {}),
  });
  const { result } = await build({ mountCache: makeMountCache({ "/work": mount }), ...overrides });
  const fd = result.fds[3];
  if (!fd) throw new Error("build must return a mount preopen");
  return { fd: fd as PreopenLike, mount, result };
}

const createOutput = (fd: PreopenLike, name: string) =>
  fd.path_open(0, name, wasi.OFLAGS_CREAT, wasi.RIGHTS_FD_WRITE, 0n, 0);

describe("fd build details", () => {
  const preopenName = (fd: wasiShim.Fd | undefined) =>
    new TextDecoder().decode(fd?.fd_prestat_get().prestat?.inner.pr_name);

  it("names the preopens after the mount path and the guest cwd", async () => {
    const { result } = await buildMount();
    expect(preopenName(result.fds[3])).toBe("/work");
    expect(preopenName(result.fds[4])).toBe(".");
  });

  it("traces each step of a build that is not virtual-only", async () => {
    const mountCache = makeMountCache({ "/work": makeMount({ proxyClient: proxy.client }) });
    const acquire = vi.spyOn(mountCache, "acquire");
    await build({ mountCache });
    expect(acquire).toHaveBeenCalledWith(expect.objectContaining({ virtualOnly: false }));
    expect(trace).toEqual([
      "[browser-opfs] build fds enter mounts=1 virtualOnly=false virtualFiles=count=0",
      "[browser-opfs] mount acquire start path=/work",
      "[browser-opfs] mount acquire done path=/work",
      "[browser-opfs] mount virtual files start path=/work count=0",
      "[browser-opfs] mount virtual files done path=/work mounted=0",
      "[browser-opfs] mount startRun done path=/work",
      "[browser-opfs] build fds leave fds=5 mounts=1",
    ]);
  });

  it("says how to provide a missing directory handle", async () => {
    await expect(build({ mountHandles: {} })).rejects.toThrow(
      "No directory handle provided for runtime mount /work. Provide options.mountHandles or runOptions.mountHandles.",
    );
  });

  it("needs no trace sink", async () => {
    const { result } = await buildMount({ overrides: { trace: undefined, virtualOnlyMounts: true } });
    expect(result.fds).toHaveLength(5);
  });

  it("reports the original failure without a trace sink when every cleanup fails too", async () => {
    const primary = new Error("mount acquisition failed");
    const first = makeMount({ proxyClient: proxy.client });
    vi.spyOn(first, "finishRun")
      .mockImplementationOnce(() => undefined)
      .mockImplementation(() => {
        throw new Error("mount cleanup failed");
      });
    const close = vi.fn(() => {
      throw new Error("close cleanup failed");
    });
    await expect(
      build({
        mountCache: makeMountCache({ "/work": first }, (path) => {
          if (path === "/cache") throw primary;
        }),
        mountHandles: { "/cache": directoryHandle, "/work": directoryHandle },
        runCloseables: [{ close }],
        runtimeMounts: ["/work", "/cache"],
        trace: undefined,
      }),
    ).rejects.toBe(primary);
    expect(close).toHaveBeenCalledOnce();
  });
});

describe("mount path operations", () => {
  const readOnlyInode = () => new WasiRandomAccessFileInode(makeMemoryFile([1]).file, { readonly: true });

  it("creates a directory when an open asks for one", async () => {
    const { fd, mount } = await buildMount();
    const opened = fd.path_open(0, "made", wasi.OFLAGS_CREAT | wasi.OFLAGS_DIRECTORY, 0n, 0n, 0);
    expect(opened.ret).toBe(wasi.ERRNO_SUCCESS);
    expect(opened.fd_obj).toBeInstanceOf(wasiShim.OpenDirectory);
    expect(mount.contents.get("made")).toBeInstanceOf(wasiShim.Directory);
  });

  it("does not trace an open that works", async () => {
    const { fd } = await buildMount({ entries: { "in.bin": new wasiShim.File([1]) } });
    trace.length = 0;
    expect(fd.path_open(0, "in.bin", 0, 0n, 0n, 0).ret).toBe(wasi.ERRNO_SUCCESS);
    expect(trace).toEqual([]);
  });

  it("opens an output's proxy file as writable", async () => {
    const { fd } = await buildMount();
    createOutput(fd, "out.bin").fd_obj?.fd_write(new Uint8Array([1]));
    expect(proxy.mocks.open).toHaveBeenCalledWith("/work/out.bin", { create: true, oflags: 0, writable: true });
  });

  it("returns errnos without a trace sink", async () => {
    const { fd } = await buildMount({ entries: { "ro.bin": readOnlyInode() }, overrides: { trace: undefined } });
    expect(fd.path_open(0, "ro.bin", 0, wasi.RIGHTS_FD_WRITE, 0n, 0).ret).toBe(wasi.ERRNO_PERM);
    expect(fd.path_open(0, "missing.bin", 0, 0n, 0n, 0).ret).toBe(wasi.ERRNO_NOENT);
    expect(fd.path_open(0, "missing/out.bin", wasi.OFLAGS_CREAT, 0n, 0n, 0).ret).toBe(wasi.ERRNO_NOENT);

    createOutput(fd, "out.bin").fd_obj?.fd_close();
    proxy.setMoveError(new Error("move failed"));
    expect(fd.renameFile("out.bin", "final.bin")).toBe(wasi.ERRNO_IO);
    proxy.setUnlinkError(new Error("unlink failed"));
    expect(fd.path_unlink("out.bin").ret).toBe(wasi.ERRNO_SUCCESS);
  });

  it("reports a NUL in a path as invalid", async () => {
    const { fd } = await buildMount();
    expect(fd.path_create_directory("a\0b")).toBe(wasi.ERRNO_INVAL);
    expect(fd.path_link("a\0b", new wasiShim.File([]), false)).toBe(wasi.ERRNO_INVAL);
    expect(fd.path_unlink("a\0b")).toEqual({ inode_obj: null, ret: wasi.ERRNO_INVAL });
  });

  it("refuses to create a directory over a file or in a missing directory", async () => {
    const file = new wasiShim.File([1]);
    const { fd, mount } = await buildMount({ entries: { "in.bin": file } });
    expect(fd.path_create_directory("in.bin")).toBe(wasi.ERRNO_EXIST);
    expect(mount.contents.get("in.bin")).toBe(file);
    expect(fd.path_create_directory("missing/dir")).toBe(wasi.ERRNO_NOENT);
  });

  it("reports a missing file as missing even under a read-only root", async () => {
    const { fd } = await buildMount({ writableRoots: [] });
    expect(fd.path_unlink_file("gone.bin")).toBe(wasi.ERRNO_NOENT);
  });
});

describe("unlink", () => {
  it("does not touch OPFS for a path with no entry", async () => {
    const { fd } = await buildMount();
    expect(fd.path_unlink("gone.bin")).toEqual({ inode_obj: null, ret: wasi.ERRNO_NOENT });
    expect(proxy.mocks.unlink).not.toHaveBeenCalled();
  });

  it("traces an OPFS removal that fails, unless OPFS never had the entry", async () => {
    const { fd } = await buildMount();
    for (const name of ["a.bin", "b.bin", "c.bin"]) createOutput(fd, name);
    trace.length = 0;

    proxy.setUnlinkError(new OpfsProxyError("no entry", wasi.ERRNO_NOENT));
    expect(fd.path_unlink("a.bin").ret).toBe(wasi.ERRNO_SUCCESS);
    expect(trace).toEqual([]);

    proxy.setUnlinkError(new OpfsProxyError("busy", wasi.ERRNO_BUSY));
    expect(fd.path_unlink("b.bin").ret).toBe(wasi.ERRNO_SUCCESS);
    proxy.setUnlinkError(new Error("unknown"));
    expect(fd.path_unlink("c.bin").ret).toBe(wasi.ERRNO_SUCCESS);
    expect(trace).toEqual([
      `[browser-opfs] path unlink failed path=b.bin errno=${wasi.ERRNO_BUSY}`,
      `[browser-opfs] path unlink failed path=c.bin errno=${wasi.ERRNO_IO}`,
    ]);
  });

  it("opens the handle of a file with an open fd first, so OPFS removes it when that fd closes", async () => {
    const { fd } = await buildMount();
    const opened = createOutput(fd, "temp.bin");
    expect(proxy.mocks.open).not.toHaveBeenCalled();

    expect(fd.path_unlink_file("temp.bin")).toBe(wasi.ERRNO_SUCCESS);

    expect(proxy.mocks.open).toHaveBeenCalledOnce();
    expect(proxy.events).toEqual(["unlink"]);
    expect(opened.fd_obj?.fd_write(new Uint8Array([1])).ret).toBe(wasi.ERRNO_SUCCESS);
  });

  it("closes and removes a file that has no idle pool", async () => {
    const { file } = makeMemoryFile([1]);
    const { fd, mount } = await buildMount({ entries: { "in.bin": new WasiRandomAccessFileInode(file) } });
    expect(fd.path_unlink_file("in.bin")).toBe(wasi.ERRNO_SUCCESS);
    expect(file.close).toHaveBeenCalledOnce();
    expect(mount.contents.has("in.bin")).toBe(false);
    expect(proxy.unlinked).toEqual(["/work/in.bin"]);
  });
});

describe("rename", () => {
  it("closes the parked handle before the move and opens the moved file without creating it", async () => {
    const { fd } = await buildMount();
    const opened = createOutput(fd, "staged.bin");
    opened.fd_obj?.fd_write(new Uint8Array([1, 2]));
    opened.fd_obj?.fd_close();
    proxy.mocks.move.mockImplementationOnce((from, to) => {
      proxy.events.push("move");
      proxy.files.set(to, proxy.files.get(from) ?? new Uint8Array(0));
      proxy.files.delete(from);
    });

    expect(fd.renameFile("staged.bin", "final.bin")).toBe(wasi.ERRNO_SUCCESS);
    expect(proxy.events).toEqual(["close", "move"]);

    expect(fd.path_open(0, "final.bin", 0, 0n, 0n, 0).fd_obj?.fd_read(8).data).toEqual(new Uint8Array([1, 2]));
    expect(proxy.mocks.open).toHaveBeenLastCalledWith("/work/final.bin", { create: false, oflags: 0, writable: true });
  });

  it("moves an output that has no idle pool", async () => {
    const { file } = makeMemoryFile([1]);
    const { fd } = await buildMount({
      entries: { "staged.bin": new WasiRandomAccessFileInode(file, { closeOnLastFdClose: true }) },
    });
    expect(fd.renameFile("staged.bin", "final.bin")).toBe(wasi.ERRNO_SUCCESS);
    expect(file.close).toHaveBeenCalledOnce();
    expect(proxy.moved).toEqual([["/work/staged.bin", "/work/final.bin"]]);
  });

  it("refuses to move an input, whose handle stays open for the whole run", async () => {
    const { fd } = await buildMount({
      entries: { "in.bin": new WasiRandomAccessFileInode(makeMemoryFile([1]).file) },
    });
    expect(fd.renameFile("in.bin", "final.bin")).toBe(wasi.ERRNO_BUSY);
    expect(proxy.moved).toEqual([]);
  });

  it("needs both ends of the move to be writable", async () => {
    const output = () => new WasiRandomAccessFileInode(makeMemoryFile([1]).file, { closeOnLastFdClose: true });
    const { fd } = await buildMount({
      entries: { "in.bin": output(), out: new wasiShim.Directory(new Map([["a.bin", output()]])) },
      writableRoots: ["/work/out"],
    });
    expect(fd.renameFile("in.bin", "out/b.bin")).toBe(wasi.ERRNO_ROFS);
    expect(fd.renameFile("out/a.bin", "b.bin")).toBe(wasi.ERRNO_ROFS);
    expect(proxy.moved).toEqual([]);
    expect(fd.renameFile("out/a.bin", "out/b.bin")).toBe(wasi.ERRNO_SUCCESS);
  });

  it("traces a move that fails", async () => {
    const { fd } = await buildMount();
    createOutput(fd, "staged.bin").fd_obj?.fd_close();
    trace.length = 0;
    proxy.setMoveError(new OpfsProxyError("move unsupported", wasi.ERRNO_NOTSUP));
    fd.renameFile("staged.bin", "final.bin");
    expect(trace).toEqual([`[browser-opfs] path move failed from=staged.bin to=final.bin errno=${wasi.ERRNO_NOTSUP}`]);
  });
});

describe("link", () => {
  it("refuses the mount root and a missing directory", async () => {
    const { fd } = await buildMount();
    const inode = new wasiShim.File([1]);
    expect(fd.path_link(".", inode, false)).toBe(wasi.ERRNO_INVAL);
    expect(fd.path_link("missing/in.bin", inode, false)).toBe(wasi.ERRNO_NOENT);
  });

  it.each([
    { existing: () => new wasiShim.File([9]), name: "an in-memory file" },
    {
      existing: () => new WasiRandomAccessFileInode(makeMemoryFile([9]).file, { readonly: true }),
      name: "a read-only file",
    },
  ])("replaces $name instead of copying into it", async ({ existing }) => {
    const { fd, mount } = await buildMount({ entries: { "in.bin": existing() } });
    const inode = new wasiShim.File([1]);
    expect(fd.path_link("in.bin", inode, false)).toBe(wasi.ERRNO_SUCCESS);
    expect(mount.contents.get("in.bin")).toBe(inode);
  });

  it("leaves only the source's bytes, flushed, in a longer target", async () => {
    const target = makeMemoryFile([1, 2, 3, 4]);
    const inode = new WasiRandomAccessFileInode(target.file);
    const { fd, mount } = await buildMount({ entries: { "out.bin": inode } });

    expect(fd.path_link("out.bin", new wasiShim.File([5, 6]), false)).toBe(wasi.ERRNO_SUCCESS);
    expect(target.bytes()).toEqual([5, 6]);
    expect(target.file.flush).toHaveBeenCalledOnce();

    const source = new WasiRandomAccessFileInode(makeMemoryFile([7]).file);
    expect(fd.path_link("out.bin", source, false)).toBe(wasi.ERRNO_SUCCESS);
    expect(target.bytes()).toEqual([7]);
    expect(target.file.flush).toHaveBeenCalledTimes(2);
    expect(mount.contents.get("out.bin")).toBe(inode);
  });

  it("does not rewrite a file linked onto itself", async () => {
    const { bytes, file } = makeMemoryFile([1, 2]);
    const inode = new WasiRandomAccessFileInode(file);
    const { fd } = await buildMount({ entries: { "out.bin": inode } });
    expect(fd.path_link("out.bin", inode, false)).toBe(wasi.ERRNO_SUCCESS);
    expect(file.truncate).not.toHaveBeenCalled();
    expect(file.writeAt).not.toHaveBeenCalled();
    expect(bytes()).toEqual([1, 2]);
  });

  /** Links a source with a scripted `readAt` onto an empty output. `reads` lists each requested range. */
  async function linkScriptedSource(size: number, results: number[]) {
    const reads: Array<{ length: number; offset: number }> = [];
    const source = makeMemoryFile();
    source.file.size.mockReturnValue(size);
    source.file.readAt.mockImplementation((offset, dst) => {
      const result = results[reads.length];
      if (result === undefined) throw new Error("the copy must not read again");
      reads.push({ length: dst.byteLength, offset: Number(offset) });
      dst.fill(reads.length);
      return result;
    });
    const target = makeMemoryFile();
    const { fd } = await buildMount({ entries: { "out.bin": new WasiRandomAccessFileInode(target.file) } });
    expect(fd.path_link("out.bin", new WasiRandomAccessFileInode(source.file), false)).toBe(wasi.ERRNO_SUCCESS);
    return { reads, target };
  }

  it("continues after a short read and never asks for bytes past the source's size", async () => {
    const { reads, target } = await linkScriptedSource(5, [2, 3]);
    expect(reads).toEqual([
      { length: 5, offset: 0 },
      { length: 3, offset: 2 },
    ]);
    expect(target.bytes()).toEqual([1, 1, 2, 2, 2]);
  });

  it.each([0, -29])("stops when a read returns %d", async (result) => {
    const { target } = await linkScriptedSource(3, [1, result]);
    expect(target.bytes()).toEqual([1, 0, 0]);
    expect(target.file.writeAt).toHaveBeenCalledOnce();
    expect(target.file.flush).toHaveBeenCalledOnce();
  });
});
