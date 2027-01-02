// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { GameRouteDialog } from "../../../src/webapp/components/game-route-dialog.tsx";

afterEach(cleanup);

const renderDialog = () => {
  const onCancel = vi.fn();
  const onChoose = vi.fn();
  const match = { algorithm: "crc32", database: "db", name: "Game (USA)", platform: "NES", variant: "" };
  const view = render(
    <RomWeaverSettingsProvider settings={{ language: "en" }}>
      <GameRouteDialog
        onCancel={onCancel}
        onChoose={onChoose}
        result={{
          checks: { checksums: {} },
          foundBy: "checksum",
          identification: { matches: [match], status: "matched" },
        }}
      />
    </RomWeaverSettingsProvider>,
  );
  return { onCancel, onChoose, view };
};

it.each([
  ["Patch it", "patcher"],
  ["Identify it", "identify"],
])("names the picked game and sends it on with %s", (label, page) => {
  const { onChoose, view } = renderDialog();
  const dialog = view.getByRole("dialog", { name: "What do you want to do with this game?" });
  expect(dialog.textContent).toContain("Game (USA)");
  fireEvent.click(view.getByRole("button", { name: new RegExp(`^${label}`, "u") }));
  expect(onChoose).toHaveBeenCalledExactlyOnceWith(page);
});

it("closes on Escape without choosing a page", () => {
  const { onCancel, onChoose } = renderDialog();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(onCancel).toHaveBeenCalledOnce();
  expect(onChoose).not.toHaveBeenCalled();
});
