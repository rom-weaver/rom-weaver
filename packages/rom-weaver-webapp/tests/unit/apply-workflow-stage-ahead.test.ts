import { describe, expect, it, vi } from "vitest";
import { ApplyWorkflowController } from "../../src/lib/workflow/apply-workflow-controller.ts";

type Source = { name: string };
type Probe = {
  addPatch: (patch: Source) => Promise<void>;
  discardPatchesStagedAhead: (patches?: Iterable<Source>) => void;
  dispose: () => Promise<void>;
  evaluatePatchReadiness: unknown;
  patches: Array<{ index: number; source: Source; state: { order: number } }>;
  releaseOwnedSources: unknown;
  stagePatchesAhead: (patches: Source[]) => void;
  stageSource: ReturnType<typeof vi.fn>;
};

const createController = () => {
  const controller = new ApplyWorkflowController<Source, unknown>({ workerIo: {} } as never, {}) as never as Probe;
  controller.stageSource = vi.fn(async (stage: unknown) => stage);
  controller.evaluatePatchReadiness = vi.fn(async () => undefined);
  controller.releaseOwnedSources = vi.fn(async () => undefined);
  return controller;
};

describe("ApplyWorkflowController.stagePatchesAhead", () => {
  it("reads a patch once and lists it only when it is added, in the order it is added", async () => {
    const controller = createController();
    const [first, second] = [{ name: "first.ips" }, { name: "second.ips" }];
    controller.stagePatchesAhead([second]);
    controller.stagePatchesAhead([second]);
    expect(controller.patches).toEqual([]);
    await controller.addPatch(first);
    await controller.addPatch(second);
    expect(controller.stageSource).toHaveBeenCalledTimes(2);
    expect(controller.patches.map(({ index, source, state }) => [source.name, index, state.order])).toEqual([
      ["first.ips", 0, 0],
      ["second.ips", 1, 1],
    ]);
  });

  it("releases a patch that is never added, after its read ends", async () => {
    const controller = createController();
    const patch = { name: "unused.ips" };
    let finishRead!: () => void;
    controller.stageSource.mockImplementation(
      (stage: unknown) =>
        new Promise((resolve) => {
          finishRead = () => resolve(stage);
        }),
    );
    controller.stagePatchesAhead([patch]);
    controller.discardPatchesStagedAhead([patch]);
    await Promise.resolve();
    expect(controller.releaseOwnedSources).not.toHaveBeenCalled();
    finishRead();
    await vi.waitFor(() => expect(controller.releaseOwnedSources).toHaveBeenCalledWith([patch]));
  });

  it("releases every unused patch when the workflow is disposed, and reads no more", async () => {
    const controller = createController();
    const patch = { name: "unused.ips" };
    controller.stagePatchesAhead([patch]);
    await controller.dispose();
    await vi.waitFor(() => expect(controller.releaseOwnedSources).toHaveBeenCalledWith([patch]));
    controller.stagePatchesAhead([{ name: "late.ips" }]);
    expect(controller.stageSource).toHaveBeenCalledTimes(1);
  });
});
