import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { RomWeaverSettingsProvider } from "../../src/public/react/settings-context.tsx";
import "../../src/webapp/design-system/index.css";
import "../../src/webapp/design-system/deferred.css";

/* tests/unit/lpl-playlist.test.ts checks the playlist rules against the cases shared with the CLI in
   crates/rom-weaver-cli/tests/fixtures/retroarch-lpl-cases.json. This file drives the
   Identify page's playlist job through the real DOM: Identify answers come from a mock, and the download
   is captured where the page hands it to the browser. */
const { identifyHash, identifyRom } = vi.hoisted(() => ({ identifyHash: vi.fn(), identifyRom: vi.fn() }));
vi.mock("../../src/platform/browser/browser-api.ts", () => ({ identifyHash, identifyRom }));
const { triggerBrowserDownload } = vi.hoisted(() => ({ triggerBrowserDownload: vi.fn() }));
vi.mock("../../src/platform/browser/browser-download.ts", () => ({ triggerBrowserDownload }));
vi.mock("../../src/lib/apply/expected-rom-lookup.ts", () => ({
  lookupExpectedRom: vi.fn(),
  searchExpectedRomByName: vi.fn(),
  searchExpectedRomTitles: vi.fn(),
}));

const { IdentifyForm } = await import("../../src/webapp/components/identify-form.tsx");

const SNES = "Nintendo - Super Nintendo Entertainment System";

const snesMatch = (name) => ({
  algorithm: "crc32",
  database: "nintendo-super-nintendo-entertainment-system.pack",
  name,
  platform: SNES,
  provenance: [{ source: "opengood", sourceName: "SnowflakePowered/opengood" }],
  variant: "raw",
});

const identifyResult = (fileName, crc32, matches) => {
  const status = matches.length ? "matched" : "unknown";
  return {
    candidates: [
      {
        checksums: { crc32, md5: "0".repeat(32), sha1: "1".repeat(40) },
        checksumVariants: [],
        matches,
        path: fileName,
        status,
      },
    ],
    input: fileName,
    status,
  };
};

let root;
let host;

const waitFor = (predicate) => vi.waitUntil(predicate, { interval: 25, timeout: 5000 });
const waitForText = async (text) => {
  try {
    await waitFor(() => host.textContent.includes(text));
  } catch (error) {
    throw new Error(`waiting for "${text}" timed out; DOM read: ${host.textContent}`, { cause: error });
  }
};
const downloadButton = () => host.querySelector("#rom-weaver-lpl-download");

const mountWithFiles = async (fileNames) => {
  host = document.createElement("div");
  host.className = "rw-app";
  document.body.append(host);
  root = createRoot(host);
  root.render(createElement(RomWeaverSettingsProvider, { settings: {} }, createElement(IdentifyForm, {})));
  await waitFor(() => host.querySelector("#identify-input-picker"));
  const input = host.querySelector("#identify-input-picker");
  const transfer = new DataTransfer();
  for (const name of fileNames) transfer.items.add(new File([new Uint8Array([1, 2, 3, 4])], name));
  input.files = transfer.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await waitForText(fileNames[0]);
};

const openPlaylistJob = async () => {
  const toggle = [...host.querySelectorAll("button")].find((button) =>
    button.textContent.includes("Make a RetroArch playlist"),
  );
  toggle.click();
  await waitFor(() => host.querySelector("#rom-weaver-lpl-db-name"));
};

const fillPlaylistFields = async () => {
  await userEvent.fill(host.querySelector("#rom-weaver-lpl-db-name"), SNES);
  await userEvent.fill(host.querySelector("#rom-weaver-lpl-path-prefix"), "/storage/roms/snes");
};

beforeEach(async () => {
  await page.viewport(1280, 900);
  document.body.innerHTML = "";
  identifyRom.mockReset();
  triggerBrowserDownload.mockReset();
  triggerBrowserDownload.mockResolvedValue(undefined);
});

afterEach(() => {
  root?.unmount();
  host?.remove();
});

test("downloads a RetroArch playlist naming each identified game, once the unnamed file is allowed in", async () => {
  const results = {
    "homebrew v1.2.sfc": identifyResult("homebrew v1.2.sfc", "0a0b0c0d", []),
    "smw.sfc": identifyResult("smw.sfc", "b19ed489", [snesMatch("Super Mario World (USA)")]),
  };
  identifyRom.mockImplementation(async (file) => results[file.name]);
  await mountWithFiles(["smw.sfc", "homebrew v1.2.sfc"]);
  await waitForText("Identified");

  await openPlaylistJob();
  expect(downloadButton().disabled).toBe(true);
  await fillPlaylistFields();

  await waitForText("Identify could not name this file:");
  expect(host.querySelector("#rom-weaver-lpl-job .info-list").textContent).toBe("homebrew v1.2.sfc");
  expect(downloadButton().disabled).toBe(true);

  host.querySelector("#rom-weaver-lpl-allow-unidentified").click();
  await waitFor(() => !downloadButton().disabled);
  expect(downloadButton().textContent).toBe(`Download ${SNES}.lpl`);
  downloadButton().click();

  await waitFor(() => triggerBrowserDownload.mock.calls.length === 1);
  const [blob, fileName, options] = triggerBrowserDownload.mock.calls[0];
  expect(fileName).toBe(`${SNES}.lpl`);
  expect(options).toEqual({ interactive: true });
  const playlist = JSON.parse(await blob.text());
  expect(playlist.items).toEqual([
    {
      path: "/storage/roms/snes/smw.sfc",
      label: "Super Mario World (USA)",
      core_path: "DETECT",
      core_name: "DETECT",
      crc32: "B19ED489|crc",
      db_name: `${SNES}.lpl`,
    },
    {
      path: "/storage/roms/snes/homebrew v1.2.sfc",
      label: "homebrew v1.2",
      core_path: "DETECT",
      core_name: "DETECT",
      crc32: "0A0B0C0D|crc",
      db_name: `${SNES}.lpl`,
    },
  ]);
});

test("keeps the download off, and lists no file as unnamed, while a file is still being identified", async () => {
  let finishSecond;
  identifyRom.mockImplementation((file) =>
    file.name === "smw.sfc"
      ? Promise.resolve(identifyResult("smw.sfc", "b19ed489", [snesMatch("Super Mario World (USA)")]))
      : new Promise((resolve) => {
          finishSecond = () => resolve(identifyResult(file.name, "c0ffee00", [snesMatch("Second Game (USA)")]));
        }),
  );
  await mountWithFiles(["smw.sfc", "second.sfc"]);
  await waitForText("Identified");

  await openPlaylistJob();
  await fillPlaylistFields();
  expect(downloadButton().disabled).toBe(true);
  expect(host.textContent).not.toContain("Identify could not name");

  finishSecond();
  await waitFor(() => !downloadButton().disabled);
  expect(host.textContent).not.toContain("Identify could not name");
});
