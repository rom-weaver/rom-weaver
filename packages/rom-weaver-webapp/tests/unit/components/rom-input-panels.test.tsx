// @vitest-environment happy-dom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RomInputPanels } from "../../../src/public/react/components/ds/rom-input-panels.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";

const identification = {
  matches: [
    {
      algorithm: "crc32",
      name: "Game",
      platform: "Nintendo - Game Boy Advance",
      variant: "raw",
    },
  ],
  status: "matched",
} as never;

const databaseRequiredIdentification = {
  condition: "database_required",
  hint: "Identifying Sony PlayStation ROMs needs the Sony PlayStation database.",
  matches: [],
  status: "unknown",
} as never;

const renderPanels = (detailedViewEnabled: boolean) =>
  render(
    <RomWeaverSettingsProvider settings={{ detailedViewEnabled }}>
      <RomInputPanels
        cue={{ cueText: 'FILE "game.bin" BINARY' }}
        identification={identification}
        info={{ bytes: 4, checksums: { crc32: "1234abcd" } }}
        platformTag="GBA"
      />
    </RomWeaverSettingsProvider>,
  );

describe("RomInputPanels view detail", () => {
  it("defaults to one Properties drawer with identification in its heading", () => {
    const { container } = renderPanels(false);
    expect(container.querySelectorAll(".cks")).toHaveLength(1);
    expect(container.querySelector(".identify-drawer")).toBeNull();
    expect(container.querySelector(".rw-cue-section")).toBeNull();
    expect(container.querySelector(".cks-head")?.textContent).toContain("Properties");
    expect(container.querySelector(".cks-head")?.textContent).toContain("GBA");
    expect(container.querySelector(".cks-head")?.textContent).toContain("Identified");
    expect(container.querySelector(".cks")?.classList.contains("is-integrated")).toBe(true);
  });

  it("restores the separate identification and disc drawers in detailed view", () => {
    const { container } = renderPanels(true);
    expect(container.querySelector(".identify-drawer")).not.toBeNull();
    expect(container.querySelector(".rw-cue-section")).not.toBeNull();
    expect(container.querySelectorAll(".cks")).toHaveLength(3);
    // Every drawer joins the card as a flush section, as in Simple view.
    expect(container.querySelectorAll(".cks.is-integrated")).toHaveLength(3);
  });

  it("does not report an unavailable lookup as no match", () => {
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ detailedViewEnabled: false }}>
        <RomInputPanels
          identification={{ matches: [], status: "unavailable" }}
          info={{ bytes: 4, checksums: { crc32: "1234abcd" } }}
        />
      </RomWeaverSettingsProvider>,
    );
    expect(container.querySelector(".cks-head")?.textContent).toContain("Title lookup unavailable");
    expect(container.querySelector(".cks-head")?.textContent).not.toContain("ROM not identified");
  });

  it("shows a structured identification condition and its hint in simple view", () => {
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ detailedViewEnabled: false }}>
        <RomInputPanels
          identification={databaseRequiredIdentification}
          info={{ bytes: 4, checksums: { crc32: "1234abcd" } }}
          platformTag="PSX"
        />
      </RomWeaverSettingsProvider>,
    );
    const checks = container.querySelector(".cks-head")?.textContent || "";
    expect(checks).toContain("Database required");
    expect(checks).not.toContain("ROM not identified");
    expect(container.querySelector(".identify-drawer-condition")?.textContent).toContain(
      "needs the Sony PlayStation database",
    );
    expect(container.querySelector(".identify-drawer")).toBeNull();
  });

  it("keeps the Properties drawer open in simple view while it carries an identification hint", () => {
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ detailedViewEnabled: false }}>
        <RomInputPanels
          identification={databaseRequiredIdentification}
          info={{ bytes: 4, checksums: { crc32: "1234abcd" }, openFollowsView: true }}
          platformTag="PSX"
        />
      </RomWeaverSettingsProvider>,
    );
    expect(container.querySelector(".cks")?.classList.contains("is-open")).toBe(true);
  });

  it("hides the prior identification condition while a new lookup is pending", () => {
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ detailedViewEnabled: false }}>
        <RomInputPanels
          identification={databaseRequiredIdentification}
          identifyPending
          info={{ bytes: 4, checksums: { crc32: "1234abcd" } }}
          platformTag="PSX"
        />
      </RomWeaverSettingsProvider>,
    );
    const checks = container.querySelector(".cks-head")?.textContent || "";
    expect(checks).toContain("Identifying");
    expect(checks).not.toContain("Database required");
    expect(container.querySelector(".identify-drawer-condition")).toBeNull();
  });

  it("opens the Properties drawer in detailed view only, unless the reader chose", () => {
    const open = (detailedViewEnabled: boolean, expanded?: boolean) => {
      const { container } = render(
        <RomWeaverSettingsProvider settings={{ detailedViewEnabled }}>
          <RomInputPanels
            info={{
              bytes: 4,
              checksums: { crc32: "1234abcd" },
              ...(expanded === undefined ? {} : { open: expanded }),
              openFollowsView: true,
            }}
          />
        </RomWeaverSettingsProvider>,
      );
      return container.querySelector(".cks")?.classList.contains("is-open");
    };
    expect(open(false)).toBe(false);
    expect(open(true)).toBe(true);
    expect(open(false, true)).toBe(true);
    expect(open(true, false)).toBe(false);
  });

  it("names the checksums inside the closed heading, without their values", () => {
    const crc32 = "1234abcd";
    const md5 = "0123456789abcdef0123456789abcdef";
    const sha1 = "0123456789abcdef0123456789abcdef01234567";
    const heading = (props: Parameters<typeof RomInputPanels>[0]) =>
      render(
        <RomWeaverSettingsProvider settings={{ detailedViewEnabled: false }}>
          <RomInputPanels {...props} />
        </RomWeaverSettingsProvider>,
      ).container.querySelector(".cks-head");
    const contents = (props: Parameters<typeof RomInputPanels>[0]) =>
      heading(props)?.querySelector(".cks-contents")?.textContent?.replaceAll("\u00a0", " ").trim();

    const closed = { info: { bytes: 4, checksums: { crc32, md5, sha1 }, open: false } };
    expect(contents(closed)).toBe("CRC32 · MD5 · SHA-1");
    expect(heading(closed)?.textContent).not.toContain(crc32);
    // Only what the drawer holds: a large file may have a SHA-1 alone.
    expect(contents({ info: { checksums: { sha1 }, open: false } })).toBe("SHA-1");
    expect(contents({ info: { bytes: 4, open: false } })).toBeUndefined();
    // A file still staging names the planned rows, so the heading keeps its height.
    const pending = [{ id: "raw", rows: [{ label: "CRC32", length: 8 }] }];
    expect(contents({ info: { open: false, pending } })).toBe("CRC32");
    expect(contents({ tracks: [{ checksums: { crc32, sha1 }, id: "1", label: "Track 1" }] })).toBe("CRC32 · SHA-1");
    // The open drawer's rows name them.
    expect(contents({ info: { bytes: 4, checksums: { crc32 }, open: true } })).toBeUndefined();
  });
});
