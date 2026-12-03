// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setWorkbenchActivity } from "../../src/lib/activity-store.ts";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { SupportPrompt } from "../../src/webapp/components/support-prompt.tsx";

const WORKFLOW = "support-prompt-test";

const renderPrompt = () =>
  render(
    <RomWeaverSettingsProvider settings={{}}>
      <SupportPrompt />
    </RomWeaverSettingsProvider>,
  );

const prompt = () => screen.getByTestId("rom-weaver-support-prompt");

const publish = (state: "done" | "idle" | "running") => act(() => setWorkbenchActivity(WORKFLOW, { state }));

describe("SupportPrompt", () => {
  beforeEach(() => {
    localStorage.clear();
    publish("idle");
  });
  afterEach(() => {
    cleanup();
    publish("idle");
  });

  it("opens only when a run finishes, and hides again while the next run works", () => {
    renderPrompt();
    expect(prompt().hidden).toBe(true);

    // A form that mounts with an output already done did not just finish a run.
    publish("done");
    expect(prompt().hidden).toBe(true);

    publish("running");
    publish("done");
    expect(prompt().hidden).toBe(false);
    expect(screen.getByRole("link", { name: "Star it" }).getAttribute("href")).toBe(
      "https://github.com/rom-weaver/rom-weaver/",
    );
    expect(screen.getByRole("link", { name: "Buy coffee" }).getAttribute("href")).toBe(
      "https://ko-fi.com/brandonocasey",
    );

    publish("running");
    expect(prompt().hidden).toBe(true);
  });

  it("comes back after a later run once dismissed", () => {
    renderPrompt();
    publish("running");
    publish("done");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(prompt().hidden).toBe(true);

    publish("running");
    publish("done");
    expect(prompt().hidden).toBe(false);
  });

  it.each([
    ["Don’t ask", () => fireEvent.click(screen.getByRole("button", { name: "Don’t ask" }))],
    ["following a link", () => fireEvent.click(screen.getByRole("link", { name: "Buy coffee" }))],
  ])("never returns after %s, including after a reload", (_, finish) => {
    renderPrompt();
    publish("running");
    publish("done");
    finish();
    expect(prompt().hidden).toBe(true);

    publish("running");
    publish("done");
    expect(prompt().hidden).toBe(true);

    cleanup();
    renderPrompt();
    publish("running");
    publish("done");
    expect(prompt().hidden).toBe(true);
  });
});
