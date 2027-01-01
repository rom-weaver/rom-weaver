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

  it("names the file's own checksum in the closed heading: the CRC32, or the start of the SHA-1", () => {
    const quickChecksum = (checksums?: { crc32?: string; sha1?: string }, detailedViewEnabled = false, open = false) =>
      render(
        <RomWeaverSettingsProvider settings={{ detailedViewEnabled }}>
          <RomInputPanels
            info={{
              bytes: 4,
              database: { checksums: { crc32: "deadbeef" }, variantId: "raw" },
              open,
              ...(checksums ? { checksums } : {}),
            }}
          />
        </RomWeaverSettingsProvider>,
      ).container.querySelector(".cks-head .quick-sum")?.textContent;
    const sha1 = "0123456789abcdef0123456789abcdef01234567";
    expect(quickChecksum({ crc32: "1234abcd", sha1 })).toBe("CRC32 1234abcd");
    expect(quickChecksum({ crc32: "1234abcd" }, true)).toBe("CRC32 1234abcd");
    expect(quickChecksum({ sha1 })).toBe("SHA-1 01234567…");
    // The open drawer lists it in full.
    expect(quickChecksum({ crc32: "1234abcd" }, false, true)).toBeUndefined();
    // The database's claim isn't the file's checksum.
    expect(quickChecksum()).toBeUndefined();
  });
});
