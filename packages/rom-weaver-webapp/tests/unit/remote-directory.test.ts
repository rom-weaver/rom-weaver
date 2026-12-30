// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { listRemoteFolder, writeRemoteFile } from "../../src/lib/remote/remote-directory.ts";

const respond = (...bodies: string[]) => {
  const fetchMock = vi.fn<typeof fetch>();
  for (const body of bodies) fetchMock.mockResolvedValueOnce(new Response(body, { status: 207 }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

const davResponse = (href: string, props = "") =>
  `<d:response><d:href>${href}</d:href><d:propstat><d:prop>${props}</d:prop></d:propstat></d:response>`;

afterEach(() => vi.unstubAllGlobals());

describe("listRemoteFolder", () => {
  it("lists a WebDAV folder without the folder itself or anything outside it", async () => {
    const collection = "<d:resourcetype><d:collection/></d:resourcetype>";
    const fetchMock = respond(
      `<d:multistatus xmlns:d="DAV:">${davResponse("/dav/roms/", collection)}${davResponse(
        "/dav/roms/Game%20A.sfc",
        "<d:getcontentlength>512</d:getcontentlength><d:getetag>&quot;a1&quot;</d:getetag>",
      )}${davResponse("/dav/roms/gba/", collection)}${davResponse("/dav/other.sfc")}${davResponse(
        "https://elsewhere.example/dav/roms/x.sfc",
      )}</d:multistatus>`,
    );

    const entries = await listRemoteFolder({
      authorization: "Basic dXNlcjpwYXNz",
      kind: "webdav",
      rootUrl: "https://host.example/dav/roms",
    });

    expect(entries.map(({ kind, path, size, etag }) => ({ etag, kind, path, size }))).toEqual([
      { etag: null, kind: "folder", path: "gba/", size: null },
      { etag: '"a1"', kind: "file", path: "Game A.sfc", size: 512 },
    ]);
    expect(entries[1]?.url).toBe("https://host.example/dav/roms/Game%20A.sfc");
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.method).toBe("PROPFIND");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Basic dXNlcjpwYXNz");
  });

  it("follows S3 continuation tokens and keeps the folder prefix", async () => {
    const fetchMock = respond(
      "<ListBucketResult><CommonPrefixes><Prefix>snes/hacks/</Prefix></CommonPrefixes>" +
        "<IsTruncated>true</IsTruncated><NextContinuationToken>next</NextContinuationToken></ListBucketResult>",
      "<ListBucketResult><Contents><Key>snes/A #1.sfc</Key><Size>4</Size></Contents>" +
        "<IsTruncated>false</IsTruncated></ListBucketResult>",
    );

    const entries = await listRemoteFolder({ kind: "s3", rootUrl: "https://s3.example/bucket" }, "snes/");

    expect(entries.map((entry) => entry.path)).toEqual(["snes/hacks/", "snes/A #1.sfc"]);
    expect(entries[1]?.url).toBe("https://s3.example/bucket/snes/A%20%231.sfc");
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("continuation-token=next");
  });

  it("reads files and folders from an HTTP index page", async () => {
    respond(
      '<a href="../">Parent</a><a href="?C=M;O=D">Sort</a><a href="nes/">nes/</a>' +
        '<a href="/roms/B.nes">B.nes</a><a href="https://elsewhere.example/roms/C.nes">C.nes</a>',
    );

    const entries = await listRemoteFolder({ kind: "http-index", rootUrl: "https://host.example/roms/" });

    expect(entries.map((entry) => entry.path)).toEqual(["nes/", "B.nes"]);
  });

  it("reports a host that blocks the request", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValue(new TypeError("Failed to fetch")));

    await expect(listRemoteFolder({ kind: "webdav", rootUrl: "https://host.example/" })).rejects.toMatchObject({
      kind: "blocked",
    });
  });
});

describe("writeRemoteFile", () => {
  const source = { authorization: "Basic dXNlcjpwYXNz", kind: "webdav" as const, rootUrl: "https://host.example/dav" };

  it("puts the file inside the folder, whatever its name holds", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    await writeRemoteFile(source, { data: new Blob(["x"]), name: "../A #1.srm", path: "saves/" });

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("https://host.example/dav/saves/..-A%20%231.srm");
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("PUT");
  });

  it("refuses a server it cannot write to and a folder outside the root", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      writeRemoteFile({ ...source, kind: "s3" }, { data: new Blob(), name: "a.srm", path: "" }),
    ).rejects.toThrow("WebDAV");
    await expect(writeRemoteFile(source, { data: new Blob(), name: "a.srm", path: "../" })).rejects.toThrow(
      "Invalid folder path.",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
