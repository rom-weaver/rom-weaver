// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { subscribeWorkbenchRunFinish } from "../../../src/lib/activity-store.ts";
import {
  SecondaryOutputJob,
  WeaveOutputStep,
  WeaveSecondaryJob,
  type WeaveExportState,
} from "../../../src/public/react/apply-output-fields.tsx";
import { ResultCard } from "../../../src/public/react/components/ds/result-actions.tsx";
import { SendFilesButton, UseInApplyButton } from "../../../src/public/react/send-files-button.tsx";
import { SendFilesContext } from "../../../src/public/react/send-files-context.tsx";
import { RomWeaverSettingsProvider } from "../../../src/public/react/settings-context.tsx";
import { useWorkbenchActivity } from "../../../src/public/react/workflow-form-effects.ts";

afterEach(cleanup);

const renderWith = (children: ReactNode, send = vi.fn(), applyIsFree = true) => {
  const view = render(
    <RomWeaverSettingsProvider>
      <SendFilesContext.Provider value={{ applyIsFree, send }}>{children}</SendFilesContext.Provider>
    </RomWeaverSettingsProvider>,
  );
  return { ...view, send };
};

describe("ResultCard", () => {
  it("puts the main buttons first, then the support prompt's place, then optional jobs", () => {
    const { container } = renderWith(
      <ResultCard jobs={<p>jobs</p>} next={<button type="button">Next</button>} startOver={<i>Clear</i>} />,
    );
    expect(Array.from(container.querySelector(".result-card")?.children ?? [], (el) => el.className)).toEqual([
      "result-actions",
      "support-prompt-slot",
      "result-jobs",
    ]);
  });

  it("closes the open job when another one opens", () => {
    renderWith(
      <ResultCard
        jobs={["One", "Two"].map((name) => (
          <SecondaryOutputJob id={name} key={name} label={{ full: name }} title={`${name} title`}>
            {name} fields
          </SecondaryOutputJob>
        ))}
      />,
    );
    const expanded = () =>
      ["One", "Two"].map((name) => screen.getByRole("button", { name }).getAttribute("aria-expanded"));
    fireEvent.click(screen.getByRole("button", { name: "One" }));
    expect(expanded()).toEqual(["true", "false"]);
    fireEvent.click(screen.getByRole("button", { name: "Two" }));
    expect(expanded()).toEqual(["false", "true"]);
  });
});

describe("a finished output saved again", () => {
  it("does not count as a new run", () => {
    const finished = vi.fn();
    const stop = subscribeWorkbenchRunFinish(finished);
    const Run = (props: { busy: boolean; saving?: boolean }) => {
      useWorkbenchActivity("save-again", { ...props, completed: true, failed: false, queued: false, tool: "trim" });
      return null;
    };
    const { rerender } = render(<Run busy />);
    rerender(<Run busy={false} />);
    expect(finished).toHaveBeenCalledOnce();
    rerender(<Run busy saving />);
    rerender(<Run busy={false} />);
    expect(finished).toHaveBeenCalledOnce();
    stop();
  });
});

describe("SendFilesButton", () => {
  const output = { fileName: "game.nes", getBlob: async () => new Blob(["rom"]), size: 3 };

  it("sends a copy of an output to Apply", async () => {
    const { send } = renderWith(<UseInApplyButton files={[output, null]} />);
    fireEvent.click(screen.getByRole("button", { name: /^Use this ROM in Apply/ }));
    await waitFor(() => expect(send).toHaveBeenCalledOnce());
    const [view, files] = send.mock.calls[0] as [string, File[]];
    expect(view).toBe("patcher");
    expect(files.map((file) => file.name)).toEqual(["game.nes"]);
    expect(await files[0]?.text()).toBe("rom");
  });

  it("does not send a result that changed while it was copied", async () => {
    let finish: (blob: Blob) => void = () => undefined;
    const slow = {
      fileName: "game.nes",
      getBlob: () => new Promise<Blob>((resolve) => (finish = resolve)),
      size: 3,
    };
    const { send, unmount } = renderWith(<UseInApplyButton files={[slow]} />);
    fireEvent.click(screen.getByRole("button"));
    unmount();
    finish(new Blob(["rom"]));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(send).not.toHaveBeenCalled();
  });

  it("shows the reason when the output cannot be read", async () => {
    const broken = { ...output, getBlob: () => Promise.reject(new Error("The file is gone")) };
    renderWith(<UseInApplyButton files={[broken]} />);
    fireEvent.click(screen.getByRole("button"));
    expect(await screen.findByText("The file is gone")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy details" })).toBeTruthy();
  });

  it.each([
    ["the tool cannot use the file", { ...output, fileName: "game.srm" }, true],
    ["the output is too large to copy", { ...output, size: 65 * 1024 * 1024 }, true],
    ["Apply holds other files", output, false],
  ])("stays hidden when %s", (_reason, file, applyIsFree) => {
    renderWith(
      <SendFilesButton files={[file]} label={{ full: "Try it" }} needsFreeApply view="patcher" />,
      vi.fn(),
      applyIsFree,
    );
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers Play for a compressed ROM only when the ROM inside has an emulator", () => {
    const zip = { ...output, fileName: "game.zip" };
    const play = (romName?: string) => (
      <SendFilesButton files={[zip]} label={{ full: "Play it" }} romName={romName} view="test" />
    );
    renderWith(play("game.gba"));
    expect(screen.getByRole("button", { name: /^Play it/ })).toBeTruthy();
    cleanup();
    renderWith(play());
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("a Weave export notice", () => {
  const weaveExport: WeaveExportState = {
    busy: false,
    cancelExport: () => undefined,
    downloadable: false,
    error: "",
    format: "zip",
    progress: null,
    ready: true,
    runExport: async () => undefined,
    setFormat: () => undefined,
    setWeaveRom: () => undefined,
    weaveRom: false,
  };
  const weaveTools = { hasOptionalEntries: false, outputVerification: null, setWeavePackage: () => undefined };

  const outputStepProps = {
    fileName: "game",
    jobs: null,
    onFileNameChange: () => undefined,
    onFormatChange: () => undefined,
    originals: [],
    startOver: null,
    weaveActionLabel: "Share",
  };

  it.each([
    ["the output step", WeaveOutputStep],
    ["the optional job", WeaveSecondaryJob],
  ])("offers the details of a failed export only, in %s", (_place, Weave) => {
    const show = (state: Partial<WeaveExportState>) => {
      const view = renderWith(
        <Weave
          {...outputStepProps}
          disabled={false}
          weaveExport={{ ...weaveExport, ...state }}
          weaveTools={weaveTools}
        />,
      );
      const drawer = view.container.querySelector("#rom-weaver-weave-job button");
      if (drawer) fireEvent.click(drawer);
      return view;
    };
    const button = () => screen.queryByRole("button", { name: "Copy details" });

    const blocked = show({ blockedReason: "Fix the checksum entry" });
    expect(screen.getByRole("alert").textContent).toContain("Fix the checksum entry");
    expect(button()).toBeNull();
    blocked.unmount();

    show({ error: "The archive could not be written" });
    expect(button()).not.toBeNull();
  });
});
