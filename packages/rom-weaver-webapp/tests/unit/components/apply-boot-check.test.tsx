// @vitest-environment happy-dom
/** A stored output the check cannot read, with no new Apply or Reset to cancel it. */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BootCheckStatus } from "../../../src/public/react/apply-boot-check.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";

const loadRom = vi.hoisted(() => vi.fn());
vi.mock("../../../src/public/react/components/emulator-load-rom.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/public/react/components/emulator-load-rom.ts")>()),
  loadEmulatorRom: loadRom,
}));
vi.mock("../../../src/public/react/components/emulatorjs.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/public/react/components/emulatorjs.ts")>()),
  hasWebgl2: () => true,
}));
vi.mock("../../../src/public/react/boot-check-audio.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/public/react/boot-check-audio.ts")>()),
  closeBootCheckAudioContext: () => undefined,
  takeBootCheckAudioContext: () => ({ context: undefined }),
}));

afterEach(cleanup);

it.each(["NotReadableError", "NotFoundError"])("ends the checking state after a %s", async (name) => {
  let failRead: (error: Error) => void = () => undefined;
  loadRom.mockImplementation(
    () =>
      new Promise((_resolve, reject) => {
        failRead = reject;
      }),
  );
  const output = { fileName: "game.nes", getBlob: async () => new Blob(["rom"]) };
  render(
    <RomWeaverSettingsProvider>
      <BootCheckStatus core="nes" enabled output={output as never} />
    </RomWeaverSettingsProvider>,
  );
  await screen.findByRole("status");

  failRead(new DOMException("gone", name));

  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
});
