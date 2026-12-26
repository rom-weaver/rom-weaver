// @vitest-environment happy-dom
import { fireEvent, render } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { createBrowserLocalizer } from "../../src/presentation/localization/index.ts";
import {
  describeWrongRom,
  findWrongRomPatchIndex,
  getWrongRomAllowance,
  isWrongRomPatch,
} from "../../src/public/react/apply-wrong-rom.ts";
import { WrongRomWell } from "../../src/public/react/apply-wrong-rom-well.tsx";
import type { PatchStackItemState } from "../../src/public/react/patcher-presentation.ts";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";

const localizer = createBrowserLocalizer("en");

const failedPatch = (overrides: Partial<PatchStackItemState> = {}): PatchStackItemState =>
  ({
    fileName: "fix.bps",
    sourceChecksumState: "invalid",
    targetOptions: [{ label: "game.gba", value: "rom-1" }],
    targetValue: "rom-1",
    validationState: "invalid",
    validationValues: ["in size=16777216", "in crc32=dd88761c"],
    ...overrides,
  }) as PatchStackItemState;

describe("isWrongRomPatch", () => {
  it("names the ROM when the patch's own input checks reject it", () => {
    expect(isWrongRomPatch(failedPatch())).toBe(true);
    // xdelta window checksums carry no whole-file CRC32, only the engine's code.
    expect(
      isWrongRomPatch(failedPatch({ sourceChecksumState: "", validationErrorCode: "patch.checksum_mismatch" })),
    ).toBe(true);
  });

  it("leaves failures another ROM cannot fix to their own guidance", () => {
    const others: Partial<PatchStackItemState>[] = [
      { validationState: "valid" },
      { dcp: true },
      { validationUnreadable: true },
      { validationErrorCode: "patch.file_checksum_invalid" },
      { sourceChecksumState: "" },
      { chainVerdict: { basis: "previous", basisSource: "default", matched: { kind: "none" } } },
      {
        chainVerdict: { basis: "base", basisSource: "default", expectedPredecessor: 1, matched: { kind: "none" } },
      },
    ];
    for (const overrides of others)
      expect(isWrongRomPatch(failedPatch(overrides)), JSON.stringify(overrides)).toBe(false);
  });

  it("puts the recovery on the first enabled card that needs it", () => {
    const patches = [failedPatch({ validationState: "valid" }), failedPatch(), failedPatch()];
    expect(findWrongRomPatchIndex(patches)).toBe(1);
    expect(findWrongRomPatchIndex(patches, [false, true, false])).toBe(2);
    expect(findWrongRomPatchIndex(patches, [false, true, true])).toBe(-1);
  });
});

describe("describeWrongRom", () => {
  it("uses the identified title and the name the ROM card shows", () => {
    const facts = describeWrongRom({
      actuals: { crc32: "84ee4776", name: "Pokemon - Fire Red (U) (V1.1)" },
      item: failedPatch({ sourceTitles: ["Pokemon - Fire Red (U) (V1.0)"] }),
      localizer,
    });
    expect(facts.needs).toContain("Fire Red");
    expect(facts.needs).not.toContain("CRC32");
    expect(facts.added).toBe("Pokemon - Fire Red (U) (V1.1)");
  });

  it("falls back to size and CRC32 when no title is known", () => {
    const facts = describeWrongRom({ actuals: undefined, item: failedPatch(), localizer });
    expect(facts.needs).toMatch(/^a .*16.* ROM with CRC32 DD88761C$/);
    expect(facts.added).toBe("game.gba");
  });

  it("uses the weave's ROM name and checks when the patch declares none", () => {
    const item = failedPatch({ validationValues: [] });
    expect(describeWrongRom({ actuals: undefined, expectedName: "game.nes", item, localizer }).needs).toBe("game.nes");
    const sharedChecks = { checksums: { crc32: "0xc6fb1252" } };
    expect(describeWrongRom({ actuals: undefined, item, localizer, sharedChecks }).needs).toBe(
      "a ROM with CRC32 C6FB1252",
    );
  });

  it("adds what differs when both sides share a name", () => {
    const facts = describeWrongRom({
      actuals: { bytes: 524_800, crc32: "00000001", name: "game.sfc" },
      expectedName: "game.sfc",
      item: failedPatch(),
      localizer,
    });
    expect(facts.needs).toContain("DD88761C");
    expect(facts.added).toContain("00000001");
    expect(facts.needs).not.toBe(facts.added);
  });
});

const button = (container: HTMLElement, id: string) => container.querySelector<HTMLButtonElement>(`#${id}`);

const Harness = ({
  available: initiallyAvailable = true,
  includesDamagedPatch = false,
  needs = "right.gba",
  onAlwaysPatchAnyway,
  onChooseRom = () => undefined,
  usedInLastRun: initiallyUsed = false,
}: {
  available?: boolean;
  includesDamagedPatch?: boolean;
  needs?: string;
  onAlwaysPatchAnyway?: () => void;
  onChooseRom?: () => void;
  usedInLastRun?: boolean;
}) => {
  const [override, setOverride] = useState<"off" | "on" | "used">(initiallyUsed ? "used" : "off");
  const [available, setAvailable] = useState(initiallyAvailable);
  const accepted = override === "on";
  const recovery = {
    accepted,
    available,
    disabled: false,
    includesDamagedPatch,
    onAcceptedChange: (next: boolean) => setOverride(next ? "on" : "off"),
    onAlwaysPatchAnyway:
      onAlwaysPatchAnyway &&
      (() => {
        setAvailable(false);
        onAlwaysPatchAnyway();
      }),
    onChooseRom,
    usedInLastRun: override === "used",
  };
  return (
    <RomWeaverSettingsProvider settings={{}}>
      <WrongRomWell
        added="wrong.gba"
        allowance={getWrongRomAllowance(recovery)}
        detail="Target window checksum mismatch"
        needs={needs}
        recovery={recovery}
      />
      <output>{String(accepted)}</output>
    </RomWeaverSettingsProvider>
  );
};

describe("WrongRomWell", () => {
  it("names both ROMs and offers another ROM first", () => {
    const onChooseRom = vi.fn();
    const { container } = render(<Harness onChooseRom={onChooseRom} />);
    expect(container.textContent).toContain("This patch needs a different ROM");
    expect([...container.querySelectorAll("dd")].map((entry) => entry.textContent)).toEqual(["right.gba", "wrong.gba"]);
    const buttons = [...container.querySelectorAll("button")];
    expect(buttons.map((entry) => entry.textContent)).toEqual(["Choose another ROM", "Patch it anyway"]);
    buttons[0]?.click();
    expect(onChooseRom).toHaveBeenCalledTimes(1);
    expect(container.querySelector("a")?.getAttribute("href")).toContain("docs/fix-checksum-errors");
  });

  it("skips the check only after the risk is shown and confirmed, and can take it back", () => {
    const { container } = render(<Harness />);
    const accepted = () => container.querySelector("output")?.textContent;
    fireEvent.click(button(container, "rom-weaver-button-patch-anyway") as HTMLElement);
    expect(accepted()).toBe("false");
    expect(container.textContent).toContain("The game may not start");
    // The pressed button is gone, so focus sits on the safe way out.
    expect(document.activeElement).toBe(button(container, "rom-weaver-button-patch-anyway-back"));
    fireEvent.click(button(container, "rom-weaver-button-patch-anyway-back") as HTMLElement);
    expect(container.textContent).not.toContain("The game may not start");
    expect(document.activeElement).toBe(button(container, "rom-weaver-button-patch-anyway"));

    fireEvent.click(button(container, "rom-weaver-button-patch-anyway") as HTMLElement);
    fireEvent.click(button(container, "rom-weaver-button-patch-anyway-confirm") as HTMLElement);
    expect(accepted()).toBe("true");
    expect(container.textContent).toContain("You chose to patch it anyway");
    expect(container.textContent).toContain("Made for a different ROM");
    expect(container.textContent).not.toContain("This patch needs a different ROM");
    fireEvent.click(button(container, "rom-weaver-button-patch-anyway-back") as HTMLElement);
    expect(accepted()).toBe("false");
    expect(button(container, "rom-weaver-button-patch-anyway")).not.toBeNull();
  });

  it("saves the choice for every patch only when Always is ticked and confirmed", () => {
    const onAlwaysPatchAnyway = vi.fn();
    const { container } = render(<Harness onAlwaysPatchAnyway={onAlwaysPatchAnyway} />);
    const press = (id: string) => fireEvent.click(button(container, id) as HTMLElement);
    const always = () => container.querySelector<HTMLInputElement>("#rom-weaver-checkbox-always-patch-anyway");
    expect(always()).toBeNull();
    press("rom-weaver-button-patch-anyway");
    fireEvent.click(always() as HTMLElement);
    press("rom-weaver-button-patch-anyway-back");
    press("rom-weaver-button-patch-anyway");
    // Going back forgets the tick, so a later one-time confirm stays one-time.
    expect(always()?.checked).toBe(false);
    press("rom-weaver-button-patch-anyway-confirm");
    expect(onAlwaysPatchAnyway).not.toHaveBeenCalled();
    press("rom-weaver-button-patch-anyway-back");
    press("rom-weaver-button-patch-anyway");
    fireEvent.click(always() as HTMLElement);
    press("rom-weaver-button-patch-anyway-confirm");
    expect(onAlwaysPatchAnyway).toHaveBeenCalledTimes(1);
    // The full card is gone, so focus moves to the one-line card.
    expect(document.activeElement?.textContent).toContain("Patching anyway because of your settings.");
  });

  it("warns about a damaged patch that would run too", () => {
    const { container } = render(<Harness includesDamagedPatch />);
    fireEvent.click(button(container, "rom-weaver-button-patch-anyway") as HTMLElement);
    expect(container.textContent).toContain("uses the damaged patch as is");
    expect(render(<Harness available={false} includesDamagedPatch />).container.textContent).toContain(
      "uses the damaged patch as is",
    );
  });

  it("shows the engine's message only when the patch does not name its ROM", () => {
    expect(render(<Harness />).container.textContent).not.toContain("Target window checksum mismatch");
    const { container } = render(<Harness needs="" />);
    expect(container.textContent).toContain("the ROM named on the page you downloaded the patch from");
    expect(container.textContent).toContain("Target window checksum mismatch");
  });

  it("still says the ROM was patched anyway after the run, and asks again before the next one", () => {
    const { container } = render(<Harness usedInLastRun />);
    expect(container.textContent).toContain("Made for a different ROM");
    expect(container.textContent).toContain("You chose to patch it anyway");
    fireEvent.click(button(container, "rom-weaver-button-patch-anyway") as HTMLElement);
    expect(button(container, "rom-weaver-button-patch-anyway-confirm")).not.toBeNull();
    // Going back does not undo a run that already happened.
    fireEvent.click(button(container, "rom-weaver-button-patch-anyway-back") as HTMLElement);
    expect(container.textContent).toContain("You chose to patch it anyway");
  });

  it("takes one line when the settings already allow the mismatch", () => {
    const { container } = render(<Harness available={false} />);
    expect(container.querySelector(".pfault")?.textContent).toBe(
      "Made for a different ROM. Patching anyway because of your settings.",
    );
  });
});
