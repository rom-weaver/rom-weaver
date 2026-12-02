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
  size: 2048,
});

/** Writes the ZIP on the first tap, then waits for the download button. */
const createZip = async (create: HTMLElement) => {
  fireEvent.click(create);
  return screen.findByRole("button", { name: /^Download Game\.zip/ });
};

/** Opens the Options drawer, which hides the Rename, Discs, and Layout selects while it is shut. */
const openOptions = () => {
  const head = screen.getByRole("button", { name: /^Options/ });
  if (head.getAttribute("aria-expanded") !== "true") fireEvent.click(head);
};

/** Picks a value in one of the Options selects, or in the format select with the label "Output format". */
const choose = (label: string, value: string) => {
  if (label !== "Output format") openOptions();
  fireEvent.change(screen.getByRole("combobox", { name: label }), { target: { value } });
};

export { choose, createZip, dropDiscs, openOptions, zipOutput };
