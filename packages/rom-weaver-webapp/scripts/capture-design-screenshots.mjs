#!/usr/bin/env node

import { execFile, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { encodeAvifInWorker } from "./encode-avif.mjs";
import { createFirstSampleAssets } from "./first-sample-assets.mjs";
import { mapConcurrently } from "./map-concurrently.mjs";
import { createPracticeCci, createPracticeCueBin, createPracticeGamecubeIso } from "./practice-files.mjs";
import { SCREENSHOT_DIR, syncDocsScreenshotSizes } from "./sync-docs-screenshot-sizes.mjs";
import {
  DOCS_SCREENSHOT_CASES,
  DOCS_SCREENSHOT_FORMATS,
  DOCS_SCREENSHOT_THEMES,
  DOCS_SCREENSHOT_VIEWPORTS,
  waitForDocsScreenshotReady,
} from "./docs-screenshot-manifest.mjs";

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = path.resolve(PACKAGE_DIR, "../..");
const SAMPLES_DIR = path.join(REPO_ROOT, "docs", "samples");
const OUTPUT_DIR = path.resolve(
  process.env.ROM_WEAVER_SCREENSHOT_OUTPUT || path.join(REPO_ROOT, "docs", "screenshots"),
);
const BASE_URL = process.env.ROM_WEAVER_SCREENSHOT_BASE_URL || "https://localhost:4173/";
const CASE_FILTER = process.env.ROM_WEAVER_SCREENSHOT_CASE;
const CAPTURE_CASES = CASE_FILTER
  ? DOCS_SCREENSHOT_CASES.filter(({ name }) => name === CASE_FILTER)
  : DOCS_SCREENSHOT_CASES;
if (!CAPTURE_CASES.length) throw new Error(`Unknown screenshot case: ${CASE_FILTER}`);
const IMAGE_MAGICK = ["magick", "convert"].find(
  (command) => spawnSync(command, ["-version"], { stdio: "ignore" }).status === 0,
);
const CAPTURE_EXTENSION_LIST = DOCS_SCREENSHOT_FORMATS.map(({ extension }) => extension).join(",");
// GitHub's ubuntu-24.04 runners have four cores.
const PARALLEL_CAPTURES = 4;
const CAPTURE_TIMEOUT_MS = 90_000;
const IMAGE_MAGICK_MAX_BUFFER_BYTES = 64 * 1024 * 1024;

if (!IMAGE_MAGICK)
  throw new Error("Screenshot capture requires ImageMagick (magick or convert) for the configured formats");

const pageUrl = (route) => new URL(route, BASE_URL).toString();

// Asynchronous so one capture's encode does not stall the pages of the others.
const runImageMagick = (args, input) =>
  new Promise((resolve, reject) => {
    const child = execFile(
      IMAGE_MAGICK,
      args,
      { encoding: "buffer", maxBuffer: IMAGE_MAGICK_MAX_BUFFER_BYTES },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
    // A converter that exits before reading all of its input fails the write with EPIPE.
    child.stdin.on("error", reject);
    child.stdin.end(input);
  });

const assertNoDevBadge = async (page) => {
  const badges = await page.locator(".channel-badge").allTextContents();
  if (badges.some((badge) => badge.trim() === "DEV")) throw new Error("Screenshot page still shows the DEV badge");
};

// Practice files start checking after their cards render, so a quiet moment
// before the checks begin is not a settled page; wait for the patch verdicts.
// A passed patch check shows a "Ready to apply" check mark, not a chip. For patches without
// checksums, such as the IPS practice files, its title is "Ready to apply, not checked".
const waitForStableContent = (page, { practiceFiles = false } = {}) =>
  page.waitForFunction(
    (waitForPatchChecks) => {
      const text = document.body.innerText;
      const patchChecksPending =
        waitForPatchChecks &&
        (!document.querySelector('button[title^="Ready to apply"]') ||
          /Not checked yet|Checking(?:…|\.\.\.)/.test(text));
      if (/(Reading|Checksumming)(?:…|\.\.\.)/.test(text) || patchChecksPending) {
        globalThis.__romWeaverScreenshotStableAt = undefined;
        return false;
      }
      globalThis.__romWeaverScreenshotStableAt ??= performance.now();
      return performance.now() - globalThis.__romWeaverScreenshotStableAt >= 500;
    },
    practiceFiles,
    { polling: 50 },
  );

const captureRegion = async (page, selector) => {
  const target = page.locator(selector);
  await target.first().scrollIntoViewIfNeeded();
  const { bounds, deviceScaleFactor, pageSize } = await target.evaluateAll((elements) => {
    const boxes = elements.map((element) => element.getBoundingClientRect());
    if (!boxes.length) throw new Error("Screenshot target has no elements");
    return {
      bounds: {
        bottom: Math.max(...boxes.map((box) => box.bottom)) + window.scrollY,
        left: Math.min(...boxes.map((box) => box.left)) + window.scrollX,
        right: Math.max(...boxes.map((box) => box.right)) + window.scrollX,
        top: Math.min(...boxes.map((box) => box.top)) + window.scrollY,
      },
      deviceScaleFactor: window.devicePixelRatio,
      pageSize: {
        height: document.documentElement.scrollHeight,
        width: document.documentElement.scrollWidth,
      },
    };
  });
  const padding = 14;
  const x = Math.max(0, bounds.left - padding);
  const y = Math.max(0, bounds.top - padding);
  const height = Math.min(pageSize.height, bounds.bottom + padding) - y;
  const width = Math.min(pageSize.width, bounds.right + padding) - x;
  const cropWidth = Math.round(width * deviceScaleFactor);
  const cropHeight = Math.round(height * deviceScaleFactor);
  const cropX = Math.round(x * deviceScaleFactor);
  const cropY = Math.round(y * deviceScaleFactor);
  return {
    crop: `${cropWidth}x${cropHeight}+${cropX}+${cropY}`,
    shot: await page.screenshot({ animations: "disabled", fullPage: true, type: "png" }),
  };
};

// Full-screen cases show the first screen exactly as a visitor sees it.
const captureScreen = async (page) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  return { shot: await page.screenshot({ animations: "disabled", type: "png" }) };
};

const readSample = (file) => fs.readFileSync(path.join(SAMPLES_DIR, file));

// The files each format case adds, by case name: `[name, bytes]` pairs.
const FORMAT_CASE_FILES = {
  "compress-chd": createPracticeCueBin,
  "compress-rvz": () => [["practice-disc.iso", createPracticeGamecubeIso()]],
  "compress-z3ds": () => [["practice-cartridge.cci", createPracticeCci()]],
  "extract-chd": () => [["practice-disc.chd", readSample("compressed-disc/practice-disc.chd")]],
  "extract-rvz": () => [["practice-disc.rvz", readSample("practice-discs/practice-disc.rvz")]],
  "extract-z3ds": () => [["practice-cartridge.zcci", readSample("practice-discs/practice-cartridge.zcci")]],
  ...Object.fromEntries(
    ["bps", "ips", "ups", "xdelta"].map((format) => [
      `patch-${format}`,
      () => [
        ["hello-world.nes", createFirstSampleAssets().originalRom],
        [`hello-to-rom.${format}`, readSample(`practice-patches/hello-to-rom.${format}`)],
      ],
    ]),
  ),
};

const COMPRESS_CASE_FORMATS = { "compress-chd": "chd", "compress-rvz": "rvz", "compress-z3ds": "z3ds" };

const prepareFormatCase = async (page, { name, samples, target }) => {
  const files = FORMAT_CASE_FILES[name]().map(([fileName, buffer]) => ({
    buffer,
    mimeType: "application/octet-stream",
    name: fileName,
  }));
  const picker = samples === "patch" ? 'input[type="file"]' : `#${samples}-input-picker`;
  await page.locator(picker).first().setInputFiles(files);
  // The tip prompt is not part of the workflow. The masthead sits inside the crop's padding.
  await page.addStyleTag({ content: ".support-prompt-slot{display:none}.topbar{visibility:hidden}" });
  await page.locator(target).first().waitFor({ state: "visible" });
  if (samples === "patch") {
    await page.locator('button[title^="Ready to apply"]').waitFor();
  } else if (samples === "extract") {
    await page.getByRole("button", { name: /^Download \d+ files?/ }).waitFor();
  } else {
    // The button renders disabled, with no format, while the file is still staging.
    await page.getByRole("button", { name: "Compress & download", disabled: false, exact: true }).waitFor();
    // The format picker selects the disc's own format once the file is read.
    await page.waitForFunction(
      (format) => [...document.querySelectorAll("#compress-container select")].some(({ value }) => value === format),
      COMPRESS_CASE_FORMATS[name],
    );
  }
};

const prepareScreenshot = async (page, name) => {
  if (name === "identify-checks") {
    await page.locator("#identify-input-picker").setInputFiles({
      buffer: createFirstSampleAssets().originalRom,
      mimeType: "application/octet-stream",
      name: "hello-world.nes",
    });
    await page
      .getByRole("button", { name: /^Copy SHA-1 / })
      .first()
      .waitFor();
    return;
  }
  if (name === "save-editor") {
    await page.getByRole("button", { name: "Find & browse", exact: true }).click();
    await page.getByRole("button", { name: /^The Legend of Zelda: A Link to the Past(?!: File \d)/ }).click();
    await page.getByRole("searchbox", { name: "Find a property" }).fill("player name");
    await page.getByRole("textbox", { name: "File 1 player name" }).fill("HERO");
    await page.getByRole("button", { name: "Preview changes", exact: true }).click();
    await page.getByText(/1 field change, integrity valid/).waitFor();
    return;
  }
  if (name === "test-player") {
    const player = page.frameLocator("iframe");
    // A touch screen asks for a tap first when nothing on the page was tapped yet.
    const play = page.locator(".emulator-status > .btn");
    await page.waitForFunction(
      () =>
        document.querySelector(".emulator-status > .btn") ||
        document.querySelector("iframe")?.contentWindow?.__romWeaverGameStarted,
    );
    if (await play.isVisible()) await play.click();
    await player.locator("canvas").waitFor({ state: "visible" });
    await page.locator(".emulator-status").waitFor({ state: "detached" });
    return;
  }
  if (name === "cheat-step") {
    await page.getByRole("button", { name: /Add cheats to the patch order/ }).click();
    await page.getByRole("button", { name: "Add code manually", exact: true }).click();
    await page.getByRole("textbox", { name: "Description", exact: true }).fill("Example ROM write");
    await page.getByRole("textbox", { name: "Cheat code", exact: true }).fill("SXIOPO");
    await page.getByRole("button", { name: "Check code", exact: true }).click();
    await page.getByRole("button", { name: "Add this cheat", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Add cheats", exact: true });
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    await page.getByRole("checkbox", { name: "Include Example ROM write", exact: true }).waitFor();
  }
};

const CAPTURE_JOBS = DOCS_SCREENSHOT_VIEWPORTS.flatMap((viewport) =>
  DOCS_SCREENSHOT_THEMES.flatMap((theme) => CAPTURE_CASES.map((captureCase) => ({ captureCase, theme, viewport }))),
);

// Opens the case's route and brings the page to the state the screenshot shows.
const loadCaptureState = async (page, captureCase) => {
  await page.goto(pageUrl(captureCase.route), { waitUntil: "domcontentloaded" });
  await waitForDocsScreenshotReady(page, captureCase);
  // The cheat database loads after the patch checks and its status line comes and goes. The settled
  // page has none, so it is hidden: the crop MUST NOT depend on when the load ends.
  await page.addStyleTag({ content: ".cheat-status{display:none}" });
  if (captureCase.dismissGuide) {
    const exitGuide = page.getByRole("button", { name: "Leave the guide", exact: true });
    await exitGuide.evaluate((button) => button.click());
    await exitGuide.waitFor({ state: "detached" });
  }
  if (captureCase.samples) await prepareFormatCase(page, captureCase);
  else await prepareScreenshot(page, captureCase.name);
  await waitForStableContent(page, captureCase);
  await assertNoDevBadge(page);
  await page.locator(".skip-link").evaluate((element) => element.setAttribute("hidden", ""));
  if (!captureCase.fullScreen) {
    await page.locator(".dock").evaluate((element) => {
      element.style.visibility = "hidden";
    });
  }
};

const encodeImage = (extension, cropped) =>
  extension === "avif"
    ? encodeAvifInWorker(cropped, { quality: 80 })
    : runImageMagick(["png:-", "-define", "webp:lossless=true", "-define", "webp:method=6", "webp:-"], cropped);

const writeEncodedImages = async (cropped, outputName) => {
  await Promise.all(
    DOCS_SCREENSHOT_FORMATS.map(async ({ extension }) => {
      const image = await encodeImage(extension, cropped);
      if (!image.length) throw new Error(`Screenshot encoder returned no ${extension} data for ${outputName}`);
      fs.writeFileSync(path.join(OUTPUT_DIR, `${outputName}.${extension}`), image);
    }),
  );
};

const reportCaptureFailure = async (page, { outputName, startedAt, target, diagnostics }) => {
  const failurePath = path.join(OUTPUT_DIR, `${outputName}-failure.png`);
  const [screenshot, body] = await Promise.allSettled([
    page.screenshot({ path: failurePath, animations: "disabled", timeout: 5000 }),
    page.locator("body").innerText({ timeout: 2000 }),
  ]);
  process.stderr.write(
    `Capture failed: ${outputName} after ${Math.round(performance.now() - startedAt)}ms\n` +
      `URL: ${page.url()}\nTarget: ${target}\n` +
      `Screenshot: ${screenshot.status === "fulfilled" ? failurePath : String(screenshot.reason).slice(0, 1000)}\n` +
      `Body: ${body.status === "fulfilled" ? body.value.slice(0, 4000) : String(body.reason).slice(0, 1000)}\n` +
      `${diagnostics.join("\n")}\n`,
  );
};

// Returns the uncropped PNG and its crop region.
const captureShot = async (browser, { captureCase, outputName, theme, viewport }) => {
  const context = await browser.newContext({
    colorScheme: theme,
    deviceScaleFactor: viewport.deviceScaleFactor,
    hasTouch: viewport.hasTouch,
    ignoreHTTPSErrors: true,
    isMobile: viewport.isMobile,
    viewport: viewport.viewport,
  });
  context.setDefaultTimeout(CAPTURE_TIMEOUT_MS);
  const page = await context.newPage();
  const startedAt = performance.now();
  const diagnostics = [];
  const recordDiagnostic = (message) => {
    diagnostics.push(message.slice(0, 1000));
    if (diagnostics.length > 20) diagnostics.shift();
  };
  page.on("pageerror", (error) => recordDiagnostic(`Page error: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") recordDiagnostic(`Console error: ${message.text()}`);
  });
  console.log(`Capturing ${outputName}: ${pageUrl(captureCase.route)}`);
  try {
    await loadCaptureState(page, captureCase);
    return captureCase.fullScreen ? await captureScreen(page) : await captureRegion(page, captureCase.target);
  } catch (error) {
    await reportCaptureFailure(page, { outputName, startedAt, target: captureCase.target, diagnostics });
    throw error;
  } finally {
    await context.close();
  }
};

// Each capture gets its own browser: two guided Apply captures in contexts of one shared browser
// lose their staged practice files.
const captureInOwnBrowser = async (launchOptions, job) => {
  const browser = await chromium.launch(launchOptions);
  try {
    return await captureShot(browser, job);
  } finally {
    await browser.close();
  }
};

const captureOne = async (launchOptions, job) => {
  const outputName = `${job.captureCase.name}-${job.viewport.name}-${job.theme}`;
  const startedAt = performance.now();
  const { crop, shot } = await captureInOwnBrowser(launchOptions, { ...job, outputName });
  try {
    const cropped = await runImageMagick(
      ["png:-", ...(crop ? ["-crop", crop, "+repage"] : []), "-depth", "8", "PNG24:-"],
      shot,
    );
    await writeEncodedImages(cropped, outputName);
  } catch (error) {
    process.stderr.write(`Crop or encode failed: ${outputName}\n`);
    throw error;
  }
  console.log(
    `Captured ${path.relative(PACKAGE_DIR, path.join(OUTPUT_DIR, outputName))}.{${CAPTURE_EXTENSION_LIST}} in ${Math.round(performance.now() - startedAt)}ms`,
  );
};

const capture = async () => {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const launchOptions = {
    ...(process.env.ROM_WEAVER_SYSTEM_CHROME === "1" ? { channel: "chrome" } : {}),
    headless: true,
    args: ["--mute-audio"],
  };
  // After the first failure no capture starts; the ones in flight finish, then it is thrown.
  let failure;
  await mapConcurrently(CAPTURE_JOBS, PARALLEL_CAPTURES, async (job) => {
    if (failure) return;
    try {
      await captureOne(launchOptions, job);
    } catch (error) {
      failure ??= error;
    }
  });
  if (failure) throw failure;
};

// Crops change size between captures, so rewrite the docs markup to match.
const syncSizes = () => {
  if (OUTPUT_DIR !== SCREENSHOT_DIR) return;
  const changed = syncDocsScreenshotSizes();
  if (changed.length) console.log(`Synced screenshot sizes in ${changed.join(", ")}`);
};

capture()
  .then(syncSizes)
  .catch((error) => {
    process.stderr.write(`${error?.stack || String(error)}\n`);
    process.exitCode = 1;
  });
