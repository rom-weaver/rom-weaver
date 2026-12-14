// @vitest-environment happy-dom
import { fireEvent, render } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { DocsConvertPicker } from "../../src/webapp/components/docs-convert-picker.tsx";

const renderPicker = (slug: string, onFiles?: (files: File[]) => Promise<void>) =>
  render(
    <RomWeaverSettingsProvider settings={{ language: "en" }}>
      <DocsConvertPicker onFiles={onFiles} slug={slug} />
    </RomWeaverSettingsProvider>,
  );

describe("DocsConvertPicker", () => {
  it.each([
    ["docs/extract-chd", ".chd,.rvz", "Choose a CHD or RVZ file"],
    ["docs/convert-rvz-to-iso", ".chd,.rvz", "Choose a CHD or RVZ file"],
    ["docs/convert-to-chd", ".iso,.cue,.bin", "Choose an ISO or CUE/BIN disc"],
    ["docs/convert-to-rvz", ".iso", "Choose an ISO file"],
    ["docs/extract-z3ds", ".z3ds,.zcci,.zcxi,.zcia,.z3dsx", "Choose a Z3DS file"],
  ])("offers a labelled picker on %s", (slug, accept, label) => {
    const { container } = renderPicker(slug);
    expect(container.querySelector("label")?.textContent).toContain(label);
    expect(container.querySelector("input[type=file]")?.getAttribute("accept")).toBe(accept);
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
