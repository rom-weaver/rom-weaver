import { expect, test, vi } from "vitest";
import { runEmulatorBootCheck } from "../../src/public/react/components/emulator-boot-check.ts";
import { emulatorBiosUrl, PS2_CORE } from "../../src/public/react/components/emulatorjs.ts";
import teapotUrl from "../fixtures/ps2/teapot.chd?url";

const BOOT_TIMEOUT_MS = 90_000;

test(
  "the PS2 core boots a CHD to a picture and reads the disc in pieces",
  async () => {
    const response = await fetch(teapotUrl);
    expect(response.ok).toBe(true);
    const rom = await response.blob();
    const readWhole = vi.spyOn(rom, "arrayBuffer");
    const host = document.createElement("div");
    document.body.append(host);
    try {
      const outcome = await runEmulatorBootCheck({
        biosUrl: emulatorBiosUrl(PS2_CORE, false),
        checksum: "a".repeat(40),
        core: PS2_CORE,
        dataUrl: "/emulatorjs/data/",
        fileName: "teapot.chd",
        host,
        rom,
        signal: new AbortController().signal,
        timeoutMs: BOOT_TIMEOUT_MS,
      });
      expect(outcome).toMatchObject({ status: "boots" });
      expect(readWhole).not.toHaveBeenCalled();
    } finally {
      host.remove();
    }
  },
  BOOT_TIMEOUT_MS + 10_000,
);
