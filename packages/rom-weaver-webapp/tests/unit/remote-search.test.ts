// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { listRemoteFiles, type RemoteEntry } from "../../src/lib/remote/remote-directory.ts";
import {
  cancelRemoteIndexScan,
  readRemoteIndex,
  resetRemoteIndex,
  scanRemoteIndex,
} from "../../src/lib/remote/remote-index.ts";
import { readRemoteKeptLookup, rememberRemoteKept } from "../../src/lib/remote/remote-kept.ts";
import { saveRemoteServer } from "../../src/lib/remote/remote-server.ts";
import {
  isServerFileName,
  matchRemoteGame,
  matchRemotePatches,
  searchRemoteFiles,
} from "../../src/public/react/remote-search.ts";

const file = (path: string, details: Partial<RemoteEntry> = {}): RemoteEntry => ({
  etag: null,
  kind: "file",
  modifiedAt: null,
  name: path.split("/").at(-1) ?? "",
  path,
  size: 3,
  url: `https://host.example/roms/${path}`,
  ...details,
});

const davListing = (folder: string, files: string[], folders: string[] = []) =>
  `<d:multistatus xmlns:d="DAV:">${[
    ...files.map((name) => `<d:response><d:href>${folder}${name}</d:href></d:response>`),
    ...folders.map(
      (name) =>
        `<d:response><d:href>${folder}${name}/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>`,
    ),
  ].join("")}</d:multistatus>`;

/** Answers each request by its path, so folders read side by side get their own listing. */
const serve = (pages: Record<string, string | number>) => {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const page = pages[new URL(String(input)).pathname] ?? 404;
    return typeof page === "number" ? new Response("", { status: page }) : new Response(page, { status: 207 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

const webdav = { kind: "webdav", rootUrl: "https://host.example/roms/" } as const;

afterEach(() => {
  resetRemoteIndex();
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("listRemoteFiles", () => {
  it("walks every folder and counts the ones the server will not list", async () => {
    serve({
      "/roms/": davListing("/roms/", ["b.nes"], ["snes", "private"]),
      "/roms/private/": 403,
      "/roms/snes/": davListing("/roms/snes/", [], ["hacks"]),
      "/roms/snes/hacks/": davListing("/roms/snes/hacks/", ["a.sfc"]),
    });
    const onProgress = vi.fn();

    const tree = await listRemoteFiles(webdav, { onProgress });

    expect(tree.files.map((entry) => entry.path)).toEqual(["snes/hacks/a.sfc", "b.nes"]);
    expect(tree).toMatchObject({ folders: 3, skipped: 1, truncated: false });
    expect(onProgress).toHaveBeenLastCalledWith({ files: 2, folders: 3 });
  });

  it("fails when the sign-in is refused below the first folder", async () => {
    serve({ "/roms/": davListing("/roms/", [], ["snes"]), "/roms/snes/": 401 });

    await expect(listRemoteFiles(webdav)).rejects.toMatchObject({ status: 401 });
  });

  it("reads a bucket's keys at once, without folder markers or keys that leave the bucket", async () => {
    const keys = ["snes/", "snes/A.sfc", "../x.sfc", "B.nes"];
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(
          `<ListBucketResult>${keys.map((key) => `<Contents><Key>${key}</Key><Size>4</Size></Contents>`).join("")}` +
            "<IsTruncated>false</IsTruncated></ListBucketResult>",
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const tree = await listRemoteFiles({ kind: "s3", rootUrl: "https://s3.example/bucket" });

    expect(tree.files.map((entry) => entry.path)).toEqual(["snes/A.sfc", "B.nes"]);
    expect(String(fetchMock.mock.calls[0]?.[0])).not.toContain("delimiter");
  });
});

describe("the server index", () => {
  it("is read for the saved server and dropped when the server changes", async () => {
    serve({ "/roms/": davListing("/roms/", ["a.nes"]) });
    saveRemoteServer({ ...webdav, username: "" });

    await scanRemoteIndex();

    expect(readRemoteIndex()).toMatchObject({ status: "ready" });
    expect(readRemoteIndex().files?.map((entry) => entry.name)).toEqual(["a.nes"]);
    saveRemoteServer(null);
    expect(readRemoteIndex()).toMatchObject({ files: null, status: "idle" });
  });

  it("goes back to waiting when a first read is cancelled", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockReturnValue(new Promise(() => undefined)));
    saveRemoteServer({ ...webdav, username: "" });

    void scanRemoteIndex();
    expect(readRemoteIndex().status).toBe("scanning");
    cancelRemoteIndexScan();

    expect(readRemoteIndex()).toMatchObject({ files: null, status: "idle" });
  });
});

describe("searching names", () => {
  const files = [
    file("psx/Metal Gear Solid (USA) (Disc 1).chd"),
    file("psx/Metal Gear Solid (Europe) (Disc 1).chd"),
    file("psx/Metal Gear Solid (USA) (Disc 1).cue"),
    file("gb/Tetris (World).gb"),
    file("nes/Tetris (USA).nes"),
    file("nes/Contra.zip"),
  ];
  const paths = (found: RemoteEntry[]) => found.map((entry) => entry.path);

  it("finds files by every word typed, in the name before the folder", () => {
    expect(paths(searchRemoteFiles(files, "metal usa"))).toEqual([
      "psx/Metal Gear Solid (USA) (Disc 1).chd",
      "psx/Metal Gear Solid (USA) (Disc 1).cue",
    ]);
    expect(paths(searchRemoteFiles([...files, file("misc/psx notes.zip")], "psx"))[0]).toBe("misc/psx notes.zip");
    expect(searchRemoteFiles(files, "--")).toEqual([]);
  });

  it("names a release's files, and leaves out other releases, systems, and unplayable files", () => {
    const releases = ["Metal Gear Solid (USA) (Disc 1)"];
    expect(paths(matchRemoteGame(files, { releases, title: releases[0] as string }))).toEqual([
      "psx/Metal Gear Solid (USA) (Disc 1).chd",
    ]);
    expect(paths(matchRemoteGame(files, { platform: "Nintendo Entertainment System", title: "Tetris" }))).toEqual([
      "nes/Tetris (USA).nes",
    ]);
    // A file named after the title alone stands in when no release is named.
    expect(paths(matchRemoteGame(files, { releases: ["Contra (USA)"], title: "Contra (USA)" }))).toEqual([
      "nes/Contra.zip",
    ]);
    expect(matchRemoteGame(files, { releases: ["Tetris (Japan)"], title: "Tetris (Japan)" })).toEqual([]);
  });
});

describe("kept server files", () => {
  const entry = file("a.nes", { etag: '"1"' });
  const gameId = "a".repeat(40);

  it("points at the kept ROM only while the file and the copy are unchanged", () => {
    rememberRemoteKept(entry, gameId);

    const kept = readRemoteKeptLookup(new Map([[gameId, 3]]));
    expect(kept(entry)).toBe(gameId);
    expect(kept({ ...entry, etag: '"2"' })).toBeUndefined();
    expect(kept({ ...entry, size: 4 })).toBeUndefined();
    expect(readRemoteKeptLookup(new Map())(entry)).toBeUndefined();
    // Another file of the same game, such as its archive, took the copy's place.
    expect(readRemoteKeptLookup(new Map([[gameId, 5]]))(entry)).toBeUndefined();
  });

  it("forgets every address with the server", () => {
    rememberRemoteKept(entry, gameId);

    saveRemoteServer(null);

    expect(localStorage.length).toBe(0);
  });

  it("remembers nothing for a listing that could not show a change", () => {
    rememberRemoteKept(file("a.nes"), gameId);

    expect(localStorage.length).toBe(0);
  });
});

describe("patches on a server", () => {
  it("matches a trailing article in file and folder names, as No-Intro writes it", () => {
    const title = "The Legend of Zelda - A Link to the Past";
    const patches = [
      file("patches/Legend of Zelda, The - A Link to the Past - Redux.ips"),
      file("patches/Legend of Zelda, The - A Link to the Past.ips.zip"),
      file("Legend of Zelda, The - A Link to the Past/redux.bps"),
    ];
    expect(matchRemotePatches(patches, { title })).toEqual(patches);
    expect(
      matchRemotePatches([file("patches/Legend of Zelda, The.ips.zip")], { title: "Legend of Zelda, The" }),
    ).toHaveLength(1);
    const rom = file("snes/Legend of Zelda, The - A Link to the Past.sfc");
    const release = "Legend of Zelda, The - A Link to the Past (USA)";
    expect(matchRemoteGame([rom], { releases: [release], title: release })).toEqual([rom]);
  });

  it("lists ROMs and patches, but no file that needs companions", () => {
    const listed = ["a.nes", "a.bps", "a.bps.zip", "a.rar", "disc.cue", "notes.txt"].filter(isServerFileName);

    expect(listed).toEqual(["a.nes", "a.bps", "a.bps.zip", "a.rar"]);
  });

  it("finds a game's patches by its title in the name or folder, and leaves out its sequels", () => {
    const files = [
      file("patches/Metal Gear Solid - undub.ppf"),
      file("Metal Gear Solid/translation.bps"),
      file("patches/Metal Gear Solid 2 - undub.ppf"),
      file("psx/Metal Gear Solid (USA).chd"),
      file("patches/Contra.ips"),
    ];

    expect(matchRemotePatches(files, { title: "Metal Gear Solid (USA)" }).map((match) => match.path)).toEqual([
      "patches/Metal Gear Solid - undub.ppf",
      "Metal Gear Solid/translation.bps",
    ]);
  });
});
