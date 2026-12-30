// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setWorkbenchActivity } from "../../src/lib/activity-store.ts";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { SUPPORT_PROMPT_OFF_EVENT, SupportPrompt } from "../../src/webapp/components/support-prompt.tsx";

const WORKFLOW = "support-prompt-test";
const OTHER_WORKFLOW = "support-prompt-other";

const promptTree = (supportPromptEnabled?: boolean) => (
  <RomWeaverSettingsProvider settings={supportPromptEnabled === undefined ? {} : { supportPromptEnabled }}>
    <SupportPrompt />
  </RomWeaverSettingsProvider>
);

const renderPrompt = () => render(promptTree());

const prompt = () => screen.getByTestId("rom-weaver-support-prompt");

type State = "done" | "failed" | "idle" | "ready" | "running";

const publish = (state: State, workflow = WORKFLOW) => act(() => setWorkbenchActivity(workflow, { state }));

// Output cards as the page holds them: one in a hidden tool, one showing a finished download.
const mountOutputCards = () => {
  const hiddenTool = document.body.appendChild(document.createElement("div"));
  hiddenTool.hidden = true;
  hiddenTool.innerHTML = `<div class="card outcard"><div class="support-prompt-slot"></div></div>`;
  const card = document.body.appendChild(document.createElement("div"));
  card.className = "card outcard";
  card.innerHTML = `<div class="result-actions"><button class="download-btn" type="button">Patched .nes</button></div><div class="support-prompt-slot"></div>`;
  vi.spyOn(card, "getClientRects").mockReturnValue([new DOMRect(0, 0, 360, 120)] as unknown as DOMRectList);
  return {
    remove: () => {
      hiddenTool.remove();
      card.remove();
    },
    slot: card.querySelector(".support-prompt-slot"),
  };
};

const clickAndSettle = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element);
    await Promise.resolve();
  });
};

describe("SupportPrompt", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(window, "open").mockReturnValue(null);
    publish("idle");
    publish("idle", OTHER_WORKFLOW);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    publish("idle");
    publish("idle", OTHER_WORKFLOW);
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
    const star = screen.getByRole("link", { name: "Star on GitHub" });
    const coffee = screen.getByRole("link", { name: /^Buy me a coffee/ });
    expect(screen.getAllByRole("link")).toEqual([star, coffee]);
    expect(star.classList.contains("primary")).toBe(true);
    expect(coffee.classList.contains("primary")).toBe(false);
    expect(star.getAttribute("href")).toBe("https://github.com/rom-weaver/rom-weaver/");
    expect(coffee.getAttribute("href")).toBe("https://ko-fi.com/brandonocasey");

    publish("running");
    expect(prompt().hidden).toBe(true);
  });

  it.each<[State]>([["ready"], ["failed"], ["done"]])(
    "follows the run that ended while another tool stays %s",
    (otherState) => {
      renderPrompt();
      publish(otherState, OTHER_WORKFLOW);

      // A cancelled run ends idle, not done.
      publish("running");
      publish("idle");
      expect(prompt().hidden).toBe(true);

      publish("running");
      publish("done");
      expect(prompt().hidden).toBe(false);
    },
  );

  it("opens only when the last run to end succeeds, and a save is not a run", () => {
    renderPrompt();
    publish("running", OTHER_WORKFLOW);
    publish("running");
    publish("done");
    expect(prompt().hidden).toBe(true);

    publish("done", OTHER_WORKFLOW);
    expect(prompt().hidden).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    act(() => setWorkbenchActivity(OTHER_WORKFLOW, { saving: true, state: "running" }));
    publish("running");
    publish("done");
    expect(prompt().hidden).toBe(false);
  });

  it.each([
    ["Dismiss", () => screen.getByRole("button", { name: "Dismiss" })],
    ["Don’t ask", () => screen.getByRole("button", { name: "Don’t ask" })],
  ])("sends focus back to where it came from when %s closes it", (_, control) => {
    const origin = document.body.appendChild(document.createElement("button"));
    renderPrompt();
    publish("running");
    publish("done");
    origin.focus();
    act(() => control().focus());
    fireEvent.click(control());
    expect(document.activeElement).toBe(origin);
    origin.remove();
  });

  it.each([
    ["a window refocus keeps it", "Dismiss", true],
    ["entering from the page body drops it", /^Buy me a coffee/, false],
  ])("tracks where focus came from: %s", (_, reentry, returns) => {
    const origin = document.body.appendChild(document.createElement("button"));
    renderPrompt();
    publish("running");
    publish("done");
    const dismiss = screen.getByRole("button", { name: "Dismiss" });
    origin.focus();
    act(() => dismiss.focus());
    // Focus leaves to nowhere (window blur or a click on blank page), then comes back without a source.
    act(() => dismiss.blur());
    act(() => screen.getByRole(reentry === "Dismiss" ? "button" : "link", { name: reentry }).focus());
    act(() => dismiss.focus());
    fireEvent.click(dismiss);
    expect(document.activeElement === origin).toBe(returns);
    origin.remove();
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
    ["Don’t ask", () => screen.getByRole("button", { name: "Don’t ask" })],
    ["following the coffee link", () => screen.getByRole("link", { name: /^Buy me a coffee/ })],
    ["following the star link", () => screen.getByRole("link", { name: "Star on GitHub" })],
  ])("never returns after %s, including after a reload", async (_, control) => {
    renderPrompt();
    publish("running");
    publish("done");
    await clickAndSettle(control());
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

  it("sits under the finished download, scrolled into view", () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);
    const cards = mountOutputCards();
    renderPrompt();
    publish("running");
    publish("done");
    expect(prompt().parentElement).toBe(cards.slot);
    expect(prompt().classList.contains("is-inline")).toBe(true);
    expect(prompt().hidden).toBe(false);
    expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ block: "nearest" }));

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(prompt().hidden).toBe(true);
    cards.remove();
  });

  it("skips a finished job inside a closed drawer", () => {
    const cards = mountOutputCards();
    const drawer = document.body.insertBefore(document.createElement("div"), document.body.firstChild);
    drawer.className = "cks";
    const jobCard = drawer.appendChild(document.createElement("div"));
    jobCard.innerHTML = `<div class="result-actions"><button class="download-btn"></button></div><div class="support-prompt-slot"></div>`;
    vi.spyOn(jobCard, "getClientRects").mockReturnValue([new DOMRect(0, 0, 360, 120)] as unknown as DOMRectList);
    renderPrompt();
    publish("running");
    publish("done");
    expect(prompt().parentElement).toBe(cards.slot);
    drawer.remove();
    cards.remove();
  });

  it("floats when no output card shows", () => {
    renderPrompt();
    publish("running");
    publish("done");
    expect(prompt().classList.contains("is-inline")).toBe(false);
    expect(prompt().hidden).toBe(false);
  });

  it("stays away while the Settings switch is off, and asks again once it is back on", () => {
    const view = render(promptTree(false));
    publish("running");
    publish("done");
    expect(prompt().hidden).toBe(true);

    localStorage.setItem("rom-weaver-support-prompt-done", "kofi");
    view.rerender(promptTree(true));
    expect(localStorage.getItem("rom-weaver-support-prompt-done")).toBeNull();
    publish("running");
    publish("done");
    expect(prompt().hidden).toBe(false);

    view.rerender(promptTree(false));
    expect(prompt().hidden).toBe(true);
  });

  it("turns the Settings switch off with Don’t ask, and after a Don’t ask from before it existed", () => {
    const off = vi.fn();
    window.addEventListener(SUPPORT_PROMPT_OFF_EVENT, off);
    renderPrompt();
    publish("running");
    publish("done");
    fireEvent.click(screen.getByRole("button", { name: "Don’t ask" }));
    expect(off).toHaveBeenCalledTimes(1);

    cleanup();
    renderPrompt();
    expect(off).toHaveBeenCalledTimes(2);

    cleanup();
    localStorage.setItem("rom-weaver-support-prompt-done", "star");
    renderPrompt();
    expect(off).toHaveBeenCalledTimes(2);
    window.removeEventListener(SUPPORT_PROMPT_OFF_EVENT, off);
  });
});
