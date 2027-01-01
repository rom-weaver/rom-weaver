import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

import { CORES, newestNumbered, pinnedTag, updateCore } from "./update-emulator-core.mjs";

const ROOT = join(import.meta.dirname, "../..");
const LOCK = "packages/rom-weaver-webapp/vendor/emulatorjs.lock.json";
const NOTICE = "packages/rom-weaver-webapp/vendor/emulatorjs/NOTICE";
const ABOUT = "docs/legal/about.md";
const COMMIT = "c".repeat(40);

const withCopy = async (run) => {
  const root = mkdtempSync(join(tmpdir(), "rom-weaver-core-update-"));
  try {
    for (const file of [LOCK, NOTICE, ABOUT]) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), readFileSync(join(ROOT, file)));
    }
    await run(root, (file) => readFileSync(join(root, file), "utf8"));
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
};

const fakeGitHub = ({ assets, newTag, prerelease = false }) => {
  const release = { assets, draft: false, prerelease, published_at: "2030-01-02", tag_name: newTag };
  return async (path) => {
    if (path.includes("/commits/")) return { sha: COMMIT };
    if (path.endsWith("?per_page=100")) return [release];
    return path.endsWith(`/tags/${newTag}`) ? release : { published_at: "2030-01-01" };
  };
};

const assetsFor = (lock, repo, newTag) =>
  Object.values(lock.sources)
    .filter((url) => url.startsWith(`https://github.com/${repo}/`))
    .map((url) => ({
      browser_download_url: `https://github.com/${repo}/releases/download/${newTag}/${url.split("/").at(-1).replace("0.8", "99.0")}`,
      digest: `sha256:${"a".repeat(64)}`,
    }));

const NEW_TAGS = {
  azahar: "emulatorjs-2127.1.1-rw999",
  dolphin: "emulatorjs-v99.0.0",
  openps2bios: "v99.0-rw.1",
  tabstationtoo: "emulatorjs-v99.0.0",
};

for (const [core, { repo }] of Object.entries(CORES)) {
  test(`${core}: moves every pin and mention to the new release, and nothing else`, () =>
    withCopy(async (root, read) => {
      const before = JSON.parse(read(LOCK));
      const newTag = NEW_TAGS[core];
      const oldTag = pinnedTag(before, repo);
      const getJson = fakeGitHub({ assets: assetsFor(before, repo, newTag), newTag });
      const result = await updateCore({ core, getJson, hashUrl: async () => "a".repeat(64), root });
      assert.equal(result.newTag, newTag);

      const after = JSON.parse(read(LOCK));
      assert.equal(pinnedTag(after, repo), newTag);
      for (const [file, url] of Object.entries(before.sources)) {
        if (url.includes(`/${repo}/`)) {
          assert.ok(after.sources[file].includes(newTag) || after.sources[file].includes(COMMIT), file);
          assert.equal(after.files[file], "a".repeat(64));
        } else {
          assert.equal(after.sources[file], url);
          assert.equal(after.files[file], before.files[file]);
        }
      }
      assert.ok(read(NOTICE).includes(`https://github.com/${repo}/`));
      assert.ok(read(NOTICE).includes(newTag));
      for (const file of [LOCK, NOTICE, ABOUT]) {
        const stale = read(file)
          .split("\n")
          .filter((line) => line.includes(`/${repo}/`) && line.includes(oldTag));
        assert.deepEqual(stale, [], file);
      }
    }));
}

test("changes nothing when a file is missing from the release or its digest differs", () =>
  withCopy(async (root, read) => {
    const before = read(LOCK);
    const newTag = NEW_TAGS.dolphin;
    const assets = assetsFor(JSON.parse(before), CORES.dolphin.repo, newTag);
    const update = (list, hash) =>
      updateCore({
        core: "dolphin",
        getJson: fakeGitHub({ assets: list, newTag }),
        hashUrl: async () => hash.repeat(64),
        root,
      });
    await assert.rejects(update(assets.slice(1), "a"), /has no file/);
    await assert.rejects(update(assets, "b"), /does not match the digest/);
    assert.equal(read(LOCK), before);
  }));

test("picks only newer, numbered, published releases", () => {
  const release = (tag_name, published_at, extra = {}) => ({ draft: false, prerelease: false, published_at, tag_name, ...extra });
  const pinned = { published_at: "2027-01-02" };
  const { numbered } = CORES.dolphin;
  const releases = [
    release("emulatorjs-v0.1.13", "2027-01-01"),
    release("emulatorjs-v0.1.14", "2027-01-03"),
    release("emulatorjs-v0.1.15", "2027-01-04"),
    release("emulatorjs-v0.1.16", "2027-01-05", { draft: true }),
    release("emulatorjs-nightly-77c9d95", "2027-01-06", { prerelease: true }),
  ];
  assert.equal(newestNumbered(releases, numbered, pinned).tag_name, "emulatorjs-v0.1.15");
  assert.equal(newestNumbered(releases.slice(0, 1), numbered, pinned), undefined);
});
