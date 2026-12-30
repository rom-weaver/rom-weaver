import { Monitor, MonitorCheck, MonitorX, TimerOff } from "lucide-react";
import { useEffect, useState } from "react";
import { createLogger } from "../../lib/logging.ts";
import type { BrowserApplyResult } from "../../platform/browser/browser-api.ts";
import {
  closeBootCheckAudioContext,
  prepareBootCheckAudioContext,
  releaseBootCheckAudioContext,
  restoreBootCheckAudioContext,
  takeBootCheckAudioContext,
} from "./boot-check-audio.ts";
import { bootCheckTimeoutMs, runEmulatorBootCheck, type BootCheckOutcome } from "./components/emulator-boot-check.ts";
import { type LoadedEmulatorRom, loadEmulatorRom, releaseLoadedEmulatorRom } from "./components/emulator-load-rom.ts";
import {
  emulatorAssetUrl,
  emulatorBiosUrl,
  emulatorSystemZipUrl,
  hasFdsDiskSignature,
  hasWebgl2,
  fdsStartOf,
} from "./components/emulatorjs.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import { setVerifyBootAfterApplyOverride, useVerifyBootAfterApplyValue } from "./use-apply-download-orchestration.ts";
import { useLatestRef } from "./use-latest-ref.ts";

const logger = createLogger("apply-boot-check");

type ApplyOutput = BrowserApplyResult["output"];
type BootCheckState = BootCheckOutcome | { status: "checking" };
type BootCheckResult = Exclude<BootCheckState, { status: "checking" }>;

/**
 * Finished checks, keyed by the Apply output they describe. A remounted
 * Apply view shows the stored result instead of booting the output again.
 */
const finishedChecks = new WeakMap<ApplyOutput, BootCheckResult>();

const isAbort = (error: unknown, signal: AbortSignal) =>
  signal.aborted || (error instanceof Error && error.name === "AbortError");

// The check reads the Apply output's stored file. A new Apply or a reset can remove that file a moment before this
// check is cancelled, and that read failure is not the ROM's result.
const isStoredOutputGone = (error: unknown) =>
  error instanceof DOMException && (error.name === "NotReadableError" || error.name === "NotFoundError");

type BootCheckRequest = {
  core: string | undefined;
  enabled: boolean;
  output: ApplyOutput | null | undefined;
  owner: string | undefined;
  platform: string | undefined;
};

/** Boot the output once, and cancel the check when the output goes away. */
const useBootCheck = ({ core, enabled, output, owner, platform }: BootCheckRequest) => {
  // A ref, because a language change MUST NOT boot the output again.
  const localizerRef = useLatestRef(useUiLocalizer());
  // A cancelled check re-arms only while the option is still on.
  const enabledRef = useLatestRef(enabled);
  const [state, setState] = useState<BootCheckState | null>(null);
  useEffect(() => {
    if (!enabled) {
      // A click may have armed a check that will now never run.
      releaseBootCheckAudioContext(owner);
      setState(null);
      return undefined;
    }
    if (!output) {
      setState(null);
      return undefined;
    }
    // No core starts without WebGL 2.
    if (!(core && hasWebgl2())) {
      releaseBootCheckAudioContext(owner);
      setState(null);
      return undefined;
    }
    const finished = finishedChecks.get(output);
    if (finished) {
      setState(finished);
      return undefined;
    }
    const armed = takeBootCheckAudioContext(owner);
    if (!armed) {
      // No click asked for this check, for example after the option was
      // turned on in Settings. The next Apply runs it.
      setState(null);
      return undefined;
    }
    const audioContext = armed.context;
    const controller = new AbortController();
    const { signal } = controller;
    let handedToPlayer = false;
    let loadedRom: LoadedEmulatorRom | undefined;
    setState(null);
    const run = async (): Promise<BootCheckResult | null> => {
      // The output stays in storage while this check can run, so the core reads it there instead of a copy.
      const blob = await (output.getFile ? output.getFile() : output.getBlob?.());
      if (!blob) throw new Error(localizerRef.current.message("ui.apply.emulator.unavailableOutput"));
      if (!signal.aborted) setState({ status: "checking" });
      const loaded = await loadEmulatorRom(blob, output.fileName, { signal });
      loadedRom = loaded;
      // An archive output hides the ROM until it is extracted, so the
      // extracted ROM passes the same gates Test applies to it. A headerless
      // FDS image can have any name, so its bytes decide too.
      const fdsStart = fdsStartOf(
        { fileName: loaded.fileName, platform: loaded.platform ?? platform },
        await hasFdsDiskSignature(loaded.blob),
      );
      if (fdsStart === "refused") return null;
      handedToPlayer = true;
      return runEmulatorBootCheck({
        audioContext,
        biosUrl: emulatorBiosUrl(core, fdsStart === "fds-bios"),
        systemZipUrl: emulatorSystemZipUrl(core),
        checksum: loaded.checksum,
        core,
        dataUrl: emulatorAssetUrl("emulatorjs/data/"),
        fileName: loaded.fileName,
        rom: loaded.blob,
        signal,
      });
    };
    void run()
      .then((result) => {
        if (!result) {
          logger.debug("Boot check skipped: FDS name without an FDS disk", { core, fileName: output.fileName });
          if (!signal.aborted) setState(null);
          return;
        }
        logger.debug("Boot check finished", { core, fileName: output.fileName, status: result.status });
        finishedChecks.set(output, result);
        if (!signal.aborted) setState(result);
      })
      .catch((error: unknown) => {
        if (isAbort(error, signal) || isStoredOutputGone(error)) {
          logger.trace("Boot check cancelled", { core, fileName: output.fileName });
          // An unreadable output that nothing replaced MUST NOT stay at "checking".
          if (!signal.aborted) setState(null);
          return;
        }
        const detail = error instanceof Error ? error.message : String(error || "");
        logger.warn("Boot check could not run", { core, detail, fileName: output.fileName });
        const result = { detail, frames: 0, status: "error" as const };
        finishedChecks.set(output, result);
        setState(result);
      })
      .finally(() => {
        releaseLoadedEmulatorRom(loadedRom);
        if (signal.aborted && !finishedChecks.has(output) && enabledRef.current) {
          restoreBootCheckAudioContext(owner, audioContext, !handedToPlayer);
          return;
        }
        if (audioContext) closeBootCheckAudioContext(audioContext);
      });
    return () => controller.abort();
  }, [core, enabled, enabledRef, localizerRef, output, owner, platform]);
  return state;
};

/** The Apply option. Like Post Apply Test, a change here lasts for this session only. */
export const VerifyBootField = ({
  disabled,
  owner,
  setting,
}: {
  disabled: boolean;
  owner?: string;
  setting: unknown;
}) => {
  const localizer = useUiLocalizer();
  const checked = useVerifyBootAfterApplyValue(setting);
  return (
    <div className="verify-boot-field">
      <label className="checkrow" htmlFor="rom-weaver-checkbox-verify-boot">
        <input
          aria-describedby="rom-weaver-verify-boot-hint"
          checked={checked}
          disabled={disabled}
          id="rom-weaver-checkbox-verify-boot"
          onChange={(event) => {
            const next = event.currentTarget.checked;
            // This MUST run inside the click: see prepareBootCheckAudioContext.
            if (next) prepareBootCheckAudioContext(owner);
            else releaseBootCheckAudioContext(owner);
            setVerifyBootAfterApplyOverride(next);
          }}
          type="checkbox"
        />
        <span>{localizer.message("ui.apply.verifyBoot.label")}</span>
      </label>
      <p className="verify-boot-hint" id="rom-weaver-verify-boot-hint">
        {localizer.message("ui.apply.verifyBoot.hint")}
      </p>
    </div>
  );
};

const describeResult = (
  state: BootCheckState,
  localizer: ReturnType<typeof useUiLocalizer>,
  core: string | undefined,
): { label: string; note?: string } => {
  if (state.status === "checking") return { label: localizer.message("ui.apply.verifyBoot.checking") };
  if (state.status === "boots") return { label: localizer.message("ui.apply.verifyBoot.boots") };
  if (state.status === "error") {
    return { label: localizer.message("ui.apply.verifyBoot.error", { message: state.detail }) };
  }
  if (state.status === "timeout") {
    const seconds = Math.round(bootCheckTimeoutMs(core) / 1000);
    return {
      label: localizer.message("ui.apply.verifyBoot.timedOut"),
      note: localizer.message("ui.apply.verifyBoot.timeout", { seconds }),
    };
  }
  const label = localizer.message("ui.apply.verifyBoot.blank");
  if (state.reason === "failed-to-start") {
    return { label, note: state.detail || localizer.message("ui.apply.verifyBoot.failedToStart") };
  }
  return { label };
};

const STATUS_ICONS = {
  blank: MonitorX,
  boots: MonitorCheck,
  checking: Monitor,
  error: MonitorX,
  timeout: TimerOff,
} as const;

/** The boot check outcome, shown under the Post Apply Test control. */
export const BootCheckStatus = ({
  core,
  enabled,
  output,
  owner,
  platform,
}: {
  core: string | undefined;
  enabled: boolean;
  output?: ApplyOutput | null;
  /** The Apply form whose clicks arm this check. */
  owner?: string;
  platform?: string;
}) => {
  const localizer = useUiLocalizer();
  const state = useBootCheck({ core, enabled, output, owner, platform });
  if (!state) return null;
  const { label, note } = describeResult(state, localizer, core);
  const Icon = STATUS_ICONS[state.status];
  return (
    <p aria-live="polite" className="boot-check" data-state={state.status} id="rom-weaver-boot-check" role="status">
      <Icon aria-hidden="true" />
      <span className="boot-check-label">{label}</span>
      {note ? <span className="boot-check-note">{note}</span> : null}
    </p>
  );
};
