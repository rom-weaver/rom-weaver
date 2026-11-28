import { useState } from "react";
import type {
  BrowserPlaylistPlan,
  PlaylistSourceFile,
  PlaylistZipOptions,
} from "../platform/browser/browser-playlist-api.ts";
import type { Localizer } from "../presentation/localization/index.ts";
import { useKeptZip } from "./use-kept-zip.ts";

type PlaylistZipInput = PlaylistZipOptions & {
  /** The notice another action left; it wins over the ZIP's own. */
  done: string;
  files: PlaylistSourceFile[] | undefined;
  gameName: string;
  localizer: Localizer;
  plan: BrowserPlaylistPlan | null;
  /** Runs one busy action at a time. */
  runAction: (kind: "zip" | "download", action: () => Promise<void>) => Promise<void>;
  setDone: (notice: string) => void;
};

/**
 * Writes the playlist's ZIP, keeps it, and saves it. The write saves it once without a tap, and a
 * later tap of its own saves it again if that was blocked. A ZIP is kept only for the choices it was
 * written for: `writtenZip` is null once they change.
 */
export function usePlaylistZip({
  chd,
  done,
  files,
  gameName,
  layout,
  localizer,
  plan,
  rename,
  runAction,
  setDone,
}: PlaylistZipInput) {
  const { disposeZip, keepZip, keptZip, zipAbortRef } = useKeptZip();
  const [keptZipChoices, setKeptZipChoices] = useState("");
  const [zipPercent, setZipPercent] = useState<number | null>(null);

  const zipChoices = plan ? JSON.stringify([gameName, plan.discs, chd, layout, rename]) : "";
  const writtenZip = keptZip && keptZipChoices === zipChoices ? keptZip : null;

  const createZip = () => {
    if (!(plan && files)) return;
    const { discs } = plan;
    const choices = zipChoices;
    void runAction("zip", async () => {
      const abort = new AbortController();
      zipAbortRef.current = abort;
      setZipPercent(null);
      // Free the last ZIP first. A second one then needs no more free space than the first.
      disposeZip();
      try {
        const { writeBrowserPlaylistZip } = await import("../platform/browser/browser-playlist-api.ts");
        const output = await writeBrowserPlaylistZip({
          discs: discs.map((disc) => disc.path),
          files,
          name: gameName,
          onEvent: (event) => {
            if (!abort.signal.aborted && typeof event.percent === "number") setZipPercent(event.percent);
          },
          signal: abort.signal,
          zip: { chd, layout, rename },
        });
        if (!keepZip(output, abort.signal)) return;
        setKeptZipChoices(choices);
        // Warm the snapshot so a later download tap reaches the share sheet before its activation expires.
        void output.prepareDownload?.().catch(() => undefined);
        // Not interactive: this tap is too old for a share sheet, which then stays for the download tap.
        if (typeof window !== "undefined") await output.saveAs({ fileName: output.fileName });
      } catch (cause) {
        if (!abort.signal.aborted) throw cause;
      } finally {
        zipAbortRef.current = null;
        setZipPercent(null);
      }
    });
  };

  // The tap that saves the written ZIP again. It MUST be a tap of its own: after the long write, the one
  // that started it is too old for an installed iOS web app's share sheet.
  const downloadZip = () => {
    const output = writtenZip;
    if (!output) return;
    void runAction("download", async () => {
      await output.saveAs({ fileName: output.fileName, interactive: true });
      setDone(localizer.message("ui.playlist.doneZip", { fileName: output.fileName }));
    });
  };

  // A written ZIP is ready to download until another notice replaces it.
  const readyNotice = writtenZip ? localizer.message("ui.playlist.zipReady", { fileName: writtenZip.fileName }) : "";
  const notice = done || readyNotice;

  return { createZip, disposeZip, downloadZip, keptZip, notice, writtenZip, zipAbortRef, zipPercent };
}
