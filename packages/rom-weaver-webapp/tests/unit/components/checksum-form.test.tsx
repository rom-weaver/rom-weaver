// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { getAgentWorkflow } from "../../../src/webapp/agent/workflow-registry.ts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { ChecksumForm } from "../../../src/webapp/components/checksum-form.tsx";
import { recordRunSteps } from "../run-steps.ts";

const CRC32 = "a1b2c3d4";
const SHA256 = "5".repeat(64);

const readyInput = (checksums: Record<string, string>) => ({
  candidates: [],
  fileName: "game.sfc",
  files: [{ checksums, fileName: "game.sfc", id: "rom", size: 16 }],
  id: "input-1",
  parentCompressions: [],
  selectedCandidateId: "a",
  size: 16,
  status: "ready",
  warnings: [],
});

const workflow = vi.hoisted(() => ({
  calculate: vi.fn(),
  instances: [] as unknown[],
  options: [] as Array<{ selectFile: (request: unknown) => Promise<unknown> }>,
  setInput: vi.fn(),
}));

vi.mock("../../../src/public/react/workflow-loader.ts", () => {
  class ChecksumWorkflow {
    input: unknown = null;
    constructor(options: { selectFile: (request: unknown) => Promise<unknown> }) {
      workflow.options.push(options);
      workflow.instances.push(this);
    }
    abort = vi.fn();
    calculate = (algorithms: string[]) => workflow.calculate(algorithms);
    dispose = vi.fn(async () => undefined);
    getInput = () => this.input;
    off = vi.fn();
    on = vi.fn();
    setInput = async (source: File, options: unknown) => {
      this.input = await workflow.setInput(source, options);
    };
  }
  return { loadBrowserApi: async () => ({ ChecksumWorkflow }) };
});

const addRom = () =>
  fireEvent.change(screen.getByLabelText("Drop a file to checksum it"), {
    target: { files: [new File(["rom"], "game.sfc")] },
  });

describe("ChecksumForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    workflow.instances.length = 0;
    workflow.options.length = 0;
    workflow.setInput.mockResolvedValue(readyInput({ crc32: CRC32, md5: "m".repeat(32), sha1: "s".repeat(40) }));
  });

  it("shows algorithm and extraction choices before an input is added", () => {
    render(<ChecksumForm />);
    expect((screen.getByLabelText("Auto extract") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("CRC32") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByLabelText("SHA-256")).toBeTruthy();
    expect(screen.getByLabelText("Drop a file to checksum it").getAttribute("accept")).toBeNull();
  });

  it("logs a calculation that fails as a failed run", async () => {
    workflow.calculate.mockRejectedValue(new Error("The engine failed"));
    render(<ChecksumForm />);
    const log = recordRunSteps();
    addRom();
    fireEvent.click(await screen.findByLabelText("SHA-256"));
    fireEvent.click(await screen.findByRole("button", { name: /calculate/i }));
    await screen.findByText(/The engine failed/);
    // The step is logged in an effect, which can run after the message shows.
    await waitFor(() => expect(log.steps.at(-1)).toBe("checksum: failed"));
    log.stop();
  });

  it("shows the staged checksums and calculates a newly selected algorithm", async () => {
    workflow.calculate.mockResolvedValue(
      readyInput({ crc32: CRC32, md5: "m".repeat(32), sha1: "s".repeat(40), sha256: SHA256 }),
    );
    render(<ChecksumForm />);
    const heading = screen.getByRole("heading", { level: 1 }).textContent;

    addRom();

    expect((await screen.findAllByText(CRC32)).length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(heading);
    expect(screen.queryByRole("button", { name: /^Calculate/ })).toBeNull();

    fireEvent.click(screen.getByLabelText("SHA-256"));
    fireEvent.click(await screen.findByRole("button", { name: "Calculate SHA-256" }));

    await waitFor(() => expect(workflow.calculate).toHaveBeenCalledWith(["crc32", "md5", "sha1", "sha256"]));
    expect(await screen.findByText(SHA256)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Calculate/ })).toBeNull();
  });

  it("checksums every dropped file and shows a result per file", async () => {
    workflow.setInput.mockImplementation(async (file: File) => ({
      ...readyInput({ crc32: file.name === "a.sfc" ? CRC32 : "b2c3d4e5", md5: "m".repeat(32), sha1: "s".repeat(40) }),
      fileName: file.name,
      files: [
        {
          checksums: { crc32: file.name === "a.sfc" ? CRC32 : "b2c3d4e5", md5: "m".repeat(32), sha1: "s".repeat(40) },
          fileName: file.name,
          id: "input",
          size: 16,
        },
      ],
    }));
    render(<ChecksumForm />);
    const picker = screen.getByLabelText("Drop a file to checksum it") as HTMLInputElement;
    expect(picker.multiple).toBe(true);

    fireEvent.change(picker, { target: { files: [new File(["1"], "a.sfc"), new File(["2"], "b.sfc")] } });

    expect((await screen.findAllByText(CRC32)).length).toBeGreaterThan(0);
    expect((await screen.findAllByText("b2c3d4e5")).length).toBeGreaterThan(0);
    expect(workflow.setInput).toHaveBeenCalledTimes(2);
    expect(workflow.instances).toHaveLength(2);
    expect(screen.getByText("a.sfc")).toBeTruthy();
    expect(screen.getByText("b.sfc")).toBeTruthy();

    // A pasted checksum is compared with every file, and the match names its file.
    fireEvent.change(screen.getByLabelText("Compare with an expected checksum"), { target: { value: "b2c3d4e5" } });
    expect(screen.getByText(/Match: the CRC32 of this file \(b\.sfc\)/)).toBeTruthy();
  });

  it("marks and names every file that matches a pasted checksum", async () => {
    workflow.setInput.mockImplementation(async (file: File) => ({
      ...readyInput({ crc32: CRC32, md5: "m".repeat(32), sha1: "s".repeat(40) }),
      fileName: file.name,
      files: [
        {
          checksums: { crc32: CRC32, md5: "m".repeat(32), sha1: "s".repeat(40) },
          fileName: file.name,
          id: "input",
          size: 16,
        },
      ],
    }));
    render(<ChecksumForm />);
    fireEvent.change(screen.getByLabelText("Drop a file to checksum it"), {
      target: { files: [new File(["1"], "a.sfc"), new File(["1"], "copy.sfc")] },
    });
    await screen.findAllByText(CRC32);
    fireEvent.change(screen.getByLabelText("Compare with an expected checksum"), { target: { value: CRC32 } });

    expect(screen.getByText("Match: the CRC32 of a.sfc, copy.sfc.")).toBeTruthy();
    const comparison = getAgentWorkflow("checksum")?.getState().comparison as { matches: unknown[] };
    expect(comparison.matches).toHaveLength(2);
  });

  it("drops only the source whose selection was skipped, even when file names repeat", async () => {
    workflow.setInput.mockImplementation(async (file: File) => {
      if (workflow.options.length === 2 && workflow.instances.length === 2 && file.size === 3)
        return new Promise(() => undefined);
      const input = readyInput({ crc32: CRC32, md5: "m".repeat(32), sha1: "s".repeat(40) });
      return { ...input, fileName: file.name, files: [{ ...input.files[0], fileName: file.name }] };
    });
    render(<ChecksumForm />);
    // Two files share a name; the second asks for a selection under a nested archive's name.
    fireEvent.change(screen.getByLabelText("Drop a file to checksum it"), {
      target: { files: [new File(["abcd"], "dup.zip"), new File(["abc"], "dup.zip")] },
    });
    await waitFor(() => expect(workflow.options).toHaveLength(2));
    workflow.options[1]
      ?.selectFile({
        candidates: [{ fileName: "inner.rom", id: "a", kind: "rom", selectable: true, type: "file" }],
        role: "input",
        sourceIndex: 0,
        sourceName: "inner.zip",
        warnings: [],
      })
      .catch(() => undefined);
    fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.getAllByText("dup.zip")).toHaveLength(1));
  });

  it("accepts text files and passes the initial options", async () => {
    render(<ChecksumForm />);
    fireEvent.click(screen.getByLabelText("Auto extract"));
    fireEvent.click(screen.getByLabelText("SHA-256"));
    const file = new File(["hello"], "notes.txt");
    fireEvent.change(screen.getByLabelText("Drop a file to checksum it"), { target: { files: [file] } });
    await waitFor(() =>
      expect(workflow.setInput).toHaveBeenCalledWith(file, {
        algorithms: ["crc32", "md5", "sha1", "sha256"],
        autoExtract: false,
      }),
    );
  });

  it("compares a pasted checksum with the computed values", async () => {
    render(<ChecksumForm />);
    addRom();
    await screen.findAllByText(CRC32);
    const compare = screen.getByLabelText("Compare with an expected checksum");

    fireEvent.change(compare, { target: { value: ` 0x${CRC32.toUpperCase()} ` } });
    expect(screen.getByText("Match: the CRC32 of this file.")).toBeTruthy();

    fireEvent.change(compare, { target: { value: "e".repeat(40) } });
    expect(screen.getByText(/No computed checksum matches\. This is not the expected file/)).toBeTruthy();

    // CRC32C and Adler-32 share CRC32's length, so an 8-digit miss is not final.
    fireEvent.change(compare, { target: { value: "deadbeef" } });
    expect(screen.getByText(/Calculate CRC32C or Adler-32 to compare this value/)).toBeTruthy();

    fireEvent.change(compare, { target: { value: SHA256 } });
    expect(screen.getByText(/Calculate SHA-256 or BLAKE3 to compare this value/)).toBeTruthy();

    fireEvent.change(compare, { target: { value: "xyz" } });
    expect(screen.getByText(/contains only the digits 0-9/)).toBeTruthy();
  });

  it("names the variant a pasted checksum matches", async () => {
    workflow.setInput.mockResolvedValue({
      ...readyInput({ crc32: CRC32, md5: "m".repeat(32), sha1: "s".repeat(40) }),
      files: [
        {
          checksums: { crc32: CRC32, md5: "m".repeat(32), sha1: "s".repeat(40) },
          fileName: "game.sfc",
          id: "rom",
          size: 16,
          checksumVariants: [{ checksums: { crc32: "0badf00d" }, id: "headerless", label: "Headerless" }],
        },
      ],
    });
    render(<ChecksumForm />);
    addRom();
    await screen.findAllByText(CRC32);

    fireEvent.change(screen.getByLabelText("Compare with an expected checksum"), { target: { value: "0badf00d" } });

    expect(screen.getByText("Match: the CRC32 of this file (Headerless).")).toBeTruthy();
  });

  it("names a file once when a variant shares the bytes of its own checksum", async () => {
    workflow.setInput.mockResolvedValue({
      ...readyInput({ crc32: CRC32, md5: "m".repeat(32), sha1: "s".repeat(40) }),
      files: [
        {
          checksums: { crc32: CRC32, md5: "m".repeat(32), sha1: "s".repeat(40) },
          fileName: "game.z64",
          id: "rom",
          size: 16,
          checksumVariants: [{ checksums: { crc32: CRC32 }, id: "big-endian", label: "N64 byte order: big-endian" }],
        },
      ],
    });
    render(<ChecksumForm />);
    addRom();
    await screen.findAllByText(CRC32);

    fireEvent.change(screen.getByLabelText("Compare with an expected checksum"), { target: { value: CRC32 } });

    expect(screen.getByText("Match: the CRC32 of this file.")).toBeTruthy();
  });

  it("keeps the earlier results when the new file's selection is cancelled", async () => {
    workflow.setInput.mockImplementation(async (file: File) => {
      if (file.name === "pick.zip") return new Promise(() => undefined);
      const input = readyInput({ crc32: CRC32, md5: "m".repeat(32), sha1: "s".repeat(40) });
      return { ...input, fileName: file.name, files: [{ ...input.files[0], fileName: file.name }] };
    });
    const { container } = render(<ChecksumForm />);
    fireEvent.change(screen.getByLabelText("Drop a file to checksum it"), {
      target: { files: [new File(["1"], "first.sfc")] },
    });
    await screen.findAllByText(CRC32);

    fireEvent.change(container.querySelector("input[type=file]") as HTMLInputElement, {
      target: { files: [new File(["2"], "pick.zip")] },
    });
    await waitFor(() => expect(workflow.options.length).toBeGreaterThan(1));
    workflow.options
      .at(-1)
      ?.selectFile({
        candidates: [{ fileName: "inner.rom", id: "a", kind: "rom", selectable: true, type: "file" }],
        role: "input",
        sourceIndex: 0,
        sourceName: "pick.zip",
        warnings: [],
      })
      .catch(() => undefined);
    fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("first.sfc")).toBeTruthy();
    expect(screen.queryByText("pick.zip")).toBeNull();
  });

  it("shows the RetroAchievements hash and explains when it cannot be computed", async () => {
    const staged = readyInput({ crc32: CRC32, md5: "m".repeat(32), sha1: "s".repeat(40) });
    const raHash = "3df67097cee5e4cea36e0f941c134ffc";
    workflow.calculate.mockResolvedValue({
      ...staged,
      files: [{ ...staged.files[0], checksums: { ...staged.files[0].checksums, ra: raHash } }],
    });
    render(<ChecksumForm />);
    addRom();
    await screen.findAllByText(CRC32);

    fireEvent.change(screen.getByLabelText("Compare with an expected checksum"), { target: { value: raHash } });
    expect(screen.getByText(/This file does not match the MD5.*RetroAchievements/)).toBeTruthy();
    expect(document.querySelector("#checksum-results.is-fault")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("RA"));
    fireEvent.click(await screen.findByRole("button", { name: "Calculate RA" }));

    await waitFor(() => expect(workflow.calculate).toHaveBeenCalledWith(["crc32", "md5", "sha1", "ra"]));
    expect(await screen.findByText(raHash)).toBeTruthy();
    expect(screen.getByText(/^Match:/)).toBeTruthy();
  });

  it("treats an RA hash the runtime could not compute as done, not pending", async () => {
    const staged = readyInput({ crc32: CRC32, md5: "m".repeat(32), sha1: "s".repeat(40) });
    const warning = "ra was not computed: no RetroAchievements platform was detected for this input";
    workflow.calculate.mockResolvedValue({
      ...staged,
      files: [
        {
          ...staged.files[0],
          checksumVariants: [{ checksums: { crc32: CRC32 }, id: "big-endian", label: "N64 byte order: big-endian" }],
          uncomputedAlgorithms: ["ra"],
          warnings: [warning],
        },
      ],
    });
    render(<ChecksumForm />);
    addRom();
    await screen.findAllByText(CRC32);

    fireEvent.click(screen.getByLabelText("RA"));
    fireEvent.click(await screen.findByRole("button", { name: "Calculate RA" }));

    expect(await screen.findByText(warning)).toBeTruthy();
    expect(screen.getByText("Not available")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Calculate/ })).toBeNull();
    expect(document.querySelector(".card.file.bad")).toBeNull();
    expect(document.querySelector("#checksum-source.is-fault")).toBeNull();
    fireEvent.change(screen.getByLabelText("Compare with an expected checksum"), {
      target: { value: "e".repeat(32) },
    });
    expect(screen.queryByText(/Calculate RA/)).toBeNull();
    expect(screen.getByText(/RA could not be calculated for every file/)).toBeTruthy();
    expect(document.querySelector("#checksum-results.is-fault")).toBeNull();
    expect(screen.queryByText(/This is not the expected file/)).toBeNull();

    workflow.calculate.mockReturnValue(new Promise(() => undefined));
    fireEvent.click(screen.getByLabelText("SHA-256"));
    fireEvent.click(await screen.findByRole("button", { name: "Calculate SHA-256" }));
    await waitFor(() => expect(document.querySelector(".ck.pending")).toBeTruthy());
    const raRows = [...document.querySelectorAll(".ck-k")].filter((label) => label.textContent === "RA");
    expect(raRows).toHaveLength(1);
  });

  it("does not match a checksum whose algorithm is switched off", async () => {
    render(<ChecksumForm />);
    addRom();
    await screen.findAllByText(CRC32);

    fireEvent.click(screen.getByLabelText("CRC32"));
    fireEvent.change(screen.getByLabelText("Compare with an expected checksum"), { target: { value: CRC32 } });

    expect(screen.queryByText(/^Match:/)).toBeNull();
    expect(screen.getByText(/Calculate CRC32 or CRC32C or Adler-32 to compare this value/)).toBeTruthy();
  });

  it("keeps completed track checksums after a calculation is cancelled", async () => {
    const initial = readyInput({ crc32: CRC32, md5: "m".repeat(32), sha1: "s".repeat(40) });
    initial.files.push({ ...initial.files[0], fileName: "track02.bin", id: "track02" });
    workflow.setInput.mockResolvedValue(initial);
    workflow.calculate.mockImplementation(async () => {
      const [instance] = workflow.instances as Array<{ input: unknown }>;
      instance.input = {
        ...initial,
        files: [
          { ...initial.files[0], checksums: { ...initial.files[0].checksums, sha256: SHA256 } },
          initial.files[1],
        ],
      };
      throw Object.assign(new Error("cancelled"), { code: "CANCELLED" });
    });
    render(<ChecksumForm />);
    addRom();
    await screen.findAllByText(CRC32);
    fireEvent.click(screen.getByLabelText("SHA-256"));
    fireEvent.click(await screen.findByRole("button", { name: "Calculate SHA-256" }));

    expect(await screen.findByText(SHA256)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Calculate SHA-256" })).toBeTruthy();
  });

  it("reports an uncomputed digest on later tracks instead of a mismatch", async () => {
    const initial = readyInput({
      crc32: CRC32,
      md5: "a".repeat(32),
      sha1: "b".repeat(40),
      sha256: SHA256,
      blake3: "d".repeat(64),
    });
    workflow.setInput.mockResolvedValue({
      ...initial,
      files: [
        ...initial.files,
        { checksums: { ...initial.files[0].checksums, sha256: "" }, fileName: "track02.bin", id: "track02", size: 16 },
      ],
    });
    render(<ChecksumForm />);
    addRom();
    await screen.findAllByText(CRC32);
    fireEvent.click(screen.getByLabelText("SHA-256"));
    fireEvent.click(screen.getByLabelText("BLAKE3"));
    fireEvent.change(screen.getByLabelText("Compare with an expected checksum"), {
      target: { value: "c".repeat(64) },
    });

    expect(screen.getByText(/Calculate SHA-256 to compare this value/)).toBeTruthy();
  });

  it("keeps the staged ROM when the display settings change", async () => {
    const { rerender } = render(
      <RomWeaverSettingsProvider settings={{ byteUnits: "binary", language: "en" }}>
        <ChecksumForm />
      </RomWeaverSettingsProvider>,
    );
    addRom();
    await screen.findAllByText(CRC32);

    rerender(
      <RomWeaverSettingsProvider settings={{ byteUnits: "decimal", language: "en" }}>
        <ChecksumForm />
      </RomWeaverSettingsProvider>,
    );

    expect(screen.getAllByText(CRC32).length).toBeGreaterThan(0);
    expect(workflow.instances).toHaveLength(1);
    expect(workflow.setInput).toHaveBeenCalledTimes(1);
  });

  it("accepts a new ROM after the ROM is removed during a calculation", async () => {
    workflow.calculate.mockReturnValue(new Promise(() => undefined));
    render(<ChecksumForm />);
    addRom();
    await screen.findAllByText(CRC32);
    fireEvent.click(screen.getByLabelText("BLAKE3"));
    fireEvent.click(await screen.findByRole("button", { name: "Calculate BLAKE3" }));
    expect(await screen.findByRole("button", { name: "Cancel checksum" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Remove file" }));

    await waitFor(() =>
      expect((screen.getByLabelText("Drop a file to checksum it") as HTMLInputElement).disabled).toBe(false),
    );
  });

  it("disposes the staged workflow when the ROM is removed", async () => {
    render(<ChecksumForm />);
    addRom();
    await screen.findAllByText(CRC32);

    fireEvent.click(screen.getByRole("button", { name: "Remove file" }));

    const [instance] = workflow.instances as Array<{ dispose: ReturnType<typeof vi.fn> }>;
    await waitFor(() => expect(instance?.dispose).toHaveBeenCalled());
    expect(screen.queryByText("Compare with an expected checksum")).toBeNull();
  });
});
