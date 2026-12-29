// The app shell resets these, so this file MUST NOT statically import the Apply orchestration.
import {
  normalizePostApplyDownloadBehavior,
  normalizePostApplyTestBehavior,
} from "../../lib/apply/post-apply-behavior.ts";

/**
 * Session-local override for an Apply output setting; null means the saved setting applies.
 * It never writes the saved value, and `syncSetting` clears it when that value changes.
 * Module-level, not React state, so any renderer of the Apply view can set it.
 */
const createSettingSessionOverride = <T>(normalize: (value: unknown) => T) => {
  let override: T | null = null;
  let settingSnapshot: T | null = null;
  const listeners = new Set<() => void>();
  const get = (): T | null => override;
  const set = (value: T | null): void => {
    if (override === value) return;
    override = value;
    for (const listener of listeners) listener();
  };
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const syncSetting = (settingValue: unknown): void => {
    const normalized = normalize(settingValue);
    if (settingSnapshot === normalized) return;
    const isFirstObservation = settingSnapshot === null;
    settingSnapshot = normalized;
    if (!isFirstObservation) set(null);
  };
  return { get, set, subscribe, syncSetting };
};

const postApplyDownloadBehaviorStore = createSettingSessionOverride(normalizePostApplyDownloadBehavior);
const getPostApplyDownloadBehaviorOverride = postApplyDownloadBehaviorStore.get;
const setPostApplyDownloadBehaviorOverride = postApplyDownloadBehaviorStore.set;
const subscribePostApplyDownloadBehaviorOverride = postApplyDownloadBehaviorStore.subscribe;
const syncPostApplyDownloadBehaviorSetting = postApplyDownloadBehaviorStore.syncSetting;

const postApplyTestBehaviorStore = createSettingSessionOverride(normalizePostApplyTestBehavior);
const getPostApplyTestBehaviorOverride = postApplyTestBehaviorStore.get;
const setPostApplyTestBehaviorOverride = postApplyTestBehaviorStore.set;
const subscribePostApplyTestBehaviorOverride = postApplyTestBehaviorStore.subscribe;
const syncPostApplyTestBehaviorSetting = postApplyTestBehaviorStore.syncSetting;

const verifyBootAfterApplyStore = createSettingSessionOverride((value: unknown): boolean => value === true);
const setVerifyBootAfterApplyOverride = verifyBootAfterApplyStore.set;

const resetApplySessionOverrides = (): void => {
  postApplyDownloadBehaviorStore.set(null);
  postApplyTestBehaviorStore.set(null);
  verifyBootAfterApplyStore.set(null);
};

export {
  getPostApplyDownloadBehaviorOverride,
  getPostApplyTestBehaviorOverride,
  resetApplySessionOverrides,
  setPostApplyDownloadBehaviorOverride,
  setPostApplyTestBehaviorOverride,
  setVerifyBootAfterApplyOverride,
  subscribePostApplyDownloadBehaviorOverride,
  subscribePostApplyTestBehaviorOverride,
  syncPostApplyDownloadBehaviorSetting,
  syncPostApplyTestBehaviorSetting,
  verifyBootAfterApplyStore,
};
