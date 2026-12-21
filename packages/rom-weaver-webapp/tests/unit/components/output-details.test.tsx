// @vitest-environment happy-dom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { buildApplyOutputDetails, buildTotalTimeReadout } from "../../../src/public/react/apply-output-details.tsx";
import { createEmptyPatcherOutputState } from "../../../src/public/react/patcher-presentation.ts";
import { OutputDetailsReadouts, OutputDetailsRows } from "../../../src/public/react/components/ds/output-details.tsx";
import { formatDownloadSizeText } from "../../../src/public/react/patcher-presentation.ts";

describe("output details", () => {
  it("formats the size line as from → to (ratio)", () => {
    expect(formatDownloadSizeText({ fromSize: "1.46 GB", ratio: "10.8%", size: "157.9 MB" })).toBe(
      "1.46 GB → 157.9 MB (10.8%)",
    );
    expect(formatDownloadSizeText({ fromSize: "10 KB", size: "10 KB" })).toBe("10 KB");
    expect(formatDownloadSizeText(null)).toBeUndefined();
  });

  it("shows the size line and compress time as header chips, without total time", () => {
    const { container } = render(
      <OutputDetailsReadouts compressTiming="8.22s" sizeText="1.46 GB → 157.9 MB (10.8%)" totalTiming="8.57s" />,
    );
    const chips = [...container.querySelectorAll(".rb")].map((chip) => chip.textContent);
    expect(chips).toEqual(["1.46 GB → 157.9 MB (10.8%)", "Compress8.22s"]);
  });

  it("lists only the rows that have a value", () => {
    const { container } = render(<OutputDetailsRows size="157.9 MB" totalTiming="8.57s" />);
    const rows = [...container.querySelectorAll(".outdetails-rows > div")].map((row) => row.textContent);
    expect(rows).toEqual(["Final size157.9 MB", "Total time8.57s"]);
  });

  it("builds the apply Details drawer only once an output is pending", () => {
    const idle = createEmptyPatcherOutputState();
    expect(buildApplyOutputDetails(idle)).toBeNull();
    const finished = {
      ...idle,
      compressTiming: "8.22s",
      downloadSummary: { fromSize: "1.46 GB", ratio: "10.8%", size: "157.9 MB" },
      totalTiming: "8.57s",
    };
    const panel = buildApplyOutputDetails(finished);
    expect(panel).not.toBeNull();
    const { container } = render(<>{panel?.readouts}</>);
    expect([...container.querySelectorAll(".rb")].map((chip) => chip.textContent)).toEqual([
      "1.46 GB → 157.9 MB (10.8%)",
      "Compress8.22s",
    ]);
  });

  it("shows the Options total-time chip only after the run finishes", () => {
    const localizer = { message: (id: string) => (id === "ui.output.total" ? "Total" : id) };
    expect(buildTotalTimeReadout("", localizer as never)).toBeNull();
    const { container } = render(<>{buildTotalTimeReadout("8.57s", localizer as never)}</>);
    expect(container.querySelector(".rb")?.textContent).toBe("Total8.57s");
  });
});
