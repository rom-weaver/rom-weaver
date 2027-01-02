// @vitest-environment happy-dom
import { fireEvent, render } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { loadCatalog } from "../../../src/presentation/localization/catalog.ts";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import {
  compareRomExpectation,
  RomExpectationCard,
} from "../../../src/public/react/components/ds/rom-expectation-card.tsx";
import { RomSearchResultSummary } from "../../../src/public/react/components/ds/rom-search-result-summary.tsx";
import type { ParsedIdentifyResolution } from "../../../src/types/identify.ts";

beforeAll(async () => {
  await loadCatalog("es");
});

const matched = (expectedComponents: Record<string, string | number>[]): ParsedIdentifyResolution => ({
  matches: [
    {
      algorithm: "crc32",
      database: "No-Intro",
      expectedComponents,
      name: "Metroid Fusion (USA)",
      platform: "Nintendo - Game Boy Advance",
      variant: "raw",
    },
  ],
  status: "matched",
});

/* The Identify drawer has groups of its own, so the assertions look only at the
   groups the Properties drawer heads with "Expected". */
const expectedGroups = (container: HTMLElement) =>
  [...container.querySelectorAll(".ck-group")].filter((group) =>
    group.querySelector(".ck-group-head")?.textContent?.startsWith("Expected"),
  );
const rows = (container: ParentNode) =>
  [...container.querySelectorAll(".ck")].map((row) =>
    [row.querySelector(".ck-k")?.textContent || "", row.querySelector(".ck-v")?.textContent || ""].join(" "),
  );

describe("RomExpectationCard", () => {
  it.each(["manual", "name", "patch", "weave"] as const)(
    "follows the detail setting without losing %s checks",
    (source) => {
      const card = (detailedViewEnabled: boolean) => (
        <RomWeaverSettingsProvider settings={{ detailedViewEnabled }}>
          <RomExpectationCard
            expectation={{ checks: { checksums: { crc32: "abcd1234" } }, source }}
            identification={matched([{ crc32: "abcd1234", size: 4194304 }])}
          />
        </RomWeaverSettingsProvider>
      );
      const { container, queryByRole, rerender } = render(card(false));

      expect(queryByRole("button", { name: /^Identify/ })).toBeNull();
      expect(queryByRole("button", { name: /^Properties.*GBA.*Identified.*Expected/ })).not.toBeNull();
      expect(container.textContent).toContain("Metroid Fusion (USA)");
      expect(rows(container)).toContain("CRC32 abcd1234");

      rerender(card(true));
      const identify = queryByRole("button", { name: /^Identify/ });
      expect(identify).not.toBeNull();
      expect(identify?.textContent).toContain("GBA");
      expect(queryByRole("button", { name: /^Properties/ })?.textContent).toBe("PropertiesExpected");
      fireEvent.click(identify as HTMLButtonElement);
      expect(identify?.getAttribute("aria-expanded")).toBe("true");

      rerender(card(false));
      expect(queryByRole("button", { name: /^Identify/ })).toBeNull();
      expect(queryByRole("button", { name: /^Properties/ })?.getAttribute("aria-expanded")).toBe("true");
      expect(rows(container)).toContain("CRC32 abcd1234");
      expect(rows(container)).toContain("BYTES 4194304");
    },
  );

  it("keeps ambiguous match counts visible in simple view", () => {
    const identification = matched([{ crc32: "abcd1234" }]);
    identification.status = "ambiguous";
    identification.matches.push({ ...identification.matches[0], name: "Another game" });
    const card = (detailedViewEnabled: boolean) => (
      <RomWeaverSettingsProvider settings={{ detailedViewEnabled }}>
        <RomExpectationCard
          expectation={{ checks: { checksums: { crc32: "abcd1234" } }, source: "manual" }}
          identification={identification}
        />
      </RomWeaverSettingsProvider>
    );
    const { queryByRole, rerender } = render(card(false));

    expect(queryByRole("button", { name: /^Identify/ })).toBeNull();
    expect(queryByRole("button", { name: /^Properties.*GBA.*2 possible matches/ })).not.toBeNull();

    rerender(card(true));
    expect(queryByRole("button", { name: /^Identify/ })?.getAttribute("aria-expanded")).toBe("true");
  });

  it("merges the database checks into one Expected group named after the database", () => {
    const { container } = render(
      <RomExpectationCard
        expectation={{ checks: { checksums: { crc32: "abcd1234" } }, source: "manual" }}
        identification={matched([{ crc32: "ffffffff", sha1: "1".repeat(40), size: 4194304 }])}
      />,
    );

    const group = expectedGroups(container)[0];
    expect(expectedGroups(container)).toHaveLength(1);
    expect(group?.querySelector(".ck-head-note")?.textContent).toBe("your checksum · No-Intro");
    const values = rows(group as ParentNode);
    // The check's own CRC32 wins; the database supplies what it never asserted.
    expect(values.some((row) => row.includes("abcd1234"))).toBe(true);
    expect(values.some((row) => row.includes("ffffffff"))).toBe(false);
    expect(values.some((row) => row.includes("1".repeat(40)))).toBe(true);
    expect(values.some((row) => row.includes("4194304"))).toBe(true);
    expect(container.textContent).not.toContain("From the database");
  });

  it("names the weave or the patch as the authority", () => {
    const { container } = render(
      <RomExpectationCard
        expectation={{ checks: { checksums: { crc32: "abcd1234" } }, name: "game.gba", source: "weave" }}
        identification={matched([{ md5: "0".repeat(32) }])}
      />,
    );

    expect(expectedGroups(container)[0]?.querySelector(".ck-head-note")?.textContent).toBe("by the weave · No-Intro");
  });

  it("renders the expectation's own rows alone when nothing identified it", () => {
    const { container } = render(
      <RomExpectationCard
        expectation={{ checks: { checksums: { crc32: "abcd1234" }, size: 1024 }, source: "patch" }}
      />,
    );

    expect(expectedGroups(container)).toHaveLength(0);
    expect(container.textContent).toContain("Expected by a patch");
    expect(rows(container).some((row) => row.includes("1024"))).toBe(true);
  });

  it("localizes the expected-ROM card while keeping its checksum rows", () => {
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ language: "es" }}>
        <RomExpectationCard
          expectation={{ checks: { checksums: { crc32: "abcd1234" }, size: 1024 }, source: "patch" }}
        />
      </RomWeaverSettingsProvider>,
    );

    expect(container.textContent).toContain("ROM esperada");
    expect(container.textContent).toContain("Esperada por un parche");
    expect(rows(container).some((row) => row.includes("CRC32 abcd1234"))).toBe(true);
    expect(rows(container).some((row) => row.includes("BYTES 1024"))).toBe(true);
  });

  it("opens both header variants on an identified ROM card", () => {
    const { container } = render(
      <RomExpectationCard
        expectation={{ checks: { checksums: {} }, source: "name" }}
        identification={matched([
          {
            crc32: "abcd1234",
            filename: "Game.unh",
            ordinal: 0,
            size: 16384,
          },
          {
            crc32: "deadbeef",
            filename: "Game.nes",
            ordinal: 1,
            size: 16400,
          },
        ])}
      />,
    );

    const groups = expectedGroups(container);
    expect(groups).toHaveLength(0);
    const heads = [...container.querySelectorAll(".ck-group-head")].map((head) => head.textContent);
    expect(heads.some((head) => head?.startsWith("Unheadered ROM"))).toBe(true);
    expect(heads.some((head) => head?.startsWith("Headered ROM"))).toBe(true);
    expect(container.textContent).toContain("abcd1234");
    expect(container.textContent).toContain("deadbeef");
  });

  it("keeps the authored size with the matching header variant", () => {
    const { container } = render(
      <RomExpectationCard
        expectation={{ checks: { checksums: { crc32: "abcd1234" }, size: 1024 }, source: "weave" }}
        identification={matched([
          { crc32: "abcd1234", filename: "Game.unh", ordinal: 0, size: 16384 },
          { crc32: "deadbeef", filename: "Game.nes", ordinal: 1, size: 16400 },
        ])}
      />,
    );

    const groups = [...container.querySelectorAll<HTMLElement>(".ck-group")];
    const unheadered = groups.find((group) =>
      group.querySelector(".ck-group-head")?.textContent?.startsWith("Unheadered ROM"),
    );
    const headered = groups.find((group) =>
      group.querySelector(".ck-group-head")?.textContent?.startsWith("Headered ROM"),
    );
    expect(rows(unheadered as ParentNode)).toContain("BYTES 1024");
    expect(rows(headered as ParentNode)).toContain("BYTES 16400");
  });

  it("fills every component in a multi-track identified ROM card", () => {
    const { container } = render(
      <RomExpectationCard
        expectation={{ checks: { checksums: {} }, source: "name" }}
        identification={matched([
          {
            crc32: "11111111",
            filename: "game (Track 1).bin",
            ordinal: 0,
            role: "data_track",
            size: 2352,
            track: 1,
          },
          {
            crc32: "22222222",
            filename: "game (Track 2).bin",
            ordinal: 1,
            role: "audio_track",
            size: 4704,
            track: 2,
          },
        ])}
      />,
    );

    expect(expectedGroups(container)).toHaveLength(0);
    const heads = [...container.querySelectorAll(".ck-group-head")].map((head) => head.textContent);
    expect(heads.some((head) => head?.startsWith("game (Track 1).bin"))).toBe(true);
    expect(heads.some((head) => head?.startsWith("game (Track 2).bin"))).toBe(true);
    expect(container.textContent).toContain("11111111");
    expect(container.textContent).toContain("22222222");
    expect(container.textContent).toContain("2352");
    expect(container.textContent).toContain("4704");
  });
});

describe("release row in search", () => {
  it.each([
    { filenames: ["Game.unh", "Game.nes"], labels: ["Unheadered ROM", "Headered ROM"], language: "en" },
    { filenames: ["Game.UNH"], labels: ["Unheadered ROM"], language: "en" },
    { filenames: ["Game.unh", "Game.nes"], labels: ["ROM sin cabecera", "ROM con cabecera"], language: "es" },
  ])("labels NES header variants for $filenames in $language", ({ filenames, labels, language }) => {
    const release = {
      algorithm: "name",
      database: "No-Intro",
      expectedComponents: filenames.map((filename, ordinal) => ({
        crc32: ordinal === 0 ? "abcd1234" : "deadbeef",
        filename,
        ordinal,
        size: ordinal === 0 ? 16384 : 16400,
      })),
      name: "Game (USA)",
      platform: "Nintendo - Nintendo Entertainment System",
      variant: "name",
    };
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ language }}>
        <RomSearchResultSummary kind="version" match={release} />
      </RomWeaverSettingsProvider>,
    );

    expect(
      [...container.querySelectorAll(".identify-search-result-component-name")].map((element) => element.textContent),
    ).toEqual(labels);
    expect(container.textContent).not.toContain("abcd1234");
    expect(container.textContent).not.toContain(".unh");
    expect(release.expectedComponents.map((component) => component.filename)).toEqual(filenames);
  });
});

describe("compareRomExpectation", () => {
  const expectation = { checks: { checksums: { crc32: "abcd1234" }, size: 1024 }, source: "manual" } as const;

  it("is ok when every compared field matches", () => {
    expect(compareRomExpectation(expectation, { checksums: { crc32: "ABCD1234" }, size: 1024 })).toBe("ok");
  });

  it("is bad on a checksum mismatch", () => {
    expect(compareRomExpectation(expectation, { checksums: { crc32: "deadbeef" }, size: 1024 })).toBe("bad");
  });

  it("is bad on a size mismatch", () => {
    expect(compareRomExpectation(expectation, { checksums: { crc32: "abcd1234" }, size: 2048 })).toBe("bad");
  });

  it("has no verdict when nothing could be compared", () => {
    expect(compareRomExpectation(expectation, { checksums: { md5: "0".repeat(32) } })).toBeUndefined();
    expect(compareRomExpectation(undefined, { checksums: { crc32: "abcd1234" } })).toBeUndefined();
  });
});
