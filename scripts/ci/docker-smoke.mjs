#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { chmod, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { connect } from "node:tls";
import { parseArgs } from "node:util";
import { setTimeout as delay } from "node:timers/promises";

const { values } = parseArgs({
  options: {
    image: { type: "string" },
    kind: { type: "string" },
    docs: { type: "string", default: "docs/hosting/self-hosting.md" },
  },
});
assert.ok(values.image, "--image is required");
assert.ok(["cli", "webapp"].includes(values.kind), "--kind must be cli or webapp");
const scratchRoot = join(
  process.env.XDG_CACHE_HOME || join(homedir(), ".cache"),
  "agents",
  "scratch",
);
await mkdir(scratchRoot, { recursive: true });
const scratch = await mkdtemp(join(scratchRoot, "docker-smoke-"));
// The image's non-root UID MUST be able to write synthetic fixture outputs on Linux bind mounts.
await chmod(scratch, 0o777);
process.env.TMPDIR = scratch;
const id = `rom-weaver-smoke-${process.pid}-${Date.now()}`;
const containers = [];
let networkCreated = false;
const run = (command, args, options = {}) =>
  execFileSync(command, args, {
    encoding: "utf8",
    timeout: 120_000,
    maxBuffer: 8 * 1024 * 1024,
    ...options,
  }).trim();
const docker = (...args) => run("docker", args);
const expected = Buffer.concat([Buffer.from([0xaa]), Buffer.alloc(63)]);

async function fixtures() {
  await writeFile(join(scratch, "source.bin"), Buffer.alloc(64));
  await writeFile(join(scratch, "patch.ips"), Buffer.from("50415443480000000001aa454f46", "hex"));
  const recipe = JSON.stringify({
    version: 1,
    patches: [{ path: "patch.ips" }],
    output: { name: "patched.bin" },
  });
  for (const alias of ["weave", "bundle"])
    await writeFile(join(scratch, `rom-weaver-${alias}.json`), recipe);
  run("python3", [
    "-c",
    `import pathlib,sys,zipfile,gzip
p=pathlib.Path(sys.argv[1])
for alias in ['weave','bundle']:
 name='rom-weaver-'+alias+'.json'
 with gzip.open(p/(name+'.gz'),'wb') as f: f.write((p/name).read_bytes())
 with zipfile.ZipFile(p/(alias+'.zip'),'w') as z:
  z.write(p/name,name)
  z.write(p/'patch.ips','patch.ips')`,
    scratch,
  ]);
}

function cli(...args) {
  const output = docker(
    "run",
    "--rm",
    "--mount",
    `type=bind,source=${scratch},target=/work`,
    values.image,
    ...args,
    "--jsonl",
  );
  const events = output.split("\n").map((line) => JSON.parse(line));
  assert.equal(events.at(-1).status, "succeeded", output);
  return events.at(-1);
}

async function checkCli() {
  for (const alias of ["weave", "bundle"]) {
    for (const input of [
      "rom-weaver-weave.json",
      "rom-weaver-bundle.json",
      "rom-weaver-weave.json.gz",
      "rom-weaver-bundle.json.gz",
      "weave.zip",
      "bundle.zip",
    ]) {
      const { details } = cli(alias, "parse", "--input", input);
      assert.deepEqual(details.bundle.bundle, details.weave.weave);
      assert.equal(details.bundle.bundle.version, 1);
      console.log(`PASS ${alias} parse ${input}`);
    }
    for (const flag of ["--weave", "--bundle"]) {
      const stem = `${alias}-${flag.slice(2)}`;
      cli(
        alias,
        "create",
        "--input",
        "source.bin",
        "--patch",
        "patch.ips",
        "--output",
        `${stem}.json`,
        flag,
        `${stem}.zip`,
      );
      run("python3", [
        "-c",
        `import sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.read('rom-weaver-weave.json') == z.read('rom-weaver-bundle.json')`,
        join(scratch, `${stem}.zip`),
      ]);
      cli(
        "patch",
        "apply",
        "--input",
        "source.bin",
        flag,
        `${stem}.zip`,
        "--output",
        `${stem}.bin`,
        "--no-compress",
      );
      assert.deepEqual(await readFile(join(scratch, `${stem}.bin`)), expected);
      console.log(`PASS ${alias} create / patch apply ${flag}, dual recipes and exact bytes`);
    }
  }
  cli(
    "weave",
    "--input",
    "source.bin",
    "--weave",
    "bundle.zip",
    "--output",
    "legacy-weave.bin",
    "--no-compress",
  );
  assert.deepEqual(await readFile(join(scratch, "legacy-weave.bin")), expected);
  console.log("PASS legacy bare weave invocation");
}

async function start(name, image, extra = []) {
  const container = `${id}-${name}`;
  containers.push(container);
  docker(
    "run",
    "--detach",
    "--name",
    container,
    "--network",
    id,
    "--publish",
    "0.0.0.0::8080",
    ...extra,
    image,
  );
  let port;
  try {
    port = docker(
      "inspect",
      "--format",
      '{{(index (index .NetworkSettings.Ports "8080/tcp") 0).HostPort}}',
      container,
    );
  } catch (error) {
    // No published port means the container already exited; its logs say why.
    const logs = spawnSync("docker", ["logs", container], { encoding: "utf8" });
    assert.fail(`${container} exited before it published a port:\n${logs.stdout}${logs.stderr}\n${error.message}`);
  }
  return { container, origin: `http://127.0.0.1:${port}` };
}

async function healthy(container) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const state = JSON.parse(docker("inspect", "--format", "{{json .State}}", container));
    if (!state.Running) assert.fail(docker("logs", container));
    if (state.Health?.Status === "healthy") return;
    assert.notEqual(state.Health?.Status, "unhealthy", JSON.stringify(state.Health));
    await delay(1000);
  }
  assert.fail(`healthcheck timed out: ${container}`);
}

const routes = {
  "apply-patches": "apply-rom-patches",
  "weave-patches": "weave-rom-patches",
  "save-editor": "rom-save-editor",
  checksum: "file-checksum",
  compress: "compress-files",
  extract: "extract-files",
  "test-rom": "rom-emulator",
  play: "rom-emulator",
  "play-rom": "rom-emulator",
  emulate: "rom-emulator",
  emulator: "rom-emulator",

  apply: "apply-rom-patches",
  "apply-patch": "apply-rom-patches",
  weave: "weave-rom-patches",
  bundle: "weave-rom-patches",
  "bundle-patches": "weave-rom-patches",
  create: "create-rom-patch",
  "create-patch": "create-rom-patch",
  identify: "identify-rom",
  test: "rom-emulator",
  trim: "trim-rom",
};
const queries = [
  "",
  "?patch=a%2Bb&patch=c&weave=https%3A%2F%2Fexample.com%2Fa.json",
  "?bundle=old.json&x=one+two&x=%26",
];
async function redirects(origin, prefix) {
  let count = 0;
  for (const [old, destination] of Object.entries(routes)) {
    for (const suffix of [
      "",
      "/",
      ".html",
      "/index.html",
      // Save Editor and Trim publish no Markdown, so they have no `.md` redirect.
      ...(["save-editor", "trim"].includes(old) ? [] : [".md"]),
    ]) {
      for (const query of queries) {
        const response = await fetch(`${origin}${prefix}/${old}${suffix}${query}`, {
          redirect: "manual",
          signal: AbortSignal.timeout(10_000),
        });
        assert.equal(response.status, 301, `${prefix}/${old}${suffix}`);
        const location = new URL(response.headers.get("location"), origin);
        assert.equal(location.origin, origin);
        assert.equal(
          location.pathname + location.search,
          `${prefix}/${destination}${suffix === ".md" ? ".md" : ""}${query}`,
        );
        await response.body?.cancel();
        count++;
      }
    }
  }
  console.log(`PASS ${count} redirects: ${prefix || "root"}`);
}

// Pathnames of the page's same-origin links that leave the served prefix.
const anchorsOutsidePrefix = (page, origin, prefix) =>
  page.evaluate(
    ({ pageOrigin, scope }) =>
      [...document.querySelectorAll("a[href]")]
        .map((anchor) => new URL(anchor.href, document.baseURI))
        .filter((url) => url.origin === pageOrigin && !url.pathname.startsWith(scope))
        .map((url) => url.pathname),
    { pageOrigin: origin, scope: `${prefix}/` },
  );

// A sub-path deployment (the documented Nginx proxy) must keep the whole docs experience under
// its prefix: assets, in-app links, soft navigation, and a reload of the page navigated to.
async function checkDocsRoutes(context, origin, prefix) {
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
  page.on("requestfailed", (request) =>
    problems.push(`request failed: ${request.url()} ${request.failure()?.errorText}`),
  );
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });
  // Rebasing runs after hydration, so poll until the page settles instead of sampling once.
  const sameOriginAnchorsOutsidePrefix = () => anchorsOutsidePrefix(page, origin, prefix);
  try {
    for (const slug of ["docs", "docs/faq"]) {
      await page.goto(`${origin}${prefix}/${slug}`, { waitUntil: "load" });
      await page.locator("h1").first().waitFor({ state: "visible", timeout: 60_000 });
      await page.waitForLoadState("networkidle");
      let escaped = await sameOriginAnchorsOutsidePrefix();
      for (let attempt = 0; escaped.length > 0 && attempt < 20; attempt += 1) {
        await delay(250);
        escaped = await sameOriginAnchorsOutsidePrefix();
      }
      assert.deepEqual([...new Set(escaped)], [], `${prefix}/${slug} links leave ${prefix}/`);
    }
    await page.goto(`${origin}${prefix}/docs`, { waitUntil: "load" });
    await page.locator("#webapp-root:not([aria-busy])").waitFor({ state: "attached", timeout: 60_000 });
    const link = page.locator(`a[href$="/docs/faq"]`).first();
    await link.waitFor({ state: "visible", timeout: 60_000 });
    await page.waitForFunction(
      (scope) => document.querySelector('a[href$="/docs/faq"]')?.pathname.startsWith(scope),
      `${prefix}/`,
    );
    await link.click();
    await page.waitForURL((url) => url.pathname.startsWith(`${prefix}/docs/faq`), {
      timeout: 30_000,
    });
    assert.ok(new URL(page.url()).pathname.startsWith(`${prefix}/`), page.url());
    await page.locator('.docs-article[data-markdown-source="docs/faq.md"] h1').waitFor({
      state: "visible",
      timeout: 60_000,
    });
    await page.waitForLoadState("networkidle");
    const reloaded = await page.reload({ waitUntil: "load" });
    assert.equal(reloaded?.status(), 200, `reload of ${page.url()}`);
    await page.locator("#webapp-root:not([aria-busy])").waitFor({ state: "attached", timeout: 60_000 });
    await page.locator('.docs-article[data-markdown-source="docs/faq.md"] h1').waitFor({
      state: "visible",
      timeout: 60_000,
    });
    await page.waitForLoadState("networkidle");
    assert.deepEqual(problems, [], `${origin}${prefix} docs requests`);
    console.log(`PASS docs routes stay under ${prefix || "/"}: ${origin}${prefix}`);
  } finally {
    await page.close();
  }
}

// The 404 page is a prerendered document served at whatever path missed. Its <base href> is the
// only thing that locates its assets and its links, so behind a subpath proxy the image has to be
// told the prefix (BASE_PATH) for the page to load its assets, hydrate and keep its links inside.
async function checkNotFoundPage(context, origin, prefix) {
  const page = await context.newPage();
  const failures = [];
  page.on("pageerror", (error) => failures.push(`page error: ${error.message}`));
  const url = `${origin}${prefix}/no-such-route/`;
  page.on("response", (response) => {
    if (response.status() >= 400 && response.url() !== url)
      failures.push(`${response.status()} ${response.url()}`);
  });
  const response = await page.goto(url, { waitUntil: "load" });
  assert.equal(response.status(), 404, url);
  const home = page.locator(".not-found-home");
  await home.waitFor({ state: "attached", timeout: 60_000 });
  // The prerendered root carries aria-busy until the app mounts and releases it.
  await page.locator("#webapp-root:not([aria-busy])").waitFor({ state: "attached", timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  assert.equal(await page.evaluate(() => crossOriginIsolated), true);
  assert.deepEqual(failures, [], url);
  // The stylesheet only loads through <base>, so a styled button proves the assets resolved.
  assert.notEqual(await home.evaluate((node) => getComputedStyle(node).display), "inline", url);
  // The base the page resolves against is its <base>, not the missed path.
  assert.equal(new URL(await page.evaluate(() => document.baseURI)).pathname, `${prefix}/`, url);
  assert.ok((await page.locator("a[href]").count()) > 0, `${url} has links`);
  assert.deepEqual(await anchorsOutsidePrefix(page, origin, prefix), [], `${url} links leave ${prefix}/`);
  console.log(`PASS 404 page for an unknown route: ${origin}${prefix}`);
  await page.close();
}

// Every document type keeps its own URL and its links inside the prefix once hydration has rebased them.
async function checkAppBaseRoutes(context, origin, prefix) {
  const page = await context.newPage();
  try {
    for (const [route, selector] of [
      ["/", "#panel-home"],
      ["/apply-rom-patches", "#rom-weaver-input-file-unified"],
      ["/rom-emulator", "#panel-test"],
      ["/no-such-route", ".not-found-home"],
    ]) {
      const url = `${origin}${prefix}${route}`;
      await page.goto(url, { waitUntil: "load" });
      await page.locator(selector).first().waitFor({ state: "attached", timeout: 60_000 });
      await page.locator("#webapp-root:not([aria-busy])").waitFor({ state: "attached", timeout: 60_000 });
      await page.waitForLoadState("networkidle");
      let escaped = await anchorsOutsidePrefix(page, origin, prefix);
      for (let attempt = 0; escaped.length > 0 && attempt < 20; attempt += 1) {
        await delay(250);
        escaped = await anchorsOutsidePrefix(page, origin, prefix);
      }
      assert.deepEqual([...new Set(escaped)], [], `${url} links leave ${prefix}/`);
      assert.ok((await page.locator("a[href]").count()) > 0, `${url} has links`);
      assert.equal(new URL(page.url()).pathname, `${prefix}${route}`, `${url} keeps its URL`);
    }
    console.log(`PASS app routes keep their URL and links under ${prefix}/: ${origin}`);
  } finally {
    await page.close();
  }
}

async function checkBrowser(origins) {
  const require = createRequire(resolve("packages/rom-weaver-webapp/package.json"));
  const { chromium } = require("playwright");
  // The amd64 runner image ships Chrome; same switch as the other browser jobs.
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.ROM_WEAVER_SYSTEM_CHROME === "1" ? { channel: "chrome" } : {}),
    env: { ...process.env, TMPDIR: scratch },
  });
  try {
    for (const { origin, prefix } of origins) {
      const context = await browser.newContext({ ignoreHTTPSErrors: true });
      await checkDocsRoutes(context, origin, prefix);
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      for (const alias of ["weave", "bundle", "bundle-patches"]) {
        await page.goto(`${origin}${prefix}/${alias}?check=a%2Bb&check=c`, {
          waitUntil: "domcontentloaded",
        });
        await page
          .locator("#rom-weaver-input-file-unified-weave")
          .waitFor({ state: "attached", timeout: 60_000 });
        assert.equal(new URL(page.url()).pathname, `${prefix}/weave-rom-patches`);
        assert.equal(new URL(page.url()).search, "?check=a%2Bb&check=c");
        assert.equal(await page.evaluate(() => crossOriginIsolated), true);
      }
      await page.goto(`${origin}${prefix}/apply-rom-patches`, { waitUntil: "domcontentloaded" });
      const input = page.locator("#rom-weaver-input-file-unified");
      await input.waitFor({ state: "attached", timeout: 60_000 });
      await input.setInputFiles([join(scratch, "source.bin"), join(scratch, "bundle.zip")]);
      await page
        .locator('#rom-weaver-list-patch-stack [data-file-name="patch.ips"]')
        .waitFor({ state: "visible", timeout: 60_000 });
      await page
        .locator("#rom-weaver-list-input-stack")
        .getByText(/^758d6336$/i)
        // The simple view keeps the Checks drawer that holds the checksum closed.
        .waitFor({ state: "attached", timeout: 60_000 });
      await page
        // A passed preflight shows the "Ready to apply" check mark and no chip.
        .locator('#rom-weaver-list-patch-stack button[title^="Ready to apply"]')
        .first()
        .waitFor({ state: "visible", timeout: 60_000 });
      let download;
      try {
        [download] = await Promise.all([
          page.waitForEvent("download", { timeout: 90_000 }),
          page
            .getByRole("button", { name: /Apply & download/i })
            .first()
            .click({ timeout: 60_000 }),
        ]);
      } catch (error) {
        console.error(await page.locator("body").innerText(), errors);
        throw error;
      }
      // Apply downloads the bare output by default; ZIP is an opt-in in the form's options.
      assert.equal(download.suggestedFilename(), "patched.bin");
      const output = join(scratch, "download.bin");
      await download.saveAs(output);
      assert.deepEqual(await readFile(output), expected);
      assert.deepEqual(errors, []);
      console.log(
        `PASS browser aliases, isolation, legacy archive apply and exact download bytes: ${origin}${prefix}`,
      );
      await checkNotFoundPage(context, origin, prefix);
      await checkAppBaseRoutes(context, origin, prefix);
      await context.close();
    }
  } finally {
    await browser.close();
  }
}

function servedCertificateName(origin) {
  const { hostname, port } = new URL(origin);
  return new Promise((resolvePromise, reject) => {
    const socket = connect({
      host: hostname,
      port: Number(port),
      servername: "localhost",
      rejectUnauthorized: false,
    });
    socket.once("secureConnect", () => {
      resolvePromise(socket.getPeerCertificate().subject.CN);
      socket.end();
    });
    socket.once("error", reject);
  });
}

// Both documented certificate sources: the default /certs pair and named files. The
// named pair gets its own CN, so serving the default pair instead fails the check.
async function startMountedCertificates() {
  const certs = join(scratch, "certs");
  await mkdir(certs);
  await chmod(certs, 0o777);
  // Generated as the image's own user so the key is readable inside the container.
  const certificate = (name, key, cert) =>
    `openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=${name} -keyout /certs/${key} -out /certs/${cert} 2>/dev/null`;
  docker(
    "run",
    "--rm",
    "--entrypoint",
    "sh",
    "--mount",
    `type=bind,source=${certs},target=/certs`,
    values.image,
    "-c",
    `${certificate("rom-weaver-smoke-pair", "privkey.pem", "fullchain.pem")} && ${certificate("rom-weaver-smoke-named", "site.key", "site.crt")}`,
  );
  const mount = ["--mount", `type=bind,source=${certs},target=/certs,readonly`];
  return {
    pair: await start("tls-pair", values.image, ["--env", "HTTPS_PORT=8443", ...mount]),
    named: await start("tls-named", values.image, [
      "--env",
      "HTTPS_PORT=8443",
      "--env",
      "HTTPS_CERT=/certs/site.crt",
      "--env",
      "HTTPS_KEY=/certs/site.key",
      ...mount,
    ]),
  };
}

async function checkMountedCertificates({ pair, named }) {
  assert.equal(await servedCertificateName(pair.origin), "rom-weaver-smoke-pair", pair.origin);
  assert.equal(await servedCertificateName(named.origin), "rom-weaver-smoke-named", named.origin);
  console.log("PASS mounted HTTPS certificates");
}

// Fetches `path` under the served prefix; `cache` is the Cache-Control value, "" when absent.
const fetchPath = (origin, prefix) => async (path) => {
  const response = await fetch(`${origin}${prefix}${path}`, { signal: AbortSignal.timeout(10_000) });
  const text = await response.text();
  return { cache: response.headers.get("cache-control") ?? "", response, status: response.status, text };
};

// The first hashed script or stylesheet the home page references: its path, the name before the
// hash, and its extension. The hash is 8 base64url characters, so it can contain `-` and `_`.
function hashedAsset(html) {
  const match = /["'(]\.?\/?((assets\/[^"')?]+?)-[\w-]{8}\.(js|css))/.exec(html);
  assert.ok(match, "the home page must reference a hashed asset");
  return { ext: match[3], path: match[1], stem: match[2] };
}

// The documented policy (the build's _headers, docs/hosting/self-hosting.md): everything
// revalidates except the content-addressed /assets/*. The image gives those a one-year
// max-age, without `immutable`, and only on a successful response.
async function checkCachePolicy(origin, prefix) {
  const get = fetchPath(origin, prefix);
  const asset = hashedAsset((await get("/")).text);
  const expected = [
    ["/", "no-cache"],
    ["/docs/faq/", "no-cache"],
    ["/apply-rom-patches/", "no-cache"],
    ["/.well-known/api-catalog", "no-cache"],
    ["/manifest.json", "no-cache"],
    ["/host-config/settings.js", "no-cache"],
    ["/rom-weaver-service-worker.js", "no-cache"],
    [`/${asset.path}`, "max-age=31536000"],
  ];
  for (const [path, cache] of expected) {
    const response = await get(path);
    assert.equal(response.status, 200, `${prefix}${path}`);
    assert.equal(response.cache, cache, `Cache-Control of ${prefix}${path}`);
  }
  console.log(`PASS Cache-Control matches the documented policy: ${origin}${prefix}`);
}

async function checkContentEncoding(origin) {
  const asset = hashedAsset((await fetchPath(origin, "")("/")).text);
  const url = `${origin}/${asset.path}`;
  const request = (acceptEncoding) =>
    fetch(url, { headers: { "Accept-Encoding": acceptEncoding }, signal: AbortSignal.timeout(10_000) });
  const raw = await request("identity");
  assert.equal(raw.status, 200, url);
  assert.equal(raw.headers.get("content-encoding"), null);
  const rawBytes = await raw.arrayBuffer();
  for (const [accepted, expected] of [
    ["gzip, br;q=0", "gzip"],
    ["gzip, br;Q=0", "gzip"],
    ["br;q=0, gzip;q=0", null],
    ["br", "br"],
  ]) {
    const response = await request(accepted);
    assert.equal(response.status, 200, url);
    assert.equal(response.headers.get("content-encoding"), expected, `Accept-Encoding: ${accepted}`);
    assert.deepEqual(await response.arrayBuffer(), rawBytes, `asset bytes for Accept-Encoding: ${accepted}`);
  }
  console.log("PASS Docker honors explicitly rejected encodings");
}

// A path that does not exist MUST answer 404, never the app shell with 200. A missing
// /assets/* file answered 200 with HTML, or with a long cache lifetime, would be stored
// under a content-addressed URL for a year by browsers and CDNs.
async function checkNotFound(origin, prefix) {
  const get = fetchPath(origin, prefix);
  const asset = hashedAsset((await get("/")).text);
  for (const path of [
    "/assets/nope-missing.js",
    `/${asset.stem}-zzzzzzzz.${asset.ext}`,
    "/assets/nested/missing.wasm",
  ]) {
    const missing = await get(path);
    assert.equal(missing.status, 404, `${prefix}${path}`);
    assert.doesNotMatch(missing.cache, /immutable|max-age=[1-9]\d{4,}/, `${prefix}${path} cache`);
  }
  // The header rule for everything outside /assets/ is a glob: names that start like "assets" must not escape it.
  for (const path of [
    "/no-such-route/",
    "/no-such-route",
    "/docs/no-such-doc/",
    "/missing.html",
    "/a",
    "/asset/x",
    "/assetsx/y",
  ]) {
    const missing = await get(path);
    assert.equal(missing.status, 404, `${prefix}${path}`);
    assert.match(missing.response.headers.get("content-type") ?? "", /^text\/html/, path);
    assert.match(missing.text, /data-page="not-found"/, `${prefix}${path} serves the 404 page`);
    assert.equal(missing.cache, "no-cache", `Cache-Control of ${prefix}${path}`);
    assert.equal(missing.response.headers.get("cross-origin-embedder-policy"), "require-corp");
    // The served bytes, before any script runs: every root-relative link must already carry the prefix.
    assert.ok(missing.text.includes(`<base href="${prefix}/" />`), `${prefix}${path} <base>`);
    assert.deepEqual(
      missing.text.match(/href="\/(?!\/)[^"]*"/g)?.filter((href) => !href.startsWith(`href="${prefix}/`)) ?? [],
      [],
      `${prefix}${path} links outside the prefix`,
    );
  }
  console.log(`PASS missing paths answer 404 without long caching: ${origin}${prefix}`);
}

// The built-in storage (docs/hosting/self-hosting.md#store-roms-and-saves-on-the-server): anyone who
// reaches it may write a file that then shares the app's origin, so a browser MUST NOT run it.
async function checkStorage(origin, romsOnlyOrigin) {
  const request = (url, init = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  for (const [name, type] of [
    ["page.html", "text/html"],
    ["image.svg", "image/svg+xml"],
  ]) {
    const url = `${origin}/storage/saves/${name}`;
    const body = "<script>alert(1)</script>";
    const put = await request(url, { method: "PUT", body });
    assert.equal(put.status, 201, `PUT ${url}`);
    const got = await request(url);
    assert.equal(got.status, 200, url);
    assert.match(got.headers.get("content-type") ?? "", new RegExp(`^${type.replace("+", "\\+")}`));
    assert.equal(got.headers.get("x-content-type-options"), "nosniff", url);
    assert.equal(got.headers.get("content-security-policy"), "sandbox; default-src 'none'", url);
    assert.equal(got.headers.get("content-disposition"), "attachment", url);
    // A location that set its own headers would lose these.
    assert.equal(got.headers.get("cross-origin-embedder-policy"), "require-corp", url);
    assert.equal(got.headers.get("cache-control"), "no-store", url);
    assert.equal(await got.text(), body);
    assert.equal((await request(url, { method: "PUT", body })).status, 204, `replace ${url}`);
  }
  const listing = await request(`${origin}/storage/saves/`, { method: "PROPFIND", headers: { Depth: "1" } });
  assert.equal(listing.status, 207);
  assert.match(await listing.text(), /page\.html/);
  const page = await request(`${origin}/`);
  await page.body?.cancel();
  for (const header of ["x-content-type-options", "content-security-policy", "content-disposition"])
    assert.equal(page.headers.get(header), null, `the app must not be sent with ${header}`);
  // Past nginx's default 1 MiB body limit, which would answer 413 ahead of the refusal.
  for (const body of ["save", new Uint8Array(2 * 1024 * 1024)]) {
    const refused = await request(`${romsOnlyOrigin}/storage/saves/lost.srm`, { method: "PUT", body });
    assert.equal(refused.status, 405, "a save that would not outlive the container is refused");
  }
  console.log("PASS built-in storage saves, lists, and never runs an uploaded file");
}

// ROM_WEAVER_DEFAULT_* (docs/hosting/self-hosting.md#seed-default-settings): the entrypoint writes
// host-config/settings.js, every visitor starts from those values, and a visitor's saved choice wins.
async function checkSeededSettings({ plain, seeded, seededFile, seededReadOnly }) {
  const settingsScript = async (origin) => {
    const response = await fetch(`${origin}/host-config/settings.js`, {
      headers: { "Accept-Encoding": "br, gzip" },
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(response.status, 200, `${origin}/host-config/settings.js`);
    assert.match(response.headers.get("content-type") ?? "", /javascript/);
    assert.equal(response.headers.get("cache-control"), "no-cache");
    assert.equal(response.headers.get("cross-origin-embedder-policy"), "require-corp");
    return response.text();
  };
  assert.match(await settingsScript(plain.origin), /globalThis\.ROM_WEAVER_HOST_SETTINGS = \{\};/);
  // The entrypoint writes the keys in settings order and the booleans as JSON booleans.
  assert.match(
    await settingsScript(seeded.origin),
    /globalThis\.ROM_WEAVER_HOST_SETTINGS = \{"byteUnits":"binary","onboardingEnabled":false,"threads":"2"\};/,
  );
  assert.match(await settingsScript(seededReadOnly.origin), /\{"zipCodec":"zstd:3"\};/);
  // The mounted settings file seeds the same settings, and a variable wins over it.
  assert.match(
    await settingsScript(seededFile.origin),
    /\{"language":"es","byteUnits":"binary","onboardingEnabled":false,"rvzBlockSize":"262144"\};/,
  );
  const logs = spawnSync("docker", ["logs", seeded.container], { encoding: "utf8" });
  assert.equal(logs.status, 0, `docker logs ${seeded.container} failed: ${logs.stderr}`);
  assert.match(logs.stdout + logs.stderr, /Seeded settings: visitors without a saved choice start from/);
  for (const [extra, code, message] of [
    [["--read-only", "--env", "ROM_WEAVER_DEFAULT_THREADS=2"], 73, /--tmpfs \/srv\/host-config:mode=1777/],
    [["--env", "ROM_WEAVER_DEFAULT_LANGAUGE=fr"], 64, /ROM_WEAVER_DEFAULT_LANGAUGE is not a setting/],
    [["--env", "ROM_WEAVER_DEFAULT_FIX_CHECKSUM=maybe"], 64, /is not a boolean/],
    [["--env", "ROM_WEAVER_SETTINGS_FILE=/missing.toml"], 66, /does not exist/],
  ]) {
    assert.throws(
      () => docker("run", "--rm", ...extra, values.image),
      (error) => error.status === code && message.test(String(error.stderr ?? error.message)),
      extra.join(" "),
    );
  }

  const require = createRequire(resolve("packages/rom-weaver-webapp/package.json"));
  const { chromium } = require("playwright");
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.ROM_WEAVER_SYSTEM_CHROME === "1" ? { channel: "chrome" } : {}),
    env: { ...process.env, TMPDIR: scratch },
  });
  try {
    const page = await (await browser.newContext()).newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const onboarding = async (expected) => {
      await page.locator("#webapp-root:not([aria-busy])").waitFor({ state: "attached", timeout: 60_000 });
      await page.waitForFunction(
        (value) => document.documentElement.dataset.onboardingEnabled === value,
        expected,
        { timeout: 30_000 },
      );
    };
    await page.goto(`${seeded.origin}/apply-rom-patches`, { waitUntil: "load" });
    await onboarding("false");
    assert.deepEqual(
      JSON.parse((await page.evaluate(() => localStorage.getItem("rom-weaver-host-settings"))) ?? "null"),
      { byteUnits: "binary", onboardingEnabled: false, threads: "2" },
      "the browser keeps the server defaults for offline visits",
    );
    await page.evaluate(() =>
      localStorage.setItem("rom-weaver-settings", JSON.stringify({ common: { onboardingEnabled: true }, version: 10 })),
    );
    await page.reload({ waitUntil: "load" });
    await onboarding("true");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
  console.log("PASS ROM_WEAVER_DEFAULT_* seeds visitor defaults, and a saved choice wins");
}

async function checkWebapp() {
  docker("network", "create", id);
  networkCreated = true;
  const web = await start("web", values.image);
  // The documented Nginx subpath deployment sets BASE_PATH on the image it proxies to.
  const sub = await start("sub", values.image, ["--env", "BASE_PATH=/rom-weaver/"]);
  // Proxies spell the prefix without the outer slashes; the container accepts that too.
  const bare = await start("bare", values.image, ["--env", "BASE_PATH=rom-weaver"]);
  const tls = await start("tls", values.image, ["--env", "HTTPS_PORT=8443"]);
  const seeded = await start("seeded", values.image, [
    "--env",
    "ROM_WEAVER_DEFAULT_THREADS=2",
    "--env",
    "ROM_WEAVER_DEFAULT_ONBOARDING_ENABLED=false",
    "--env",
    "ROM_WEAVER_DEFAULT_BYTE_UNITS=binary",
    // Empty counts as unset, as it does for the CLI's variables.
    "--env",
    "ROM_WEAVER_DEFAULT_ACCENT=",
  ]);
  const settingsFile = join(scratch, "settings.toml");
  await writeFile(
    settingsFile,
    "# Defaults for every visitor\nlanguage = \"de\"\nbyte_units = 'binary'\nonboarding_enabled = false\nrvz_block_size = 262144\n",
  );
  await chmod(settingsFile, 0o644);
  const seededFile = await start("seeded-file", values.image, [
    "--mount",
    `type=bind,source=${settingsFile},target=/etc/rom-weaver/settings.toml,readonly`,
    "--env",
    "ROM_WEAVER_DEFAULT_LANGUAGE=es",
  ]);
  const seededReadOnly = await start("seeded-ro", values.image, [
    "--read-only",
    "--tmpfs",
    "/srv/host-config:mode=1777",
    "--env",
    "ROM_WEAVER_DEFAULT_ZIP_CODEC=zstd:3",
  ]);
  const storage = await start("storage", values.image, ["--env", "ROM_WEAVER_STORAGE=on"]);
  const roms = join(scratch, "roms");
  await mkdir(roms);
  await chmod(roms, 0o755);
  const romsOnly = await start("roms-only", values.image, [
    "--mount",
    `type=bind,source=${roms},target=/data/roms,readonly`,
  ]);
  // Started together so their health waits overlap instead of adding up.
  const mounted = await startMountedCertificates();
  await Promise.all(
    [web, sub, bare, tls, seeded, seededFile, seededReadOnly, storage, romsOnly, mounted.pair, mounted.named].map(
      ({ container }) => healthy(container),
    ),
  );
  await checkStorage(storage.origin, romsOnly.origin);
  await checkSeededSettings({ plain: web, seeded, seededFile, seededReadOnly });
  await checkContentEncoding(web.origin);
  const barePage = await fetch(`${bare.origin}/no-such-route/`);
  assert.equal(barePage.status, 404);
  assert.ok((await barePage.text()).includes('<base href="/rom-weaver/" />'), "BASE_PATH=rom-weaver is normalized");
  // The entrypoint starts as root and hands the server to PUID, so read the server process itself
  // rather than the user `docker exec` runs as.
  assert.match(docker("exec", web.container, "cat", "/proc/1/status"), /^Uid:\t1000\t1000\t/mu);
  await checkMountedCertificates(mounted);
  for (const [vars, code] of [
    [["HTTPS_CERT=/missing"], 64],
    [["HTTPS_CERT=/missing", "HTTPS_KEY=/missing"], 66],
  ]) {
    assert.throws(
      () =>
        docker(
          "run",
          "--rm",
          "--env",
          "HTTPS_PORT=8443",
          ...vars.flatMap((value) => ["--env", value]),
          values.image,
        ),
      (error) => error.status === code,
    );
  }
  // A read-only root filesystem leaves the re-rooted 404 page nowhere to go.
  assert.throws(
    () => docker("run", "--rm", "--read-only", "--env", "BASE_PATH=/rom-weaver/", values.image),
    (error) => error.status === 73 && /--tmpfs \/tmp/.test(String(error.stderr ?? error.message)),
    "BASE_PATH on a read-only root",
  );
  for (const value of [
    "//",
    "/a//b/",
    "/a/../b/",
    "/a/./b/",
    "/a b/",
    '/a"b/',
    "/a&b/",
    "/a#b/",
    "/a\\b/",
  ]) {
    assert.throws(
      () => docker("run", "--rm", "--env", `BASE_PATH=${value}`, values.image),
      (error) => error.status === 64 && /BASE_PATH/.test(String(error.stderr ?? error.message)),
      `BASE_PATH=${value}`,
    );
  }
  const markdown = await readFile(values.docs, "utf8");
  const block = /```nginx\n([\s\S]*?)```/.exec(markdown)?.[1];
  assert.ok(block, "the self-hosting guide must include its Nginx configuration");
  const config = `server { listen 8080; absolute_redirect off;\n${block.replaceAll("127.0.0.1:8080", `${sub.container}:8080`)}\n}\n`;
  const configPath = join(scratch, "nginx.conf");
  await writeFile(configPath, config);
  const proxy = await start("proxy", "nginx:alpine", [
    "--health-cmd",
    "wget -q -O /dev/null http://127.0.0.1:8080/rom-weaver/health",
    "--health-interval=1s",
    "--health-timeout=5s",
    "--health-start-period=10s",
    "--health-retries=10",
    "--mount",
    `type=bind,source=${configPath},target=/etc/nginx/conf.d/default.conf,readonly`,
  ]);
  docker("exec", proxy.container, "nginx", "-t");
  await healthy(proxy.container);
  await redirects(web.origin, "");
  await redirects(proxy.origin, "/rom-weaver");
  for (const query of queries) {
    const response = await fetch(`${proxy.origin}/rom-weaver${query}`, {
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(response.status, 308);
    assert.equal(response.headers.get("location"), `/rom-weaver/${query}`);
    await response.body?.cancel();
  }
  for (const path of [
    "/",
    "/weave-rom-patches",
    "/rom-weaver-bundle-v1.schema.json",
    "/rom-weaver-bundle-v2.schema.json",
    "/rom-weaver-weave-v1.schema.json",
    "/rom-weaver-weave-v2.schema.json",
    "/openapi.json",
    "/.well-known/api-catalog",
    "/.vite/manifest.json",
  ]) {
    const response = await fetch(web.origin + path, { signal: AbortSignal.timeout(10_000) });
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get("cross-origin-embedder-policy"), "require-corp");
    assert.equal(response.headers.get("cross-origin-opener-policy"), "same-origin");
    // Parse dotfile paths to prove the file itself was served, not a page.
    if (path === "/.well-known/api-catalog")
      assert.ok(Array.isArray((await response.json()).linkset), path);
    else if (path.endsWith(".json")) await response.json();
    else await response.body?.cancel();
  }
  await checkCachePolicy(web.origin, "");
  await checkCachePolicy(proxy.origin, "/rom-weaver");
  await checkNotFound(web.origin, "");
  await checkNotFound(proxy.origin, "/rom-weaver");
  await checkBrowser([
    { origin: web.origin, prefix: "" },
    { origin: proxy.origin, prefix: "/rom-weaver" },
    { origin: tls.origin.replace("http:", "https:"), prefix: "" },
  ]);
}

try {
  await fixtures();
  if (values.kind === "cli") await checkCli();
  else await checkWebapp();
  console.log(`PASS Docker ${values.kind} smoke: ${values.image}`);
} finally {
  for (const container of containers.reverse()) docker("rm", "--force", container);
  if (networkCreated) docker("network", "rm", id);
  await rm(scratch, { recursive: true, force: true });
}
