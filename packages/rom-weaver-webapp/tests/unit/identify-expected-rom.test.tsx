// @vitest-environment happy-dom
import { fireEvent, render, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { lookupExpectedRom } from "../../src/lib/apply/expected-rom-lookup.ts";
import { saveRemoteServer } from "../../src/lib/remote/remote-server.ts";
import { IdentifyForm } from "../../src/webapp/components/identify-form.tsx";

// The checksum search and the file identify are the two seams the form runs on;
// stubbing both keeps this test on the expectation logic.
vi.mock("../../src/lib/apply/expected-rom-lookup.ts", () => ({ lookupExpectedRom: vi.fn() }));
const identifyRom = vi.fn();
vi.mock("../../src/platform/browser/browser-api.ts", () => ({
  identifyHash: vi.fn(),
  identifyRom: (...args: unknown[]) => identifyRom(...args),
}));

const mockedLookup = vi.mocked(lookupExpectedRom);

const MATCH = {
  algorithm: "crc32" as const,
  database: "No-Intro",
  name: "Metroid Fusion (USA)",
  platform: "Nintendo - Game Boy Advance",
  variant: "raw",
};

const stageCandidate = (crc32: string) => ({
  candidates: [{ checksumVariants: [], checksums: { crc32 }, matches: [MATCH], path: "game.gba", status: "matched" }],
  input: "game.gba",
  status: "matched",
});

beforeEach(() => {
  mockedLookup.mockReset();
  identifyRom.mockReset();
  mockedLookup.mockResolvedValue({ matches: [MATCH], status: "matched" });
});

const searchChecksum = async (container: HTMLElement, hash: string) => {
  const input = container.querySelector<HTMLInputElement>(".identify-search-input");
  if (!input) throw new Error("the checksum search input is missing");
  fireEvent.change(input, { target: { value: hash } });
  fireEvent.submit(input.closest("form") as HTMLFormElement);
  await waitFor(() => expect(container.querySelector(".identify-search-result-btn--version")).not.toBeNull());
  const choice = container.querySelector<HTMLButtonElement>(".identify-search-result-btn--version");
  if (!choice) throw new Error("the checksum result choice is missing");
  expect(container.querySelector("#identify-container-expected-rom")).toBeNull();
  fireEvent.click(choice);
  await waitFor(() => expect(container.querySelector("#identify-container-expected-rom")).not.toBeNull());
  expect(container.querySelector(".identify-cheat-inspect")?.textContent).toContain("View cheats");
};

const stageRom = async (container: HTMLElement) => {
  const picker = container.querySelector<HTMLInputElement>("#identify-input-picker");
  if (!picker) throw new Error("the expected-ROM picker is missing");
  fireEvent.change(picker, { target: { files: [new File([new Uint8Array([1, 2, 3, 4])], "game.gba")] } });
  await waitFor(() => expect(container.querySelector(".card")).not.toBeNull());
};

/** The shortcut follows the result card and leads everything else, in document and tab order. */
const expectShortcutBefore = (container: HTMLElement, ...selectors: string[]) => {
  const shortcut = container.querySelector(".related-strip");
  const card = container.querySelector(".card");
  if (!(shortcut && card)) throw new Error("the result card or its shortcut is missing");
  expect(card.compareDocumentPosition(shortcut) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  for (const selector of selectors) {
    const later = container.querySelector(selector);
    if (!later) throw new Error(`${selector} is missing`);
    expect(shortcut.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
};

it("offers the optional ROM drop zone beside a checksum match", async () => {
  const { container } = render(<IdentifyForm />);

  const hashSearch = container.querySelector(".identify-search");
  expect(hashSearch?.parentElement?.classList.contains("step-body")).toBe(true);
  expect(hashSearch?.closest(".unified-drop-step")).not.toBeNull();
  expect(hashSearch?.closest(".drop.hero")).toBeNull();

  await searchChecksum(container, "abcd1234");

  expect(container.textContent).toContain("Metroid Fusion (USA)");
  // Step 1 owns every input, so the match turns its add row into the verify path.
  expect(container.textContent).toContain("Add the ROM to verify it");
  expect(container.textContent).toContain("Optional - the match above stands on its own");
  expect(container.querySelector(".ghost-steps")).toBeNull();
});

it("accepts the exact Find record and exposes it for Apply", async () => {
  const onLookupResultChange = vi.fn();
  const { container } = render(
    <IdentifyForm
      lookupRequest={{
        id: 1,
        selection: { foundBy: "checksum", kind: "version", match: MATCH, query: "abcd1234" },
      }}
      onLookupResultChange={onLookupResultChange}
      onSelectTab={vi.fn()}
    />,
  );

  await waitFor(() => expect(container.querySelector("#identify-container-expected-rom")).not.toBeNull());
  expect(mockedLookup).not.toHaveBeenCalled();
  expect(container.textContent).toContain("Metroid Fusion (USA)");
  expect(container.querySelector(".related-row-tool")?.textContent).toContain("Use this ROM in Apply");
  expect(container.querySelector(".related-row-tool")?.textContent).toContain("Keeps this selection");
  expectShortcutBefore(container, ".support-prompt-slot");
  expect(onLookupResultChange).toHaveBeenLastCalledWith(
    expect.objectContaining({
      checks: { checksums: { crc32: "abcd1234" } },
      foundBy: "checksum",
      identification: { matches: [MATCH], status: "matched" },
    }),
  );
});

it("marks the staged ROM ok when it matches the pasted checksum", async () => {
  identifyRom.mockResolvedValue(stageCandidate("abcd1234"));
  const { container } = render(<IdentifyForm />);

  await searchChecksum(container, "abcd1234");
  await stageRom(container);

  await waitFor(() => expect(container.querySelector(".card.ok")).not.toBeNull());
  // The expectation survives the drop and lands as Expected rows on the card.
  await waitFor(() => expect(container.querySelector("#rom-weaver-rom-expected-checks")).not.toBeNull());
});

it("faults the step when the staged ROM misses the pasted checksum", async () => {
  identifyRom.mockResolvedValue(stageCandidate("deadbeef"));
  const { container } = render(<IdentifyForm />);

  await searchChecksum(container, "abcd1234");
  await stageRom(container);

  await waitFor(() => expect(container.querySelector(".card.bad")).not.toBeNull());
});

it("clearing the expectation clears the lookup", async () => {
  const { container } = render(<IdentifyForm />);

  await searchChecksum(container, "abcd1234");
  const remove = container.querySelector<HTMLButtonElement>(
    '#identify-container-expected-rom button[aria-label="Clear the expected ROM"]',
  );
  if (!remove) throw new Error("the expectation card has no remove button");
  fireEvent.click(remove);

  await waitFor(() => expect(container.querySelector("#identify-container-expected-rom")).toBeNull());
  expect(container.querySelector<HTMLInputElement>(".identify-search-input")?.value).toBe("");
  expect(container.querySelector(".ghost-steps")).not.toBeNull();
});

it("keeps the hero while a checksum is typed and moves the search into step 2 on a match", async () => {
  const { container } = render(<IdentifyForm />);
  expect(container.querySelector(".unified-drop-step--hero")).not.toBeNull();

  const input = container.querySelector<HTMLInputElement>(".identify-search-input");
  if (!input) throw new Error("the checksum search input is missing");
  fireEvent.change(input, { target: { value: "abcd" } });

  // Typing is not an answer, so nothing flips.
  expect(container.querySelector(".unified-drop-step--hero")).not.toBeNull();
  expect(container.querySelector(".ghost-steps")).not.toBeNull();

  await searchChecksum(container, "abcd1234");
  expect(container.querySelector(".unified-drop-step--hero")).toBeNull();
  const refine = container.querySelector(".identify-search--compact");
  expect(refine).not.toBeNull();
  expect(refine?.textContent).toContain("Not the ROM you meant?");
  expect(container.querySelector<HTMLInputElement>(".identify-search-input")?.value).toBe("abcd1234");
});

it.each(["matched", "unknown"])("carries uploaded %s ROM bytes to Apply", async (status) => {
  identifyRom.mockResolvedValue({ ...stageCandidate("abcd1234"), status });
  const onUseFilesInApply = vi.fn();
  const onSelectTab = vi.fn();
  const { container } = render(<IdentifyForm onSelectTab={onSelectTab} onUseFilesInApply={onUseFilesInApply} />);
  await stageRom(container);
  await waitFor(() => expect(container.querySelector(".related-row-tool")).not.toBeNull());
  expectShortcutBefore(container, "#rom-weaver-lpl-job", ".support-prompt-slot");
  fireEvent.click(container.querySelector(".related-row-tool") as HTMLButtonElement);
  expect(onUseFilesInApply).toHaveBeenCalledWith([expect.objectContaining({ name: "game.gba", size: 4 })]);
  expect(onSelectTab).not.toHaveBeenCalled();
});

it("lists the visitor's server files beside a match, once a server is set up", async () => {
  saveRemoteServer({ kind: "webdav", rootUrl: "https://host.example/roms/", username: "" });
  const { container, unmount } = render(<IdentifyForm />);

  await searchChecksum(container, "abcd1234");

  expect(container.querySelector(".rfb-game")?.textContent).toContain("On your server");
  unmount();
  saveRemoteServer(null);
});
