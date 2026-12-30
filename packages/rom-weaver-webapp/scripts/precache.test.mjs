import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { makeTempDir } from "../../../scripts/test-temp-dirs.mjs";
import { injectPrecacheManifest } from "./vite-config/precache.mjs";

test("injectPrecacheManifest: an asset over the size limit fails instead of dropping out of the precache", async () => {
  const distDir = makeTempDir("precache-oversize-");
  mkdirSync(path.join(distDir, ".vite"), { recursive: true });
  mkdirSync(path.join(distDir, "assets"), { recursive: true });
  writeFileSync(
    path.join(distDir, ".vite", "manifest.json"),
    JSON.stringify({ "index.html": { file: "assets/index.js" } }),
  );
  writeFileSync(path.join(distDir, "index.html"), "<!doctype html>");
  writeFileSync(path.join(distDir, "assets", "index.js"), "");
  writeFileSync(path.join(distDir, "assets", "module.wasm"), Buffer.alloc(17 * 1024 * 1024 + 1));
  const swSrc = path.join(distDir, "sw-template.js");
  writeFileSync(swSrc, "self.__WB_MANIFEST;\n");

  await assert.rejects(injectPrecacheManifest({ distDir, swDest: path.join(distDir, "sw.js"), swSrc }), (error) => {
    assert.match(error.message, /maximumFileSizeToCacheInBytes/u);
    assert.match(error.message, /assets\/module\.wasm/u);
    return true;
  });
});

test("injectPrecacheManifest: entries and the size file carry the transfer size beside the stored size", async () => {
  const distDir = makeTempDir("precache-transfer-");
  mkdirSync(path.join(distDir, ".vite"), { recursive: true });
  mkdirSync(path.join(distDir, "assets"), { recursive: true });
  writeFileSync(
    path.join(distDir, ".vite", "manifest.json"),
    JSON.stringify({ "index.html": { file: "assets/index.js" } }),
  );
  const text = Buffer.from("rom-weaver ".repeat(2000));
  writeFileSync(path.join(distDir, "index.html"), text);
  writeFileSync(path.join(distDir, "assets", "index.js"), text);
  // A Docker-only sidecar MUST NOT stand in for the size Cloudflare sends.
  writeFileSync(path.join(distDir, "assets", "index.js.br"), Buffer.alloc(1));
  writeFileSync(path.join(distDir, "assets", "module.wasm"), Buffer.alloc(300));
  const swSrc = path.join(distDir, "sw-template.js");
  writeFileSync(swSrc, "self.__WB_MANIFEST;\n");
  const swDest = path.join(distDir, "sw.js");

  await injectPrecacheManifest({ distDir, swDest, swSrc });

  const sizes = JSON.parse(readFileSync(path.join(distDir, "precache-sizes.json"), "utf8"));
  assert.equal(sizes["index.html"].sizeBytes, text.length);
  const compressedTextBytes = sizes["index.html"].transferSizeBytes;
  assert.ok(compressedTextBytes > 1 && compressedTextBytes < text.length / 10);
  assert.deepEqual(sizes["assets/index.js"], { sizeBytes: text.length, transferSizeBytes: compressedTextBytes });
  assert.deepEqual(sizes["assets/module.wasm"].sizeBytes, 300);
  assert.ok(sizes["assets/module.wasm"].transferSizeBytes < 300);
  const injected = readFileSync(swDest, "utf8");
  assert.match(injected, new RegExp(`"?transferSizeBytes"?:\\s*${compressedTextBytes}\\b`, "u"));
});

test("injectPrecacheManifest: deferred pages share one pack, and a restamp replaces it", async () => {
  const distDir = makeTempDir("precache-pack-");
  for (const dir of [".vite", "assets", "docs", "weave"]) mkdirSync(path.join(distDir, dir), { recursive: true });
  writeFileSync(
    path.join(distDir, ".vite", "manifest.json"),
    JSON.stringify({ "index.html": { file: "assets/index.js" } }),
  );
  writeFileSync(path.join(distDir, "assets", "index.js"), "");
  for (const page of ["index.html", "docs/index.html", "weave/index.html"]) {
    writeFileSync(path.join(distDir, page), `<p>${page} é</p>`);
  }
  const swSrc = path.join(distDir, "sw-template.js");
  writeFileSync(swSrc, "self.__WB_MANIFEST;\n");
  const swDest = path.join(distDir, "sw.js");
  const packNames = () => readdirSync(path.join(distDir, "assets")).filter((name) => name.startsWith("offline-pages-"));

  await injectPrecacheManifest({ distDir, swDest, swSrc });
  const [firstPack] = packNames();
  writeFileSync(path.join(distDir, "docs", "index.html"), "<p>restamped</p>");
  await injectPrecacheManifest({ distDir, swDest, swSrc });

  const packs = packNames();
  assert.equal(packs.length, 1);
  assert.notEqual(packs[0], firstPack);
  assert.deepEqual(JSON.parse(readFileSync(path.join(distDir, "assets", packs[0]), "utf8")), {
    "docs/index.html": "<p>restamped</p>",
    "weave/index.html": "<p>weave/index.html é</p>",
  });
  const injected = readFileSync(swDest, "utf8");
  assert.equal(injected.split(`assets/${packs[0]}`).length - 1, 2);
  assert.ok(!injected.includes(firstPack));
});

test("injectPrecacheManifest: a new changelog leaves the shared page pack unchanged", async () => {
  const distDir = makeTempDir("precache-whats-new-");
  for (const dir of [".vite", "assets", "docs", "whats-new"]) mkdirSync(path.join(distDir, dir), { recursive: true });
  writeFileSync(
    path.join(distDir, ".vite", "manifest.json"),
    JSON.stringify({ "index.html": { file: "assets/index.js" } }),
  );
  writeFileSync(path.join(distDir, "assets", "index.js"), "");
  for (const page of ["index.html", "docs/index.html", "whats-new/index.html"]) {
    writeFileSync(path.join(distDir, page), `<p>${page}</p>`);
  }
  const swSrc = path.join(distDir, "sw-template.js");
  writeFileSync(swSrc, "self.__WB_MANIFEST;\n");
  const swDest = path.join(distDir, "sw.js");
  const inject = async () => {
    await injectPrecacheManifest({ distDir, swDest, swSrc });
    const entries = JSON.parse(readFileSync(swDest, "utf8").replace(/;\s*$/u, ""));
    return Object.fromEntries(entries.map((entry) => [entry.url, entry]));
  };

  const before = await inject();
  writeFileSync(path.join(distDir, "whats-new", "index.html"), "<p>the next release</p>");
  const after = await inject();

  assert.ok(before["docs/index.html"].pack);
  assert.equal(after["docs/index.html"].pack, before["docs/index.html"].pack);
  const changelogPack = after["whats-new/index.html"].pack;
  assert.notEqual(changelogPack, before["whats-new/index.html"].pack);
  assert.deepEqual(JSON.parse(readFileSync(path.join(distDir, changelogPack), "utf8")), {
    "whats-new/index.html": "<p>the next release</p>",
  });
});
