import { expect, test } from "vitest";
import { ALPHA_WORKFLOW_VIEWS, VIEW_TO_ROUTE_SLUG } from "../../src/webapp/app-routes.ts";
import { BETA_ROUTE_TITLES, WORKFLOW_SEO_ROUTES } from "../../src/webapp/workflow-seo.mjs";

// workflow-seo.mjs is loaded by plain Node scripts, so it cannot import the set.
// The set is empty right now; the check covers every view added to it later.
test("every alpha view has a page title and no indexable SEO route", () => {
  for (const view of ALPHA_WORKFLOW_VIEWS) {
    const slug = VIEW_TO_ROUTE_SLUG[view];
    expect(BETA_ROUTE_TITLES).toHaveProperty([slug]);
    expect(Object.values(WORKFLOW_SEO_ROUTES).map((route) => route.slug)).not.toContain(slug);
  }
});
