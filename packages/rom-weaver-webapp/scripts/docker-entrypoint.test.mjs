import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const entrypoint = new URL("./docker-entrypoint.sh", import.meta.url).pathname;
const settingsDir = new URL("../src/webapp/settings/", import.meta.url).pathname;

const readStringList = (source, name) => {
  const match = new RegExp(`const ${name} = \\[([^\\]]*)\\]`).exec(source);
  if (!match) throw new Error(`${name} not found`);
  return [...match[1].matchAll(/"([A-Za-z]+)"/g)].map(([, key]) => key);
};

const readEntrypointFields = () => {
  const match = /host_setting_fields='([^']*)'/.exec(fs.readFileSync(entrypoint, "utf8"));
  if (!match) throw new Error("host_setting_fields not found in docker-entrypoint.sh");
  return match[1].split(/\s+/).filter(Boolean);
};

// Runs the entrypoint with a stub server that prints its arguments, writing host-config into a temp directory.
const runEntrypoint = (env, { settingsFile, writable = true } = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "docker-entrypoint-"));
  const bin = path.join(dir, "bin");
  const hostConfig = path.join(dir, "host-config");
  fs.mkdirSync(bin);
  fs.mkdirSync(hostConfig);
  fs.writeFileSync(path.join(bin, "static-web-server"), '#!/bin/sh\necho "static-web-server $*"\n', { mode: 0o755 });
  if (!writable) fs.chmodSync(hostConfig, 0o555);
  const fileEnv = {};
  if (settingsFile !== undefined) {
    fileEnv.ROM_WEAVER_SETTINGS_FILE = path.join(dir, "settings.toml");
    fs.writeFileSync(fileEnv.ROM_WEAVER_SETTINGS_FILE, settingsFile);
  }
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !name.startsWith("ROM_WEAVER_DEFAULT_") && name !== "ROM_WEAVER_SETTINGS_FILE",
    ),
  );
  const result = spawnSync("sh", [entrypoint, "--config-file", "/etc/sws.toml"], {
    encoding: "utf8",
    env: {
      ...inherited,
      BASE_PATH: "",
      HTTPS_PORT: "",
      PATH: `${bin}${path.delimiter}${process.env.PATH}`,
      ROM_WEAVER_TEST_HOST_CONFIG_DIR: hostConfig,
      ...fileEnv,
      ...env,
    },
  });
  const settingsPath = path.join(hostConfig, "settings.js");
  const settings = fs.existsSync(settingsPath) ? fs.readFileSync(settingsPath, "utf8") : null;
  fs.chmodSync(hostConfig, 0o755);
  fs.rmSync(dir, { force: true, recursive: true });
  return { ...result, settings };
};

const seededJson = (settings) => {
  const match = /^globalThis\.ROM_WEAVER_HOST_SETTINGS = (.*);$/m.exec(settings ?? "");
  if (!match) throw new Error(`no settings assignment in ${settings}`);
  return JSON.parse(match[1]);
};

test("the entrypoint accepts exactly the app's settings fields and marks its booleans", () => {
  const metadata = fs.readFileSync(path.join(settingsDir, "settings-metadata.ts"), "utf8");
  const schema = fs.readFileSync(path.join(settingsDir, "settings-schema.ts"), "utf8");
  const fields = readEntrypointFields();
  assert.deepEqual(
    fields.map((field) => field.replace(/\?$/, "")),
    readStringList(metadata, "SETTINGS_FIELD_ORDER"),
  );
  // The schema's checkbox fields plus requireInputChecksumMatch, which it validates on its own.
  assert.deepEqual(
    fields
      .filter((field) => field.endsWith("?"))
      .map((field) => field.slice(0, -1))
      .sort(),
    [...readStringList(schema, "BOOLEAN_SETTINGS_FIELDS"), "requireInputChecksumMatch"].sort(),
  );
});

test("with no ROM_WEAVER_DEFAULT_* the server seeds nothing", () => {
  const result = runEntrypoint({});
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(seededJson(result.settings), {});
  assert.equal(result.stdout.trim(), "static-web-server --config-file /etc/sws.toml");
  assert.doesNotMatch(result.stderr, /ROM_WEAVER_DEFAULT_/);
});

test("ROM_WEAVER_DEFAULT_* becomes the app's settings in field order", () => {
  const result = runEntrypoint({
    ROM_WEAVER_DEFAULT_ACCENT: "",
    ROM_WEAVER_DEFAULT_CHD_CREATE_CD_CODECS: "cdzs,cdfl",
    ROM_WEAVER_DEFAULT_FIX_CHECKSUM: "Off",
    ROM_WEAVER_DEFAULT_LANGUAGE: 'fr"\\',
    ROM_WEAVER_DEFAULT_ONBOARDING_ENABLED: "no",
    ROM_WEAVER_DEFAULT_REQUIRE_INPUT_CHECKSUM_MATCH: "1",
    ROM_WEAVER_DEFAULT_THREADS: "auto",
    ROM_WEAVER_DEFAULT_ZIP_CODEC: "zstd:19",
  });
  assert.equal(result.status, 0, result.stderr);
  const seeded = seededJson(result.settings);
  // An empty value counts as unset; values pass through as text and booleans become JSON booleans.
  assert.deepEqual(seeded, {
    chdCreateCdCodecs: "cdzs,cdfl",
    fixChecksum: false,
    language: 'fr"\\',
    onboardingEnabled: false,
    requireInputChecksumMatch: true,
    threads: "auto",
    zipCodec: "zstd:19",
  });
  assert.deepEqual(Object.keys(seeded), [
    "language",
    "onboardingEnabled",
    "fixChecksum",
    "requireInputChecksumMatch",
    "chdCreateCdCodecs",
    "zipCodec",
    "threads",
  ]);
  assert.match(result.stderr, /Seeded settings: visitors without a saved choice start from \{"language"/);
});

test("unknown names, non-boolean booleans and control characters stop the container", () => {
  for (const [env, message] of [
    [{ ROM_WEAVER_DEFAULT_LANGAUGE: "fr" }, /ROM_WEAVER_DEFAULT_LANGAUGE is not a setting rom-weaver can seed/],
    [{ ROM_WEAVER_DEFAULT_FIX_CHECKSUM: "maybe" }, /ROM_WEAVER_DEFAULT_FIX_CHECKSUM=maybe is not a boolean/],
    [{ ROM_WEAVER_DEFAULT_LANGUAGE: "fr\nen" }, /ROM_WEAVER_DEFAULT_LANGUAGE must not contain control characters/],
  ]) {
    const result = runEntrypoint(env);
    assert.equal(result.status, 64, JSON.stringify(env));
    assert.match(result.stderr, message);
    assert.equal(result.stdout, "", "the server must not start");
  }
});

test("a settings file seeds the same settings, and ROM_WEAVER_DEFAULT_* wins over it", () => {
  const result = runEntrypoint(
    { ROM_WEAVER_DEFAULT_LANGUAGE: "es" },
    {
      settingsFile: [
        "# Defaults for every visitor",
        'language = "de"',
        "byte_units = 'binary'   # literal string",
        "onboarding_enabled = false",
        "rvz_block_size = 262144",
        'zip_codec = "zstd:\\"19\\\\"',
        "",
        'threads = "auto"\r',
      ].join("\n"),
    },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(seededJson(result.settings), {
    byteUnits: "binary",
    language: "es",
    onboardingEnabled: false,
    rvzBlockSize: "262144",
    threads: "auto",
    zipCodec: 'zstd:"19\\',
  });
  assert.match(result.stderr, /Seeded settings from .*settings\.toml and ROM_WEAVER_DEFAULT_\*/);
});

test("a settings file stops the container on any line it cannot use, naming the line", () => {
  const result = runEntrypoint(
    {},
    {
      settingsFile: [
        'onboarding_enabled = "no"',
        'langauge = "de"',
        "[webapp]",
        "language = de",
        "fix_checksum = true",
        "fix_checksum = false",
        "threads = true",
        'byte_units = "binary" trailing',
      ].join("\n"),
    },
  );
  assert.equal(result.status, 65);
  assert.equal(result.stdout, "", "the server must not start");
  for (const [line, message] of [
    [1, /onboarding_enabled must be true or false/],
    [2, /langauge is not a setting rom-weaver can seed/],
    [3, /tables and arrays are not supported/],
    [4, /language needs a quoted string, an integer, or true or false/],
    [6, /fix_checksum is set more than once/],
    [7, /threads must be a quoted string or an integer/],
    [8, /byte_units needs a quoted string/],
  ]) {
    assert.match(result.stderr, new RegExp(`settings\\.toml:${line}: .*${message.source}`));
  }
});

test("a named settings file must exist", () => {
  const result = runEntrypoint({ ROM_WEAVER_SETTINGS_FILE: "/nonexistent/settings.toml" });
  assert.equal(result.status, 66);
  assert.match(result.stderr, /ROM_WEAVER_SETTINGS_FILE=\/nonexistent\/settings\.toml does not exist/);
});

// quality-reason: root bypasses directory permissions, so only an unprivileged run can see the refusal.
test(
  "seeding into an unwritable host-config directory names the --tmpfs fix",
  { skip: process.getuid?.() === 0 && "runs as root" },
  () => {
    const seeded = runEntrypoint({ ROM_WEAVER_DEFAULT_THREADS: "2" }, { writable: false });
    assert.equal(seeded.status, 73);
    assert.match(seeded.stderr, /with --read-only, add --tmpfs .*host-config:mode=1777/);
    const plain = runEntrypoint({}, { writable: false });
    assert.equal(plain.status, 0, plain.stderr);
  },
);
