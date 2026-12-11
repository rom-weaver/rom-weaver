// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TrimToXisoNotice } from "../../../src/webapp/components/compress-trim-notice.tsx";

const ACTION = { name: "Trim to XISO instead" };
const file = new File(["disc"], "disc.iso");

describe("TrimToXisoNotice", () => {
  afterEach(cleanup);

  it("hands the staged file to Trim only when the button is clicked", () => {
    const onUseFilesInTrim = vi.fn();
    render(
      <TrimToXisoNotice files={[file]} onUseFilesInTrim={onUseFilesInTrim} platform="Microsoft Xbox" staging={false} />,
    );
    expect(screen.getByText(/Compress cannot write XISO images/)).toBeTruthy();
    expect(onUseFilesInTrim).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", ACTION));
    expect(onUseFilesInTrim).toHaveBeenCalledExactlyOnceWith([file]);
  });

  it("offers Trim for an entry opened from an .xiso", () => {
    render(<TrimToXisoNotice files={[file]} onUseFilesInTrim={vi.fn()} sourceName="disc.xiso" staging={false} />);
    expect(screen.getByRole("button", ACTION)).toBeTruthy();
  });

  it.each([
    ["a file that only has an .xiso name", { files: [new File(["x"], "fake.xiso")] }],
    ["a non-Xbox platform", { platform: "Nintendo Super Nintendo" }],
    ["a source still being read", { platform: "Microsoft Xbox", staging: true }],
    ["several files", { files: [file, new File(["x"], "b.iso")], platform: "Microsoft Xbox" }],
    ["no hand-off target", { onUseFilesInTrim: undefined, platform: "Microsoft Xbox" }],
  ])("offers nothing for %s", (_name, props) => {
    render(<TrimToXisoNotice files={[file]} onUseFilesInTrim={vi.fn()} staging={false} {...props} />);
    expect(screen.queryByRole("button", ACTION)).toBeNull();
  });
});
