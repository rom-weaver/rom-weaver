// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IdentifyRomHeaderJob } from "../../src/webapp/components/identify-rom-header-job.tsx";

const { editRomHeader, readRomHeader, triggerBrowserDownload } = vi.hoisted(() => ({
  editRomHeader: vi.fn(),
  readRomHeader: vi.fn(),
  triggerBrowserDownload: vi.fn(async () => undefined),
}));
vi.mock("../../src/platform/browser/browser-rom-header-api.ts", () => ({ editRomHeader, readRomHeader }));
vi.mock("../../src/platform/browser/browser-download.ts", () => ({ triggerBrowserDownload }));

const INFO = {
  checksum: { expected: "0x0001", stored: "0x0000", valid: false },
  header_offset: 0,
  system: "snes",
  system_name: "Super Nintendo",
};
const entry = (id: number, name: string) => ({ file: new File(["rom"], name), id });
const openDrawer = () => fireEvent.click(screen.getByRole("button", { name: /ROM header/u }));

beforeEach(() => {
  vi.clearAllMocks();
  readRomHeader.mockResolvedValue(INFO);
});
afterEach(cleanup);

describe("IdentifyRomHeaderJob", () => {
  it("gives each file's buttons their own id and name", async () => {
    render(<IdentifyRomHeaderJob files={[entry(1, "one.sfc"), entry(2, "two.sfc")]} />);
    openDrawer();
    expect(await screen.findByRole("button", { name: /checksum.*one\.sfc/iu })).toBeTruthy();
    expect(screen.getByRole("button", { name: /checksum.*two\.sfc/iu })).toBeTruthy();
    const ids = [...document.querySelectorAll("[id]")].map((element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("edits the archive member it read and names the copy after it", async () => {
    readRomHeader.mockResolvedValue({ ...INFO, extracted_name: "game.sfc", extracted_path: "dir/game.sfc" });
    editRomHeader.mockResolvedValue({ file: new File(["out"], "out.sfc"), warnings: [] });
    render(<IdentifyRomHeaderJob files={[entry(1, "bundle.zip")]} />);
    openDrawer();
    fireEvent.click(await screen.findByRole("button", { name: "Fix the checksum" }));
    await screen.findByRole("button", { name: /Download/u });
    expect(editRomHeader).toHaveBeenCalledWith(
      expect.objectContaining({ extractedPath: "dir/game.sfc", outputName: "game (fixed checksum).sfc" }),
    );
  });

  it.each([
    ["the drawer unmounts", (view: ReturnType<typeof render>) => view.unmount()],
    ["the file is removed", (view: ReturnType<typeof render>) => view.rerender(<IdentifyRomHeaderJob files={[]} />)],
  ])("aborts an edit and downloads nothing when %s", async (_case, leave) => {
    let finish: (value: unknown) => void = () => undefined;
    editRomHeader.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const view = render(<IdentifyRomHeaderJob files={[entry(1, "game.sfc")]} />);
    openDrawer();
    fireEvent.click(await screen.findByRole("button", { name: "Fix the checksum" }));
    await vi.waitFor(() => expect(editRomHeader).toHaveBeenCalled());
    leave(view);
    finish({ file: new File(["out"], "out.sfc"), warnings: [] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(editRomHeader.mock.calls[0][0].signal?.aborted).toBe(true);
    expect(triggerBrowserDownload).not.toHaveBeenCalled();
  });

  it("offers the details of a failed edit", async () => {
    editRomHeader.mockRejectedValue(new Error("The disk is full"));
    render(<IdentifyRomHeaderJob files={[entry(1, "game.sfc")]} />);
    openDrawer();
    fireEvent.click(await screen.findByRole("button", { name: "Fix the checksum" }));
    expect((await screen.findByRole("alert")).textContent).toContain("The disk is full");
    expect(screen.getByRole("button", { name: "Copy details" })).toBeTruthy();
  });

  it("says an archive with several ROMs needs one extracted first", async () => {
    readRomHeader.mockRejectedValue(
      Object.assign(new Error("probe payload resolution is ambiguous for `/work/two.zip`"), {
        details: { engineCode: "extract.ambiguous_entries" },
      }),
    );
    render(<IdentifyRomHeaderJob files={[entry(1, "two.zip")]} />);
    openDrawer();
    expect(await screen.findByText("This archive holds several ROMs. Extract one of them first.")).toBeTruthy();
  });

  it("says an archive of files that are not ROMs has no ROM header", async () => {
    readRomHeader.mockRejectedValue(
      Object.assign(new Error("no extract entries from `/work/patches.zip` matched --filter rom"), {
        details: { engineCode: "extract.no_matching_entries" },
      }),
    );
    render(<IdentifyRomHeaderJob files={[entry(1, "patches.zip")]} />);
    openDrawer();
    expect(await screen.findByText("rom-weaver found no ROM header that it can read in patches.zip.")).toBeTruthy();
  });

  it("names the file that has no ROM header", async () => {
    readRomHeader.mockResolvedValue(null);
    render(<IdentifyRomHeaderJob files={[entry(1, "notes.txt")]} />);
    openDrawer();
    expect(await screen.findByText("rom-weaver found no ROM header that it can read in notes.txt.")).toBeTruthy();
  });
});
