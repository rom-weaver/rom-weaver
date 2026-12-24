// @vitest-environment happy-dom
import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { preloadCatalog } from "../../../src/presentation/localization/index.ts";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { WorkflowAbout } from "../../../src/webapp/components/workflow-about.tsx";

it("replaces the Compress guide links when the language changes", async () => {
  await preloadCatalog("pt-br");
  const about = (language: string) => (
    <RomWeaverSettingsProvider settings={{ language }}>
      <WorkflowAbout routeKey="compress" />
    </RomWeaverSettingsProvider>
  );
  const view = render(about("pt-br"));
  const hrefs = () =>
    [...view.container.querySelectorAll(".workflow-about-guides a")].map((link) => link.getAttribute("href"));
  // Both CHD links open the one translated guide.
  expect(hrefs().filter((href) => href?.endsWith("docs/pt-br/convert-to-chd"))).toHaveLength(2);

  view.rerender(about("en"));
  expect(hrefs()).toHaveLength(4);
  expect(hrefs().filter((href) => href?.includes("pt-br"))).toEqual([]);
});
