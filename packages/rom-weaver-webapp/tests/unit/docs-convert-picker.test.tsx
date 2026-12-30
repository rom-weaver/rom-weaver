// @vitest-environment happy-dom
import { fireEvent, render, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { DocsConvertPicker } from "../../src/webapp/components/docs-convert-picker.tsx";

const renderPicker = (slug: string, onFiles?: (files: File[]) => Promise<void>) =>
  render(
    <RomWeaverSettingsProvider settings={{ language: "en" }}>
      <DocsConvertPicker onFiles={onFiles} slug={slug} />
    </RomWeaverSettingsProvider>,
  );

describe("DocsConvertPicker", () => {
  it("marks its interface text with the interface language inside a translated guide", () => {
    const { container } = renderPicker("docs/es/convert-to-rvz");
    expect(container.querySelector(".docs-convert-pick")?.getAttribute("lang")).toBe("en");
  });

  it.each([
    ["docs/extract-chd", ".chd,.rvz", "Choose a CHD or RVZ file"],
    ["docs/convert-rvz-to-iso", ".chd,.rvz", "Choose a CHD or RVZ file"],
    ["docs/convert-to-chd", ".iso,.cue,.bin", "Choose an ISO or CUE/BIN disc"],
    ["docs/convert-to-rvz", ".gcm,.iso,.wbfs", "Choose an ISO file"],
    ["docs/extract-z3ds", ".z3ds,.z3dsx,.zcci,.zcia,.zcxi", "Choose a Z3DS file"],
    ["docs/convert-cia-to-cci", ".cia", "Choose a CIA file"],
    ["docs/convert-wbfs-to-iso", ".wbfs,.gcz,.wia,.ciso", "Choose an archive or disc image"],
    ["docs/convert-ecm-to-bin", ".ecm", "Choose an archive or disc image"],
    ["docs/convert-cso-to-iso", ".cso,.ciso,.zso", "Choose an archive or disc image"],
    ["docs/extract-pbp", ".pbp", "Choose an archive or disc image"],
    ["docs/merge-bin-cue", ".cue,.bin", "Choose an ISO or CUE/BIN disc"],
    ["docs/es/convert-to-chd", ".iso,.cue,.bin", "Choose an ISO or CUE/BIN disc"],
    ["docs/pt-br/convert-to-rvz", ".gcm,.iso,.wbfs", "Choose an ISO file"],
    ["docs/id/extract-z3ds", ".z3ds,.z3dsx,.zcci,.zcia,.zcxi", "Choose a Z3DS file"],
  ])("offers a labelled picker on %s", (slug, accept, label) => {
    const { container } = renderPicker(slug);
    expect(container.querySelector("label")?.textContent).toContain(label);
    expect(container.querySelector("input[type=file]")?.getAttribute("accept")).toBe(accept);
  });

  it.each([
    "docs/trim-roms-browser",
    "docs/identify-roms-browser",
    "docs/checksum-roms-browser",
    "docs/retroachievements-hash",
    "docs/extract-files-browser",
  ])("takes any file on the %s tool guide", (slug) => {
    const { container } = renderPicker(slug);
    expect(container.querySelector("input[type=file]")?.hasAttribute("accept")).toBe(false);
  });

  it.each(["docs/convert-to-rvz", "docs/trim-roms-browser"])("opens Files on mobile Safari for %s", async (slug) => {
    const agent = vi.spyOn(window.navigator, "userAgent", "get");
    agent.mockReturnValue(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
    );
    try {
      // Every file stays pickable, but through Files rather than the photo menu an unset `accept` opens.
      const { container } = renderPicker(slug);
      const accept = () => container.querySelector("input[type=file]")?.getAttribute("accept");
      await waitFor(() => expect(accept()).toContain("application/octet-stream"));
    } finally {
      agent.mockRestore();
    }
  });

  it("picks one file on iPhone, with a link for several only where the guide takes several", () => {
    const agent = vi.spyOn(window.navigator, "userAgent", "get");
    agent.mockReturnValue(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
    );
    try {
      const picks: string[][] = [];
      const { container } = renderPicker("docs/merge-bin-cue", async (files) => {
        picks.push(files.map((file) => file.name));
      });
      expect(container.querySelector<HTMLInputElement>(".docs-convert-btn input")?.multiple).toBe(false);
      const several = container.querySelector(".several-files + input") as HTMLInputElement;
      expect(several.multiple).toBe(true);
      fireEvent.change(several, { target: { files: [new File(["a"], "disc.cue"), new File(["b"], "disc.bin")] } });
      expect(picks).toEqual([["disc.cue", "disc.bin"]]);
      expect(renderPicker("docs/extract-chd").container.querySelector(".several-files")).toBeNull();
    } finally {
      agent.mockRestore();
    }
  });

  it("stays out of related-strip, whose stylesheet hides a strip with no tool links", () => {
    const { container } = renderPicker("docs/extract-chd");
    expect(container.querySelector(".related-strip")).toBeNull();
  });

  it("renders nothing on other guides", () => {
    expect(renderPicker("docs/apply-ips-patch").container.innerHTML).toBe("");
  });

  it("pre-renders the picker so the static HTML works before hydration", () => {
    const html = renderToString(
      <RomWeaverSettingsProvider settings={{ language: "en" }}>
        <DocsConvertPicker slug="docs/extract-chd" />
      </RomWeaverSettingsProvider>,
    );
    expect(html).toContain('type="file"');
  });

  it("hands every pick to the router and clears the input so the same file can be picked again", () => {
    const picks: string[][] = [];
    const { container } = renderPicker("docs/extract-chd", async (files) => {
      picks.push(files.map((file) => file.name));
    });
    const input = container.querySelector<HTMLInputElement>("input[type=file]");
    if (!input) throw new Error("picker input missing");
    for (let pick = 0; pick < 2; pick += 1) {
      fireEvent.change(input, { target: { files: [new File(["x"], "game.chd")] } });
    }
    expect(picks).toEqual([["game.chd"], ["game.chd"]]);
    expect(input.value).toBe("");
  });

  it("ignores a cancelled pick", () => {
    const picks: string[][] = [];
    const { container } = renderPicker("docs/extract-chd", async (files) => {
      picks.push(files.map((file) => file.name));
    });
    const input = container.querySelector<HTMLInputElement>("input[type=file]");
    if (!input) throw new Error("picker input missing");
    fireEvent.change(input, { target: { files: [] } });
    expect(picks).toEqual([]);
  });
});
