// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import {
  readRemoteSaveFolder,
  readRemoteServer,
  rememberRemoteSaveFolder,
  saveRemoteServer,
} from "../../src/lib/remote/remote-server.ts";

const preset = { kind: "webdav", rootUrl: "https://host.example/dav/", username: "me" } as const;
const own = { kind: "s3", rootUrl: "https://bucket.example/", username: "" } as const;

describe("a server preset by the host", () => {
  afterEach(() => {
    globalThis.ROM_WEAVER_HOST_SERVER = undefined;
    localStorage.clear();
    sessionStorage.clear();
  });

  it("is used until the visitor chooses their own", () => {
    globalThis.ROM_WEAVER_HOST_SERVER = preset;
    expect(readRemoteServer()).toEqual(preset);
    saveRemoteServer(own);
    expect(readRemoteServer()).toEqual(own);
  });

  it("stays forgotten", () => {
    globalThis.ROM_WEAVER_HOST_SERVER = preset;
    saveRemoteServer(null);
    expect(readRemoteServer()).toBeNull();
  });

  it("keeps following the host when only the password is typed", () => {
    globalThis.ROM_WEAVER_HOST_SERVER = preset;
    saveRemoteServer(preset, "secret");
    globalThis.ROM_WEAVER_HOST_SERVER = { ...preset, rootUrl: "https://host.example/moved/" };
    expect(readRemoteServer()?.rootUrl).toBe("https://host.example/moved/");
  });

  it("reads a path as the app's own host", () => {
    globalThis.ROM_WEAVER_HOST_SERVER = { ...preset, rootUrl: "/rom-weaver/storage/" };
    expect(readRemoteServer()?.rootUrl).toBe(`${window.location.origin}/rom-weaver/storage/`);
    globalThis.ROM_WEAVER_HOST_SERVER = { ...preset, rootUrl: "//elsewhere.example/" };
    expect(readRemoteServer()).toBeNull();
  });

  it("starts saves in the host's folder until the visitor saves elsewhere", () => {
    globalThis.ROM_WEAVER_HOST_SERVER = { ...preset, saveFolder: "saves/" };
    expect(readRemoteSaveFolder(preset)).toBe("saves/");
    expect(readRemoteSaveFolder(own)).toBe("");
    rememberRemoteSaveFolder(preset, "");
    expect(readRemoteSaveFolder(preset)).toBe("");
  });

  it("is ignored when it is not a usable address", () => {
    globalThis.ROM_WEAVER_HOST_SERVER = { ...preset, rootUrl: "https://me:secret@host.example/" };
    expect(readRemoteServer()).toBeNull();
  });
});
