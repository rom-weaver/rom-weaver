import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const entrypoint = new URL("./docker-entrypoint.sh", import.meta.url).pathname;
const settingsDir = new URL("../src/webapp/settings/", import.meta.url).pathname;
const templateDir = new URL("../nginx/", import.meta.url).pathname;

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
const runEntrypoint = (env, { args = [], mounts = [], settingsFile, writable = true } = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "docker-entrypoint-"));
  const bin = path.join(dir, "bin");
  const hostConfig = path.join(dir, "host-config");
  fs.mkdirSync(bin);
  fs.mkdirSync(hostConfig);
  fs.writeFileSync(path.join(bin, "nginx"), '#!/bin/sh\necho "nginx $*"\n', { mode: 0o755 });
  const runtime = path.join(dir, "runtime");
  const data = path.join(dir, "data");
  fs.mkdirSync(path.join(data, "saves"), { recursive: true });
  // /proc/self/mountinfo lists the mount point fifth.
  const mountinfo = path.join(dir, "mountinfo");
  fs.writeFileSync(
    mountinfo,
    mounts.map((mount) => `1 0 0:1 / ${path.join(data, mount)} rw - ext4 disk rw\n`).join(""),
  );
  if (!writable) fs.chmodSync(hostConfig, 0o555);
  const fileEnv = {};
  if (settingsFile !== undefined) {
    fileEnv.ROM_WEAVER_SETTINGS_FILE = path.join(dir, "settings.toml");
    fs.writeFileSync(fileEnv.ROM_WEAVER_SETTINGS_FILE, settingsFile);
  }
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/^ROM_WEAVER_(DEFAULT_|SERVER_|STORAGE|SETTINGS_FILE$)/.test(name)),
  );
  const result = spawnSync("sh", [entrypoint, ...args], {
    encoding: "utf8",
    env: {
      ...inherited,
      BASE_PATH: "",
      HTTPS_PORT: "",
      PATH: `${bin}${path.delimiter}${process.env.PATH}`,
      ROM_WEAVER_TEST_HOST_CONFIG_DIR: hostConfig,
      ROM_WEAVER_TEST_RUNTIME_DIR: runtime,
      ROM_WEAVER_TEST_TEMPLATE_DIR: templateDir,
      ROM_WEAVER_TEST_DATA_DIR: data,
      ROM_WEAVER_TEST_MOUNTINFO: mountinfo,
      ...fileEnv,
      ...env,
    },
  });
  const settingsPath = path.join(hostConfig, "settings.js");
  const settings = fs.existsSync(settingsPath) ? fs.readFileSync(settingsPath, "utf8") : null;
  const written = (name) => {
    const file = path.join(runtime, name);
    return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  };
  const conf = {
    htpasswd: written("htpasswd"),
    listen: written("listen.conf"),
    main: written("nginx.conf"),
    site: written("site.conf"),
  };
  fs.chmodSync(hostConfig, 0o755);
  fs.rmSync(dir, { force: true, recursive: true });
  return { ...result, conf, data, runtime, settings };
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
  assert.equal(result.stdout.trim(), `nginx -e stderr -c ${result.runtime}/nginx.conf -g daemon off;`);
  assert.equal(result.conf.listen, "listen 8080;\n");
  assert.equal(result.conf.site, "");
  assert.doesNotMatch(result.conf.main, /@[A-Z]+@/);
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

const presetServer = (settings) => {
  const match = /^globalThis\.ROM_WEAVER_HOST_SERVER = (.*);$/m.exec(settings ?? "");
  return match ? JSON.parse(match[1]) : null;
};

test("ROM_WEAVER_SERVER_* presets the visitors' server", () => {
  assert.equal(presetServer(runEntrypoint({}).settings), null);
  const webdav = runEntrypoint({
    ROM_WEAVER_SERVER_URL: "https://host.example/dav/My%20ROMs/?a=1&b=2",
    ROM_WEAVER_SERVER_USERNAME: 'me"\\',
  });
  assert.equal(webdav.status, 0, webdav.stderr);
  assert.deepEqual(presetServer(webdav.settings), {
    kind: "webdav",
    rootUrl: "https://host.example/dav/My%20ROMs/?a=1&b=2",
    username: 'me"\\',
  });
  assert.deepEqual(seededJson(webdav.settings), {});
  assert.match(webdav.stderr, /Preset server: visitors without their own start with \{"kind":"webdav"/);
  // An S3 bucket is read without signing in.
  const s3 = runEntrypoint({
    ROM_WEAVER_SERVER_KIND: "s3",
    ROM_WEAVER_SERVER_URL: "http://host.example:9000/roms",
    ROM_WEAVER_SERVER_USERNAME: "me",
  });
  assert.deepEqual(presetServer(s3.settings), {
    kind: "s3",
    rootUrl: "http://host.example:9000/roms",
    username: "",
  });
});

test("a server preset the app cannot use stops the container", () => {
  const url = "https://host.example/dav/";
  for (const [env, message] of [
    [{ ROM_WEAVER_SERVER_URL: "host.example/dav" }, /must be a whole http:\/\/ or https:\/\/ address/],
    [{ ROM_WEAVER_SERVER_URL: "ftp://host.example/" }, /must be a whole http:\/\/ or https:\/\/ address/],
    [{ ROM_WEAVER_SERVER_URL: "https://me:hunter2@host.example/" }, /without a user name or password/],
    [{ ROM_WEAVER_SERVER_URL: url, ROM_WEAVER_SERVER_KIND: "smb" }, /must be webdav, http-index or s3/],
    [{ ROM_WEAVER_SERVER_URL: url, ROM_WEAVER_SERVER_PASSWORD: "hunter2" }, /every visitor would receive it/],
    [{ ROM_WEAVER_SERVER_USERNAME: "me" }, /need ROM_WEAVER_SERVER_URL/],
  ]) {
    const result = runEntrypoint(env);
    assert.equal(result.status, 64, JSON.stringify(env));
    assert.match(result.stderr, message);
    assert.doesNotMatch(result.stderr, /hunter2/);
    assert.equal(result.stdout, "", "the server must not start");
  }
});

test("a mounted folder turns storage on, with only saves writable", () => {
  for (const mounts of [[""], ["saves"]]) {
    const result = runEntrypoint({}, { mounts });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.conf.site, /location \/storage\/ \{\n {2}alias [^\n]*\/data\/;/);
    assert.equal(result.conf.site.match(/dav_methods/g).length, 1);
    assert.match(result.conf.site, /location \/storage\/saves\/ \{[^}]*dav_methods PUT;/);
    assert.doesNotMatch(result.conf.site, /auth_basic/);
    assert.deepEqual(presetServer(result.settings), {
      kind: "webdav",
      rootUrl: "/storage/",
      saveFolder: "saves/",
      username: "",
    });
    assert.match(result.stderr, /Anyone who reaches this server can read it and overwrite saves/);
  }
  for (const [env, mounts] of [
    [{}, []],
    [{ ROM_WEAVER_STORAGE: "off" }, ["saves"]],
  ]) {
    const result = runEntrypoint(env, { mounts });
    assert.equal(result.conf.site, "", JSON.stringify(env));
    assert.equal(presetServer(result.settings), null);
  }
  assert.match(runEntrypoint({ ROM_WEAVER_STORAGE: "on" }).conf.site, /location \/storage\//);
});

test("saves are refused when nothing keeps them past the container", () => {
  // A save written outside a mount is lost when the container is recreated, which the visitor never sees.
  for (const mounts of [["roms"], ["saves/per-game"]]) {
    const result = runEntrypoint({}, { mounts });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.conf.site, /location \/storage\/ \{/);
    assert.doesNotMatch(result.conf.site, /dav_methods/, mounts.join());
    assert.match(result.stderr, /Saves are refused: nothing is mounted at/);
    assert.doesNotMatch(result.stderr, /overwrite saves/);
  }
  // Asking for storage without a mount keeps it writable, and says what that costs.
  const forced = runEntrypoint({ ROM_WEAVER_STORAGE: "on" });
  assert.match(forced.conf.site, /dav_methods PUT;/);
  assert.match(forced.stderr, /Saves are lost when the container is recreated/);
});

test("storage responses download instead of running on the app's origin", () => {
  const template = fs.readFileSync(path.join(templateDir, "rom-weaver.conf.template"), "utf8");
  for (const [header, value] of [
    ["X-Content-Type-Options", "nosniff"],
    ["Content-Security-Policy", `"sandbox; default-src 'none'"`],
    ["Content-Disposition", "attachment"],
  ]) {
    const variable = new RegExp(`add_header ${header} (\\$\\w+) always;`).exec(template)?.[1];
    assert.ok(variable, header);
    assert.ok(template.includes(`map $uri ${variable} {\n    default "";\n    "~^/storage/" ${value};`), header);
  }
});

test("a password protects both storage locations and never leaves the server", () => {
  const result = runEntrypoint({ ROM_WEAVER_STORAGE_PASSWORD: "hunter2" }, { mounts: ["saves"] });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.conf.htpasswd, /^rom-weaver:\$6\$/);
  assert.doesNotMatch(result.conf.htpasswd + result.stderr + result.settings, /hunter2/);
  assert.equal(result.conf.site.match(/auth_basic_user_file/g).length, 2);
  assert.equal(presetServer(result.settings).username, "rom-weaver");
});

test("a server of your own replaces the built-in preset", () => {
  const result = runEntrypoint({ ROM_WEAVER_SERVER_URL: "https://host.example/dav/" }, { mounts: ["saves"] });
  assert.equal(presetServer(result.settings).rootUrl, "https://host.example/dav/");
  assert.match(result.conf.site, /location \/storage\//);
});

test("storage settings the server cannot use stop the container", () => {
  for (const env of [
    { ROM_WEAVER_STORAGE: "yes" },
    { ROM_WEAVER_STORAGE_USERNAME: "me" },
    { ROM_WEAVER_STORAGE_PASSWORD: "a\nb" },
    { ROM_WEAVER_STORAGE_PASSWORD: "hunter2", ROM_WEAVER_STORAGE_USERNAME: "a:b" },
  ]) {
    const result = runEntrypoint(env, { mounts: ["saves"] });
    assert.equal(result.status, 64, `${JSON.stringify(env)}: ${result.stderr}`);
    assert.equal(result.stdout, "", "the server must not start");
  }
});

test("the old compose command's --config-file is dropped and other arguments reach the server", () => {
  const result = runEntrypoint({}, { args: ["--config-file", "/etc/sws.toml", "-q"] });
  assert.equal(result.stdout.trim(), `nginx -e stderr -c ${result.runtime}/nginx.conf -g daemon off; -q`);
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
