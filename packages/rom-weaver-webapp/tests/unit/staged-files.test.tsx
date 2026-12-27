// @vitest-environment happy-dom
import { fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import { hasStagedFiles, useStagedFiles } from "../../src/public/react/staged-files.ts";
import { ChecksumForm } from "../../src/webapp/components/checksum-form.tsx";

const Tool = ({ active }: { active: boolean }) => {
  useStagedFiles(active);
  return null;
};

afterEach(() => vi.restoreAllMocks());

describe("hasStagedFiles", () => {
  it("holds until every tool lets go of its files or closes", () => {
    const first = render(<Tool active />);
    const second = render(<Tool active />);
    expect(hasStagedFiles()).toBe(true);

    first.rerender(<Tool active={false} />);
    expect(hasStagedFiles()).toBe(true);
    second.unmount();
    expect(hasStagedFiles()).toBe(false);
  });

  it("counts a file in Checksum, which the unload guard leaves out", () => {
    const { container, unmount } = render(
      <RomWeaverSettingsProvider settings={{}}>
        <ChecksumForm />
      </RomWeaverSettingsProvider>,
    );
    expect(hasStagedFiles()).toBe(false);

    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [new File(["rom"], "game.sfc")] },
    });
    expect(hasStagedFiles()).toBe(true);

    unmount();
    expect(hasStagedFiles()).toBe(false);
  });
});
