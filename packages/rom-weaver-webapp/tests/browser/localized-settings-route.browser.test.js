import { expect, test } from "vitest";
import { page } from "vitest/browser";
import {
  getDefaultSettings,
  LOCAL_STORAGE_SETTINGS_ID,
  serializeSettingsForStorage,
} from "../../src/webapp/settings/settings-state.ts";

test("a Settings language change on a localized route keeps the new localized URL", async () => {
  const previousUrl = location.href;
  const previousStorage = localStorage.getItem(LOCAL_STORAGE_SETTINGS_ID);
  const stored = serializeSettingsForStorage({ ...getDefaultSettings(), language: "de" });
  if (!stored) throw new Error("the saved language must produce settings to persist");
  localStorage.setItem(LOCAL_STORAGE_SETTINGS_ID, stored);
  history.replaceState(null, "", "/es/apply-rom-patches");
  const canonical = document.createElement("link");
  canonical.rel = "canonical";
  const ogLocale = document.createElement("meta");
  ogLocale.setAttribute("property", "og:locale");
  const ogUrl = document.createElement("meta");
  ogUrl.setAttribute("property", "og:url");
  document.head.append(canonical, ogLocale, ogUrl);
  const root = document.createElement("div");
  root.id = "webapp-root";
  document.body.append(root);
  try {
    await import("../../src/webapp/webapp.ts");
    await expect.poll(() => document.querySelector(".topbar-tools .settings-tool")).toBeTruthy();
    await page.elementLocator(document.querySelector(".topbar-tools .settings-tool")).click();
    await expect.poll(() => document.querySelector(".log-dlg .settings-body")).toBeTruthy();
    await expect.poll(() => document.querySelector("#settings-language")?.value).toBe("es");
    const language = document.querySelector("#settings-language");
    language.value = "pt-br";
    language.dispatchEvent(new Event("change", { bubbles: true }));
    await expect.poll(() => document.querySelector("#settings-language")?.value).toBe("pt-br");

    await expect.poll(() => location.pathname).toBe("/pt-br/apply-rom-patches");
    const getCloseButton = () => document.querySelector(".log-dlg .console-head .dlg-x");
    // The locator goes by the button's name, so wait until the new language has loaded.
    await expect.poll(() => getCloseButton()?.getAttribute("aria-label")).toBe("Fechar");
    await page.elementLocator(getCloseButton()).click();
    await expect.poll(() => document.querySelector(".log-dlg")).toBeNull();
    expect(document.title).toContain("Patcher de ROM online");
    await expect.poll(() => canonical.getAttribute("href")).toBe("https://rom-weaver.com/pt-br/apply-rom-patches");
    expect(ogLocale.getAttribute("content")).toBe("pt_BR");
    expect(ogUrl.getAttribute("content")).toBe("https://rom-weaver.com/pt-br/apply-rom-patches");
    expect(JSON.parse(localStorage.getItem(LOCAL_STORAGE_SETTINGS_ID) ?? "{}").common?.language).toBe("pt-br");

    // Back leaves Settings through the page's older history entry, which still has the old locale.
    await page.elementLocator(document.querySelector(".topbar-tools .settings-tool")).click();
    await expect.poll(() => document.querySelector("#settings-language")?.value).toBe("pt-br");
    const reopened = document.querySelector("#settings-language");
    reopened.value = "fr";
    reopened.dispatchEvent(new Event("change", { bubbles: true }));
    await expect.poll(() => location.pathname).toBe("/fr/apply-rom-patches");
    history.back();
    await expect.poll(() => document.querySelector(".log-dlg")).toBeNull();
    await expect.poll(() => location.pathname).toBe("/fr/apply-rom-patches");
    expect(JSON.parse(localStorage.getItem(LOCAL_STORAGE_SETTINGS_ID) ?? "{}").common?.language).toBe("fr");
    await expect.poll(() => canonical.getAttribute("href")).toBe("https://rom-weaver.com/fr/apply-rom-patches");

    // Back under the reset question must not leave it answerable.
    // Closing on Back re-pushes the console entry and pops it again; let that finish.
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(location.hash).toBe("");
    await page.elementLocator(document.querySelector(".topbar-tools .settings-tool")).click();
    await expect.poll(() => document.querySelector(".log-dlg .settings-defaults")).toBeTruthy();
    document.querySelector(".log-dlg .settings-defaults").click();
    await expect.poll(() => page.getByRole("dialog").elements().length).toBe(2);
    history.back();
    await expect.poll(() => page.getByRole("dialog").elements().length).toBe(0);
  } finally {
    if (previousStorage === null) localStorage.removeItem(LOCAL_STORAGE_SETTINGS_ID);
    else localStorage.setItem(LOCAL_STORAGE_SETTINGS_ID, previousStorage);
    history.replaceState(null, "", previousUrl);
    canonical.remove();
    ogLocale.remove();
    ogUrl.remove();
    root.remove();
  }
});
