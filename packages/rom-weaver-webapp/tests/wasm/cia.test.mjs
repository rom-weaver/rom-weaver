import { expect, it } from "vitest";
import {
  assertRunJsonSucceeded,
  joinGuestPath,
  readGuestFile,
  withTempFixture,
  writeGuestFile,
} from "./test-helpers.mjs";

const PRACTICE_PACKAGE = new URL("../../../../docs/samples/practice-discs/practice-package.cia", import.meta.url);

it("extracts the practice CIA to the CCI its guide describes", async () => {
  const response = await fetch(PRACTICE_PACKAGE);
  expect(response.ok).toBe(true);
  const cia = new Uint8Array(await response.arrayBuffer());
  await withTempFixture(async ({ dir, worker, opfsHandle }) => {
    const source = joinGuestPath(dir, "practice-package.cia");
    const output = joinGuestPath(dir, "converted");
    await writeGuestFile(opfsHandle, source, cia);
    assertRunJsonSucceeded(await worker.runJson(["extract", "--input", source, "--out-dir", output]), {
      command: "extract",
    });
    const cci = await readGuestFile(opfsHandle, joinGuestPath(output, "practice-package.cci"));
    expect(new TextDecoder().decode(cci.subarray(0x100, 0x104))).toBe("NCSD");
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", cci));
    expect(Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("")).toBe(
      "f3f6f2fef702ee2d9835ee8ecc563095bd4b670d",
    );
  });
});
