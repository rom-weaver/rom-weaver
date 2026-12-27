// The app shell resets these, so they MUST stay apart from the Apply orchestration and its static imports.
import {
  normalizePostApplyDownloadBehavior,
  normalizePostApplyTestBehavior,
} from "../../lib/apply/post-apply-behavior.ts";

/**
 * Session-local override for a setting the Apply step's output options repeat:
 * the public form has no write path back into the host app's persisted
 * settings (`settings-context` is read-only), so a choice made there overrides
 * the setting for this session only, without touching the stored value. Null
 * means "follow the setting". Module-level (not React state) so the setter is
 * reachable from any renderer of the Apply view without threading a prop
 * through the session hooks that don't otherwise need it.
 *
 * `syncSetting` clears the override when the stored value changes: without it,
 * saving in Settings would stay dead for the rest of the session once the
 * output control had been touched.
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
