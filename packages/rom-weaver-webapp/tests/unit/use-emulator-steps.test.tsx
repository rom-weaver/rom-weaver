// @vitest-environment happy-dom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { configureLogger } from "../../src/lib/logging.ts";
import type { EmulatorSessionEntry } from "../../src/public/react/emulator-session-store.ts";
import { useEmulatorSteps } from "../../src/public/react/use-emulator-steps.ts";
import type { LogRecord } from "../../src/types/logging.ts";

const SAVE_ID = "a".repeat(40);
const game = (id: string): EmulatorSessionEntry => ({ fileName: `${id}.nes`, id, sizeBytes: 40_976, source: "local" });

describe("the emulator's steps in the log", () => {
  let records: LogRecord[];
  beforeEach(() => {
    records = [];
    configureLogger({ level: "info", sink: (record) => records.push(record) });
  });
  afterEach(() => {
    cleanup();
    configureLogger({ level: "warn", sink: null });
  });

  it("say when a game opens, starts and closes, but not its name", () => {
    const iframeRef = { current: { contentWindow: window } as unknown as HTMLIFrameElement };
    const { rerender, unmount } = renderHook(
      ({ id }: { id: string }) => useEmulatorSteps({ core: "nes", game: game(id), iframeRef, saveId: SAVE_ID }),
      { initialProps: { id: "Secret Hack" } },
    );
    const tell = (kind: string) => {
      const data = { gameId: SAVE_ID, kind, source: "rom-weaver-emulator" };
      window.dispatchEvent(new MessageEvent("message", { data, source: window }));
    };
    tell("save-sram");
    tell("game-started");
    rerender({ id: "Secret Hack" });
    unmount();

    expect(records.map(({ message }) => message)).toEqual(["opened a game", "started the game", "closed the game"]);
    expect(records[0]?.details).toEqual({ core: "nes", size: 40_976, source: "local" });
    expect(JSON.stringify(records)).not.toMatch(/Secret|aaaa/);
  });
});
