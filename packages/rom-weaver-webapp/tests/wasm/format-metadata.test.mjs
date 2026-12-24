import { describe, expect, it } from "vitest";
import {
  createExhaustiveContainerCases,
  getBrowserFormatMatrixMetadataCoverage,
} from "../../src/wasm/browser-format-matrix.ts";
import {
  ROM_WEAVER_COMPRESSION_METADATA,
  ROM_WEAVER_CONTAINER_FORMATS,
  ROM_WEAVER_CREATE_PATCH_FORMAT_POLICY,
  ROM_WEAVER_FILE_FILTERS,
  ROM_WEAVER_PATCH_FORMATS,
} from "../../src/wasm/generated/rom-weaver-format-metadata.ts";

const unique = (values) => [...new Set(values)];
const sorted = (values) => [...values].sort((left, right) => String(left).localeCompare(String(right)));

describe("generated format metadata parity", () => {
  it("keeps file filters derived from format registries", () => {
    // A CIA is a ROM that only an explicit extract converts, so workflows MUST NOT open it as an archive.
    const archiveFormats = ROM_WEAVER_CONTAINER_FORMATS.filter((format) => format.name !== "cia");
    expect(sorted(ROM_WEAVER_FILE_FILTERS.containerExtensions)).toEqual(
      sorted(unique(archiveFormats.flatMap((format) => format.extensions))),
    );
    expect(ROM_WEAVER_FILE_FILTERS.romExtensions).toContain(".cia");
    expect(ROM_WEAVER_FILE_FILTERS.patchExtensions).toEqual([
      ...ROM_WEAVER_PATCH_FORMATS.flatMap((format) => format.extensions),
      ".pds",
      ".dcp",
    ]);
  });

  it("keeps the browser format matrix covering generated registries", () => {
    const coverage = getBrowserFormatMatrixMetadataCoverage();
    expect(
      sorted(unique([...coverage.containerRoundTripFormats, ...coverage.containerCompressFailureFormats])),
    ).toEqual(sorted(ROM_WEAVER_CONTAINER_FORMATS.map((format) => format.name)));

    const createAliases = ROM_WEAVER_CREATE_PATCH_FORMAT_POLICY.aliases;
    const patchFormats = unique(ROM_WEAVER_PATCH_FORMATS.map((format) => createAliases[format.name] ?? format.name));
    expect(coverage.patchFormats).toEqual(patchFormats);
    expect(coverage.patchFormats).toContain("pmsr");
    expect(coverage.patchFormats).toContain("xdelta");
    expect(coverage.patchFormats).not.toContain("mod");
    expect(coverage.patchFormats).toContain("vcdiff");
  });

  it("declares which create formats cannot shrink a target or need a specific source", () => {
    expect(ROM_WEAVER_CREATE_PATCH_FORMAT_POLICY.noShrinkFormats).toEqual(["ebp", "ips32", "pmsr", "ppf"]);
    expect(ROM_WEAVER_CREATE_PATCH_FORMAT_POLICY.sourceRestrictedFormats).toEqual(["pmsr"]);
  });

  it("generates the BPS create cap from the Rust suffix-index estimate", () => {
    // total + (total + 1) * 4 low-memory index bytes must fit the 1 GiB budget.
    const cap = ROM_WEAVER_CREATE_PATCH_FORMAT_POLICY.limits.bpsMaxCombinedInputBytes;
    const estimate = (total) => total + (total + 1) * 4;
    expect(estimate(cap)).toBeLessThanOrEqual(1024 ** 3);
    expect(estimate(cap + 1)).toBeGreaterThan(1024 ** 3);
  });

  it("keeps the exhaustive matrix covering every compression profile and thread mode", () => {
    const cases = createExhaustiveContainerCases();
    expect(sorted(unique(cases.map((entry) => entry.format)))).toEqual(["7z", "chd", "z3ds", "zip"]);
    expect(sorted(unique(cases.map((entry) => entry.threads)))).toEqual([1, 2, "auto"]);
    expect(sorted(unique(cases.map((entry) => entry.level).filter(Boolean)))).toEqual(
      sorted(ROM_WEAVER_COMPRESSION_METADATA.profiles.map((profile) => profile.name)),
    );
    expect(
      unique(cases.map((entry) => `${entry.format}:${entry.codec}:${entry.level || "none"}:${entry.threads}`)),
    ).toHaveLength(cases.length);
  });
});
