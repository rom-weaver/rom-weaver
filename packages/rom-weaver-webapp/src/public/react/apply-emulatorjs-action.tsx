import { Gamepad } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { BrowserApplyResult } from "../../platform/browser/browser-api.ts";
import {
  addEntry,
  getApplyEntry,
  prepareEntry,
  releaseLargeEntries,
  setCurrentGame,
  applyMsu1Pack,
} from "./emulator-session-store.ts";
import { prepareEmulatorAudioContext, requestEmulatorStartFromUserAction } from "./emulator-audio-context.ts";
import { ResultButton } from "./components/ds/result-actions.tsx";
import { createEmulatorGameIdentity } from "./components/emulator-document.ts";
import { loadEmulatorRom, releaseLoadedEmulatorRom, renameRomToOutput } from "./components/emulator-load-rom.ts";
import { loadedRomStorageFields } from "./components/loaded-rom-entry.ts";
import { startOpenRequest } from "./emulator-open-request.ts";
import { useUiLocalizer } from "./settings-context.tsx";

const findRetainedEntry = (fileName: string | undefined) => getApplyEntry(fileName) || getApplyEntry();

const requireOutputBlob = (blob: Blob | undefined, localizer: ReturnType<typeof useUiLocalizer>) => {
  if (!blob) throw new Error(localizer.message("ui.apply.emulator.unavailableOutput"));
  return blob;
};

const getPrepareErrorMessage = (reason: unknown, localizer: ReturnType<typeof useUiLocalizer>) =>
  reason instanceof Error ? reason.message : localizer.message("ui.apply.emulator.prepareFailed");

/** The loading and error state of a Test click. A load for an output that is gone MUST NOT add its game or switch to Test. */
const useOutputOpenRequest = (output: BrowserApplyResult["output"] | null | undefined) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const pendingRef = useRef<{ output: typeof output; isNewest: () => boolean } | null>(null);
  useEffect(() => {
    const pending = pendingRef.current;
    if (!pending || pending.output === output) return;
    pendingRef.current = null;
    // Leave a newer request alone: it has already overtaken this one.
    if (pending.isNewest()) startOpenRequest();
    setLoading(false);
  }, [output]);
  const beginOpen = () => {
    const pending = { output, isNewest: startOpenRequest() };
    pendingRef.current = pending;
    setLoading(true);
    setError("");
    return {
      isNewest: pending.isNewest,
      fail: (message: string) => {
        if (pendingRef.current === pending) setError(message);
      },
      finish: () => {
        if (pendingRef.current !== pending) return;
        pendingRef.current = null;
        setLoading(false);
      },
    };
  };
  return [loading, error, beginOpen] as const;
};

/** Reuse the completed output for Test without requiring another file selection. */
export const EmulatorJsAction = ({
  core,
  fileName,
  msu1Files,
  onSelectView,
  output,
  platform,
  shown,
  sourceSha1,
}: {
  core: string | undefined;
  fileName?: string;
  msu1Files?: File[];
  onSelectView?: (view: "test") => void;
  output?: BrowserApplyResult["output"] | null;
  platform?: string;
  shown: boolean;
  /** SHA-1 of the ROM that the patches were applied to. */
  sourceSha1?: string;
}) => {
  const localizer = useUiLocalizer();
  const [loading, error, beginOpen] = useOutputOpenRequest(output);
  if (!(output && shown)) return null;
  if (!core) {
    const unavailableLabel = platform?.trim()
      ? localizer.message("ui.apply.emulator.unavailablePlatform", { platform: platform.trim() })
      : localizer.message("ui.apply.emulator.unavailable");
    return (
      <div className="emulatorjs-test">
        <button className="btn result-btn" disabled id="rom-weaver-button-test-emulator" type="button">
          <Gamepad aria-hidden="true" />
          <span className="result-btn-note">{unavailableLabel}</span>
        </button>
      </div>
    );
  }
  const packFiles = core === "snes" && msu1Files?.length ? msu1Files : undefined;
  /** Starts the game that Apply already kept for Test. */
  const startRetainedEntry = (retained: ReturnType<typeof findRetainedEntry>) => {
    if (!retained?.checksum) throw new Error(localizer.message("ui.apply.emulator.missingChecksum"));
    const { gameName } = createEmulatorGameIdentity({
      checksum: retained.checksum,
      core: retained.core,
      fileName: retained.fileName,
    });
    prepareEmulatorAudioContext(gameName);
    applyMsu1Pack(retained.id, packFiles);
    setCurrentGame(retained.id);
    requestEmulatorStartFromUserAction(gameName);
    onSelectView?.("test");
  };
  const openInEmulator = async () => {
    const request = beginOpen();
    try {
      const retained = findRetainedEntry(fileName);
      if (retained?.checksum) {
        startRetainedEntry(retained);
        return;
      }
      if (retained) {
        prepareEmulatorAudioContext();
        releaseLargeEntries();
        await prepareEntry(retained.id);
        if (request.isNewest()) startRetainedEntry(findRetainedEntry(fileName));
        return;
      }
      prepareEmulatorAudioContext();
      releaseLargeEntries();
      const blob = requireOutputBlob(await output.getBlob?.(), localizer);
      const loaded = await loadEmulatorRom(blob, output.fileName);
      if (!request.isNewest()) {
        releaseLoadedEmulatorRom(loaded);
        return;
      }
      const entry = {
        blob: loaded.blob,
        checksum: loaded.checksum,
        saveIds: loaded.saveIds,
        gameCode: loaded.gameCode,
        sourceSha1,
        core,
        fileName: renameRomToOutput(output.fileName, loaded.fileName),
        id: output.id,
        platform,
        ...(packFiles ? { applyMsu1Files: packFiles, pendingMsu1Files: packFiles } : {}),
        ...loadedRomStorageFields(loaded),
        source: "apply" as const,
      };
      addEntry(entry);
      const { gameName } = createEmulatorGameIdentity(entry);
      prepareEmulatorAudioContext(gameName);
      setCurrentGame(output.id);
      requestEmulatorStartFromUserAction(gameName);
      onSelectView?.("test");
    } catch (reason) {
      request.fail(getPrepareErrorMessage(reason, localizer));
    } finally {
      request.finish();
    }
  };
  return (
    <div className="emulatorjs-test">
      <ResultButton
        busy={loading}
        className="go"
        icon={<Gamepad aria-hidden="true" />}
        id="rom-weaver-button-test-emulator"
        label={{ full: localizer.message(loading ? "ui.apply.emulator.preparing" : "ui.finished.play") }}
        note={{ full: localizer.message("ui.result.opensEmulator"), short: localizer.message("ui.result.inEmulator") }}
        onClick={() => void openInEmulator()}
      />
      {error ? (
        <p className="emulatorjs-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
};
