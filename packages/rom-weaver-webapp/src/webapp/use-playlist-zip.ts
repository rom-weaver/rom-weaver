import { useFileNameSettings } from "./use-file-name-settings.ts";
import { useCallback, useState } from "react";
import type {
  BrowserPlaylistPlan,
  PlaylistSourceFile,
  PlaylistZipOptions,
} from "../platform/browser/browser-playlist-api.ts";
import type { Localizer } from "../presentation/localization/index.ts";
import { useCreateSettings } from "../public/react/settings-context.tsx";
import { useKeptZip } from "./use-kept-zip.ts";

type PlaylistZipInput = PlaylistZipOptions & {
  files: PlaylistSourceFile[] | undefined;
  gameName: string;
  localizer: Localizer;
  plan: BrowserPlaylistPlan | null;
  /** Runs one busy action at a time. */
  runAction: (kind: "zip" | "download", action: () => Promise<void>) => Promise<void>;
  setDone: (notice: string) => void;
};

/**
 * Writes the playlist's ZIP and saves it once without a tap.
 * `writtenZip` is null once its choices change or `forgetZip` runs. The ZIP stays kept until it is replaced.
 */
export function usePlaylistZip({
  compress,
  files,
  gameName,
  layout,
  localizer,
  plan,
  rename,
  runAction,
  setDone,
}: PlaylistZipInput) {
  const { disposeZip, keptZip, saveKeptZip, writeZip, zipAbortRef } = useKeptZip();
  const threads = useCreateSettings().workers?.threads;
  const fileNames = useFileNameSettings();
  const [keptZipChoices, setKeptZipChoices] = useState<string | null>(null);
  const [zipPercent, setZipPercent] = useState<number | null>(null);

  const zipChoices = plan ? JSON.stringify([gameName, plan.discs, fileNames, compress, layout, rename]) : "";
  const writtenZip = keptZip && keptZipChoices === zipChoices ? keptZip : null;

  /** Stops offering the kept ZIP, even when the choices come back to the ones it was written for. */
  const forgetZip = useCallback(() => setKeptZipChoices(null), []);

  const createZip = () => {
    if (!(plan && files)) return;
    const { discs } = plan;
    const choices = zipChoices;
    void runAction("zip", async () => {
      setZipPercent(null);
      try {
        await writeZip({
          onKept: () => setKeptZipChoices(choices),
          write: async (signal) => {
            const { writeBrowserPlaylistZip } = await import("../platform/browser/browser-playlist-api.ts");
            return writeBrowserPlaylistZip({
              discs: discs.map((disc) => disc.path),
              files,
              name: gameName,
              onEvent: (event) => {
                if (!signal.aborted && typeof event.percent === "number") setZipPercent(event.percent);
              },
              signal,
              threads,
              zip: { compress, layout, rename },
            });
          },
        });
      } finally {
        setZipPercent(null);
      }
    });
  };

  // The download tap MUST be its own tap (#1893).
  // The write's tap is too old for an iOS web app's share sheet.
  const downloadZip = () => {
    const output = writtenZip;
    if (!output) return;
    void runAction("download", async () => {
      await saveKeptZip(output);
      setDone(localizer.message("ui.playlist.doneDownloaded", { fileName: output.fileName }));
    });
  };

  return { createZip, disposeZip, downloadZip, forgetZip, keptZip, writtenZip, zipAbortRef, zipPercent };
}
