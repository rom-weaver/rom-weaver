import "../../src/webapp/design-system/index.css";
import "../../src/webapp/design-system/deferred.css";
import { createElement } from "react";
import { afterEach, expect, test } from "vitest";
import { commands } from "vitest/browser";
import { CompressForm } from "../../src/webapp/components/compress-form.tsx";
import { ConvertForm } from "../../src/webapp/components/convert-form.tsx";
import { ExtractForm } from "../../src/webapp/components/extract-form.tsx";
import { ApplyPatchForm } from "../../src/public/react/index.tsx";
import { buildPbp, buildPbpDiscBytes } from "../wasm/pbp-fixture.mjs";
import { mount, readStoredZipEntries, selectFileInputs, zipEntriesToFile } from "./patcher-test-shared.js";

const SECTOR = 2352;

afterEach(() => {
  document.getElementById("app")?.remove();
});

const track = (number, sectors) =>
  new File([new Uint8Array(sectors * SECTOR).fill(number)], `Night (Track ${number}).bin`);

const cue = () =>
  new File(
    [
      [
        'FILE "Night (Track 1).bin" BINARY',
        "  TRACK 01 MODE1/2352",
        "    INDEX 01 00:00:00",
        'FILE "Night (Track 2).bin" BINARY',
        "  TRACK 02 AUDIO",
        "    INDEX 00 00:00:00",
        "    INDEX 01 00:00:01",
      ].join("\n"),
    ],
    "Night.cue",
  );

const stage = async (inputId, files) => {
  await expect.poll(() => document.querySelector(inputId)).not.toBeNull();
  selectFileInputs(document.querySelector(inputId), files);
  await expect.poll(() => document.querySelector(".disc-card")).not.toBeNull();
};

const splitSwitch = () => document.querySelector(".disc-split input[role=switch]");
const splitOn = async () => {
  await expect.poll(() => splitSwitch()?.disabled).toBe(false);
  splitSwitch().click();
  await expect.poll(() => splitSwitch().checked).toBe(true);
};
const chooseFormat = async (container, value) => {
  const format = () => document.querySelector(`${container} select[aria-label="Output format"]`);
  await expect.poll(() => format()?.disabled).toBe(false);
  format().value = value;
  format().dispatchEvent(new Event("change", { bubbles: true }));
};
const readZip = async (selector) => {
  const saved = await commands.clickAndReadDownload(selector);
  return readStoredZipEntries(Uint8Array.from(atob(saved.contentBase64), (char) => char.charCodeAt(0)));
};
const entrySizes = (entries) =>
  Object.fromEntries(
    entries.filter((entry) => entry.fileName.endsWith(".bin")).map((e) => [e.fileName, e.bytes.length]),
  );
const cardText = () => document.querySelector(".disc-card")?.textContent ?? "";

test("Convert writes one BIN for a disc with several, or one per track with the switch on", async () => {
  const root = mount(createElement(ConvertForm));
  try {
    await stage("#convert-input-picker", [cue(), track(1, 3), track(2, 2)]);
    expect(document.querySelectorAll(".disc-card")).toHaveLength(1);
    expect(cardText()).toContain("Track 2");
    const format = document.querySelector('#convert-container select[aria-label="Output format"]');
    await expect.poll(() => format.disabled).toBe(false);
    format.value = "none";
    format.dispatchEvent(new Event("change", { bubbles: true }));
    await expect.poll(() => splitSwitch()?.checked).toBe(false);
    // The switch and its warnings span the options column.
    document.querySelector("#convert-container").parentElement.classList.add("rw-app");
    [...document.querySelectorAll("#convert-container button")]
      .find((button) => button.textContent.startsWith("Options"))
      .click();
    const width = (element) => element.getBoundingClientRect().width;
    const field = () => document.querySelector(".disc-split");
    await expect.poll(() => width(field())).toBeGreaterThan(0);
    expect(width(field())).toBe(width(field().parentElement));

    const download = async () => {
      await expect.poll(() => document.querySelector("#convert-run")?.disabled).toBe(false);
      document.querySelector("#convert-run").click();
      await expect
        .poll(() => document.querySelector("#convert-run")?.textContent ?? "", { timeout: 60000 })
        .toContain("Download again");
      const saved = await commands.clickAndReadDownload("#convert-run");
      return readStoredZipEntries(Uint8Array.from(atob(saved.contentBase64), (char) => char.charCodeAt(0)));
    };

    const merged = await download();
    expect(merged.map((entry) => entry.fileName).sort()).toEqual(["Night.bin", "Night.cue"]);
    const bin = merged.find((entry) => entry.fileName === "Night.bin").bytes;
    expect(bin.length).toBe(5 * SECTOR);
    expect([bin[0], bin[3 * SECTOR - 1], bin[3 * SECTOR], bin.at(-1)]).toEqual([1, 1, 2, 2]);

    splitSwitch().click();
    await expect.poll(() => splitSwitch().checked).toBe(true);
    const split = await download();
    expect(split.map((entry) => entry.fileName).sort()).toEqual([
      "Night (Track 1).bin",
      "Night (Track 2).bin",
      "Night.cue",
    ]);
  } finally {
    root.unmount();
  }
});

test("Extract takes a loose CUE set and blocks it while a track is missing", async () => {
  const root = mount(createElement(ExtractForm));
  try {
    await stage("#extract-input-picker", [cue(), track(1, 3)]);
    expect(cardText()).toContain("Night (Track 2).bin");
    expect(document.querySelector(".disc-track-missing")).not.toBeNull();
  } finally {
    root.unmount();
  }
});

test("Compress lists the files a ZIP of the disc holds", async () => {
  const root = mount(createElement(CompressForm, {}));
  try {
    await stage("#compress-input-picker", [cue(), track(1, 3), track(2, 2)]);
    const format = () => document.querySelector('select[aria-label="Output format"]');
    await expect.poll(() => format()?.disabled).toBe(false);
    format().value = "zip";
    format().dispatchEvent(new Event("change", { bubbles: true }));
    await expect.poll(() => document.querySelector(".youll-get")?.textContent ?? "").toContain("Night");
    await expect.poll(() => splitSwitch()).not.toBeNull();
  } finally {
    root.unmount();
  }
});

test("Convert merges a PBP's tracks into one BIN, or writes one per track with the switch on", async () => {
  // Track 2 is audio. Its INDEX 00 is at sector 50, 150 sectors before INDEX 01.
  const disc = { audioStartSector: 200, discId: "SLUS00001", iso: buildPbpDiscBytes(320, 3) };
  const root = mount(createElement(ConvertForm));
  try {
    await stage("#convert-input-picker", [new File([buildPbp([disc])], "Night.pbp")]);
    expect(cardText()).toContain("Track 2");
    await chooseFormat("#convert-container", "none");

    const download = async () => {
      await expect.poll(() => document.querySelector("#convert-run")?.disabled).toBe(false);
      document.querySelector("#convert-run").click();
      await expect
        .poll(() => document.querySelector("#convert-run")?.textContent ?? "", { timeout: 60000 })
        .toContain("Download again");
      return readZip("#convert-run");
    };

    const merged = await download();
    expect(entrySizes(merged)).toEqual({ "Night.bin": 320 * SECTOR });
    const bin = merged.find((entry) => entry.fileName === "Night.bin").bytes;

    await splitOn();
    const split = await download();
    expect(entrySizes(split)).toEqual({
      "Night (Track 1).bin": 50 * SECTOR,
      "Night (Track 2).bin": 270 * SECTOR,
    });
    const second = split.find((entry) => entry.fileName === "Night (Track 2).bin").bytes;
    expect(second).toEqual(bin.subarray(50 * SECTOR));
  } finally {
    root.unmount();
  }
});

test("Compress writes a ZIP with one BIN per track with the switch on", async () => {
  const root = mount(createElement(CompressForm, {}));
  try {
    await stage("#compress-input-picker", [cue(), track(1, 3), track(2, 2)]);
    await chooseFormat("", "zip");
    await splitOn();
    const run = () =>
      [...document.querySelectorAll("#compress-container button")].find((button) =>
        /^(Compress|Download)/.test(button.textContent.trim()),
      );
    await expect.poll(() => run()?.disabled).toBe(false);
    run().click();
    await expect.poll(() => run()?.textContent ?? "", { timeout: 60000 }).toContain("Download");
    run().id = "compress-download";
    // The entries are deflated, so measure them inflated.
    const entries = await Promise.all(
      (await readZip("#compress-download")).map(async (entry) => {
        const stream = new Blob([entry.bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
        return { bytes: new Uint8Array(await new Response(stream).arrayBuffer()), fileName: entry.fileName };
      }),
    );
    expect(entrySizes(entries)).toEqual({
      "Night (Track 1).bin": 3 * SECTOR,
      "Night (Track 2).bin": 2 * SECTOR,
    });
  } finally {
    root.unmount();
  }
});

test("A BIN without its CUE is offered as .bin/.cue, which waits for the CUE", async () => {
  const sector = new Uint8Array(SECTOR * 16);
  for (let offset = 0; offset < sector.length; offset += SECTOR) {
    sector.fill(0xff, offset + 1, offset + 11);
    sector[offset + 15] = 2;
  }
  const root = mount(createElement(ConvertForm));
  try {
    await expect.poll(() => document.querySelector("#convert-input-picker")).not.toBeNull();
    selectFileInputs(document.querySelector("#convert-input-picker"), [new File([sector], "Night.bin")]);
    await chooseFormat("#convert-container", "none");
    await expect.poll(() => splitSwitch()?.disabled).toBe(true);
    expect(document.querySelector(".disc-split")?.parentElement?.textContent).toContain("Needs the CUE first.");
    expect(document.querySelector("#convert-run").disabled).toBe(true);
    await chooseFormat("#convert-container", "zip");
    await expect.poll(() => document.querySelector("#convert-run").disabled).toBe(false);
  } finally {
    root.unmount();
  }
});

// Track names share nothing with the sheet's, so a name from the wrong file shows.
const twoBinDisc = () => [
  new File(
    [
      'FILE "track01.bin" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\nFILE "track02.bin" BINARY\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n',
    ],
    "disc.cue",
  ),
  new File([new Uint8Array(3 * SECTOR).fill(1)], "track01.bin"),
  new File([new Uint8Array(2 * SECTOR).fill(2)], "track02.bin"),
];
const oneBinDisc = () => [
  new File(
    [
      'FILE "track01.bin" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n  TRACK 02 AUDIO\n    INDEX 00 00:00:02\n    INDEX 01 00:00:03\n',
    ],
    "disc.cue",
  ),
  new File([new Uint8Array(5 * SECTOR).fill(1)], "track01.bin"),
];

const cueAndGdiDisc = () => [
  ...twoBinDisc(),
  new File(["2\n1 0 4 2352 track01.bin 0\n2 45000 0 2352 track02.bin 0\n"], "disc-hd.gdi"),
];

for (const [label, files, split] of [
  ["a merged two-BIN CUE", twoBinDisc, false],
  ["a split two-BIN CUE", twoBinDisc, true],
  ["a one-BIN CUE", oneBinDisc, false],
  ["a split one-BIN CUE", oneBinDisc, true],
  ["a CUE and GDI pair", cueAndGdiDisc, false],
  ["a split CUE and GDI pair", cueAndGdiDisc, true],
]) {
  test(`Apply lists the names it saves for ${String(label)}`, async () => {
    const root = mount(createElement(ApplyPatchForm, { defaultSettings: { output: { compression: "none" } } }));
    try {
      const input = () => document.getElementById("rom-weaver-input-file-unified");
      await expect.poll(input).not.toBeNull();
      selectFileInputs(input(), files());
      // Appends one sector to the first BIN, so the input sizes are not the saved ones.
      const last = files()[1].size;
      const patch = new File(
        [
          "PATCH", // An IPS run-length record: offset, zero size, run length 2352, value.
          new Uint8Array([(last >> 16) & 0xff, (last >> 8) & 0xff, last & 0xff, 0, 0, 0x09, 0x30, 9]),
          "EOF",
        ],
        "fix.ips",
      );
      selectFileInputs(input(), [patch]);
      await expect.poll(() => splitSwitch()?.checked).toBe(false);
      if (split) await splitOn();
      const run = () => document.getElementById("rom-weaver-button-apply");
      await expect.poll(() => run()?.disabled, { timeout: 30000 }).toBe(false);
      const listed = () =>
        [...document.querySelectorAll(".youll-get li")].map((row) => [...row.children].map((c) => c.textContent));
      await expect.poll(() => listed().length).toBeGreaterThan(1);
      const rows = listed();
      expect(rows.map(([, size]) => size).join("")).toBe("");
      // A one-BIN set keeps its file card. A set of several files has a disc card named after its sheet.
      const cardName = document.querySelector("#app .card-name")?.textContent ?? "";
      expect(cardName.startsWith(files().length > 2 ? "disc" : "track01")).toBe(true);
      run().click();
      await expect.poll(() => run()?.textContent ?? "", { timeout: 60000 }).toContain("Download");
      const saved = (await readZip("#rom-weaver-button-apply")).map((entry) => entry.fileName);
      expect(rows.map(([name]) => name).sort((a, b) => a.localeCompare(b))).toEqual(
        saved.sort((a, b) => a.localeCompare(b)),
      );
    } finally {
      root.unmount();
    }
  });
}

test("Apply saves one BIN with the switch off, with the patch applied", async () => {
  const root = mount(createElement(ApplyPatchForm, { defaultSettings: { output: { compression: "none" } } }));
  try {
    const input = () => document.getElementById("rom-weaver-input-file-unified");
    await expect.poll(input).not.toBeNull();
    selectFileInputs(input(), [cue(), track(1, 3), track(2, 2)]);
    // Sets the first byte of the data track to 9.
    const patch = new File(["PATCH", new Uint8Array([0, 0, 0, 0, 1, 9]), "EOF"], "fix.ips");
    selectFileInputs(input(), [patch]);
    await expect.poll(() => document.querySelector(".disc-tracks")?.textContent ?? "").toContain("Track 2");
    expect(document.querySelector(".disc-track-missing")).toBeNull();
    await expect.poll(() => splitSwitch()?.checked).toBe(false);

    const run = () => document.getElementById("rom-weaver-button-apply");
    await expect.poll(() => run()?.disabled, { timeout: 30000 }).toBe(false);
    run().click();
    await expect.poll(() => run()?.textContent ?? "", { timeout: 60000 }).toContain("Download");
    const saved = await commands.clickAndReadDownload("#rom-weaver-button-apply");
    const entries = readStoredZipEntries(Uint8Array.from(atob(saved.contentBase64), (char) => char.charCodeAt(0)));
    expect(entries.map((entry) => entry.fileName.split(".").pop()).sort((a, b) => a.localeCompare(b))).toEqual([
      "bin",
      "cue",
    ]);
    const bin = entries.find((entry) => entry.fileName.endsWith(".bin")).bytes;
    expect(bin.length).toBe(5 * SECTOR);
    expect([bin[0], bin[1], bin[3 * SECTOR]]).toEqual([9, 1, 2]);
  } finally {
    root.unmount();
  }
});

test("Apply saves a disc whose CUE the engine rejects as stored, and says so", async () => {
  const root = mount(createElement(ApplyPatchForm, { defaultSettings: { output: { compression: "none" } } }));
  try {
    const input = () => document.getElementById("rom-weaver-input-file-unified");
    await expect.poll(input).not.toBeNull();
    const sheet = new File([`CDTEXTFILE "Night.cdt"\n${await cue().text()}`], "Night.cue");
    selectFileInputs(input(), [sheet, track(1, 3), track(2, 2)]);
    const patch = new File(["PATCH", new Uint8Array([0, 0, 0, 0, 1, 9]), "EOF"], "fix.ips");
    selectFileInputs(input(), [patch]);
    const run = () => document.getElementById("rom-weaver-button-apply");
    await expect.poll(() => run()?.disabled, { timeout: 30000 }).toBe(false);
    run().click();
    await expect.poll(() => run()?.textContent ?? "", { timeout: 60000 }).toContain("Download");
    await expect.poll(() => document.body.textContent).toContain("Kept Night.cue as stored");
    const saved = await commands.clickAndReadDownload("#rom-weaver-button-apply");
    const entries = readStoredZipEntries(Uint8Array.from(atob(saved.contentBase64), (char) => char.charCodeAt(0)));
    expect(entries.map((entry) => entry.fileName.split(".").pop()).sort((a, b) => a.localeCompare(b))).toEqual([
      "bin",
      "bin",
      "cue",
    ]);
  } finally {
    root.unmount();
  }
});

test("Convert to .bin/.cue lists only the first of two loose discs, and names the rest as skipped", async () => {
  const root = mount(createElement(ConvertForm, {}));
  try {
    const dayCue = new File(['FILE "Day.bin" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00'], "Day.cue");
    const dayBin = new File([new Uint8Array(SECTOR)], "Day.bin");
    await stage("#convert-input-picker", [cue(), track(1, 3), track(2, 2), dayCue, dayBin]);
    await chooseFormat("#convert-container", "none");
    const rows = () => document.querySelector(".youll-get")?.textContent ?? "";
    await expect.poll(rows).toContain("Night.bin");
    expect(rows()).not.toContain("Day.");
    await expect.poll(() => document.querySelector("#convert-run")?.disabled).toBe(false);
    document.querySelector("#convert-run").click();
    await expect.poll(() => document.body.textContent, { timeout: 60000 }).toContain("Day.cue, Day.bin");
  } finally {
    root.unmount();
  }
});

test("Convert keeps the folders of two discs that share file names in a ZIP", async () => {
  const disc = (folder) =>
    [cue(), track(1, 3), track(2, 2)].map((file) => ({ file, fileName: `${folder}/${file.name}` }));
  const zip = await zipEntriesToFile([...disc("a"), ...disc("b")], "two.zip");
  const root = mount(createElement(ConvertForm));
  try {
    await stage("#convert-input-picker", [zip]);
    await chooseFormat("#convert-container", "zip");
    const run = () => document.querySelector("#convert-run");
    await expect.poll(() => run()?.disabled).toBe(false);
    run().click();
    await expect.poll(() => run()?.textContent ?? "", { timeout: 60000 }).toContain("Download");
    run().id = "convert-download";
    const entries = await readZip("#convert-download");
    expect(entries.map((entry) => entry.fileName).sort()).toEqual([
      "a/Night.bin",
      "a/Night.cue",
      "b/Night.bin",
      "b/Night.cue",
    ]);
  } finally {
    root.unmount();
  }
});

test("Convert uses the GDI in a ZIP with two sheets for one disc", async () => {
  const gdi = new File(["1\n1 0 4 2352 gd.bin 0\n"], "Night.gdi");
  const files = [cue(), track(1, 3), track(2, 2), gdi, new File([new Uint8Array(SECTOR)], "gd.bin")];
  const zip = await zipEntriesToFile(
    files.map((file) => ({ file, fileName: file.name })),
    "Night.zip",
  );
  const root = mount(createElement(ConvertForm));
  try {
    await stage("#convert-input-picker", [zip]);
    expect(document.querySelectorAll(".disc-card")).toHaveLength(1);
    expect(document.body.textContent).toContain("Used Night.gdi instead of Night.cue");
    await chooseFormat("#convert-container", "zip");
    const run = () => document.querySelector("#convert-run");
    await expect.poll(() => run()?.disabled).toBe(false);
    run().click();
    await expect.poll(() => run()?.textContent ?? "", { timeout: 60000 }).toContain("Download");
    run().id = "convert-download";
    const entries = await readZip("#convert-download");
    expect(entries.map((entry) => entry.fileName).sort()).toEqual(["Night.gdi", "gd.bin"]);
  } finally {
    root.unmount();
  }
});

test("Convert writes CHD from a ZIP whose differently named sheets share a track", async () => {
  const gdi = new File(['2\n1 0 4 2352 "Night (Track 1).bin" 0\n2 4 4 2048 gd.bin 0\n'], "Day.gdi");
  // macOS adds a metadata twin for each file.
  const twins = [gdi, cue()].map(({ name }) => new File([new Uint8Array([0, 5, 22, 7])], `__MACOSX/._${name}`));
  const files = [gdi, cue(), track(1, 4), track(2, 2), new File([new Uint8Array(4 * 2048)], "gd.bin"), ...twins];
  const zip = await zipEntriesToFile(
    files.map((file) => ({ file, fileName: file.name })),
    "Day.zip",
  );
  const root = mount(createElement(ConvertForm));
  try {
    await stage("#convert-input-picker", [zip]);
    await chooseFormat("#convert-container", "chd");
    const run = () => document.querySelector("#convert-run");
    await expect.poll(() => run()?.disabled).toBe(false);
    run().click();
    await expect.poll(() => run()?.textContent ?? "", { timeout: 15000 }).toContain("Download");
    run().id = "convert-download";
    const saved = await commands.clickAndReadDownload("#convert-download");
    expect(atob(saved.contentBase64).slice(0, 8)).toBe("MComprHD");
  } finally {
    root.unmount();
  }
});

const gdiSet = () => [
  new File(["1\n1 0 4 2352 gd.bin 0\n"], "Night.gdi"),
  new File([new Uint8Array(4 * SECTOR)], "gd.bin"),
];

test.each([["zip"], ["chd"]])(
  "Convert uses the GDI of loose files that hold two sheets for one disc: %s",
  async (format) => {
    const root = mount(createElement(ConvertForm));
    try {
      await stage("#convert-input-picker", [cue(), track(1, 3), track(2, 2), ...gdiSet()]);
      expect(document.querySelectorAll(".disc-card")).toHaveLength(1);
      expect(document.querySelectorAll(".compress-files .file-card")).toHaveLength(0);
      expect(document.body.textContent).toContain("Used Night.gdi instead of Night.cue");
      await chooseFormat("#convert-container", format);
      const run = () => document.querySelector("#convert-run");
      await expect.poll(() => run()?.disabled).toBe(false);
      run().click();
      await expect.poll(() => run()?.textContent ?? "", { timeout: 60000 }).toContain("Download");
      run().id = "convert-download";
      if (format === "chd") {
        const saved = await commands.clickAndReadDownload("#convert-download");
        expect(atob(saved.contentBase64).slice(0, 8)).toBe("MComprHD");
        return;
      }
      const entries = await readZip("#convert-download");
      expect(entries.map((entry) => entry.fileName).sort()).toEqual(["Night.gdi", "gd.bin"]);
    } finally {
      root.unmount();
    }
  },
);

test("Removing the GDI that replaced a loose CUE removes both", async () => {
  const root = mount(createElement(ConvertForm));
  try {
    await stage("#convert-input-picker", [cue(), track(1, 3), track(2, 2), ...gdiSet()]);
    await expect.poll(() => document.querySelector(".disc-card button")?.disabled).toBe(false);
    document.querySelector(".disc-card button").click();
    await expect.poll(() => document.querySelectorAll(".compress-files").length).toBe(0);
  } finally {
    root.unmount();
  }
});

test("Convert keeps a loose CUE when the GDI beside it misses a track", async () => {
  const root = mount(createElement(ConvertForm));
  try {
    await stage("#convert-input-picker", [cue(), track(1, 3), track(2, 2), gdiSet()[0]]);
    await expect.poll(() => document.querySelectorAll(".disc-card").length).toBe(2);
    expect(document.body.textContent).not.toContain("instead of");
  } finally {
    root.unmount();
  }
});

test("Convert still skips the replaced CUE after another disc is added", async () => {
  const root = mount(createElement(ConvertForm));
  const other = new File(['FILE "Day.bin" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n'], "Day.cue");
  try {
    await stage("#convert-input-picker", [cue(), track(1, 3), track(2, 2), ...gdiSet()]);
    await expect.poll(() => document.querySelector(".disc-card button")?.disabled).toBe(false);
    selectFileInputs(document.querySelector("#convert-input-picker"), [
      other,
      new File([new Uint8Array(3 * SECTOR)], "Day.bin"),
    ]);
    await expect.poll(() => document.body.textContent).toContain("Day.cue");
    await expect.poll(() => document.querySelectorAll(".disc-card").length).toBe(2);
    expect(document.body.textContent).toContain("Used Night.gdi instead of Night.cue");
  } finally {
    root.unmount();
  }
});
