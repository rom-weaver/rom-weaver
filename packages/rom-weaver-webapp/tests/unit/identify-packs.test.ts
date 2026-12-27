// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildPackFilter,
  encodeChecksumRouter,
  parseChecksumRouter,
  routeChecksums,
} from "../../src/lib/identify/checksum-router.mjs";
import { encodeTitleIndex } from "../../src/lib/identify/title-index.mjs";

const SHA256_ABC = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

const system = (slug: string, platform: string) => ({
  file: `${slug}.pack`,
  platform,
  rawBytes: 3,
  brotliBytes: 3,
  brotliFile: `${slug}.pack.br`,
  sha256: SHA256_ABC,
  slug,
  source: "libretro",
});

const INDEX_SYSTEMS = [
  system("sega-32x", "Sega 32X"),
  system("sega-mega-drive-genesis", "Sega Mega Drive _ Genesis"),
  system("nintendo-game-boy", "Nintendo Game Boy"),
  system("nintendo-game-boy-color", "Nintendo Game Boy Color"),
  system("nintendo-game-boy-advance", "Nintendo Game Boy Advance"),
];

const stubFetch = (
  options: {
    index?: unknown;
    indexStatus?: number;
    packStatus?: number;
    packBody?: string;
    routerBytes?: Uint8Array;
  } = {},
) => {
  const fetchMock = vi.fn(async (input: URL | RequestInfo) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("checksum-routes.bin")) {
      if (!options.routerBytes) return new Response("nope", { status: 404 });
      return new Response(options.routerBytes);
    }
    if (url.pathname.endsWith("identify-index-test.json")) {
      if (options.indexStatus) return new Response("nope", { status: options.indexStatus });
      return new Response(
        JSON.stringify(options.index ?? { format: "rom-weaver-identify-system-pack-v1", systems: INDEX_SYSTEMS }),
      );
    }
    if (options.packStatus) return new Response("nope", { status: options.packStatus });
    return new Response(new TextEncoder().encode(options.packBody ?? "abc"));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

const sha256 = async (bytes: Uint8Array) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

const PS_CRC32 = "deadbeef";
const routerBytes = (slugs: string[] = ["sony-playstation", "nintendo-game-boy"]) =>
  encodeChecksumRouter(
    slugs.map((slug) =>
      buildPackFilter(
        slug,
        slug === "nintendo-game-boy"
          ? [{ algorithm: "crc32", hex: "0000ffff" }]
          : [{ algorithm: "crc32", hex: PS_CRC32 }],
      ),
    ),
  );

/** A crc32 no filter in `bytes` claims. The 1/256 false-positive rate rules out a fixed literal. */
const missingCrc32 = (bytes: Uint8Array) => {
  const router = parseChecksumRouter(bytes);
  for (let seed = 1; seed < 10_000; seed += 1) {
    const digest = seed.toString(16).padStart(8, "0");
    if (!routeChecksums(router, [digest]).length) return digest;
  }
  throw new Error("no crc32 outside the test router");
};

const routerIndex = async (bytes: Uint8Array, overrides: Record<string, unknown> = {}) => ({
  format: "rom-weaver-identify-system-pack-v1",
  checksumRoutes: {
    file: "checksum-routes.bin",
    format: "rom-weaver-identify-checksum-router-v1",
    rawBytes: bytes.length,
    sha256: await sha256(bytes),
    ...overrides,
  },
  systems: [...INDEX_SYSTEMS, system("sony-playstation", "Sony PlayStation")],
});

afterEach(() => {
  vi.resetModules();
  vi.unstubAllGlobals();
});

describe("selectIdentifySlugs", () => {
  it("maps a ROM extension to its own pack", async () => {
    const { selectIdentifySlugs } = await import("../../src/platform/browser/identify-packs.ts");
    expect(selectIdentifySlugs({ fileName: "game.gba" })).toEqual(["nintendo-game-boy-advance"]);
    expect(selectIdentifySlugs({ fileName: "game.nes" })).toEqual(["nintendo-nintendo-entertainment-system"]);
    expect(selectIdentifySlugs({ fileName: "game.z64" })).toEqual(["nintendo-nintendo-64"]);
    expect(selectIdentifySlugs({ fileName: "game.sms" })).toEqual(["sega-master-system-mark-iii", "sega-game-gear"]);
  });

  it("widens a header-detected platform to its indistinguishable siblings", async () => {
    const { selectIdentifySlugs } = await import("../../src/platform/browser/identify-packs.ts");
    // A Game Boy Color cartridge carries a Game Boy header, so the sibling pack must stay in play.
    expect(selectIdentifySlugs({ fileName: "game.bin", platform: "Nintendo Game Boy" }).sort()).toEqual([
      "nintendo-game-boy",
      "nintendo-game-boy-color",
    ]);
  });

  it("routes a probe-detected disc platform to its pack", async () => {
    const { selectIdentifySlugs } = await import("../../src/platform/browser/identify-packs.ts");
    // The metadata-only probe of an RVZ/GCZ now reports the decoded platform,
    // so an opaque disc container still stages the right pack.
    expect(selectIdentifySlugs({ fileName: "disc.rvz", platform: "Nintendo GameCube" })).toEqual(["nintendo-gamecube"]);
  });

  it("maps every 3DS payload and compressed z3ds extension to the 3DS pack", async () => {
    const { selectIdentifySlugs } = await import("../../src/platform/browser/identify-packs.ts");
    for (const extension of ["3ds", "3dsx", "cci", "cia", "cxi", "z3ds", "z3dsx", "zcci", "zcia", "zcxi"]) {
      expect(selectIdentifySlugs({ fileName: `game.${extension}` })).toEqual(["nintendo-nintendo-3ds"]);
    }
  });

  it("infers the platform from an archive's members", async () => {
    const { selectIdentifySlugs } = await import("../../src/platform/browser/identify-packs.ts");
    expect(selectIdentifySlugs({ entryNames: ["Games/Metroid Fusion (USA).gba"], fileName: "collection.zip" })).toEqual(
      ["nintendo-game-boy-advance"],
    );
  });

  it("returns nothing it cannot narrow, so the caller keeps every pack", async () => {
    const { selectIdentifySlugs } = await import("../../src/platform/browser/identify-packs.ts");
    expect(selectIdentifySlugs({ fileName: "game.bin" })).toEqual([]);
    expect(selectIdentifySlugs({ fileName: "collection.7z" })).toEqual([]);
  });
});

describe("loadIdentifyPackSelection packs", () => {
  it("loads the current index and addresses only the selected self-hosted pack", async () => {
    const fetchMock = stubFetch();
    const { loadIdentifyPackSelection } = await import("../../src/platform/browser/identify-packs.ts");
    const packs = (await loadIdentifyPackSelection({ fileName: "game.32x" })).packs;

    // 32X shares its cartridge shape with Mega Drive, so both packs load - and only those two.
    expect(packs.map((pack) => pack.slug).sort()).toEqual(["sega-32x", "sega-mega-drive-genesis"]);
    // index.json + catalog.json + the two selected packs (catalog routing added
    // the catalog fetch; the pack selection is unchanged).
    expect(fetchMock).toHaveBeenCalledTimes(4);
    const packCall = fetchMock.mock.calls.find((call) => String(call[0]).includes(".pack"));
    const packUrl = new URL(String(packCall?.[0]));
    expect(packUrl.pathname).toContain(".pack");
    expect(packUrl.searchParams.get("sha256")).toBe(SHA256_ABC);
  });

  it("falls back to every pack when nothing narrows the input", async () => {
    stubFetch();
    const { loadIdentifyPackSelection } = await import("../../src/platform/browser/identify-packs.ts");
    expect((await loadIdentifyPackSelection({ fileName: "game.bin" })).packs).toHaveLength(INDEX_SYSTEMS.length);
  });

  it("reports a failed index request as unavailable data", async () => {
    stubFetch({ indexStatus: 503 });
    const { IdentifyDataUnavailableError, loadIdentifyPackSelection } =
      await import("../../src/platform/browser/identify-packs.ts");
    await expect(loadIdentifyPackSelection({ fileName: "game.gba" })).rejects.toBeInstanceOf(
      IdentifyDataUnavailableError,
    );
  });

  it("reports an invalid index format as unavailable data", async () => {
    stubFetch({ index: { format: "something-else", systems: [] } });
    const { IdentifyDataUnavailableError, loadIdentifyPackSelection } =
      await import("../../src/platform/browser/identify-packs.ts");
    await expect(loadIdentifyPackSelection({ fileName: "game.gba" })).rejects.toBeInstanceOf(
      IdentifyDataUnavailableError,
    );
  });

  it("rejects a pack whose length does not match the index", async () => {
    stubFetch({ packBody: "abcd" });
    const { IdentifyDataUnavailableError, loadIdentifyPackSelection } =
      await import("../../src/platform/browser/identify-packs.ts");
    await expect(loadIdentifyPackSelection({ fileName: "game.gba" })).rejects.toBeInstanceOf(
      IdentifyDataUnavailableError,
    );
  });

  it("rejects a pack whose SHA-256 does not match the index", async () => {
    stubFetch({ packBody: "xyz" });
    const { loadIdentifyPackSelection } = await import("../../src/platform/browser/identify-packs.ts");
    await expect(loadIdentifyPackSelection({ fileName: "game.gba" })).rejects.toThrow(/checksum is invalid/u);
  });

  it("refetches after a failure so a retry can succeed", async () => {
    stubFetch({ indexStatus: 503 });
    const { loadIdentifyPackSelection, resetIdentifyPackCache } =
      await import("../../src/platform/browser/identify-packs.ts");
    await expect(loadIdentifyPackSelection({ fileName: "game.gba" })).rejects.toThrow();
    resetIdentifyPackCache();
    stubFetch();
    expect((await loadIdentifyPackSelection({ fileName: "game.gba" })).packs).toHaveLength(1);
  });
});

describe("optional identify pack groups", () => {
  it("asks the service worker to install the complete optional computer group", async () => {
    stubFetch({
      index: {
        format: "rom-weaver-identify-system-pack-v1",
        groups: [
          {
            default: false,
            id: "optional-computers",
            label: "Computers and DOS",
            systems: ["microsoft-ms-dos"],
          },
        ],
        systems: [...INDEX_SYSTEMS, system("microsoft-ms-dos", "Microsoft MS-DOS")],
      },
    });
    const postMessage = vi.fn((message: unknown, ports: MessagePort[]) => {
      ports[0].postMessage({ action: "identify-pack-group-installed" });
    });
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { controller: { postMessage } },
    });
    const { installIdentifyPackGroup, listOptionalIdentifyPackGroups } =
      await import("../../src/platform/browser/identify-packs.ts");
    expect((await listOptionalIdentifyPackGroups()).map(({ id }) => id)).toEqual(["optional-computers"]);
    await installIdentifyPackGroup("optional-computers");
    expect(postMessage).toHaveBeenCalledWith(
      { action: "install-identify-pack-group", groupId: "optional-computers" },
      expect.any(Array),
    );
  });

  it("skips uncached optional packs on offline network failure when default packs succeed", async () => {
    const bytes = routerBytes(["sony-playstation", "mobile-zeebo"]);
    const index = {
      ...(await routerIndex(bytes)),
      groups: [
        { default: true, id: "default", label: "Default", systems: ["sony-playstation"] },
        { default: false, id: "optional-mobile", label: "Mobile", systems: ["mobile-zeebo"] },
      ],
      systems: [...INDEX_SYSTEMS, system("sony-playstation", "Sony PlayStation"), system("mobile-zeebo", "Zeebo")],
    };
    const baseFetch = stubFetch({ index, routerBytes: bytes });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: URL | RequestInfo) => {
        if (String(input).includes("mobile-zeebo.pack")) throw new TypeError("Failed to fetch");
        return baseFetch(input);
      }),
    );
    const { loadIdentifyPackSelection } = await import("../../src/platform/browser/identify-packs.ts");

    const selection = await loadIdentifyPackSelection({ checksums: { crc32: PS_CRC32 } });

    expect(selection.packs.map((pack) => pack.slug)).toEqual(["sony-playstation"]);
    expect(selection.unavailableReason).toBe("Optional ROM identify pack is not available offline: Zeebo");
  });

  it("reports unavailable optional platforms when only uncached optional packs match", async () => {
    const bytes = routerBytes(["mobile-zeebo", "sega-sg-1000"]);
    const index = {
      ...(await routerIndex(bytes)),
      groups: [
        { default: false, id: "optional-mobile", label: "Mobile", systems: ["mobile-zeebo"] },
        { default: false, id: "optional-extended", label: "Extended", systems: ["sega-sg-1000"] },
      ],
      systems: [...INDEX_SYSTEMS, system("mobile-zeebo", "Zeebo"), system("sega-sg-1000", "Sega SG-1000")],
    };
    const baseFetch = stubFetch({ index, routerBytes: bytes });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: URL | RequestInfo) => {
        if (String(input).includes("mobile-zeebo.pack") || String(input).includes("sega-sg-1000.pack")) {
          throw new TypeError("Failed to fetch");
        }
        return baseFetch(input);
      }),
    );
    const { loadIdentifyPackSelection } = await import("../../src/platform/browser/identify-packs.ts");

    const selection = await loadIdentifyPackSelection({ checksums: { crc32: PS_CRC32 } });
    expect(selection.packs).toEqual([]);
    expect(selection.unavailableReason).toBe(
      "Optional ROM identify packs are not available offline: Zeebo, Sega SG-1000",
    );
  });

  it("still fails on HTTP 404 or checksum mismatch for an optional pack", async () => {
    const bytes = routerBytes(["sony-playstation", "mobile-zeebo"]);
    const baseIndex = await routerIndex(bytes);
    const index = {
      ...baseIndex,
      groups: [{ default: false, id: "optional-mobile", label: "Mobile", systems: ["mobile-zeebo"] }],
      systems: [...baseIndex.systems, system("mobile-zeebo", "Zeebo")],
    };
    const baseFetch = stubFetch({ index, routerBytes: bytes });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: URL | RequestInfo) => {
        if (String(input).includes("mobile-zeebo.pack")) return new Response("missing", { status: 404 });
        return baseFetch(input);
      }),
    );
    const { IdentifyDataUnavailableError, loadIdentifyPackSelection, resetIdentifyPackCache } =
      await import("../../src/platform/browser/identify-packs.ts");

    await expect(loadIdentifyPackSelection({ checksums: { crc32: PS_CRC32 } })).rejects.toThrow(/HTTP 404/u);

    resetIdentifyPackCache();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: URL | RequestInfo) => {
        if (String(input).includes("mobile-zeebo.pack")) {
          return new Response("tampered", { status: 200 });
        }
        return baseFetch(input);
      }),
    );

    const err = await loadIdentifyPackSelection({ checksums: { crc32: PS_CRC32 } }).catch((cause: unknown) => cause);
    expect(err).toBeInstanceOf(IdentifyDataUnavailableError);
    expect((err as Error).message).toMatch(/size is invalid|checksum is invalid/u);
  });
});

describe("checksum routing", () => {
  it("routes a bare checksum to the disc pack that may hold it", async () => {
    const bytes = routerBytes();
    const fetchMock = stubFetch({ index: await routerIndex(bytes), routerBytes: bytes });
    const { loadIdentifyPackSelection } = await import("../../src/platform/browser/identify-packs.ts");

    const packs = (await loadIdentifyPackSelection({ checksums: { crc32: PS_CRC32 } })).packs;

    expect(packs.map((pack) => pack.slug)).toEqual(["sony-playstation"]);
    const routerUrl = new URL(String(fetchMock.mock.calls.find((call) => String(call[0]).includes(".bin"))?.[0]));
    expect(routerUrl.pathname).toBe("/assets/identify-checksum-routes.bin");
    expect(routerUrl.searchParams.get("sha256")).toBe(await sha256(bytes));
  });

  it("returns an empty selection when no filter claims the checksum", async () => {
    const bytes = routerBytes();
    stubFetch({ index: await routerIndex(bytes), routerBytes: bytes });
    const { loadIdentifyPackSelection } = await import("../../src/platform/browser/identify-packs.ts");

    expect(await loadIdentifyPackSelection({ checksums: { crc32: missingCrc32(bytes) } })).toEqual({ packs: [] });
  });

  it("keeps the cartridge fallback for a file with no hint and no checksum", async () => {
    const bytes = routerBytes();
    stubFetch({ index: await routerIndex(bytes), routerBytes: bytes });
    const { loadIdentifyPackSelection } = await import("../../src/platform/browser/identify-packs.ts");

    const packs = (await loadIdentifyPackSelection({ fileName: "game.bin" })).packs;

    expect(packs.length).toBe(INDEX_SYSTEMS.length);
    expect(packs.map((pack) => pack.slug)).not.toContain("sony-playstation");
  });

  it("keeps the cartridge fallback for digests the router cannot answer for", async () => {
    const bytes = routerBytes();
    const fetchMock = stubFetch({ index: await routerIndex(bytes), routerBytes: bytes });
    const { loadIdentifyPackSelection } = await import("../../src/platform/browser/identify-packs.ts");

    const packs = (await loadIdentifyPackSelection({ checksums: { crc32: "1234567", sha256: "ab".repeat(32) } })).packs;

    expect(packs.length).toBe(INDEX_SYSTEMS.length);
    const routerFetches = fetchMock.mock.calls.filter(([url]) => String(url).includes("checksum-routes.bin"));
    expect(routerFetches).toHaveLength(0);
  });

  it("reports a router size mismatch as unavailable data", async () => {
    const bytes = routerBytes();
    stubFetch({ index: await routerIndex(bytes, { rawBytes: bytes.length + 1 }), routerBytes: bytes });
    const { IdentifyDataUnavailableError, loadIdentifyPackSelection } =
      await import("../../src/platform/browser/identify-packs.ts");

    await expect(loadIdentifyPackSelection({ checksums: { crc32: PS_CRC32 } })).rejects.toBeInstanceOf(
      IdentifyDataUnavailableError,
    );
  });

  it("reports a router with an unknown format as unavailable data", async () => {
    const bytes = routerBytes();
    stubFetch({
      index: await routerIndex(bytes, { format: "rom-weaver-identify-checksum-router-v0" }),
      routerBytes: bytes,
    });
    const { IdentifyDataUnavailableError, loadIdentifyPackSelection } =
      await import("../../src/platform/browser/identify-packs.ts");

    await expect(loadIdentifyPackSelection({ checksums: { crc32: PS_CRC32 } })).rejects.toBeInstanceOf(
      IdentifyDataUnavailableError,
    );
  });

  it("reports a router SHA-256 mismatch as unavailable data", async () => {
    const bytes = routerBytes();
    stubFetch({ index: await routerIndex(bytes, { sha256: SHA256_ABC }), routerBytes: bytes });
    const { loadIdentifyPackSelection } = await import("../../src/platform/browser/identify-packs.ts");

    await expect(loadIdentifyPackSelection({ checksums: { crc32: PS_CRC32 } })).rejects.toThrow(/checksum is invalid/u);
  });

  it("reports a router that names an unknown pack as unavailable data", async () => {
    const bytes = routerBytes(["not-a-real-system"]);
    stubFetch({ index: await routerIndex(bytes), routerBytes: bytes });
    const { loadIdentifyPackSelection } = await import("../../src/platform/browser/identify-packs.ts");

    await expect(loadIdentifyPackSelection({ checksums: { crc32: PS_CRC32 } })).rejects.toThrow(/unknown packs/u);
  });

  it("reports an index without a checksum router as unavailable data", async () => {
    stubFetch();
    const { loadIdentifyPackSelection } = await import("../../src/platform/browser/identify-packs.ts");

    await expect(loadIdentifyPackSelection({ checksums: { crc32: PS_CRC32 } })).rejects.toThrow(
      /lists no checksum router/u,
    );
  });

  it("refetches the router after resetIdentifyPackCache", async () => {
    const bytes = routerBytes();
    const index = await routerIndex(bytes);
    const first = stubFetch({ index, routerBytes: bytes });
    const { loadIdentifyPackSelection, resetIdentifyPackCache } =
      await import("../../src/platform/browser/identify-packs.ts");
    await loadIdentifyPackSelection({ checksums: { crc32: PS_CRC32 } });
    expect(first.mock.calls.filter((call) => String(call[0]).includes(".bin"))).toHaveLength(1);

    resetIdentifyPackCache();
    const second = stubFetch({ index, routerBytes: bytes });
    await loadIdentifyPackSelection({ checksums: { crc32: PS_CRC32 } });

    expect(second.mock.calls.filter((call) => String(call[0]).includes(".bin"))).toHaveLength(1);
  });
});

const TITLE_ENTRIES = [
  { name: "Metroid Fusion", slugs: ["nintendo-game-boy-advance"] },
  { name: "Sonic the Hedgehog", slugs: ["sega-32x", "sega-mega-drive-genesis"] },
];

const titleIndexBody = () => `${encodeTitleIndex(TITLE_ENTRIES)}\n`;

const stubTitleFetch = async (
  options: {
    body?: string;
    catalog?: unknown;
    overrides?: Record<string, unknown>;
    status?: number;
    systems?: unknown[];
    groups?: unknown[];
  } = {},
) => {
  const body = options.body ?? titleIndexBody();
  const bytes = new TextEncoder().encode(body);
  const index = {
    format: "rom-weaver-identify-system-pack-v1",
    systems: options.systems ?? INDEX_SYSTEMS,
    groups: options.groups,
    titleIndex: {
      file: "title-index.json",
      format: "rom-weaver-identify-title-index-v1",
      rawBytes: bytes.length,
      sha256: await sha256(bytes),
      ...options.overrides,
    },
  };
  const fetchMock = vi.fn(async (input: URL | RequestInfo) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("identify-catalog-test.json") && options.catalog)
      return new Response(JSON.stringify(options.catalog));
    if (url.pathname.endsWith("title-index.json")) {
      if (options.status) return new Response("nope", { status: options.status });
      return new Response(bytes);
    }
    if (url.pathname.endsWith("identify-index-test.json")) return new Response(JSON.stringify(index));
    return new Response(new TextEncoder().encode("abc"));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

describe("loadIdentifyHackLinks", () => {
  const stubLinksFetch = async (hackLinks: Record<string, unknown> | undefined) => {
    const bytes = new TextEncoder().encode('{"links":true}');
    const index = {
      format: "rom-weaver-identify-system-pack-v1",
      systems: INDEX_SYSTEMS,
      ...(hackLinks && {
        hackLinks: { file: "rom-hack-links.json", rawBytes: bytes.length, sha256: await sha256(bytes), ...hackLinks },
      }),
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: URL | RequestInfo) =>
        String(input).includes("rom-hack-links.json") ? new Response(bytes) : new Response(JSON.stringify(index)),
      ),
    );
    return import("../../src/platform/browser/identify-packs.ts");
  };

  it("returns verified link data", async () => {
    const { loadIdentifyHackLinks } = await stubLinksFetch({});
    const links = await loadIdentifyHackLinks();
    expect(links?.fileName).toBe("rom-hack-links.json");
    expect(await links?.blob.text()).toBe('{"links":true}');
  });

  it.each([
    ["the index lists none", undefined],
    ["the bytes fail verification", { sha256: "0".repeat(64) }],
  ])("returns nothing when %s", async (_reason, hackLinks) => {
    const { loadIdentifyHackLinks } = await stubLinksFetch(hackLinks);
    expect(await loadIdentifyHackLinks()).toBeUndefined();
  });
});

describe("loadIdentifyTitleIndex", () => {
  it("attaches default membership from system metadata and pack groups", async () => {
    await stubTitleFetch({
      systems: INDEX_SYSTEMS.map((entry) => ({ ...entry, group: entry.slug === "sega-32x" ? "default" : "optional" })),
      groups: [{ id: "default", default: true, systems: ["nintendo-game-boy-advance"] }],
    });
    const { loadIdentifyTitleIndex } = await import("../../src/platform/browser/identify-packs.ts");
    expect(JSON.parse(await (await loadIdentifyTitleIndex()).blob.text()).defaultPacks).toEqual([true, true, false]);
  });

  it("ranks default platform rows first only when match scores tie", async () => {
    await stubTitleFetch({
      systems: INDEX_SYSTEMS.map((entry) => ({ ...entry, defaultPack: entry.slug === "sega-mega-drive-genesis" })),
    });
    const { mapIdentifyTitleSearchMatches } = await import("../../src/platform/browser/identify-packs.ts");
    const rows = await mapIdentifyTitleSearchMatches([
      { name: "Best optional hit", slugs: ["nintendo-game-boy-advance"], score: 101 },
      { name: "Alpha", slugs: ["sega-32x", "sega-mega-drive-genesis"], score: 100 },
      { name: "Beta", slugs: ["sega-mega-drive-genesis"], score: 100 },
      { name: "Worse default hit", slugs: ["sega-mega-drive-genesis"], score: 99 },
    ]);
    expect(rows.map(({ name, slug }) => [name, slug])).toEqual([
      ["Best optional hit", "nintendo-game-boy-advance"],
      ["Alpha", "sega-mega-drive-genesis"],
      ["Beta", "sega-mega-drive-genesis"],
      ["Alpha", "sega-32x"],
      ["Worse default hit", "sega-mega-drive-genesis"],
    ]);
  });

  it("adds system names to the validated blob and caches it until reset", async () => {
    const first = await stubTitleFetch();
    const { loadIdentifyTitleIndex, resetIdentifyPackCache } =
      await import("../../src/platform/browser/identify-packs.ts");
    const loaded = await loadIdentifyTitleIndex();
    expect(loaded.fileName).toBe("title-index.json");
    expect(JSON.parse(await loaded.blob.text())).toEqual({
      ...JSON.parse(titleIndexBody()),
      defaultPacks: [false, false, false],
      systems: [
        ["nintendo-game-boy-advance", "Nintendo Game Boy Advance"],
        ["sega-32x", "Sega 32X"],
        ["sega-mega-drive-genesis", "Sega Mega Drive _ Genesis"],
      ],
    });
    await loadIdentifyTitleIndex();
    expect(first.mock.calls.filter((call) => String(call[0]).includes("title-index.json"))).toHaveLength(1);

    resetIdentifyPackCache();
    const second = await stubTitleFetch();
    await (await import("../../src/platform/browser/identify-packs.ts")).loadIdentifyTitleIndex();
    expect(second.mock.calls.filter((call) => String(call[0]).includes("title-index.json"))).toHaveLength(1);
  });

  it("includes catalog aliases and canonical names for system matching", async () => {
    await stubTitleFetch({
      catalog: {
        format: "rom-weaver-identify-catalog-v1",
        platforms: [
          {
            aliases: ["gba", "gameboy advance"],
            canonicalPlatform: "Nintendo Game Boy Advance",
            packSlug: "nintendo-game-boy-advance",
            packSha256: SHA256_ABC,
            source: "libretro",
          },
        ],
      },
    });
    const { loadIdentifyTitleIndex } = await import("../../src/platform/browser/identify-packs.ts");
    const loaded = await loadIdentifyTitleIndex();
    const parsed = JSON.parse(await loaded.blob.text());
    expect(parsed.systems[0]).toEqual([
      "nintendo-game-boy-advance",
      "Nintendo Game Boy Advance",
      "gba",
      "gameboy advance",
    ]);
    expect(parsed.titles).toEqual(JSON.parse(titleIndexBody()).titles);
  });

  it("reports an index without a title index as unavailable data", async () => {
    stubFetch();
    const { IdentifyDataUnavailableError, loadIdentifyTitleIndex } =
      await import("../../src/platform/browser/identify-packs.ts");
    await expect(loadIdentifyTitleIndex()).rejects.toBeInstanceOf(IdentifyDataUnavailableError);
    await expect(loadIdentifyTitleIndex()).rejects.toThrow(/lists no title index/u);
  });

  it("reports a failed request, a size mismatch, a checksum mismatch, and a corrupt file", async () => {
    await stubTitleFetch({ status: 503 });
    const { loadIdentifyTitleIndex } = await import("../../src/platform/browser/identify-packs.ts");
    await expect(loadIdentifyTitleIndex()).rejects.toThrow(/HTTP 503/u);

    vi.resetModules();
    await stubTitleFetch({ overrides: { rawBytes: 3 } });
    const sized = await import("../../src/platform/browser/identify-packs.ts");
    await expect(sized.loadIdentifyTitleIndex()).rejects.toThrow(/size is invalid/u);

    vi.resetModules();
    await stubTitleFetch({ overrides: { sha256: SHA256_ABC } });
    const hashed = await import("../../src/platform/browser/identify-packs.ts");
    await expect(hashed.loadIdentifyTitleIndex()).rejects.toThrow(/checksum is invalid/u);

    vi.resetModules();
    await stubTitleFetch({ body: "{not json" });
    const corrupt = await import("../../src/platform/browser/identify-packs.ts");
    await expect(corrupt.loadIdentifyTitleIndex()).rejects.toThrow(/title index is invalid/u);
  });

  it("rejects a title index naming a pack the catalog and index do not know", async () => {
    await stubTitleFetch({ body: `${encodeTitleIndex([{ name: "Ghost", slugs: ["not-a-pack"] }])}\n` });
    const { loadIdentifyTitleIndex } = await import("../../src/platform/browser/identify-packs.ts");
    await expect(loadIdentifyTitleIndex()).rejects.toThrow(/names unknown packs: not-a-pack/u);
  });
});
