// @vitest-environment happy-dom
import { act, fireEvent, render } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { UnifiedDropZone } from "../../../src/public/react/components/ds/unified-drop-zone.tsx";
import {
  APPLY_FORMAT_GUIDES,
  CHECKSUM_EXTRA_GUIDES,
  COMPRESS_ABOUT_GUIDES,
  COMPRESS_FORMAT_GUIDES,
  CONVERT_ABOUT_GUIDES,
  CONVERT_FORMAT_GUIDES,
  CREATE_EXTRA_GUIDES,
  EMULATOR_ABOUT_GUIDES,
  EXTRACT_FORMAT_GUIDES,
  IDENTIFY_EXTRA_GUIDES,
  SAVE_EDITOR_GUIDES,
  localizeGuides,
  WORKFLOW_GUIDES,
} from "../../../src/public/react/workflow-guides.ts";
import { DOC_SOURCES } from "../../../src/webapp/docs-routing.mjs";

/**
 * The step 1 Inputs section contract: hero vs add-row state classes, the composed
 * hint line, and the stable unified input id every workflow's tests upload
 * through.
 */

describe("UnifiedDropZone", () => {
  it("renders the empty-state hero as the step 1 Inputs step", () => {
    const { container } = render(
      <UnifiedDropZone
        big
        inputId="rom-weaver-input-file-unified"
        label="Drop a ROM or patches"
        onFiles={() => undefined}
        supported={[
          { extensions: ["sfc", "nes"], label: "ROMs" },
          { extensions: ["ips", "zip"], label: "Patches and archives" },
        ]}
      />,
    );
    const step = container.querySelector("section.step.is-input.is-empty");
    expect(step).toBeTruthy();
    expect(step?.querySelector("h1")?.textContent).toBe("Online ROM patcher.");
    expect(step?.querySelector("h1")?.closest("label, button")).toBeNull();
    expect(step?.querySelector(".step-num")?.textContent).toBe("1");
    expect(step?.querySelector(".step-title")?.textContent).toBe("Inputs");
    expect(step?.querySelector(".drop.hero.bare")).toBeTruthy();
    expect(step?.querySelector(".formats")).toBeNull();
    expect(step?.querySelector(".hero-formats-help")?.textContent).toContain("sfc, nes");
    expect(step?.querySelector(".hero-formats-help")?.textContent).toContain("ips, zip");
    expect(step?.querySelector(".hint")).toBeNull();
    expect(step?.querySelector("input[type=file]")?.id).toBe("rom-weaver-input-file-unified");
  });

  it("shrinks to the add-row once content is staged", () => {
    const { container } = render(
      <UnifiedDropZone inputId="rom-weaver-input-file-unified" label="Add more" onFiles={() => undefined} />,
    );
    const step = container.querySelector("section.step.is-input");
    expect(step?.classList.contains("is-empty")).toBe(false);
    expect(step?.querySelector("h1.sr-only")?.textContent).toBe("Online ROM patcher.");
    expect(step?.querySelector(".drop.hero")).toBeNull();
    expect(step?.querySelector(".drop .main.btnish")).toBeTruthy();
    expect(step?.querySelector(".hero-formats-help")).toBeNull();
  });

  it("keeps the full supported list outside the file-picker label", () => {
    const { container } = render(
      <UnifiedDropZone
        big
        addLabel="Add files"
        heroLabel="Drop files"
        heroLabelCoarse="Tap to add files"
        onFiles={() => undefined}
        supported={[{ label: "ROMs", extensions: ["sfc", "nes", "iso", "bin", "gba", "nds"] }]}
      />,
    );
    expect(container.querySelector(".formats")).toBeNull();
    const disclosure = container.querySelector("details.hero-formats-help");
    expect(disclosure?.hasAttribute("open")).toBe(false);
    expect(disclosure?.querySelector("summary .hero-help-title")?.textContent).toBe("Supported formats");
    expect(disclosure?.textContent).toContain("sfc, nes, iso, bin, gba, nds");
    expect(disclosure?.closest("label")).toBeNull();
  });

  it("puts onboarding and the workflow guide on one help line above the formats", () => {
    const { container } = render(
      <UnifiedDropZone
        big
        guide={{ path: "docs/apply-rom-patches", label: "ui.hero.applyGuide" }}
        onFiles={() => undefined}
        onboarding={<button className="onboarding-probe" type="button" />}
        supported={[{ label: "ROMs", extensions: ["sfc"] }]}
      />,
    );
    const help = container.querySelector(".hero-help");
    const links = help?.querySelector(":scope > .hero-help-list > .hero-help-links");
    expect(links?.firstElementChild?.className).toBe("onboarding-probe");
    const guide = links?.querySelector("a.hero-guide");
    expect(guide?.getAttribute("href")).toBe("/docs/apply-rom-patches");
    expect(guide?.querySelector(".hero-help-title")?.textContent).toBe("Read the Apply guide");
    expect(guide?.closest("label")).toBeNull();
    expect(links?.nextElementSibling?.matches("details.hero-formats-help")).toBe(true);
  });

  it("prerenders the guide link root-absolute, like the nav links", () => {
    // The prerender is written for the origin root so a crawler finds a valid link; the client
    // resolves it against the app base once hydrated.
    const html = renderToString(<UnifiedDropZone big guide={WORKFLOW_GUIDES.apply} onFiles={() => undefined} />);
    expect(html).toContain('href="/docs/apply-rom-patches"');
  });

  it.each(Object.entries(WORKFLOW_GUIDES))("links the %s guide to a published doc", (_workflow, guide) => {
    expect(DOC_SOURCES.some((source) => source.slug === guide.path)).toBe(true);
    const { container } = render(<UnifiedDropZone big guide={guide} onFiles={() => undefined} />);
    expect(container.querySelector(".hero-guide .hero-help-title")?.textContent).toMatch(/^Read the .+ guide$/u);
  });

  it("links every extra workflow guide to a published doc", () => {
    for (const guide of [
      ...EXTRACT_FORMAT_GUIDES,
      ...COMPRESS_FORMAT_GUIDES,
      ...CONVERT_FORMAT_GUIDES,
      ...CONVERT_ABOUT_GUIDES,
      ...CREATE_EXTRA_GUIDES,
      ...EMULATOR_ABOUT_GUIDES,
      ...CHECKSUM_EXTRA_GUIDES,
      ...IDENTIFY_EXTRA_GUIDES,
      ...SAVE_EDITOR_GUIDES,
      ...APPLY_FORMAT_GUIDES,
    ]) {
      expect(
        DOC_SOURCES.some((source) => source.slug === guide.path),
        guide.path,
      ).toBe(true);
    }
  });

  it("opens the BIN/CUE section in English and the translated CHD guide elsewhere", () => {
    const pathIn = (locale: string) => localizeGuides(COMPRESS_ABOUT_GUIDES, locale)[0]?.path;
    expect(pathIn("en")).toBe("docs/convert-to-chd#convert-a-bincue-disc-to-chd");
    expect(pathIn("pt-br")).toBe("docs/pt-br/convert-to-chd");
  });

  it("drops the help line once content is staged", () => {
    const { container } = render(
      <UnifiedDropZone
        guide={{ path: "docs/apply-rom-patches", label: "ui.hero.applyGuide" }}
        onFiles={() => undefined}
        onboarding={<button className="onboarding-probe" type="button" />}
      />,
    );
    expect(container.querySelector(".hero-help")).toBeNull();
    expect(container.querySelector(".onboarding-probe")).toBeNull();
  });

  it("opens the existing file input from the Inputs heading action", () => {
    const { container } = render(
      <UnifiedDropZone inputId="rom-weaver-input-file-unified" label="Add more" onFiles={() => undefined} />,
    );
    const input = container.querySelector("input[type=file]") as HTMLInputElement;
    const click = vi.spyOn(input, "click");
    fireEvent.click(container.querySelector(".step-head-action") as HTMLButtonElement);
    expect(click).toHaveBeenCalledTimes(1);
  });

  // CSS shows the button on iPhone and iPad only; single-file-picker.browser.test.js covers that.
  describe("the single-file button", () => {
    const zone = (props: Partial<Parameters<typeof UnifiedDropZone>[0]> = {}) => (
      <UnifiedDropZone
        accept=".nes"
        addLabel="Add more"
        heroLabel="Drop files"
        heroLabelCoarse="Tap to add files"
        inputId="zone-input"
        onFiles={() => undefined}
        {...props}
      />
    );
    const singleInput = (container: HTMLElement) =>
      container.querySelector<HTMLInputElement>(".single-file input") as HTMLInputElement;

    it.each([true, false])("is in the static HTML, and hydration changes nothing (empty zone: %s)", async (big) => {
      const container = document.createElement("div");
      container.innerHTML = renderToString(zone({ big }));
      const prerendered = container.innerHTML;
      expect(container.querySelector(".single-file")?.textContent).toBe(
        "Pick just one fileFiles reopens in the same folder",
      );

      const onRecoverableError = vi.fn();
      const root = await act(async () => hydrateRoot(container, zone({ big }), { onRecoverableError }));
      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(container.innerHTML).toBe(prerendered);
      await act(async () => root.unmount());
    });

    it("takes one file beside a picker that takes several", () => {
      const { container } = render(zone());
      expect(container.querySelector<HTMLInputElement>("#zone-input")?.multiple).toBe(true);
      expect(singleInput(container).multiple).toBe(false);
      expect(singleInput(container).accept).toBe(".nes");
    });

    it("is left out of a zone that takes one file", () => {
      const { container } = render(zone({ multiple: false }));
      expect(container.querySelector(".single-file")).toBeNull();
    });

    it("hands over picks from both buttons in order", () => {
      const picks: string[][] = [];
      const { container } = render(zone({ onFiles: (files) => picks.push(files.map((file) => file.name)) }));
      const several = container.querySelector("#zone-input") as HTMLInputElement;
      fireEvent.change(singleInput(container), { target: { files: [new File(["a"], "game.nes")] } });
      fireEvent.change(several, { target: { files: [new File(["b"], "hack.ips"), new File(["c"], "font.ips")] } });
      fireEvent.change(singleInput(container), { target: { files: [new File(["d"], "last.ips")] } });
      expect(picks).toEqual([["game.nes"], ["hack.ips", "font.ips"], ["last.ips"]]);
    });

    it("is disabled with the zone", () => {
      const { container } = render(zone({ disabled: true }));
      expect(container.querySelector(".single-file")?.getAttribute("aria-disabled")).toBe("true");
      expect(singleInput(container).disabled).toBe(true);
    });
  });
});
