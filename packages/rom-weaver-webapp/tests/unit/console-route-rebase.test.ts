// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { deferConsoleRouteRebase, rebasePoppedConsoleRoute } from "../../src/webapp/console-route-rebase.ts";

/** Lands on `url` the way Back does, then returns where the entry ends up. */
const popTo = (url: string, language = "fr") => {
  window.history.replaceState(null, "", url);
  rebasePoppedConsoleRoute(language);
  return `${window.location.pathname}${window.location.hash}`;
};

describe("console route rebase", () => {
  it("moves only the entries of the page whose language changed", () => {
    deferConsoleRouteRebase("/es/apply-rom-patches", "/fr/apply-rom-patches", "fr");

    expect(popTo("/es/apply-rom-patches", "en")).toBe("/es/apply-rom-patches");
    expect(popTo("/fr/create-rom-patch")).toBe("/fr/create-rom-patch");
    expect(popTo("/es/apply-rom-patches#console-logs")).toBe("/fr/apply-rom-patches#console-logs");
    expect(popTo("/es/apply-rom-patches")).toBe("/fr/apply-rom-patches");
    expect(popTo("/es/apply-rom-patches")).toBe("/es/apply-rom-patches");
  });
});
