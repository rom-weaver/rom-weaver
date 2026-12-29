const DOCS_SCREENSHOT_CASES = [
  {
    dismissGuide: true,
    docsRoute: "docs/apply-rom-patches",
    practiceFiles: true,
    name: "apply-patches",
    route: "/apply-rom-patches?guide=apply",
    target: "#rom-weaver-row-patch-stack",
  },
  {
    dismissGuide: true,
    docsRoute: "docs/apply-rom-patches",
    practiceFiles: true,
    name: "apply-output",
    route: "/apply-rom-patches?guide=apply",
    target: "#rom-weaver-row-output-file-name",
  },
  {
    dismissGuide: true,
    docsRoute: "docs/create-rom-patches",
    name: "create-inputs",
    route: "/create-rom-patch?guide=create",
    target: "#patch-builder-row-original, .swap-row, #patch-builder-row-modified",
  },
  {
    dismissGuide: true,
    docsRoute: "docs/create-rom-patches",
    name: "create-output",
    route: "/create-rom-patch?guide=create",
    target: "#patch-builder-row-output",
  },
  {
    dismissGuide: true,
    // quality-reason: The guide omits obsolete Bundle-labeled images; retain this capture case for a refreshed Weave screenshot.
    name: "bundle-output",
    route: "/weave-rom-patches?guide=weave",
    target: "#rom-weaver-weave-job",
  },
  {
    docsRoute: "docs/identify-roms-browser",
    name: "identify-checks",
    route: "/identify-rom",
    target: "#identify-container",
  },
  {
    docsRoute: "docs/edit-game-saves",
    name: "save-editor",
    route: "/rom-save-editor",
    target: "#save-editor-container",
  },
  {
    dismissGuide: true,
    docsRoute: "docs/play-roms",
    name: "test-player",
    route: "/rom-emulator?guide=play",
    target: "#emulator-test-player",
  },
  {
    dismissGuide: true,
    docsRoute: "docs/use-cheats",
    practiceFiles: true,
    name: "cheat-step",
    route: "/apply-rom-patches?guide=apply",
    target: "#rom-weaver-row-patch-stack",
  },
  {
    docsRoute: "docs/apply-bps-patch",
    name: "patch-bps",
    route: "/apply-rom-patches",
    samples: "patch",
    target: "#rom-weaver-row-patch-stack",
  },
  {
    docsRoute: "docs/apply-ips-patch",
    name: "patch-ips",
    route: "/apply-rom-patches",
    samples: "patch",
    target: "#rom-weaver-row-patch-stack",
  },
  {
    docsRoute: "docs/apply-ups-patch",
    name: "patch-ups",
    route: "/apply-rom-patches",
    samples: "patch",
    target: "#rom-weaver-row-patch-stack",
  },
  {
    docsRoute: "docs/apply-xdelta-patch",
    name: "patch-xdelta",
    route: "/apply-rom-patches",
    samples: "patch",
    target: "#rom-weaver-row-patch-stack",
  },
  {
    docsRoute: "docs/convert-to-chd",
    name: "compress-chd",
    route: "/compress-files",
    samples: "compress",
    target: "#compress-container",
  },
  {
    docsRoute: "docs/convert-to-rvz",
    name: "compress-rvz",
    route: "/compress-files",
    samples: "compress",
    target: "#compress-container",
  },
  {
    docsRoute: "docs/convert-to-z3ds",
    name: "compress-z3ds",
    route: "/compress-files",
    samples: "compress",
    target: "#compress-container",
  },
  {
    docsRoute: "docs/extract-chd",
    name: "extract-chd",
    route: "/extract-files",
    samples: "extract",
    target: "#extract-container",
  },
  {
    docsRoute: "docs/convert-rvz-to-iso",
    name: "extract-rvz",
    route: "/extract-files",
    samples: "extract",
    target: "#extract-container",
  },
  {
    docsRoute: "docs/extract-z3ds",
    name: "extract-z3ds",
    route: "/extract-files",
    samples: "extract",
    target: "#extract-container",
  },
  // The README shows this whole first screen; no docs guide embeds it.
  {
    dismissGuide: true,
    fullScreen: true,
    practiceFiles: true,
    name: "apply-page",
    route: "/apply-rom-patches?guide=apply",
    target: "#rom-weaver-row-patch-stack",
  },
];
const PRACTICE_FILES_BUTTON = ".sample-tutorial-actions .btn.primary";
const IDENTIFY_STEP = '.sample-tutorial-dialog[data-step="2"]:not([data-moving])';
const FILES_LOADED_STEP = '.sample-tutorial-dialog[data-step="3"]:not([data-moving])';
const waitForDocsScreenshotReady = async (page, captureCase) => {
  await page.locator("body").waitFor({ state: "visible" });
  if (captureCase.dismissGuide) {
    await page.locator('.sample-tutorial-dialog[aria-busy="false"]').waitFor({ state: "visible" });
  }
  // Guided Apply waits on its drop zone until files are added; Continue moves
  // to the Identify search, whose Continue stages the practice files every
  // Apply capture shows.
  if (captureCase.practiceFiles) {
    await page.locator(PRACTICE_FILES_BUTTON).click();
    await page.locator(IDENTIFY_STEP).waitFor({ state: "visible" });
    await page.locator(PRACTICE_FILES_BUTTON).click();
    // The empty patch row is already visible, and leaving the guide early cancels the download.
    await page.locator(FILES_LOADED_STEP).waitFor({ state: "visible" });
  }
  // Cases with files of their own show the target only once prepareFormatCase has added them.
  if (captureCase.samples) return;
  await page.locator(captureCase.target).first().waitFor({ state: "visible" });
};

const DOCS_SCREENSHOT_VIEWPORTS = [
  { name: "desktop", viewport: { width: 1164, height: 900 }, deviceScaleFactor: 2, isMobile: false },
  { name: "mobile", viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
];
const DOCS_SCREENSHOT_THEMES = ["light", "dark"];
const DOCS_SCREENSHOT_FORMATS = [{ extension: "avif" }, { extension: "webp" }];
// The files the site serves: only images a docs page shows. Shipping README-only images would make
// every offline copy download them again each time a release recaptures them.
const DOCS_SCREENSHOT_NAMES = [
  ...DOCS_SCREENSHOT_CASES.filter(({ docsRoute }) => docsRoute).flatMap(({ name }) =>
    DOCS_SCREENSHOT_VIEWPORTS.flatMap(({ name: viewport }) =>
      DOCS_SCREENSHOT_THEMES.flatMap((theme) =>
        DOCS_SCREENSHOT_FORMATS.map(({ extension }) => `${name}-${viewport}-${theme}.${extension}`),
      ),
    ),
  ),
  "cheat-apply-cheats-desktop-dark.avif",
  "cheat-apply-cheats-desktop-dark.webp",
  "cheat-apply-cheats-mobile-light.avif",
  "cheat-apply-cheats-mobile-light.webp",
  "cheat-identify-mobile-dark.webp",
  "first-sample-hello-world.webp",
  "first-sample-rom-world.webp",
  "first-sample-rom-weaver.webp",
  "compress-desktop-light.avif",
  "compress-desktop-light.webp",
  "compress-mobile-dark.avif",
  "compress-mobile-dark.webp",
  "compress-select-files-desktop-light.avif",
  "compress-select-files-desktop-light.webp",
  "compress-select-files-mobile-dark.avif",
  "compress-select-files-mobile-dark.webp",
  "checksum-desktop-light.avif",
  "checksum-desktop-light.webp",
  "checksum-initial-light.webp",
  "checksum-mobile-dark.avif",
  "checksum-mobile-dark.webp",
  "ppf-undo-restored.webp",
  "pbp-ps1-pads.webp",
  "pbp-psp-cube.webp",
  "pbp-psp-raycast.webp",
];

export {
  waitForDocsScreenshotReady,
  DOCS_SCREENSHOT_CASES,
  DOCS_SCREENSHOT_FORMATS,
  DOCS_SCREENSHOT_NAMES,
  DOCS_SCREENSHOT_THEMES,
  DOCS_SCREENSHOT_VIEWPORTS,
};
