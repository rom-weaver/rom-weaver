// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { ChecksumChdCheck, isChdFile } from "../../../src/webapp/components/checksum-chd-check.tsx";
import { recordRunSteps } from "../run-steps.ts";

const mocks = vi.hoisted(() => ({ verify: vi.fn() }));
vi.mock("../../../src/platform/browser/workflow-runtime.ts", () => ({
  browserRuntime: { compression: { verify: mocks.verify } },
}));

const chd = new File(["MComprHD"], "disc.chd");

const check = () => {
  render(
    <RomWeaverSettingsProvider>
      <ChecksumChdCheck file={chd} />
    </RomWeaverSettingsProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Check CHD" }));
};

describe("ChecksumChdCheck", () => {
  beforeEach(() => vi.clearAllMocks());

  it("offers itself for CHD files only", () => {
    expect(isChdFile(chd)).toBe(true);
    expect(isChdFile(new File([""], "DISC.CHD"))).toBe(true);
    expect(isChdFile(new File([""], "disc.iso"))).toBe(false);
  });

  it("checks the dropped file and says that it is intact", async () => {
    mocks.verify.mockResolvedValue({ sha1Verified: true, warnings: [] });
    check();
    expect(await screen.findByText("disc.chd is intact. Its data matches the SHA-1 in its header.")).toBeTruthy();
    expect(mocks.verify.mock.calls[0]?.[0].source).toBe(chd);
  });

  it("says when a CHD stores no SHA-1 to compare", async () => {
    mocks.verify.mockResolvedValue({ sha1Verified: false, warnings: [] });
    check();
    expect((await screen.findByRole("status")).textContent).toContain("stores no SHA-1");
  });

  it("reports a damaged CHD with the engine's reason", async () => {
    mocks.verify.mockRejectedValue(new Error("data sha1 mismatch"));
    check();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("disc.chd failed the check.");
    expect(alert.textContent).toContain("data sha1 mismatch");
    expect(screen.getByRole("button", { name: "Copy details" })).toBeTruthy();
  });

  it("logs a check that fails as a failed run", async () => {
    mocks.verify.mockRejectedValue(new Error("data sha1 mismatch"));
    const log = recordRunSteps();
    check();
    await screen.findByRole("alert");
    // The step is logged in an effect, which can run after the alert shows.
    await waitFor(() => expect(log.steps).toEqual(["chd check: running", "chd check: failed"]));
    log.stop();
  });

  it("does not call a differential CHD without its parent damaged", async () => {
    mocks.verify.mockRejectedValue(new Error("`disc.chd` is a differential chd that needs its parent"));
    check();
    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("disc.chd could not be checked.");
    expect(status.textContent).not.toContain("failed the check");
  });
});
