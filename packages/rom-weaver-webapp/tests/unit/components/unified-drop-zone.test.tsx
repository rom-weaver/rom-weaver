// @vitest-environment happy-dom
import { fireEvent, render } from "@testing-library/react";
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
    expect(disclosure?.querySelector("summary")?.textContent).toBe("Supported formats");
    expect(disclosure?.textContent).toContain("sfc, nes, iso, bin, gba, nds");
    expect(disclosure?.closest("label")).toBeNull();
  });

  it("puts onboarding under the drop area and the workflow guide on the help line above the formats", () => {
    const { container } = render(
      <UnifiedDropZone
        afterDropZone={<div className="after-probe" />}
        big
        guide={{ path: "docs/apply-rom-patches", label: "ui.hero.applyGuide" }}
        onFiles={() => undefined}
        onboarding={<button className="onboarding-probe" type="button" />}
        supported={[{ label: "ROMs", extensions: ["sfc"] }]}
      />,
    );
    const onboarding = container.querySelector(".onboarding-probe");
    expect(onboarding?.previousElementSibling?.matches(".drop.hero")).toBe(true);
    expect(onboarding?.nextElementSibling?.className).toBe("after-probe");
    expect(onboarding?.closest("label")).toBeNull();
    const help = container.querySelector(".hero-help");
    const links = help?.querySelector(":scope > .hero-help-links");
    const guide = links?.querySelector("a.hero-guide");
    expect(guide?.getAttribute("href")).toBe("/docs/apply-rom-patches");
    expect(guide?.textContent).toBe("Apply guide");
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
    expect(container.querySelector(".hero-guide")?.textContent).toMatch(/^[A-Z].* guide$/u);
  });

  it("links every extra workflow guide to a published doc", () => {
    for (const guide of [
      ...EXTRACT_FORMAT_GUIDES,
      ...COMPRESS_FORMAT_GUIDES,
      ...CONVERT_FORMAT_GUIDES,
      ...CONVERT_ABOUT_GUIDES,
      ...CREATE_EXTRA_GUIDES,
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
});
