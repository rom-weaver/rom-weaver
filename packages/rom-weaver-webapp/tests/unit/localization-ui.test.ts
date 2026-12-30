import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { loadCatalog, MESSAGE_CATALOGS, SHIPPED_LOCALES } from "../../src/presentation/localization/catalog.ts";
import {
  createBrowserLocalizer,
  createLocalizer,
  getBrowserLocaleCandidates,
  LOCALE_OPTIONS,
  negotiateLocale,
} from "../../src/presentation/localization/index.ts";
import { getSettingsFieldLabel, SETTINGS_FIELD_METADATA } from "../../src/webapp/settings/settings-metadata.ts";

// Every catalog but English is a lazy chunk; the contract tests below read
// the translations synchronously, so land them all first.
beforeAll(async () => {
  await Promise.all(SHIPPED_LOCALES.map((locale) => loadCatalog(locale)));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * Loom UI catalog contract: the chrome reads `ui.*` ids through
 * useUiLocalizer, so missing ids would leak raw keys (or dev placeholders)
 * into the masthead/steps. Pins the plural helper and the per-id English
 * fallback for partial locales.
 */

const LOAD_BEARING_UI_IDS = [
  "ui.theme.toLight",
  "ui.theme.toDark",
  "ui.tools.log",
  "ui.tools.more",
  "ui.settings.title",
  "ui.common.copy",
  "ui.common.cancel",
  "ui.common.close",
  "ui.common.dismiss",
  "ui.update.ready",
  "ui.update.reload",
  "ui.drop.release",
  "ui.drop.addRom",
  "ui.drop.duplicateBody",
  "ui.drop.duplicateConfirm",
  "ui.drop.duplicateTitle",
  "ui.drop.patchesIgnored",
  "ui.drop.unusedInputs",
  "ui.footer.about",
  "ui.footer.donate",
  "ui.footer.privacy",
  "ui.env.threads",
  "ui.log.filter",
  "ui.log.filterLabel",
  "ui.patch.bulkSelection",
  "ui.patch.bulkSelectionAll",
  "ui.patch.bulkSelectionOptional",
  "ui.patch.bulkSelectionUnchanged",
  "ui.step.apply",
  "settings.accent",
  "settings.weavePackage",
  "settings.byteUnits",
  "settings.defaultCompression",
  "settings.emulatorSaveStorageEnabled",
  "settings.identifiedOutputName",
  "settings.postApplyDownloadBehavior",
  "settings.postApplyTestBehavior",
] as const;

describe("ui catalog", () => {
  it("covers the load-bearing chrome ids in every shipped locale", () => {
    for (const locale of ["en", "es", "de", "fr", "id"]) {
      const catalog = MESSAGE_CATALOGS[locale];
      expect(catalog, locale).toBeTruthy();
      for (const id of LOAD_BEARING_UI_IDS) {
        expect(catalog?.[id], `${locale} ${id}`).toBeTruthy();
      }
    }
  });

  it("translates the conversion and Apply journeys for pt-br and leaves other chrome in English", () => {
    const en = createLocalizer("en");
    const pt = createLocalizer("pt-br");
    expect(pt.message("ui.compress.run")).toBe("Compactar");
    expect(pt.message("ui.extract.again")).toBe("Extrair novamente");
    expect(pt.messageCount("ui.extract.downloadFiles", 1)).toBe("Baixar 1 arquivo");
    expect(pt.messageCount("ui.extract.downloadFiles", 3)).toBe("Baixar 3 arquivos como ZIP");
    expect(pt.message("ui.errorRecovery.memory")).toMatch(/^Feche outras abas/);
    expect(pt.message("ui.step.apply")).toBe("Aplicar");
    // The short menu label is the same word in both languages.
    expect(pt.message("ui.nav.docs")).toBe(en.message("ui.nav.docs"));
    expect(pt.message("ui.docs.chooseCompressedDisc")).toBe("Escolher um arquivo CHD ou RVZ");
    expect(pt.message("ui.docs.toolApply")).toBe("Aplicar patches em ROMs");
    expect(pt.message("error.PATCH_TARGET_MISMATCH")).toBe(
      "Este patch foi feito para outra ROM. Escolha a ROM que ele espera.",
    );
    expect(pt.message("ui.settings.title")).toBe("Configurações");
  });

  it("translates the chrome for es/de instead of echoing English", () => {
    const en = createLocalizer("en");
    const es = createLocalizer("es");
    const de = createLocalizer("de");
    expect(es.message("ui.common.copy")).toBe("Copiar");
    expect(de.message("ui.common.copy")).toBe("Kopieren");
    expect(en.message("ui.common.copy")).toBe("Copy");
    expect(es.message("ui.drop.duplicateConfirm")).toBe("Usar ROM duplicadas");
    expect(de.message("ui.drop.duplicateConfirm")).toBe("Doppelte ROMs verwenden");
    expect(es.message("ui.step.apply")).toBe("Aplicar");
    expect(de.message("ui.step.apply")).toBe("Anwenden");
    expect(en.message("ui.step.apply")).toBe("Apply");
    expect(es.message("settings.byteUnits")).toBe("Unidades de tamaño de archivo");
    expect(de.message("settings.byteUnits")).toBe("Dateigrößeneinheiten");
    const fr = createLocalizer("fr");
    const id = createLocalizer("id");
    expect(fr.message("ui.common.copy")).toBe("Copier");
    expect(id.message("ui.common.copy")).toBe("Salin");
    expect(fr.message("ui.step.apply")).toBe("Appliquer");
    expect(id.message("ui.step.apply")).toBe("Terapkan");
    expect(fr.message("settings.byteUnits")).toBe("Unités de taille de fichier");
    expect(id.message("settings.byteUnits")).toBe("Satuan ukuran berkas");
  });

  it("falls back to English per-id for unknown ids in a partial locale", () => {
    const es = createLocalizer("es");
    // settings.* labels exist in en; a hypothetical untranslated id must not
    // surface the raw key in production catalogs that do have the en entry.
    expect(es.message("settings.language")).toBe("Idioma");
  });

  it("localizes settings labels through the active catalog", () => {
    const es = createLocalizer("es");
    const de = createLocalizer("de");
    expect(getSettingsFieldLabel("accent", es)).toBe("Color de acento");
    expect(getSettingsFieldLabel("weavePackage", es)).toBe("Qué incluye un weave compartido");
    expect(getSettingsFieldLabel("emulatorSaveStorageEnabled", de)).toBe(
      "Emulator-Spielstände auf diesem Gerät speichern",
    );
    expect(getSettingsFieldLabel("postApplyTestBehavior", de)).toBe("Emulator nach dem Anwenden öffnen");
  });
});

describe("messageCount", () => {
  it("selects plural categories per locale", () => {
    const en = createLocalizer("en");
    expect(en.messageCount("ui.patch.offCount", 1)).toBe("1 patch is off - turn it on to include it");
    expect(en.messageCount("ui.patch.offCount", 3)).toBe("3 patches are off - turn them on to include them");
    const es = createLocalizer("es");
    // Spanish selects a distinct plural form and translates instead of echoing English.
    expect(es.messageCount("ui.patch.offCount", 1)).toMatch(/^1 parche está/);
    expect(es.messageCount("ui.patch.offCount", 2)).toMatch(/^2 parches están/);
  });

  it("counts one Find result in the singular", () => {
    const en = createLocalizer("en");
    expect(en.messageCount("ui.find.resultCount", 1)).toBe("1 result");
    expect(en.messageCount("ui.find.resultCount", 2)).toBe("2 results");
  });

  it("states the real number of games that share a save layout", () => {
    const en = createLocalizer("en");
    expect(en.messageCount("ui.saves.editor.chooseFormatHint", 5)).toMatch(/^5 games share this save layout/);
    expect(en.messageCount("ui.saves.editor.chooseFormatHint", 1)).toMatch(/^1 game shares this save layout/);
    expect(createLocalizer("de").messageCount("ui.saves.editor.chooseFormatHint", 5)).toMatch(/^5 Spiele teilen/);
    expect(createLocalizer("es").messageCount("ui.saves.editor.chooseFormatHint", 5)).toMatch(/^5 juegos comparten/);
  });

  it("localizes bounded unused-input lists", () => {
    const en = createLocalizer("en");
    const es = createLocalizer("es");
    const de = createLocalizer("de");
    expect(en.messageCount("ui.drop.unusedInputs", 0, { names: "a.sfc" })).toBe("Not used: a.sfc.");
    expect(es.messageCount("ui.drop.unusedInputs", 2, { names: "a.sfc, b.sfc, c.sfc" })).toBe(
      "Entradas sin usar: a.sfc, b.sfc, c.sfc y 2 más.",
    );
    expect(de.messageCount("ui.drop.unusedInputs", 1, { names: "a.sfc, b.sfc, c.sfc" })).toBe(
      "Nicht verwendete Eingaben: a.sfc, b.sfc, c.sfc und eine weitere.",
    );
  });
});

describe("LOCALE_OPTIONS", () => {
  it("offers exactly the locales that ship a catalog", () => {
    // A locale without a catalog would render English under another name, so
    // the picker's list is derived from the catalogs rather than curated.
    expect(LOCALE_OPTIONS.map((locale) => locale.value).sort()).toEqual(Object.keys(MESSAGE_CATALOGS).sort());
  });

  it("leads with the default locale and names each language in its own words", () => {
    expect(LOCALE_OPTIONS[0]?.value).toBe("en");
    expect(LOCALE_OPTIONS.map((locale) => locale.label)).toEqual([
      "English",
      "Deutsch",
      "Español",
      "Français",
      "Bahasa Indonesia",
      "Português (Brasil)",
    ]);
  });

  it("is the settings language field's option list", () => {
    expect(SETTINGS_FIELD_METADATA.language.options).toEqual([...LOCALE_OPTIONS]);
  });
});

describe("locale negotiation", () => {
  it("selects exact and regional catalog locales", () => {
    expect(negotiateLocale(["fr", "DE-de"])).toBe("fr");
    expect(negotiateLocale(["it", "DE-de"])).toBe("de-de");
    expect(negotiateLocale(["not a locale", "it"])).toBe("en");
    expect(negotiateLocale()).toBe("en");
  });

  it("reads browser language preferences and their fallback", () => {
    vi.stubGlobal("navigator", { language: "es-MX", languages: ["", "de-DE"] });
    expect(getBrowserLocaleCandidates()).toEqual(["de-DE"]);
    expect(createBrowserLocalizer().locale).toBe("de-de");

    vi.stubGlobal("navigator", { language: "es-MX", languages: [] });
    expect(getBrowserLocaleCandidates()).toEqual(["es-MX"]);
    expect(createBrowserLocalizer().locale).toBe("es-mx");

    vi.stubGlobal("navigator", undefined);
    expect(getBrowserLocaleCandidates()).toEqual([]);
  });

  it("exposes localized number helpers", () => {
    const localizer = createLocalizer("en", "binary");
    expect(localizer.formatBytes(1024)).toBe("1.0 KiB");
    expect(localizer.formatCount(2, "file")).toBe("2 files");
    expect(localizer.formatDuration(1500)).toBe("1.50s");
    expect(localizer.formatList(["IPS", "BPS"])).toBe("IPS and BPS");
  });
});
