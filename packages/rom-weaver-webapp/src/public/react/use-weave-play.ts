import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createLogger } from "../../lib/logging.ts";
import type { WeaveApplySession } from "../../lib/weave/weave-session-model.ts";
import type { PatcherUiController } from "./patcher-form.ts";
import { mayHaveEmulatorCore, type PlayRequest } from "./use-apply-download-orchestration.ts";

const logger = createLogger("weave-play");

/** Why a weave that was asked to play has not started yet. */
type WeavePlayStatus = "bench" | "cheats" | "choose" | "rom" | "unsupported" | "waiting";

type WeavePlayState = {
  /** The bench shows the weave's own patch list, none added, removed or reordered. */
  chainStatus: "full" | "partial" | "diverged" | null;
  defaultsPending: boolean;
  dropFailed: boolean;
  hasRom: boolean;
  msu1Files?: File[];
  patchCount: number;
  session: WeaveApplySession | null;
  /** The loaded ROM is one the Emulator has no core for. */
  unsupported: boolean;
};

type WeavePlayRun = {
  active: boolean;
  busy: boolean;
  checksumOverrideChecked: boolean;
  ready: boolean;
  run: () => unknown;
};

const getStatus = (state: WeavePlayState): WeavePlayStatus => {
  const { session } = state;
  if (!session) return "waiting";
  if (session.entries.some((entry) => entry.optional)) return "choose";
  if (session.recordsCheats) return "cheats";
  if (!(state.hasRom || session.romFileName) && state.patchCount) return "rom";
  if (state.unsupported) return "unsupported";
  return "waiting";
};

/**
 * Plays a weave without further clicks: once its files are staged it runs Apply, and the run opens the
 * Emulator. A weave with a choice to make waits for the visitor's own run, which then opens it.
 */
const useWeavePlay = () => {
  const [requested, setRequested] = useState(false);
  const [benchBusy, setBenchBusy] = useState(false);
  const playRequestRef = useRef<PlayRequest | null>(null);
  const request = useCallback(() => {
    logger.debug("weave play requested");
    setBenchBusy(false);
    setRequested(true);
  }, []);
  const refuseForBench = useCallback(() => {
    logger.debug("weave play refused: the bench holds other patches");
    setRequested(false);
    setBenchBusy(true);
  }, []);
  const cancel = useCallback(() => {
    playRequestRef.current = null;
    setRequested(false);
    setBenchBusy(false);
  }, []);
  return { benchBusy, cancel, playRequestRef, refuseForBench, request, requested };
};

/** Watches a requested play and starts Apply when nothing is left for the visitor to decide. */
const useWeavePlayRun = (
  play: ReturnType<typeof useWeavePlay>,
  state: WeavePlayState,
  { active, busy, checksumOverrideChecked, ready, run }: WeavePlayRun,
): WeavePlayStatus | null => {
  const { benchBusy, cancel, playRequestRef, requested } = play;
  const status = requested ? getStatus(state) : null;
  playRequestRef.current = requested
    ? { keepDownload: status !== "waiting", msu1Files: state.msu1Files, onPlayed: cancel }
    : null;
  const startedKeyRef = useRef<string | null>(null);
  const hadPatchesRef = useRef(false);
  const runRef = useRef(run);
  runRef.current = run;

  // Leaving Apply, an unreadable drop, or an emptied bench means the visitor moved on.
  useEffect(() => {
    if (state.patchCount) hadPatchesRef.current = true;
    const emptied = !state.patchCount && hadPatchesRef.current;
    if (emptied) hadPatchesRef.current = false;
    if (!(requested || benchBusy)) return;
    if (emptied || !active || state.dropFailed) cancel();
  }, [active, benchBusy, cancel, requested, state.dropFailed, state.patchCount]);

  const sessionKey = state.session?.key;
  const staged = state.chainStatus === "full" && !state.defaultsPending;
  useEffect(() => {
    if (status !== "waiting" || !(active && staged && ready && sessionKey) || busy || checksumOverrideChecked) return;
    if (startedKeyRef.current === sessionKey) return;
    startedKeyRef.current = sessionKey;
    logger.debug("weave ready, running Apply to play it", { key: sessionKey });
    void runRef.current();
  }, [active, busy, checksumOverrideChecked, ready, sessionKey, staged, status]);
  // A second request for the same weave must run it again.
  useEffect(() => {
    if (!requested) startedKeyRef.current = null;
  }, [requested]);

  return benchBusy ? "bench" : status;
};

type WeavePlayBench = Omit<WeavePlayState, "hasRom" | "unsupported"> &
  Omit<WeavePlayRun, "checksumOverrideChecked"> & {
    uiController: PatcherUiController;
    /** Starts Apply over and sends these files to the fresh bench. */
    onReplace?: (files: File[]) => void;
  };

/** A requested play on one Apply bench: what the incoming weave does to it, and when it runs. */
const useWeavePlayBench = (play: ReturnType<typeof useWeavePlay>, bench: WeavePlayBench) => {
  const { uiController } = bench;
  const uiState = useSyncExternalStore(uiController.subscribe, uiController.getState, uiController.getState);
  const rom = uiState.romInputs[0];
  const status = useWeavePlayRun(
    play,
    { ...bench, hasRom: !!rom, unsupported: !!rom && !mayHaveEmulatorCore(rom) },
    { ...bench, checksumOverrideChecked: uiState.checksumOverride.checked },
  );
  /** Takes the files of a drop. Returns false when they go to a fresh bench instead of this one. */
  const accept = (files: File[], playWeave: boolean | undefined): boolean => {
    if (!playWeave) return true;
    if (!bench.patchCount) {
      play.request();
      return true;
    }
    // A weave already on the bench can be loaded again from its file, so it makes way for this one.
    const holdsWeave = bench.chainStatus === "full" || bench.chainStatus === "partial";
    if (holdsWeave && bench.onReplace) {
      bench.onReplace(files);
      return false;
    }
    play.refuseForBench();
    return true;
  };
  return { accept, status };
};

export type { WeavePlayStatus };
export { useWeavePlay, useWeavePlayBench, useWeavePlayRun };
