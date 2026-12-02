import { useEffect, useState } from "react";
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
 * `writtenZip` is null once its choices change. The ZIP is freed unless a write is still saving.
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
  const { disposeZip, isWriting, keptZip, saveKeptZip, writeZip, zipAbortRef } = useKeptZip();
  const threads = useCreateSettings().workers?.threads;
  const [keptZipChoices, setKeptZipChoices] = useState("");
  const [zipPercent, setZipPercent] = useState<number | null>(null);

  const zipChoices = plan ? JSON.stringify([gameName, plan.discs, compress, layout, rename]) : "";
  const writtenZip = keptZip && keptZipChoices === zipChoices ? keptZip : null;

  // A ZIP for other choices is no use and holds storage. A write that is still saving keeps it until the save returns.
  useEffect(() => {
    if (keptZip && keptZipChoices !== zipChoices && !isWriting) disposeZip();
  }, [disposeZip, isWriting, keptZip, keptZipChoices, zipChoices]);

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

  return { createZip, disposeZip, downloadZip, keptZip, writtenZip, zipAbortRef, zipPercent };
}
