import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const dockerfile = readFileSync(
  new URL("../../packages/rom-weaver-webapp/Dockerfile", import.meta.url),
  "utf8",
);

function inheritedInstructions(target, args) {
  const stages = new Map();
  let stage;
  for (const line of dockerfile.replace(/\\\r?\n\s*/g, " ").split("\n")) {
    const from = /^FROM (\S+) AS (\S+)$/i.exec(line);
    if (from) {
      stage = {
        parent: from[1].replace(/\$\{(\w+)\}/g, (_, name) => args[name]),
        instructions: [],
      };
      stages.set(from[2], stage);
    } else if (stage && /^(RUN|COPY) /.test(line)) {
      stage.instructions.push(line);
    }
  }
  const collect = (name) => {
    const current = stages.get(name);
    if (!current) return [];
    return [
      ...collect(current.parent),
      ...current.instructions.flatMap((line) => [
        ...collect(/--from=(\S+)/.exec(line)?.[1]),
        line,
      ]),
    ];
  };
  assert.ok(stages.has(target), `missing Docker stage ${target}`);
  return collect(target);
}

for (const [target, wasm] of [
  ["app", "source"],
  ["app", "prebuilt"],
  ["wasm-compile", "source"],
]) {
  test(`cached identify packs precede every data consumer of ${target} with WASM=${wasm}`, () => {
    const instructions = inheritedInstructions(target, { WASM: wasm, IDENTIFY_DATA: "prebuilt" });
    const copy = instructions.findIndex((line) => line.startsWith("COPY target/identify-data/v1 "));
    assert.ok(copy >= 0, "the selected build must copy the staged identify packs");
    for (const [index, line] of instructions.entries()) {
      if (/^RUN .*(ensure-identify-data|wasm\/build-app|gen-third-party-licenses)/.test(line)) {
        assert.ok(index > copy, `identify packs must be copied before ${line}`);
      }
    }
    assert.ok(
      instructions.some((line) =>
        line.includes("test -s /app/crates/rom-weaver-cli/data/identify/v1/index.json"),
      ),
      "missing staged data must fail",
    );
  });
}

test("the default source build prepares identify data before WASM attribution", () => {
  const instructions = inheritedInstructions("app", { WASM: "source", IDENTIFY_DATA: "source" });
  const prepare = instructions.findIndex((line) => line.includes("ensure-identify-data.mjs"));
  const compile = instructions.findIndex((line) => line.includes("wasm/build-app.mjs"));
  assert.ok(prepare >= 0 && compile > prepare);
  assert.ok(!instructions.some((line) => line.startsWith("COPY target/identify-data/v1 ")));
});

test("source builds install the pinned icon renderer before building the webapp", () => {
  for (const wasm of ["source", "prebuilt"]) {
    const instructions = inheritedInstructions("app", { WASM: wasm, IDENTIFY_DATA: "source" });
    const install = instructions.findIndex(
      (line) =>
        line.includes("npm ci") &&
        line.includes("npm exec -- playwright install --with-deps --only-shell chromium"),
    );
    const build = instructions.findIndex((line) =>
      line.includes("npm --prefix packages/rom-weaver-webapp run build"),
    );
    assert.ok(
      install >= 0 && build > install,
      `WASM=${wasm} needs the package-pinned renderer before its build`,
    );
  }
});

const buildAction = readFileSync(
  new URL("../../.github/actions/docker-build-arch/action.yml", import.meta.url),
  "utf8",
);
const workflow = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");

function assertRuntimeSmoke(action) {
  assert.match(action, /name: Load image for runtime smoke[\s\S]*?load: true/u);
  assert.match(action, /tags: rom-weaver-smoke:\$\{\{ inputs.image \}\}-\$\{\{ inputs.arch \}\}/u);
  // The smoke load reuses the build's cache ref; without it the webapp image
  // compiled static-web-server a second time.
  const load = action.slice(action.indexOf("name: Load image for runtime smoke"));
  assert.match(
    load.slice(0, load.indexOf("- name: Check image runtime")),
    /cache-from: \$\{\{ inputs.cache-from == 'true' && format\('type=registry,ref=ghcr.io\/\{0\}\/\{1\}:buildcache-\{2\}'/u,
  );
  assert.match(
    action,
    /run: node scripts\/ci\/docker-smoke\.mjs --image "\$SMOKE_IMAGE" --kind "\$SMOKE_KIND"/u,
  );
}

test("Docker action loads and exercises runtime images without replacing published attestations", () => {
  assertRuntimeSmoke(buildAction);
  assert.match(
    buildAction,
    /provenance: \$\{\{ inputs.push == 'true' && 'mode=max' \|\| 'false' \}\}/u,
  );
  assert.match(buildAction, /push-by-digest=true,name-canonical=true,push=true/u);
  assert.match(buildAction, /value: \$\{\{ steps.build.outputs.digest \}\}/u);
});

test("runtime smoke wiring rejects a discarded image or missing invocation", () => {
  assert.throws(() => assertRuntimeSmoke(buildAction.replace("load: true", "load: false")));
  assert.throws(() =>
    assertRuntimeSmoke(
      buildAction.replace("run: node scripts/ci/docker-smoke.mjs", "run: echo skipped"),
    ),
  );
});

test("CI smokes source and prebuilt images and checks clean identify source imports", () => {
  const source = workflow.split("\n  docker:\n")[1].split(/\n  [\w-]+:\n/u)[0];
  const prebuilt = workflow.split("\n  docker-prebuilt:\n")[1].split(/\n  [\w-]+:\n/u)[0];
  assert.match(source, /smoke-kind: \$\{\{ matrix.name == 'CLI' && 'cli' \|\| 'webapp' \}\}/u);
  assert.match(
    source,
    /if: matrix.name == 'CLI' && matrix.arch == 'amd64'\n\s+run: docker build --file Dockerfile --target identify-data-verify \./u,
  );
  assert.match(prebuilt, /build-args: DIST=prebuilt\n\s+smoke-kind: webapp/u);
  // The prebuilt leg reads the buildcache (it holds `web-server-build`) but never writes it.
  assert.doesNotMatch(prebuilt, /cache-from: "false"/u);
  assert.doesNotMatch(prebuilt, /cache-to:/u);
  assert.doesNotMatch(prebuilt, /if: github.event_name == 'push'[^\n]*\n\s+uses: docker\/login-action/u);
  for (const job of [source, prebuilt]) {
    assert.match(job, /uses: actions\/setup-node@/u);
    assert.match(
      job,
      /npm --prefix packages\/rom-weaver-webapp ci --ignore-scripts --no-audit --no-fund/u,
    );
    assert.match(job, /playwright install --with-deps --only-shell chromium/u);
    assert.match(job, /INSTALL_BROWSER: \$\{\{ matrix.arch != 'amd64' \}\}/u);
    assert.match(job, /ROM_WEAVER_SYSTEM_CHROME: \$\{\{ matrix.arch == 'amd64' && '1' \|\| '' \}\}/u);
  }
});

// The cache policy is the generated dist/_headers: everything revalidates except /assets/*.
// sws sends a header rule's value on a 404 too, so the image leaves the long /assets/* lifetime to
// its built-in policy, and the no-cache rules MUST cover every path outside /assets/.
test("sws.toml sends the documented Cache-Control policy without caching a 404", () => {
  const sws = readFileSync(
    new URL("../../packages/rom-weaver-webapp/sws.toml", import.meta.url),
    "utf8",
  );
  assert.match(sws, /^cache-control-headers = true$/mu);
  assert.doesNotMatch(sws, /^page-fallback\b/mu, "a page fallback answers a missing file with 200");
  assert.doesNotMatch(sws, /^Cache-Control = ".*(?:max-age|immutable)/mu);
  const rules = new Map(
    [
      ...sws.matchAll(
        /\[\[advanced\.headers\]\][^[]*?source = "([^"]+)"\s*\n\s*\[advanced\.headers\.headers\]\n((?:[^[\n][^\n]*\n|\n|#[^\n]*\n)*)/gu,
      ),
    ].map((match) => [match[1], match[2]]),
  );
  const noCache = [...rules].filter(([, body]) => /^Cache-Control = "no-cache"$/mu.test(body));
  assert.deepEqual(
    noCache.map(([source]) => source).filter((source) => !source.startsWith("/assets/")),
    ["/{,[!a]*,a,a[!s]*,as,as[!s]*,ass,ass[!e]*,asse,asse[!t]*,asset,asset[!s]*,assets[!/]*}"],
  );
  // sws globs let `*` cross `/`; translate the one rule that needs it to a regular expression.
  const [source] = noCache.map(([name]) => name).filter((name) => !name.startsWith("/assets/"));
  const pattern = new RegExp(
    `^${source
      .replaceAll(/[.+?^$()|\\]/gu, "\\$&")
      .replaceAll("[!", "[^")
      .replaceAll("*", ".*")
      .replaceAll("{", "(?:")
      .replaceAll("}", ")")
      .replaceAll(",", "|")}$`,
    "u",
  );
  // sws serves `/` through the /index.html rule below, so the leading empty `{,` alternative never matches.
  for (const path of [
    "/index.html",
    "/rom-weaver-service-worker.js",
    "/docs/faq/",
    "/a",
    "/as/x",
    "/assetsx/y",
    "/b/assets/x.js",
  ])
    assert.match(path, pattern, `${path} must revalidate`);
  for (const path of ["/assets/index-aBcD1234.js", "/assets/nested/x.wasm", "/assets/"])
    assert.doesNotMatch(path, pattern, `${path} must keep the asset policy`);
  const assetTypes = rules.get("/assets/**/*.{wasm,json,bin}") ?? "";
  assert.match(assetTypes, /^Cache-Control = "no-cache"$/mu);
  assert.equal(
    [...sws.matchAll(/^Cache-Control = .*$/gmu)].length,
    2,
    "only the two no-cache rules set Cache-Control",
  );
});
