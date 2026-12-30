// @vitest-environment happy-dom
import { fireEvent, render } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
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
import { navigatorWith } from "../navigator-test-utils.ts";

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
    const links = help?.querySelector(":scope > .hero-help-links");
    expect(links?.firstElementChild?.className).toBe("onboarding-probe");
    const guide = links?.querySelector("a.hero-guide");
    expect(guide?.getAttribute("href")).toBe("/docs/apply-rom-patches");
    expect(guide?.textContent).toBe("Read the Apply guide");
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
    expect(container.querySelector(".hero-guide")?.textContent).toMatch(/^Read the .+ guide$/u);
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

  describe("on iPhone and iPad", () => {
    const setDevice = (userAgent: string, platform: string, maxTouchPoints: number) =>
      vi.stubGlobal("navigator", navigatorWith({ maxTouchPoints, platform, userAgent }));
    const IPHONE = [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
      "iPhone",
      5,
    ] as const;
    const zone = (props: Partial<Parameters<typeof UnifiedDropZone>[0]> = {}) => (
      <UnifiedDropZone
        addLabel="Add more"
        heroLabel="Drop files"
        heroLabelCoarse="Tap to add files"
        inputId="zone-input"
        onFiles={() => undefined}
        {...props}
      />
    );
    const severalLink = (container: HTMLElement) =>
      container.querySelector<HTMLButtonElement>("button.several-files") as HTMLButtonElement;
    const severalInput = (container: HTMLElement) =>
      container.querySelector<HTMLInputElement>(".several-files + input[type=file]") as HTMLInputElement;

    afterEach(() => vi.unstubAllGlobals());

    it.each([
      ["an iPhone", ...IPHONE],
      [
        "Chrome on an iPhone",
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/137.0 Mobile/15E148 Safari/604.1",
        "iPhone",
        5,
      ],
      [
        "an iPad that asks for desktop sites",
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15",
        "MacIntel",
        5,
      ],
    ])("picks one file and links to a picker for several on %s", (_device, userAgent, platform, touchPoints) => {
      setDevice(userAgent, platform, touchPoints);
      const { container } = render(zone({ accept: ".nes" }));
      expect(container.querySelector<HTMLInputElement>("#zone-input")?.multiple).toBe(false);
      expect(container.querySelector(".hint.coarse")?.textContent).toBe("Choose a file");
      expect(severalLink(container).textContent).toBe("Choose several files");
      expect(severalInput(container).multiple).toBe(true);
      expect(severalInput(container).accept).toBe(".nes");
    });

    it.each([
      [
        "a Mac",
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15",
        "MacIntel",
        0,
      ],
      [
        "Android",
        "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0 Mobile Safari/537.36",
        "Linux armv81",
        5,
      ],
    ])("keeps the picker for several files on %s", (_device, userAgent, platform, touchPoints) => {
      setDevice(userAgent, platform, touchPoints);
      const { container } = render(zone());
      expect(container.querySelector<HTMLInputElement>("#zone-input")?.multiple).toBe(true);
      expect(container.querySelector(".several-files")).toBeNull();
    });

    it("has no link in a zone that takes one file", () => {
      setDevice(...IPHONE);
      const { container } = render(zone({ multiple: false }));
      expect(container.querySelector(".several-files")).toBeNull();
    });

    it("prerenders the picker for several files, so the static HTML is the same on every device", () => {
      setDevice(...IPHONE);
      const html = renderToString(zone({ big: true }));
      expect(html).toMatch(/<input[^>]* multiple=""/);
      expect(html).not.toContain("several-files");
    });

    it("opens only its own picker from the link", () => {
      setDevice(...IPHONE);
      const onBrowseStart = vi.fn();
      const { container } = render(zone({ big: true, onBrowseStart }));
      const opened: string[] = [];
      for (const input of container.querySelectorAll<HTMLInputElement>("input[type=file]")) {
        input.addEventListener("click", () => opened.push(input.multiple ? "several" : "one"));
      }
      fireEvent.click(severalLink(container));
      expect(opened).toEqual(["several"]);
      expect(onBrowseStart).toHaveBeenCalledOnce();
    });

    it("hands over each single pick, then several files from the link", () => {
      setDevice(...IPHONE);
      const picks: string[][] = [];
      const { container } = render(zone({ onFiles: (files) => picks.push(files.map((file) => file.name)) }));
      const one = container.querySelector("#zone-input") as HTMLInputElement;
      fireEvent.change(one, { target: { files: [new File(["a"], "game.nes")] } });
      fireEvent.change(one, { target: { files: [new File(["b"], "hack.ips")] } });
      fireEvent.change(severalInput(container), {
        target: { files: [new File(["c"], "disc.cue"), new File(["d"], "disc.bin")] },
      });
      expect(picks).toEqual([["game.nes"], ["hack.ips"], ["disc.cue", "disc.bin"]]);
    });

    it("disables the link with the zone", () => {
      setDevice(...IPHONE);
      const { container } = render(zone({ disabled: true }));
      expect(severalLink(container).disabled).toBe(true);
      expect(severalInput(container).disabled).toBe(true);
    });
  });
});
