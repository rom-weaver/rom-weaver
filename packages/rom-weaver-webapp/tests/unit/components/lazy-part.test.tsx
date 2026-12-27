// @vitest-environment happy-dom
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { createLazySource, LazyDialog } from "../../../src/webapp/components/lazy-part.tsx";
import { LoadErrorBoundary } from "../../../src/webapp/components/load-error-boundary.tsx";

const Loaded = ({ label }: { label: string }) => <p>{label}</p>;

const renderDialog = (load: () => Promise<{ default: typeof Loaded }>) => {
  // React reports the caught error to the console; the assertions are on what stays rendered.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const source = createLazySource(load);
  const onClose = vi.fn();
  const onReload = vi.fn();
  const page = (open: boolean) => (
    <RomWeaverSettingsProvider settings={{}}>
      <LoadErrorBoundary area="app" fullPage onReload={() => undefined}>
        <input aria-label="Staged ROM" defaultValue="game.sfc" />
        {open ? (
          <LazyDialog area="console" onClose={onClose} onReload={onReload} source={source}>
            {(Dialog) => <Dialog label="Settings loaded" />}
          </LazyDialog>
        ) : null}
      </LoadErrorBoundary>
    </RomWeaverSettingsProvider>
  );
  const view = render(page(true));
  return { onClose, onReload, setOpen: (open: boolean) => view.rerender(page(open)) };
};

const failOnce = () =>
  vi
    .fn<() => Promise<{ default: typeof Loaded }>>()
    .mockRejectedValueOnce(new TypeError("Failed to fetch dynamically imported module"))
    .mockResolvedValue({ default: Loaded });

afterEach(() => vi.restoreAllMocks());

describe("LazyDialog", () => {
  it("keeps the app when a dialog fails to load, and loads it on Retry", async () => {
    const load = failOnce();
    renderDialog(load);

    const dialog = await screen.findByRole("dialog", { name: "This didn’t open" });
    expect(dialog.textContent).toContain("Check your connection");
    expect((screen.getByLabelText("Staged ROM") as HTMLInputElement).value).toBe("game.sfc");

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("Settings loaded")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("stays in the dialog when Retry fails too", async () => {
    const load = vi.fn(() => Promise.reject(new TypeError("offline")));
    const { onClose, onReload } = renderDialog(load);
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));

    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    fireEvent.click(await screen.findByRole("button", { name: "Reload" }));
    expect(onReload).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0] as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("Staged ROM")).toBeTruthy();
  });

  it("tries again when the dialog is closed and opened", async () => {
    const { setOpen } = renderDialog(failOnce());
    await screen.findByRole("dialog");

    setOpen(false);
    setOpen(true);

    expect(await screen.findByText("Settings loaded")).toBeTruthy();
  });
});
