import { appPathHref } from "../../webapp/app-routes.ts";

const GUIDED_SAMPLE_VIEWS = {
  apply: "patcher",
  "apply-cheats": "patcher",
  "apply-sample": "patcher",
  weave: "weave",
  create: "creator",
  "create-cheats": "creator",
  test: "test",
} as const;

type GuidedSample = keyof typeof GUIDED_SAMPLE_VIEWS;

const GUIDED_SAMPLE_HREFS = {
  apply: "/apply-rom-patches?guide=apply",
  "apply-cheats": "/apply-rom-patches?guide=apply-cheats",
  "apply-sample": "/apply-rom-patches?guide=apply-sample",
  weave: "/weave-rom-patches?guide=weave",
  create: "/create-rom-patch?guide=create",
  "create-cheats": "/create-rom-patch?guide=create-cheats",
  test: "/rom-emulator?guide=play",
} as const;

const readGuidedSampleFromSearch = (search: string): GuidedSample | null => {
  const value = new URLSearchParams(search).get("guide");
  if (value === "bundle") return "weave";
  if (value === "play") return "test";
  return value && Object.prototype.hasOwnProperty.call(GUIDED_SAMPLE_VIEWS, value) ? (value as GuidedSample) : null;
};

const resolveGuidedSampleHref = (assetBaseUrl: string | undefined, guide: GuidedSample, locale?: string): string => {
  const base = assetBaseUrl?.trim();
  const authoredHref = GUIDED_SAMPLE_HREFS[guide];
  if (!base) return authoredHref;
  try {
    // The server render has no origin and passes a rooted base such as "/".
    new URL(base, "https://app.invalid");
    return appPathHref(authoredHref, base, locale);
  } catch {
    return authoredHref;
  }
};

const GUIDED_SAMPLE_START_EVENT = "rom-weaver:guided-sample-start";
const GUIDED_SAMPLE_VIEW_EVENT = "rom-weaver:guided-sample-view";
const ONBOARDING_DISMISS_EVENT = "rom-weaver:onboarding-dismiss";

const requestGuidedSampleStart = (guide: GuidedSample) => {
  window.dispatchEvent(new CustomEvent<GuidedSample>(GUIDED_SAMPLE_START_EVENT, { detail: guide }));
};

const notifyGuidedSampleView = (view: string) => {
  window.dispatchEvent(new CustomEvent<string>(GUIDED_SAMPLE_VIEW_EVENT, { detail: view }));
};

const clearGuidedSampleQuery = () => {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has("guide")) return;
  url.searchParams.delete("guide");
  window.history.replaceState(window.history.state, "", url);
};

/** "Hide practice-run links" on the sample link. The webapp shell persists it
    into the onboardingEnabled setting; embeds without a listener lose nothing -
    the beacon still hides itself for the session. */
const requestOnboardingDismiss = () => {
  window.dispatchEvent(new CustomEvent(ONBOARDING_DISMISS_EVENT));
};

export {
  GUIDED_SAMPLE_START_EVENT,
  GUIDED_SAMPLE_VIEWS,
  GUIDED_SAMPLE_VIEW_EVENT,
  clearGuidedSampleQuery,
  readGuidedSampleFromSearch,
  resolveGuidedSampleHref,
  type GuidedSample,
  notifyGuidedSampleView,
  ONBOARDING_DISMISS_EVENT,
  requestGuidedSampleStart,
  requestOnboardingDismiss,
};
