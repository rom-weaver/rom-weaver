#!/bin/sh
set -eu

generated_cert=/tmp/rom-weaver-tls/cert.pem
generated_key=/tmp/rom-weaver-tls/key.pem

require_tls_files() {
  if [ ! -s "$1" ] || [ ! -r "$1" ] || [ ! -s "$2" ] || [ ! -r "$2" ]; then
    echo "HTTPS_CERT and HTTPS_KEY must point to readable certificate files" >&2
    exit 66
  fi
}

# The build stamps 404.html with `<base href="/">` and root-relative links, so under a
# reverse-proxy sub-path (which the proxy strips before this server sees it) the page's
# assets and links would leave the prefix. BASE_PATH names that prefix; a copy of the page
# re-rooted on it goes to a writable directory and replaces sws's default 404 page, because
# the image runs as non-root and /srv stays read-only.
base_path=${BASE_PATH:-/}
rerooted_404_dir=/tmp/rom-weaver-404

# A prefix is spelled /rom-weaver, rom-weaver/ or /rom-weaver/ depending on the proxy, so accept
# all of them and settle on the leading and trailing slash the rewrite below needs.
case $base_path in
  /*) ;;
  *) base_path=/$base_path ;;
esac
case $base_path in
  */) ;;
  *) base_path=$base_path/ ;;
esac
case $base_path in
  *[!A-Za-z0-9._~/-]* | *//* | */./* | */../*)
    echo "BASE_PATH=${BASE_PATH:-} is not a path prefix such as /rom-weaver/ (letters, digits, . _ ~ - and single / separators)" >&2
    exit 64
    ;;
esac

if [ "$base_path" != "/" ]; then
  if ! mkdir -p "$rerooted_404_dir" 2>/dev/null; then
    echo "BASE_PATH needs a writable $rerooted_404_dir; with --read-only, add --tmpfs /tmp" >&2
    exit 73
  fi
  sed -e "s#href=\"/\([^/\"]\)#href=\"${base_path}\1#g" -e "s#href=\"/\"#href=\"${base_path}\"#g" \
    /srv/404.html >"$rerooted_404_dir/404.html"
  if ! grep -qF "<base href=\"$base_path\" />" "$rerooted_404_dir/404.html"; then
    echo "BASE_PATH could not be applied: /srv/404.html has no <base href=\"/\" /> to re-root" >&2
    exit 70
  fi
  set -- "$@" --page404 "$rerooted_404_dir/404.html"
  echo "BASE_PATH=$base_path: the 404 page keeps its links inside $base_path; the proxy must strip that prefix" >&2
fi

# ROM_WEAVER_DEFAULT_* seeds the settings every visitor starts from, in the CLI's environment
# style: ROM_WEAVER_ plus the setting in SCREAMING_SNAKE case, and an empty value counts as unset.
# The app reads them from host-config/settings.js, which loads before the bundle. A visitor's own
# saved choice still wins. The keys MUST match SETTINGS_FIELD_ORDER in
# src/webapp/settings/settings-metadata.ts (pinned by scripts/docker-entrypoint.test.mjs); a
# trailing ? marks a boolean. The app validates every other value as it validates saved settings.
host_setting_fields='defaultCompression accent language byteUnits logLevel detailedViewEnabled?
alphaToolsEnabled? emulatorSaveStorageEnabled? keepTestedRomsEnabled? offlineCopyEnabled?
onboardingEnabled? supportPromptEnabled? fixChecksum? identifiedOutputName? requireInputChecksumMatch?
weavePackage postApplyDownloadBehavior postApplyTestBehavior verifyBootAfterApply? compressionProfile
chdCreateCdCodecs chdCreateDvdCodecs rvzCodec rvzBlockSize sevenZipCodec zipCodec threads'
# /srv is read-only to the server user except this directory. sws refuses symlinks that leave /srv,
# so the file cannot live in /tmp like the re-rooted 404 page.
host_config_dir=${ROM_WEAVER_TEST_HOST_CONFIG_DIR:-/srv/host-config}

# awk reads names and values through ENVIRON, so no value is ever parsed by the shell.
host_settings_json=$(awk -v fields="$(printf '%s' "$host_setting_fields" | tr '\n' ' ')" -v prefix=ROM_WEAVER_DEFAULT_ '
function env_name(key,   name, i, c) {
  name = ""
  for (i = 1; i <= length(key); i++) {
    c = substr(key, i, 1)
    name = name (c ~ /[[:upper:]]/ ? "_" c : toupper(c))
  }
  return prefix name
}
function json_string(value) {
  gsub(/\\/, "\\\\", value)
  gsub(/"/, "\\\"", value)
  return "\"" value "\""
}
BEGIN {
  count = split(fields, list, " ")
  for (i = 1; i <= count; i++) {
    boolean = sub(/\?$/, "", list[i])
    known[env_name(list[i])] = list[i]
    is_boolean[env_name(list[i])] = boolean
  }
  status = 0
  for (name in ENVIRON) {
    if (index(name, prefix) != 1 || ENVIRON[name] == "") continue
    value = ENVIRON[name]
    if (!(name in known)) {
      print name " is not a setting rom-weaver can seed; see docs/hosting/self-hosting.md#seed-default-settings" > "/dev/stderr"
      status = 64
    } else if (value ~ /[[:cntrl:]]/) {
      print name " must not contain control characters or line breaks" > "/dev/stderr"
      status = 64
    } else if (is_boolean[name]) {
      lower = tolower(value)
      if (lower ~ /^(true|1|yes|on)$/) seeded[known[name]] = "true"
      else if (lower ~ /^(false|0|no|off)$/) seeded[known[name]] = "false"
      else {
        print name "=" value " is not a boolean (true or false)" > "/dev/stderr"
        status = 64
      }
    } else seeded[known[name]] = json_string(value)
  }
  if (status) exit status
  json = ""
  for (i = 1; i <= count; i++) {
    if (list[i] in seeded) json = json (json == "" ? "" : ",") json_string(list[i]) ":" seeded[list[i]]
  }
  print "{" json "}"
}')

# Try the write rather than test -w: busybox test only checks permission bits, so it calls a
# directory on a --read-only root writable.
if host_settings_tmp=$(mktemp "$host_config_dir/.settings.js.XXXXXX" 2>/dev/null) &&
  printf '%s\n' \
    "// Written by the container at startup from ROM_WEAVER_DEFAULT_* variables." \
    "globalThis.ROM_WEAVER_HOST_SETTINGS = $host_settings_json;" >"$host_settings_tmp" &&
  chmod 0644 "$host_settings_tmp" &&
  mv -f "$host_settings_tmp" "$host_config_dir/settings.js"; then
  :
else
  if [ -n "${host_settings_tmp:-}" ]; then rm -f "$host_settings_tmp"; fi
  if [ "$host_settings_json" != "{}" ]; then
    # Docker mounts a tmpfs root-owned and 0755 unless told otherwise, and the server user is not root.
    echo "ROM_WEAVER_DEFAULT_* needs a writable $host_config_dir; with --read-only, add --tmpfs $host_config_dir:mode=1777" >&2
    exit 73
  fi
fi
if [ "$host_settings_json" != "{}" ]; then
  printf 'ROM_WEAVER_DEFAULT_*: visitors without a saved choice start from %s\n' "$host_settings_json" >&2
fi

if [ -n "${HTTPS_PORT:-}" ]; then
  cert_path=${HTTPS_CERT:-}
  key_path=${HTTPS_KEY:-}

  if [ -n "$cert_path$key_path" ]; then
    if [ -z "$cert_path" ] || [ -z "$key_path" ]; then
      echo "Set both HTTPS_CERT and HTTPS_KEY, or set neither to generate a test certificate" >&2
      exit 64
    fi
    require_tls_files "$cert_path" "$key_path"
  elif [ -s /certs/fullchain.pem ] || [ -s /certs/privkey.pem ]; then
    cert_path=/certs/fullchain.pem
    key_path=/certs/privkey.pem
    require_tls_files "$cert_path" "$key_path"
  else
    umask 077
    mkdir -p /tmp/rom-weaver-tls
    if [ ! -s "$generated_cert" ] || [ ! -s "$generated_key" ]; then
      openssl req -x509 -newkey rsa:2048 -nodes -days 7 \
        -keyout "$generated_key" \
        -out "$generated_cert" \
        -subj "/CN=localhost" \
        -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1"
    fi
    cert_path=$generated_cert
    key_path=$generated_key
  fi

  exec static-web-server "$@" \
    --port 8080 \
    --http2=true \
    --http2-tls-cert "$cert_path" \
    --http2-tls-key "$key_path"
fi

exec static-web-server "$@"
