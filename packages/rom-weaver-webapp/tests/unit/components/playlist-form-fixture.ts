import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, vi } from "vitest";

/** Drops two discs on the form and returns the enabled "Create Game.zip" button. */
const dropDiscs = async () => {
  fireEvent.change(screen.getByLabelText("Drop the discs of one game"), {
    target: {
      files: [new File(["two"], "Game (Disc 2).cue"), new File(["one"], "Game (Disc 1).cue")],
    },
  });
  const download = await screen.findByRole("button", { name: "Create Game.zip" });
  await waitFor(() => expect((download as HTMLButtonElement).disabled).toBe(false));
  return download;
};

const zipOutput = () => ({
  dispose: vi.fn(async () => undefined),
  fileName: "Game.zip",
  prepareDownload: vi.fn(async () => undefined),
  saveAs: vi.fn(async () => undefined),
});

/** Writes the ZIP on the first tap, then waits for the download button. */
const createZip = async (create: HTMLElement) => {
  fireEvent.click(create);
  await screen.findByText("Game.zip is ready. If it did not download, select the download button.");
  return screen.getByRole("button", { name: "Download Game.zip" });
};

export { createZip, dropDiscs, zipOutput };
