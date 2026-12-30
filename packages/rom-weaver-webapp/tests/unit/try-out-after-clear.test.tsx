// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { StartOverButton } from "../../src/public/react/components/ds/start-over.tsx";
import { createEmptyVitePageUpdateState, getPageUpdateState } from "../../src/webapp/page-update-state.ts";
import { createServiceWorkerCacheState } from "../../src/webapp/pwa/service-worker-cache-state.ts";
import { createWebappRootController } from "../../src/webapp/webapp-controller.ts";
import { createEmptyConfirmationDialogState, type WebappRootProps } from "../../src/webapp/webapp-root-types.ts";
import { WebappRoot } from "../../src/webapp/webapp-root.tsx";

// The page shell decides whether Apply is free. Its forms only report files and offer Clear.
vi.mock("../../src/public/react/apply-patch-form.tsx", () => ({
  ApplyPatchForm: ({ onInputsChange }: { onInputsChange?: (inputs: File[]) => void }) => (
    <>
      <button onClick={() => onInputsChange?.([new File(["rom"], "game.nes")])} type="button">
        Add ROM
      </button>
      <StartOverButton show />
    </>
  ),
}));
vi.mock("../../src/public/react/create-patch-form.tsx", () => ({
  CreatePatchForm: ({ onTryPatch }: { onTryPatch?: unknown }) => <p>{onTryPatch ? "Can try" : "Apply is in use"}</p>,
}));
vi.mock("../../src/webapp/components/changelog-panel.tsx", () => ({ ChangelogPanel: () => null }));

type View = WebappRootProps["state"]["currentView"];

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ json: async () => [], ok: true })),
  );
});

it("offers to try a patch again once Apply is cleared", async () => {
  const actions = new Proxy({}, { get: () => () => undefined }) as WebappRootProps["actions"];
  const noop = () => undefined;
  const controller = createWebappRootController({
    onApplySettings: noop,
    onCreatorViewRequested: () => true,
    onFocusField: noop,
    onLocalizationChange: noop,
    storage: undefined,
  });
  const page = (currentView: View) => (
    <WebappRoot
      actions={actions}
      confirmationDialog={createEmptyConfirmationDialogState()}
      pageUpdate={getPageUpdateState(createEmptyVitePageUpdateState())}
      serviceWorkerCache={createServiceWorkerCacheState()}
      state={{ ...controller.getState(), currentView, startup: { message: "", status: "ready" } }}
      urlSession={null}
    />
  );
  const { rerender } = render(page("patcher"));
  fireEvent.click(await screen.findByRole("button", { name: "Add ROM" }));
  rerender(page("creator"));
  await waitFor(() => expect(screen.getByText("Apply is in use")).toBeTruthy());

  rerender(page("patcher"));
  fireEvent.click(screen.getByRole("button", { name: /^Clear/ }));
  fireEvent.click(screen.getByRole("button", { name: "Clear and start over" }));
  rerender(page("creator"));
  await waitFor(() => expect(screen.getByText("Can try")).toBeTruthy());
});
