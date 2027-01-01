// node --test coverage for the pure/testable helpers extracted from the
// hand-rolled Playwright E2E driver (run-webapp-e2e.mjs). The driver itself
// still runs real browsers and is not exercised here; this file only pins
// the assertion/route-enumeration logic that would otherwise let the E2E
// suite "pass" while silently testing nothing if it were wrong.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  assertPrebuiltWebappDist,
  assertNoProductionDocsSamples,
  assertSingleDocsHeading,
  buildWorkerReuseManifestCase,
  checkCssCoverage,
  collectInternalLinkTargets,
  computeLinkAuditRoutes,
  computeDocsRouteSlugs,
  formatConsoleError,
  formatRequestFailure,
  hasVisiblePrerenderedShell,
  resolveE2EBuild,
  resolveE2EPhases,
  resolveE2EShard,
  runAuditPhases,
  runConcurrently,
  runE2EScenario,
  sha256,
  shouldRejectUnauthorized,
} from "./run-webapp-e2e.mjs";

describe("resolveE2EBuild", () => {
  it("keeps local E2E builds on the development channel", () => {
    assert.deepEqual(resolveE2EBuild({}), { channel: "dev", source: "build" });
  });

  it("uses the downloaded production bundle only when requested", () => {
    assert.deepEqual(resolveE2EBuild({ ROM_WEAVER_CHANNEL: "prod", ROM_WEAVER_E2E_USE_PREBUILT_DIST: "1" }), {
      channel: "prod",
      source: "prebuilt",
    });
  });

  it("rejects a prebuilt bundle requested with a different channel", () => {
    assert.throws(
      () => resolveE2EBuild({ ROM_WEAVER_CHANNEL: "dev", ROM_WEAVER_E2E_USE_PREBUILT_DIST: "1" }),
      /ROM_WEAVER_E2E_USE_PREBUILT_DIST=1 requires ROM_WEAVER_CHANNEL=prod/,
    );
  });
});

describe("assertPrebuiltWebappDist", () => {
  const productionBundle = {
    "index.html": "<!doctype html>",
    "manifest.json": JSON.stringify({ name: "ROM Weaver", short_name: "ROM Weaver" }),
  };
  const readBundle = (files) => (file) => {
    if (!(file in files)) throw new Error("ENOENT");
    return files[file];
  };

  it("accepts the required production bundle files", () => {
    assert.doesNotThrow(() => assertPrebuiltWebappDist(readBundle(productionBundle)));
  });

  it("rejects an absent downloaded file", () => {
    assert.throws(
      () => assertPrebuiltWebappDist(readBundle({ "manifest.json": productionBundle["manifest.json"] })),
      /webapp-dist is missing index.html: ENOENT/,
    );
  });

  it("rejects a channel-specific bundle", () => {
    assert.throws(
      () =>
        assertPrebuiltWebappDist(
          readBundle({
            ...productionBundle,
            "manifest.json": JSON.stringify({ name: "ROM Weaver dev", short_name: "ROM Weaver dev" }),
          }),
        ),
      /webapp-dist is not a production bundle/,
    );
  });
});

describe("resolveE2EShard", () => {
  it("runs the complete suite when no shard is given", () => {
    assert.equal(resolveE2EShard([]), "all");
  });

  it("selects each supported shard", () => {
    assert.equal(resolveE2EShard(["--a11y"]), "a11y");
    assert.equal(resolveE2EShard(["--a11y-app"]), "a11y-app");
    assert.equal(resolveE2EShard(["--docs-journeys"]), "docs-journeys");
    assert.equal(resolveE2EShard(["--links"]), "links");
    assert.equal(resolveE2EShard(["--links-journeys"]), "links-journeys");
    assert.equal(resolveE2EShard(["--journeys"]), "journeys");
    assert.equal(resolveE2EShard(["--journeys-raw"]), "journeys-raw");
    assert.equal(resolveE2EShard(["--journeys-archive"]), "journeys-archive");
  });

  it("rejects incompatible shard flags", () => {
    assert.throws(
      () => resolveE2EShard(["--a11y", "--journeys-raw"]),
      /Use only one E2E shard: --a11y, --a11y-app, --docs-journeys, --links, --links-journeys, --journeys, --journeys-raw, or --journeys-archive/,
    );
  });
});

describe("resolveE2EPhases", () => {
  const sorted = (phases) => [...phases].sort((left, right) => left.localeCompare(right));
  const WEBKIT_PHASES = ["accessibility", "archive-journeys", "docs", "hydration", "navigation", "raw-journeys"];

  it("splits a WebKit run into two legs that run every phase exactly once", () => {
    const appAudits = sorted(resolveE2EPhases("a11y-app", "webkit"));
    const docsAndJourneys = sorted(resolveE2EPhases("docs-journeys", "webkit"));

    assert.deepEqual(appAudits, ["accessibility", "hydration", "navigation"]);
    assert.deepEqual(docsAndJourneys, ["archive-journeys", "docs", "raw-journeys"]);
    assert.deepEqual(sorted([...appAudits, ...docsAndJourneys]), WEBKIT_PHASES);
    assert.deepEqual(sorted(resolveE2EPhases("all", "webkit")), WEBKIT_PHASES);
  });

  it("runs the shards the CI WebKit matrix names", () => {
    const workflow = readFileSync(new URL("../../../.github/workflows/ci.yml", import.meta.url), "utf8");
    const job = workflow.slice(workflow.indexOf("  webapp-webkit-e2e:"));
    const matrix = job.match(/shard: \[([^\]]+)\]/u)[1].split(", ");

    assert.deepEqual(matrix, ["a11y-app", "docs-journeys"]);
    assert.deepEqual(sorted(matrix.flatMap((shard) => [...resolveE2EPhases(shard, "webkit")])), WEBKIT_PHASES);
  });

  it("splits a Chromium run into the two legs the CI matrix names", () => {
    const workflow = readFileSync(new URL("../../../.github/workflows/ci.yml", import.meta.url), "utf8");
    const job = workflow.slice(workflow.indexOf("  webapp-e2e:"));
    const matrix = job.match(/shard: \[([^\]]+)\]/u)[1].split(", ");
    const legs = matrix.map((shard) => resolveE2EPhases(shard, "chromium"));

    assert.deepEqual(matrix, ["a11y", "links-journeys"]);
    assert.deepEqual(sorted(legs.flatMap((phases) => [...phases])), sorted(resolveE2EPhases("all", "chromium")));
    // The CSS coverage budget runs only in a leg that has both audits.
    assert.ok(legs.some((phases) => phases.has("accessibility") && phases.has("docs")));
  });

  it("keeps the Chromium phases of the existing shards", () => {
    assert.deepEqual(sorted(resolveE2EPhases("all", "chromium")), sorted([...WEBKIT_PHASES, "links"]));
    assert.deepEqual(sorted(resolveE2EPhases("a11y", "chromium")), [
      "accessibility",
      "docs",
      "hydration",
      "navigation",
    ]);
    assert.deepEqual(sorted(resolveE2EPhases("links", "chromium")), ["links"]);
    assert.deepEqual(sorted(resolveE2EPhases("journeys", "chromium")), ["archive-journeys", "raw-journeys"]);
    assert.deepEqual(sorted(resolveE2EPhases("journeys-raw", "chromium")), ["raw-journeys"]);
    assert.deepEqual(sorted(resolveE2EPhases("journeys-archive", "chromium")), ["archive-journeys"]);
  });
});

describe("runConcurrently", () => {
  it("overlaps the lanes and finishes the others after one fails", { timeout: 2000 }, async () => {
    const finished = [];
    let journeysStarted;
    let auditsFailed;
    const journeysRunning = new Promise((resolve) => {
      journeysStarted = resolve;
    });
    const auditsDone = new Promise((resolve) => {
      auditsFailed = resolve;
    });
    const failure = new Error("audits failed");
    // The audits lane fails only after the last lane starts, so running lanes one at a time hangs.
    // The last lane finishes after the failure, so stopping at the first failure never records its finish.
    const lanes = [
      async () => {
        await journeysRunning;
        auditsFailed();
        throw failure;
      },
      async () => {
        finished.push("links");
      },
      async () => {
        journeysStarted();
        await auditsDone;
        await new Promise((resolve) => setImmediate(resolve));
        finished.push("journeys");
      },
    ];

    await assert.rejects(runConcurrently(lanes), failure);
    assert.deepEqual(finished, ["links", "journeys"]);
  });
});

describe("runAuditPhases", () => {
  const baseUrls = {
    accessibilityBaseUrl: "https://localhost:42001/",
    hydrationBaseUrl: "https://localhost:42002/",
  };
  const skipAudit = async () => undefined;

  it("preserves hydration inputs when the other audit boots after extraction", async () => {
    const sharedOriginStorage = new Map();
    let extracted;
    let swept;
    const extractionReady = new Promise((resolve) => {
      extracted = resolve;
    });
    const sweepFinished = new Promise((resolve) => {
      swept = resolve;
    });
    const fallback = baseUrls.accessibilityBaseUrl;
    const inputPath = "/work/weave-parse/session/hello-world.nes";
    const hydrate = async (baseUrl = fallback) => {
      const origin = new URL(baseUrl).origin;
      sharedOriginStorage.set(origin, new Set([inputPath]));
      extracted();
      await sweepFinished;
      assert.ok(
        sharedOriginStorage.get(origin)?.has(inputPath),
        "hydration weave input must survive the accessibility boot sweep",
      );
    };
    const accessibility = async (baseUrl = fallback) => {
      await extractionReady;
      sharedOriginStorage.delete(new URL(baseUrl).origin);
      swept();
    };

    await runAuditPhases({ accessibility, docs: skipAudit, hydration: hydrate }, baseUrls);
  });

  it("rejects shared origins before either parallel audit starts", async () => {
    let started = false;
    const phase = async () => {
      started = true;
    };
    await assert.rejects(
      () =>
        runAuditPhases(
          { accessibility: phase, docs: phase, hydration: phase },
          {
            accessibilityBaseUrl: baseUrls.hydrationBaseUrl,
            hydrationBaseUrl: `${baseUrls.hydrationBaseUrl}weave-rom-patches`,
          },
        ),
      /Parallel audits require separate origins for OPFS isolation/,
    );
    assert.equal(started, false);
  });

  it("runs the independent audit phases concurrently", async () => {
    let active = 0;
    let maximumActive = 0;
    const phase = async () => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
    };

    await runAuditPhases({ accessibility: phase, docs: skipAudit, hydration: phase }, baseUrls);

    assert.equal(maximumActive, 2);
  });

  it("waits for the other phase to settle before reporting a failure", async () => {
    const events = [];
    const failedPhase = async () => {
      events.push("failed");
      throw new Error("audit failed");
    };
    const slowPhase = async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      events.push("settled");
    };

    await assert.rejects(
      () => runAuditPhases({ accessibility: slowPhase, docs: skipAudit, hydration: failedPhase }, baseUrls),
      /audit failed/,
    );

    assert.deepEqual(events, ["failed", "settled"]);
  });

  it("audits docs on the hydration origin once hydration ends and returns both audit results", async () => {
    const events = [];
    const phase = (name, result) => async (baseUrl) => {
      events.push(`${name}:start ${baseUrl}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      events.push(`${name}:end`);
      return result;
    };

    const results = await runAuditPhases(
      {
        accessibility: phase("accessibility", ["app.css"]),
        docs: phase("docs", ["docs.css"]),
        hydration: phase("hydration"),
      },
      baseUrls,
    );

    const hydrationEnd = events.indexOf("hydration:end");
    assert.ok(
      hydrationEnd >= 0 && hydrationEnd < events.indexOf(`docs:start ${baseUrls.hydrationBaseUrl}`),
      events.join("\n"),
    );
    assert.ok(events.includes(`accessibility:start ${baseUrls.accessibilityBaseUrl}`), events.join("\n"));
    assert.deepEqual(results, [["app.css"], ["docs.css"]]);
  });

  it("starts docs before the accessibility audit ends by default", async () => {
    const events = [];
    const phase = (name, delay, result) => async () => {
      events.push(`${name}:start`);
      await new Promise((resolve) => setTimeout(resolve, delay));
      events.push(`${name}:end`);
      return result;
    };

    await runAuditPhases(
      {
        accessibility: phase("accessibility", 20, ["app.css"]),
        docs: phase("docs", 1, ["docs.css"]),
        hydration: phase("hydration", 1),
      },
      baseUrls,
    );

    assert.ok(events.indexOf("docs:start") < events.indexOf("accessibility:end"), events.join("\n"));
  });

  it("starts docs only after the accessibility and hydration audits end when docs overlap is off", async () => {
    const events = [];
    const phase = (name, delay, result) => async (baseUrl) => {
      events.push(`${name}:start ${baseUrl}`);
      await new Promise((resolve) => setTimeout(resolve, delay));
      events.push(`${name}:end`);
      return result;
    };

    const results = await runAuditPhases(
      {
        accessibility: phase("accessibility", 20, ["app.css"]),
        docs: phase("docs", 1, ["docs.css"]),
        hydration: phase("hydration", 1),
      },
      baseUrls,
      { overlapDocs: false },
    );

    assert.deepEqual(events, [
      `accessibility:start ${baseUrls.accessibilityBaseUrl}`,
      `hydration:start ${baseUrls.hydrationBaseUrl}`,
      "hydration:end",
      "accessibility:end",
      `docs:start ${baseUrls.hydrationBaseUrl}`,
      "docs:end",
    ]);
    assert.deepEqual(results, [["app.css"], ["docs.css"]]);
  });

  it("skips docs and reports the failure when the accessibility audit fails with docs overlap off", async () => {
    let docsStarted = false;
    const failedPhase = async () => {
      throw new Error("audit failed");
    };
    const docs = async () => {
      docsStarted = true;
    };

    await assert.rejects(
      () =>
        runAuditPhases({ accessibility: failedPhase, docs, hydration: skipAudit }, baseUrls, { overlapDocs: false }),
      /audit failed/,
    );

    assert.equal(docsStarted, false);
  });
});

describe("shouldRejectUnauthorized", () => {
  it("skips TLS verification for loopback hostnames", () => {
    for (const url of ["https://localhost:5173/", "https://127.0.0.1:5173/", "https://[::1]:5173/"]) {
      assert.equal(shouldRejectUnauthorized(url), false, url);
    }
  });

  it("keeps TLS verification for non-loopback hostnames", () => {
    assert.equal(shouldRejectUnauthorized("https://rom-weaver.com/"), true);
  });

  it("fails closed (rejects) on an unparsable URL", () => {
    assert.equal(shouldRejectUnauthorized("not a url"), true);
  });
});

describe("sha256", () => {
  it("hashes bytes to the expected lowercase hex digest", () => {
    assert.equal(sha256(Buffer.from("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("is deterministic for the same input", () => {
    const bytes = Uint8Array.from([1, 2, 3, 4]);
    assert.equal(sha256(bytes), sha256(bytes));
    assert.equal(sha256(bytes), "9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a");
  });
});

describe("computeDocsRouteSlugs", () => {
  it("maps each doc source to its slug, preserving order", () => {
    const sources = [
      { file: "a.md", label: "A", slug: "docs/a" },
      { file: "b.md", label: "B", slug: "docs/b" },
    ];
    assert.deepEqual(computeDocsRouteSlugs(sources), ["docs/a", "docs/b"]);
  });

  it("returns an empty array for an empty route table", () => {
    assert.deepEqual(computeDocsRouteSlugs([]), []);
  });
});

describe("computeLinkAuditRoutes", () => {
  it("includes workflow and documentation routes once", () => {
    const routes = computeLinkAuditRoutes([
      { file: "a.md", label: "A", slug: "docs/a" },
      { file: "b.md", label: "B", slug: "docs/b" },
      { file: "a-again.md", label: "A again", slug: "docs/a" },
    ]);
    assert.equal(routes.filter((route) => route === "docs/a").length, 1);
    assert.ok(routes.includes(""));
    assert.ok(routes.includes("apply-patches"));
    for (const route of [
      "apply-rom-patches",
      "weave-rom-patches",
      "rom-save-editor",
      "file-checksum",
      "compress-files",
      "extract-files",
      "rom-emulator",
    ])
      assert.ok(routes.includes(route), route);
    assert.ok(routes.includes("weave-patches"));
    assert.ok(routes.includes("weave"));
    assert.ok(routes.includes("bundle-patches"));
    assert.ok(routes.includes("bundle"));
    assert.ok(routes.includes("docs/b"));
  });
});

describe("collectInternalLinkTargets", () => {
  it("deduplicates same-origin links and ignores external links", () => {
    assert.deepEqual(
      collectInternalLinkTargets(
        [
          { href: "https://dev.example/docs#one", source: "docs/a" },
          { href: "https://dev.example/docs#two", source: "docs/b" },
          { href: "https://rom-weaver.com/docs", source: "docs/a" },
        ],
        "https://dev.example/",
      ),
      [{ href: "https://dev.example/docs", sources: ["docs/a", "docs/b"] }],
    );
  });
});

describe("hasVisiblePrerenderedShell", () => {
  it("requires both prerendering and an in-viewport dock", () => {
    assert.equal(hasVisiblePrerenderedShell({ dockInFirstViewport: true, prerendered: true }), true);
    assert.equal(hasVisiblePrerenderedShell({ dockInFirstViewport: false, prerendered: true }), false);
    assert.equal(hasVisiblePrerenderedShell({ dockInFirstViewport: true, prerendered: false }), false);
  });
});

describe("assertSingleDocsHeading", () => {
  it("does not throw for exactly one heading", () => {
    assert.doesNotThrow(() => assertSingleDocsHeading(1, "docs/get-started"));
  });

  it("throws with the slug and count for zero headings", () => {
    assert.throws(
      () => assertSingleDocsHeading(0, "docs/get-started"),
      /^Error: docs\/get-started rendered 0 level-one headings; expected exactly 1$/,
    );
  });

  it("throws with the slug and count for more than one heading", () => {
    assert.throws(
      () => assertSingleDocsHeading(2, "docs/faq"),
      /^Error: docs\/faq rendered 2 level-one headings; expected exactly 1$/,
    );
  });
});

describe("assertNoProductionDocsSamples", () => {
  it("does not throw when no sample links point at production", () => {
    assert.doesNotThrow(() => assertNoProductionDocsSamples({ local: 3, production: 0 }, "docs/get-started"));
  });

  it("throws naming the slug and count when a sample still points at production", () => {
    assert.throws(
      () => assertNoProductionDocsSamples({ local: 0, production: 2 }, "docs/get-started"),
      /^Error: docs\/get-started still downloads 2 sample\(s\) from production$/,
    );
  });

  it("throws naming the slug and count when an article link still points at production", () => {
    assert.throws(
      () => assertNoProductionDocsSamples({ local: 1, production: 0, productionLinks: 3 }, "docs/get-started"),
      /^Error: docs\/get-started still links to production from 3 anchor\(s\)$/,
    );
  });
});

describe("buildWorkerReuseManifestCase", () => {
  it("derives deterministic sha256 digests and byte counts from the given archive/payload", () => {
    const archive = Buffer.from("archive-bytes");
    const payload = Buffer.from("payload-bytes");
    const manifestCase = buildWorkerReuseManifestCase(archive, payload);
    assert.equal(manifestCase.compressedBytes, archive.byteLength);
    assert.equal(manifestCase.sha256, sha256(archive));
    assert.equal(manifestCase.expectedSha256, sha256(payload));
    assert.equal(manifestCase.fileName, "many-entries.zip");
    assert.equal(manifestCase.id, "many-entries");
    assert.equal(manifestCase.kind, "generated");
    assert.equal(manifestCase.url, "/__rom_weaver_corpus__/files/many-entries.zip");
  });
});

describe("checkCssCoverage", () => {
  const cssEntry = (url, text, ranges) => ({ ranges, text, url });

  it("does not throw when a stylesheet is present and under budget", () => {
    const entries = [cssEntry("https://example.test/app.css", ".a{color:red}", [{ end: 13, start: 0 }])];
    assert.doesNotThrow(() => checkCssCoverage(entries));
  });

  it("throws when no CSS stylesheet entry is present", () => {
    assert.throws(() => checkCssCoverage([]), /^Error: CSS coverage did not include a bundled stylesheet$/);
  });

  it("ignores non-CSS entries when checking for a bundled stylesheet", () => {
    const entries = [cssEntry("https://example.test/app.js", "console.log(1)", [{ end: 5, start: 0 }])];
    assert.throws(() => checkCssCoverage(entries), /CSS coverage did not include a bundled stylesheet/);
  });

  it("throws once unused bytes exceed the configured budget", () => {
    const unusedText = `.unused{${"a".repeat(200_000)}:1}`;
    const entries = [cssEntry("https://example.test/app.css", unusedText, [{ end: 1, start: 0 }])];
    assert.throws(() => checkCssCoverage(entries), /CSS coverage budget failed/);
  });
});

describe("runE2EScenario", () => {
  it("reports the underlying click failure when a download error wraps it", async () => {
    const reports = [];
    const cause = new Error("locator.click: Timeout 60000ms exceeded; Apply remained aria-disabled");
    const failure = new Error("Download did not start", { cause });
    let attempts = 0;
    await assert.rejects(
      () =>
        runE2EScenario(
          "combined BPS reapply",
          async () => {
            attempts += 1;
            throw failure;
          },
          (line) => reports.push(line),
        ),
      (error) => error === failure,
    );
    assert.equal(attempts, 1);
    assert.ok(reports.some((line) => line.includes(failure.message)));
    assert.ok(reports.some((line) => line.includes(cause.message)));
  });

  it("retries a disconnected browser without replaying completed scenarios", async () => {
    const calls = [];
    const reports = [];
    await runE2EScenario(
      "first",
      async () => calls.push("first"),
      (line) => reports.push(line),
    );
    let attempt = 0;
    await runE2EScenario(
      "second",
      async () => {
        calls.push("second");
        if (++attempt === 1) throw new Error("browserType.launch: Target page, context or browser has been closed");
      },
      (line) => reports.push(line),
    );
    assert.deepEqual(calls, ["first", "second", "second"]);
    assert.ok(reports.some((line) => /TIMING second attempt=1 status=failed durationMs=/.test(line)));
    assert.ok(reports.some((line) => /TIMING second attempt=2 status=passed durationMs=/.test(line)));
    assert.ok(reports.some((line) => line.includes("browser has been closed")));
  });

  it("does not retry assertions or locator timeouts", async () => {
    for (const message of ["accessibility violations", "locator.waitFor: Timeout 60000ms exceeded."]) {
      let attempts = 0;
      const failure = new Error(message);
      await assert.rejects(
        () =>
          runE2EScenario(
            "audit",
            async () => {
              attempts += 1;
              throw failure;
            },
            () => undefined,
          ),
        (error) => error === failure,
      );
      assert.equal(attempts, 1);
    }
  });

  it("fails after the second infrastructure failure", async () => {
    let attempts = 0;
    await assert.rejects(
      () =>
        runE2EScenario(
          "audit",
          async () => {
            attempts += 1;
            throw new Error("browser has been closed");
          },
          () => undefined,
        ),
      /browser has been closed/,
    );
    assert.equal(attempts, 2);
  });
});

describe("formatConsoleError", () => {
  it("returns the bare text without a url", () => {
    assert.equal(formatConsoleError("boom", undefined), "boom");
    assert.equal(formatConsoleError("boom", { url: "", line: 3 }), "boom");
  });
  it("appends the url and the 1-based line from Playwright's 0-based line", () => {
    assert.equal(formatConsoleError("boom", { url: "blob:x", line: 0 }), "boom (at blob:x:1)");
    assert.equal(formatConsoleError("boom", { url: "https://a/b.js", line: 7 }), "boom (at https://a/b.js:8)");
    assert.equal(formatConsoleError("boom", { url: "https://a/b.js", lineNumber: 7 }), "boom (at https://a/b.js:8)");
  });
  it("omits the line when the browser reports none", () => {
    assert.equal(formatConsoleError("boom", { url: "blob:x" }), "boom (at blob:x)");
  });
});

describe("formatRequestFailure", () => {
  it("prefixes the diagnostic with url and error text", () => {
    assert.equal(formatRequestFailure("blob:x", "net::ERR"), "DIAGNOSTIC requestfailed blob:x net::ERR");
    assert.equal(formatRequestFailure("blob:x", undefined), "DIAGNOSTIC requestfailed blob:x unknown");
  });
});
