import { DropZone } from "../../src/public/react/components/ds/layout.tsx";
import { MenuRows } from "../../src/public/react/emulator-menu-row.tsx";
// @vitest-environment happy-dom
import { fireEvent, render, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { loadCatalog } from "../../src/presentation/localization/catalog.ts";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { HomeLoom } from "../../src/webapp/components/home-loom.tsx";
import { HomePage } from "../../src/webapp/components/home-page.tsx";
import { navigatorWith } from "./navigator-test-utils.ts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

beforeAll(async () => {
  await Promise.all([loadCatalog("de"), loadCatalog("es")]);
});

describe("HomeLoom", () => {
  it("labels the original, each patch in order, and the checked result", () => {
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ language: "en" }}>
        <HomeLoom />
      </RomWeaverSettingsProvider>,
    );
    expect(container.querySelector(".home-loom-beam.home-loom-top")?.textContent).toBe("Originalgame.chd");
    expect(Array.from(container.querySelectorAll(".home-loom-chip"), (chip) => chip.textContent)).toEqual([
      "1translation.bps.rar",
      "2bugfix.ips.zip",
      "3undub.xdelta.7z",
    ]);
    expect(container.querySelector(".home-loom-beam.home-loom-bottom")?.textContent).toBe(
      "Patchedpatched-game.chdSHA-1 checked",
    );
    expect(container.querySelector("figcaption")?.textContent).toContain("Patches apply in the order shown");
    // The drawing is decoration; the labels carry its meaning for assistive technology.
    const drawing = Array.from(container.querySelectorAll(".home-loom-bed, .home-loom-threads, .home-loom-band"));
    expect(drawing).toHaveLength(5);
    expect(drawing.every((node) => node.getAttribute("aria-hidden") === "true")).toBe(true);
  });
});

describe("HomePage", () => {
  it("offers separate disc conversion and extraction tiles, their guides, and offline preparation", () => {
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ language: "en" }}>
        <HomePage baseUrl="https://example.com/tools/" />
      </RomWeaverSettingsProvider>,
    );
    const convert = container.querySelector(".home-tile[href='/tools/convert-files']");
    const extract = container.querySelector(".home-tile[href='/tools/extract-files']");
    expect(convert?.textContent).toContain("Convert files");
    expect(convert?.textContent).toContain("such as CHD, RVZ, ISO, or ZIP");
    expect(extract?.textContent).toContain("ISO or BIN/CUE");
    const guides = container.querySelector(".home-guides");
    expect(guides?.querySelector("a[href='/tools/docs/extract-chd']")?.textContent).toBe("CHD to ISO guide");
    expect(guides?.querySelector("a[href='/tools/docs/convert-to-chd']")?.textContent).toBe("ISO to CHD guide");
    expect(guides?.querySelector("a[href='/tools/docs/convert-rvz-to-iso']")?.textContent).toBe("RVZ to ISO guide");
    expect(guides?.querySelector("a[href='/tools/docs/convert-to-rvz']")?.textContent).toBe("ISO to RVZ guide");
    expect(guides?.querySelector("a[href='/tools/docs/extract-z3ds']")?.textContent).toBe("Z3DS to 3DS guide");
    expect(guides?.querySelector("a[href='/tools/docs/convert-to-z3ds']")?.textContent).toBe("3DS to Z3DS guide");
    expect(guides?.querySelector("a[href='/tools/docs/convert-cia-to-cci']")?.textContent).toBe("CIA to CCI guide");
    expect(guides?.querySelector("a[href='/tools/docs/patch-ps2-games']")?.textContent).toBe("Patch PS2 games");
    expect(guides?.querySelector("a[href='/tools/docs/patch-gamecube-wii-games']")?.textContent).toBe(
      "Patch GameCube and Wii games",
    );
    expect(guides?.querySelector("a[href='/tools/docs/patch-3ds-roms']")?.textContent).toBe("Patch Nintendo 3DS ROMs");
    expect(guides?.querySelector("a[href='/tools/docs/apply-ppf-patch']")?.textContent).toBe("Apply a PPF patch");
    expect(guides?.querySelector("a[href='/tools/docs/patch-gba-roms']")?.textContent).toBe(
      "Patch Game Boy Advance ROMs",
    );
    expect(guides?.querySelector("a[href='/tools/docs/patch-snes-roms']")?.textContent).toBe("Patch SNES ROMs");
    expect(guides?.querySelector("a[href='/tools/docs/patch-nes-roms']")?.textContent).toBe("Patch NES ROMs");
    expect(guides?.querySelector("a[href='/tools/docs/patch-ds-roms']")?.textContent).toBe("Patch Nintendo DS ROMs");
    expect(guides?.querySelector("a[href='/tools/docs/patch-ps1-games']")?.textContent).toBe(
      "Patch PlayStation 1 games",
    );
    expect(guides?.querySelector("a[href='/tools/docs/convert-wbfs-to-iso']")?.textContent).toBe(
      "WBFS, GCZ, or WIA to ISO",
    );
    expect(guides?.querySelector("a[href='/tools/docs/convert-cso-to-iso']")?.textContent).toBe(
      "Decompress CSO to ISO",
    );
    expect(guides?.querySelector("a[href='/tools/docs/convert-ecm-to-bin']")?.textContent).toBe("Decode ECM to BIN");
    expect(guides?.querySelector("a[href='/tools/docs/extract-pbp']")?.textContent).toBe("Extract PlayStation PBP");
    expect(guides?.querySelector("a[href='/tools/docs/merge-bin-cue']")?.textContent).toBe("Merge or split BIN/CUE");
    expect(guides?.querySelector("a[href='/tools/docs/retroachievements-hash']")?.textContent).toBe(
      "Calculate a RetroAchievements hash",
    );
    expect(guides?.querySelector("a[href='/tools/docs/gamecube-save-editor']")?.textContent).toBe(
      "Edit GameCube saves",
    );
    expect(guides?.querySelector("a[href='/tools/docs/ds-save-editor']")?.textContent).toBe("Edit Nintendo DS saves");
    expect(guides?.querySelector("a[href='/tools/docs/n64-save-editor']")?.textContent).toBe("Edit Nintendo 64 saves");
    expect(guides?.querySelector("a[href='/tools/docs/ps2-save-editor']")?.textContent).toBe(
      "Edit PS2 memory card saves",
    );
    expect(guides?.querySelector("a[href='/tools/docs/snes-save-editor']")?.textContent).toBe(
      "Edit Super Nintendo saves",
    );
    expect(guides?.querySelector("a[href='/tools/docs/comparisons']")?.textContent).toBe("Compare with other tools");
    expect(guides?.querySelector("a[href='/tools/docs/edit-rom-headers']")?.textContent).toBe("Edit ROM headers");
    expect(guides?.querySelector("a[href='/tools/docs/pokemon-save-editor']")?.textContent).toBe("Edit Pokémon saves");
    expect(guides?.querySelector("a[href='/tools/docs/convert-game-saves-browser']")?.textContent).toBe(
      "Convert game saves",
    );
    expect(guides?.querySelector("a[href='/tools/docs/play-roms']")?.textContent).toBe("Play and test ROMs");
    expect(guides?.querySelector("a[href='/tools/docs/emulator-support']")?.textContent).toBe(
      "Supported emulated systems",
    );
    expect(guides?.querySelector("a[href='/tools/docs/play-ps2-games']")?.textContent).toBe("Play PS2 games");
    expect(guides?.querySelector("a[href='/tools/docs/play-gamecube-wii-games']")?.textContent).toBe(
      "Play GameCube and Wii games",
    );
    expect(guides?.querySelector("a[href='/tools/docs/play-3ds-roms']")?.textContent).toBe("Play Nintendo 3DS ROMs");
    expect(guides?.querySelector("a[href='/tools/docs/emulator-saves']")?.textContent).toBe(
      "Save and back up emulator progress",
    );
    expect(Array.from(guides?.querySelectorAll("h3") ?? [], (heading) => heading.textContent)).toEqual([
      "Patching guides",
      "Converting guides",
      "Checksum guides",
      "Save editing guides",
      "Emulator guides",
    ]);
    const offline = container.querySelector("a[href='/tools/docs/browser-settings#prepare-for-offline-use']");
    expect(offline?.textContent).toBe("Prepare for offline use");
    expect(offline?.parentElement?.textContent).toContain("separate downloads");
  });

  it("lists the tools before explaining what ROM Weaver is", () => {
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ language: "en" }}>
        <HomePage baseUrl="https://example.com/tools/" />
      </RomWeaverSettingsProvider>,
    );
    const routes = container.querySelector(".home-routes") as Element;
    const about = container.querySelector(".home-about") as Element;
    expect(routes.compareDocumentPosition(about) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("names each tool list after its group and counts the tools in it", () => {
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ language: "en" }}>
        <HomePage baseUrl="https://example.com/tools/" />
      </RomWeaverSettingsProvider>,
    );
    const lists = Array.from(container.querySelectorAll(".home-tile-list"), (list) => [
      document.getElementById(list.getAttribute("aria-labelledby") ?? "")?.textContent,
      list.querySelectorAll(".home-tile").length,
    ]);
    expect(lists).toEqual([
      ["Patches", 4],
      ["Cheats", 2],
      ["ROMs", 5],
      ["Files", 5],
    ]);
  });

  it("builds sub-path-safe workflow links and includes the public workflow copy", async () => {
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ language: "en" }}>
        <HomePage baseUrl="https://example.com/tools/" />
      </RomWeaverSettingsProvider>,
    );
    expect(container.querySelector(".home-practice a")?.getAttribute("href")).toMatch(/^\/tools\//);
    expect(Array.from(container.querySelectorAll(".home-tile"), (link) => link.getAttribute("href"))).toEqual([
      "/tools/apply-rom-patches",
      "/tools/create-rom-patch",
      "/tools/weave-rom-patches",
      "/tools/ppf-undo",
      "/tools/apply-cheats",
      "/tools/create-rom-cheat-patch",
      "/tools/identify-rom",
      "/tools/trim-rom",
      "/tools/create-m3u-playlist",
      "/tools/rom-emulator",
      "/tools/rom-save-editor",
      "/tools/file-checksum",
      "/tools/compress-files",
      "/tools/convert-files",
      "/tools/convert-save",
      "/tools/extract-files",
    ]);
    expect(container.querySelector(".home-tile[href='/tools/rom-save-editor'] .home-tile-beta")?.textContent).toBe(
      "Beta",
    );
    expect(container.querySelectorAll(".home-tile-beta")).toHaveLength(1);
    const tileText = (slug: string) => container.querySelector(`.home-tile[href='/tools/${slug}']`)?.textContent;
    expect(tileText("compress-files")).toMatch(/^Compress files.*ZIP or 7z/);
    expect(tileText("ppf-undo")).toMatch(/^PPF undo.*undo data/);
    expect(tileText("create-rom-cheat-patch")).toMatch(/^Create cheat patch.*cheat codes/);
    expect(tileText("convert-save")).toMatch(/^Convert save.*another emulator or flashcart/);
    expect(container.querySelector("a[href='/tools/docs/apply-bps-patch']")?.textContent).toBe("BPS guide");
    expect(container.querySelector("a[href='/tools/docs/fix-checksum-errors']")?.textContent).toBe(
      "Fix checksum errors",
    );
    expect(container.querySelector("a[href='/tools/docs/search-rom-checksums']")?.textContent).toBe(
      "Search by checksum",
    );
    expect(container.querySelector("a[href='/tools/docs/checksum-roms-browser']")?.textContent).toBe("Checksum guide");
    expect(container.querySelector("#home-title")?.textContent).toContain("Online ROM patcher and toolkit.");
    expect(container.textContent).toContain("Keep your files on your device.");
    expect(container.querySelector(".home-main-actions .home-practice")?.textContent).toBe(
      "No files yet? Patch a practice ROM, step by step",
    );
    expect(container.querySelector(".home-main-actions .home-pick")?.textContent).toBe("Choose files");
    expect(container.querySelector(".home-pick #home-file-input")).not.toBeNull();
    expect(container.querySelector("a[href='/tools/docs/supported-formats']")?.textContent).toContain(
      "See every format",
    );
    expect(container.querySelector("a[href='/tools/docs/features']")?.textContent).toContain("See what");
    expect(container.querySelector("a[href='/tools/docs/faq']")).not.toBeNull();
    const formatHeadings = Array.from(container.querySelectorAll(".home-format-group h3"), (item) => item.textContent);
    expect(formatHeadings).toEqual(["20 patch formats", "28 archive and disc formats", "8 checksum types"]);
    const patchChips = Array.from(
      container.querySelectorAll(".home-format-group:first-child .home-chips li"),
      (chip) => chip.textContent,
    );
    // Every extension of a format is listed, not only its first.
    expect(patchChips).toEqual(expect.arrayContaining([".bps", ".hdiff", ".hpatchz", ".bsp", ".bspatch"]));
    expect(new Set(patchChips).size).toBe(patchChips.length);
    expect(container.querySelector(".home-format-group:first-child .home-format-note")?.textContent).toBe(
      "Create can write 10 of these formats: .ips, .bps, .ups, .xdelta, .aps, .rup, .ppf, .ebp, .bdf, and .mod.",
    );
    expect(container.querySelector(".home-format-group:nth-child(2) .home-format-note")?.textContent).toBe(
      "Compress can write .zip, .7z, .cso, .zso, .pbp, .chd, .rvz, and .z3ds. The rest are extract-only.",
    );
    expect(container.querySelectorAll(".home-faq details")).toHaveLength(8);
    expect(container.querySelector(".home-about h2")?.textContent).toBe("What is ROM Weaver?");
    expect(container.querySelector(".home-about")?.textContent).toContain("ROM patcher");
    expect(container.querySelector(".home-loom-caption")?.textContent).toContain("Patches apply in the order shown");
    expect(Array.from(container.querySelectorAll(".home-trust-list h3"), (item) => item.textContent)).toEqual([
      "Works offline",
      "Originals stay as they were",
      "Open source",
    ]);
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", navigatorWith({ clipboard: { writeText } }));
    fireEvent.click(container.querySelector(".home-install-copy") as HTMLButtonElement);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining("install.sh")));
  });

  it.each([
    ["Windows NT 10.0", "Windows (PowerShell)", "Windows", "install.ps1"],
    ["Macintosh; Intel Mac OS X", "macOS / Linux", "macOS / Linux", "install.sh"],
    ["Linux x86_64", "macOS / Linux", "macOS / Linux", "install.sh"],
    ["iPhone; CPU iPhone OS 17_0 like Mac OS X", "macOS / Linux", "macOS / Linux", "install.sh"],
  ])("shows the installer for %s after hydration", (userAgent, label, tab, command) => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
    const page = (
      <RomWeaverSettingsProvider settings={{ language: "en" }}>
        <HomePage baseUrl="https://example.com/tools/" />
      </RomWeaverSettingsProvider>
    );
    expect(renderToString(page)).toContain("install.sh");
    const { container } = render(page);
    const commands = container.querySelectorAll(".home-install-code");
    expect(commands).toHaveLength(1);
    expect(commands[0]?.textContent).toContain(command);
    expect(container.querySelector(".home-install-copy")?.getAttribute("aria-label")).toBe(`Copy ${label}`);
    expect(container.querySelector(".home-install-methods [aria-pressed='true']")?.textContent).toBe(tab);
    expect(container.querySelector(".home-install-doc")?.textContent).toBe(`${label} install guide`);
    expect(container.querySelector(".home-install-doc")?.getAttribute("href")).toContain("/tools/docs/install#");
  });

  it("switches the install command when another method is picked", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Linux x86_64");
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ language: "en" }}>
        <HomePage baseUrl="https://example.com/tools/" />
      </RomWeaverSettingsProvider>,
    );
    const npm = Array.from(container.querySelectorAll(".home-install-methods button")).find(
      (button) => button.textContent === "npm",
    ) as HTMLButtonElement;
    fireEvent.click(npm);
    expect(npm.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector(".home-install-code")?.textContent).toBe("npm install --global rom-weaver");
    expect(container.querySelector(".home-install-doc")?.getAttribute("href")).toBe("/tools/docs/install#npm");
  });

  it("prerenders the Apply tile and drop zone that verify-seo-build.mjs checks", () => {
    const html = renderToString(
      <RomWeaverSettingsProvider settings={{ language: "en" }}>
        <HomePage baseUrl="https://rom-weaver.com/" />
      </RomWeaverSettingsProvider>,
    );
    expect(html).toContain('class="home-tile" href="/apply-rom-patches"');
    expect(html).toContain('id="home-file-input"');
  });

  it("hands picked files to the shell's router", () => {
    const picked: File[][] = [];
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ language: "en" }}>
        <HomePage baseUrl="https://example.com/" onFiles={(files) => picked.push(files)} />
      </RomWeaverSettingsProvider>,
    );
    const input = container.querySelector<HTMLInputElement>("#home-file-input");
    expect(input?.multiple).toBe(true);
    const files = [new File(["rom"], "game.sfc"), new File(["patch"], "hack.ips")];
    fireEvent.change(input as HTMLInputElement, { target: { files } });
    expect(picked.map((batch) => batch.map((file) => file.name))).toEqual([["game.sfc", "hack.ips"]]);
  });

  it("has a button that picks one file, which CSS shows on iPhone and iPad", () => {
    const picked: File[][] = [];
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ language: "en" }}>
        <HomePage baseUrl="https://example.com/" onFiles={(files) => picked.push(files)} />
      </RomWeaverSettingsProvider>,
    );
    expect(container.querySelector(".home-pick")?.textContent).toBe("Choose files");
    expect(container.querySelector<HTMLInputElement>("#home-file-input")?.multiple).toBe(true);
    expect(container.querySelector(".single-file")?.textContent).toBe(
      "Pick just one fileFiles reopens in the same folder",
    );
    const single = container.querySelector(".single-file input") as HTMLInputElement;
    expect(single.multiple).toBe(false);
    fireEvent.change(single, { target: { files: [new File(["rom"], "game.sfc")] } });
    expect(picked.map((batch) => batch.map((file) => file.name))).toEqual([["game.sfc"]]);
  });

  it("leaves the picker open to any file on desktop", () => {
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ language: "en" }}>
        <HomePage baseUrl="https://example.com/" />
      </RomWeaverSettingsProvider>,
    );
    expect(container.querySelector("#home-file-input")?.hasAttribute("accept")).toBe(false);
  });

  it("sends mobile Safari straight to Files instead of the photo menu", async () => {
    // With no `accept`, iOS opens Photo Library / Take Photo / Choose Files; a file-only list opens Files.
    vi.stubGlobal(
      "navigator",
      navigatorWith({
        maxTouchPoints: 5,
        platform: "iPhone",
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
      }),
    );
    const pickers = render(
      <RomWeaverSettingsProvider settings={{ language: "en" }}>
        <DropZone label="Add files" onFiles={vi.fn()} />
        <DropZone label="Limited" accept=".gba" onFiles={vi.fn()} />
        <MenuRows
          rows={[
            {
              key: "save",
              tab: "save",
              label: "Save",
              ejsName: "Save",
              control: { kind: "file", text: "Import", onFile: vi.fn() },
            },
          ]}
          stopped={false}
          onOpenTab={vi.fn()}
        />
      </RomWeaverSettingsProvider>,
    );
    const inputs = pickers.container.querySelectorAll<HTMLInputElement>('input[type="file"]');
    expect(inputs[0]?.accept).toContain("application/octet-stream");
    expect(inputs[1]?.accept).toBe(".gba");
    expect(inputs[2]?.accept).toContain("application/octet-stream");
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ language: "en" }}>
        <HomePage baseUrl="https://example.com/" />
      </RomWeaverSettingsProvider>,
    );
    const accept = () => container.querySelector("#home-file-input")?.getAttribute("accept");
    await waitFor(() => expect(accept()).toContain("application/octet-stream"));
    expect(accept()).not.toMatch(/image|video/);
  });

  it("falls back to root-relative routes when the base URL is invalid", () => {
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ language: "en" }}>
        <HomePage baseUrl="not a URL" />
      </RomWeaverSettingsProvider>,
    );
    expect(container.querySelector(".home-tile")?.getAttribute("href")).toBe("/apply-rom-patches");
    expect(container.querySelector("a[href='/create-rom-patch']")).toBeTruthy();
  });

  it("opens a translated guide where one exists and names the English ones", () => {
    const { container } = render(
      <RomWeaverSettingsProvider settings={{ language: "es" }}>
        <HomePage baseUrl="https://example.com/" />
      </RomWeaverSettingsProvider>,
    );
    expect(container.querySelector('.home-guides a[href="/docs/es/extract-chd"]')?.hasAttribute("hreflang")).toBe(
      false,
    );
    expect(container.querySelector('.home-guides a[href="/docs/extract-chd"]')).toBeNull();
    expect(container.querySelector('.home-guides a[href="/docs/es/apply-bps-patch"]')?.hasAttribute("hreflang")).toBe(
      false,
    );
    expect(container.querySelector('.home-guides a[href="/docs/apply-bps-patch"]')).toBeNull();
    expect(container.querySelector('.home-guides a[href="/docs/apply-ups-patch"]')?.getAttribute("hreflang")).toBe(
      "en",
    );
  });

  it("updates homepage copy and workflow names when the language changes", () => {
    const { container, rerender } = render(
      <RomWeaverSettingsProvider settings={{ language: "de" }}>
        <HomePage baseUrl="https://example.com/tools/" />
      </RomWeaverSettingsProvider>,
    );
    expect(container.querySelector("#home-title")?.textContent).toContain("Online-ROM-Patcher und Toolkit.");
    expect(container.querySelector(".home-tile")?.textContent).toContain("Patches anwenden");
    expect(container.querySelector(".home-practice")?.textContent).toContain("Noch keine Dateien?");
    expect(container.textContent).toContain("Befehlszeile");

    rerender(
      <RomWeaverSettingsProvider settings={{ language: "es" }}>
        <HomePage baseUrl="https://example.com/tools/" />
      </RomWeaverSettingsProvider>,
    );
    expect(container.querySelector("#home-title")?.textContent).toContain(
      "Parcheador de ROMs en línea y kit de herramientas.",
    );
    expect(container.querySelector(".home-tile")?.textContent).toContain("Aplicar parches");
    expect(container.querySelector(".home-practice")?.textContent).toContain("¿Aún no tienes archivos?");
    expect(container.textContent).toContain("Línea de comandos");
  });
});
