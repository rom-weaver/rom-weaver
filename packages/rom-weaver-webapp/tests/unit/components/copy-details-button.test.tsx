// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { copyToClipboard } from "../../../src/lib/clipboard.ts";
import { configureLogger, createLogger, flushDeferredLogs } from "../../../src/lib/logging.ts";
import { Notice } from "../../../src/public/react/components/ds/feedback.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { WorkflowErrorMessage } from "../../../src/public/react/workflow-error-message.tsx";
import { installLogStore } from "../../../src/webapp/log-store.ts";

vi.mock("../../../src/lib/clipboard.ts", () => ({ copyToClipboard: vi.fn(async () => undefined) }));

const renderNotice = (props: Partial<Parameters<typeof Notice>[0]> = {}) =>
  render(
    <RomWeaverSettingsProvider settings={{}}>
      <Notice copyDetails level="error" {...props}>
        <b>Could not load the save.</b> The file is empty.
      </Notice>
    </RomWeaverSettingsProvider>,
  );
const button = () => screen.queryByRole("button", { name: "Copy details" });

describe("Copy details on an error", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.mocked(copyToClipboard).mockClear();
    configureLogger({ level: "warn" });
  });

  it("copies the app, the error as shown, and the newest log lines", async () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    installLogStore();
    flushDeferredLogs();
    configureLogger({ level: "info" });
    const log = createLogger("copy-test");
    for (let line = 1; line <= 60; line += 1) log.info(`step ${line}`);
    renderNotice();

    await act(async () => void fireEvent.click(button() as HTMLElement));

    const text = String(vi.mocked(copyToClipboard).mock.calls[0]?.[0]);
    const [header, error, lines] = text.split("\n\n");
    expect(header).toContain(`Browser: ${navigator.userAgent}`);
    expect(header).toContain("Log: level info, from ");
    expect(error).toBe("Error: Could not load the save. The file is empty.");
    expect(lines?.split("\n")).toHaveLength(50);
    expect(lines).toContain("copy-test: step 11\n");
    expect(lines).toMatch(/copy-test: step 60$/);
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
  });

  it("keeps the shown lines apart and leaves out the controls", async () => {
    render(
      <RomWeaverSettingsProvider settings={{}}>
        <Notice copyDetails level="error">
          <WorkflowErrorMessage message="ARCHIVE_READ_FAILED: bad header" />
        </Notice>
      </RomWeaverSettingsProvider>,
    );
    const shown = document.querySelector(".notice-copy") as HTMLElement;
    const advice = shown.firstChild?.textContent?.trim();
    expect(shown.querySelector("a, summary")).not.toBeNull();

    await act(async () => void fireEvent.click(button() as HTMLElement));

    const text = String(vi.mocked(copyToClipboard).mock.calls[0]?.[0]);
    expect(text).toContain(`\n\nError: ${advice}\nARCHIVE_READ_FAILED: bad header`);
  });

  it("is only on errors that ask for it", () => {
    renderNotice({ copyDetails: false });
    expect(button()).toBeNull();
    cleanup();
    renderNotice({ level: "warn" });
    expect(button()).toBeNull();
    cleanup();
    renderNotice();
    expect(button()).not.toBeNull();
  });
});
