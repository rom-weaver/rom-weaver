// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConvertPatchNotice } from "../../../src/webapp/components/convert-patch-notice.tsx";

const patch = new File(["PATCH"], "hack.ips");
const rom = new File(["rom"], "game.sfc");

describe("ConvertPatchNotice", () => {
  afterEach(cleanup);

  it("explains that a format change needs the ROM and hands every staged file to Create", () => {
    const onUseFilesInCreate = vi.fn();
    render(<ConvertPatchNotice files={[rom, patch]} onUseFilesInCreate={onUseFilesInCreate} />);
    expect(screen.getByText(/needs the original ROM/)).toBeTruthy();
    expect(onUseFilesInCreate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Open in Create" }));
    expect(onUseFilesInCreate).toHaveBeenCalledExactlyOnceWith([rom, patch]);
  });

  it.each([
    ["no patch is staged", { files: [rom], onUseFilesInCreate: vi.fn() }],
    ["there is no hand-off target", { files: [patch], onUseFilesInCreate: undefined }],
  ])("stays hidden when %s", (_name, props) => {
    render(<ConvertPatchNotice {...props} />);
    expect(screen.queryByRole("button", { name: "Open in Create" })).toBeNull();
  });
});
