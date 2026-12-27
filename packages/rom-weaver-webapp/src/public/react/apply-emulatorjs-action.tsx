import { Gamepad } from "lucide-react";
import { useState } from "react";
import type { BrowserApplyResult } from "../../platform/browser/browser-api.ts";
import {
  addEntry,
  getApplyEntry,
  prepareEntry,
  releaseLargeEntries,
  setCurrentGame,
  setMsu1Files,
} from "./emulator-session-store.ts";
import { prepareEmulatorAudioContext, requestEmulatorStartFromUserAction } from "./emulator-audio-context.ts";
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
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  if (!(output && shown)) return null;
  if (!core) {
    const unavailableLabel = platform?.trim()
      ? localizer.message("ui.apply.emulator.unavailablePlatform", { platform: platform.trim() })
      : localizer.message("ui.apply.emulator.unavailable");
    return (
      <div className="emulatorjs-test">
        <button className="btn play" disabled id="rom-weaver-button-test-emulator" type="button">
          <Gamepad aria-hidden="true" />
          <span className="play-label">{unavailableLabel}</span>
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
    if (packFiles) setMsu1Files(retained.id, packFiles);
    setCurrentGame(retained.id);
    requestEmulatorStartFromUserAction(gameName);
    onSelectView?.("test");
  };
  const openInEmulator = async () => {
    setLoading(true);
    setError("");
    const isNewest = startOpenRequest();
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
        if (isNewest()) startRetainedEntry(findRetainedEntry(fileName));
        return;
      }
      prepareEmulatorAudioContext();
      releaseLargeEntries();
      const blob = requireOutputBlob(await output.getBlob?.(), localizer);
      const loaded = await loadEmulatorRom(blob, output.fileName);
      if (!isNewest()) {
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
        ...(packFiles ? { pendingMsu1Files: packFiles } : {}),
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
      setError(getPrepareErrorMessage(reason, localizer));
    } finally {
      setLoading(false);
    }
  };
  return (
    <div className="emulatorjs-test">
      <button
        aria-busy={loading}
        className="btn play"
        disabled={loading}
        id="rom-weaver-button-test-emulator"
        onClick={() => void openInEmulator()}
        type="button"
      >
        <Gamepad aria-hidden="true" />
        <span className="play-label">
          {loading ? localizer.message("ui.apply.emulator.preparing") : localizer.message("ui.finished.play")}
        </span>
        <span className="play-core mono">{core}</span>
      </button>
      {error ? (
        <p className="emulatorjs-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
};
