import { expect, test } from "vitest";
import { browserRuntime } from "../../src/platform/browser/workflow-runtime.ts";

test("RA alone keeps the engine warning for an unsupported file", async () => {
  const source = new File(["hello"], "notes.txt");
  const result = await browserRuntime.checksum.run({
    algorithms: ["ra"],
    autoExtract: true,
    fileName: source.name,
    source,
  });
  expect(result.checksums).toEqual({});
  expect(result.warnings).toContain("ra was not computed: no RetroAchievements platform was detected for this input");
});
