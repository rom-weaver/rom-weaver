import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { MARKDOWN_ROUTES } from "../functions/markdown-routes.js";

// The rule itself lives in the Cloudflare dashboard, so its documented copy is what can be checked.
test("the documented Markdown rewrite rule lists every page outside /docs/ that has a Markdown copy", () => {
  const doc = fs.readFileSync(new URL("../../../docs/development/ci.md", import.meta.url), "utf8");
  const listed = /http\.request\.uri\.path in \{([^}]*)\}\)/.exec(doc)?.[1].match(/[^"\s]+/g) ?? [];
  const expected = MARKDOWN_ROUTES.map(({ path }) => path).filter((path) => path !== "/" && !path.startsWith("/docs/"));
  assert.deepEqual(listed.sort(), expected.sort());
});
