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

# Visitors start from the settings this container seeds; a visitor's own saved choice still wins.
# Two sources, with the variables winning over the file:
# - /etc/rom-weaver/settings.toml (or ROM_WEAVER_SETTINGS_FILE): one `snake_case_setting = value`
#   per line, a TOML subset of strings, integers and booleans.
# - ROM_WEAVER_DEFAULT_* in the CLI's environment style: ROM_WEAVER_ plus the setting in
#   SCREAMING_SNAKE case, and an empty value counts as unset.
# The app reads them from host-config/settings.js, which loads before the bundle. The keys MUST
# match SETTINGS_FIELD_ORDER in src/webapp/settings/settings-metadata.ts (pinned by
# scripts/docker-entrypoint.test.mjs); a trailing ? marks a boolean. The app validates every other
# value as it validates saved settings.
host_setting_fields='defaultCompression accent language byteUnits logLevel detailedViewEnabled?
alphaToolsEnabled? emulatorSaveStorageEnabled? keepTestedRomsEnabled? offlineCopyEnabled?
onboardingEnabled? supportPromptEnabled? fixChecksum? identifiedOutputName? requireInputChecksumMatch?
weavePackage postApplyDownloadBehavior postApplyTestBehavior verifyBootAfterApply? compressionProfile
chdCreateCdCodecs chdCreateDvdCodecs rvzCodec rvzBlockSize sevenZipCodec zipCodec threads'
# /srv is read-only to the server user except this directory. sws refuses symlinks that leave /srv,
# so the file cannot live in /tmp like the re-rooted 404 page.
host_config_dir=${ROM_WEAVER_TEST_HOST_CONFIG_DIR:-/srv/host-config}

host_settings_file=${ROM_WEAVER_SETTINGS_FILE:-/etc/rom-weaver/settings.toml}
if [ -d "$host_settings_file" ]; then
  # A Compose bind mount of a missing host file makes an empty directory in its place.
  echo "$host_settings_file is a directory; create the settings file on the host before mounting it" >&2
  exit 66
elif [ -f "$host_settings_file" ]; then
  if [ ! -r "$host_settings_file" ]; then
    echo "$host_settings_file is not readable by the server user" >&2
    exit 66
  fi
elif [ -n "${ROM_WEAVER_SETTINGS_FILE:-}" ]; then
  echo "ROM_WEAVER_SETTINGS_FILE=$ROM_WEAVER_SETTINGS_FILE does not exist" >&2
  exit 66
else
  host_settings_file=
fi

# awk reads the file itself and the variables through ENVIRON, so no value is parsed by the shell.
host_settings_json=$(awk -v fields="$(printf '%s' "$host_setting_fields" | tr '\n' ' ')" \
  -v prefix=ROM_WEAVER_DEFAULT_ -v file="$host_settings_file" '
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
function trim(text) {
  sub(/^[ \t]+/, "", text)
  sub(/[ \t]+$/, "", text)
  return text
}
function file_error(message) {
  print file ":" line_number ": " message > "/dev/stderr"
  status = 65
}
# What may follow a value: nothing, or a comment.
function value_end(text) {
  text = trim(text)
  return text == "" || substr(text, 1, 1) == "#"
}
# One TOML value: a basic string (with \" and \\ escapes), a literal string, an integer or a boolean.
# Sets parsed_kind and parsed_value, and returns 0 for anything else.
function parse_value(text,   c, i, out) {
  c = substr(text, 1, 1)
  if (c == "\"") {
    out = ""
    for (i = 2; i <= length(text); i++) {
      c = substr(text, i, 1)
      if (c == "\\") {
        c = substr(text, ++i, 1)
        if (c != "\"" && c != "\\") return 0
        out = out c
      } else if (c == "\"") {
        if (!value_end(substr(text, i + 1))) return 0
        parsed_kind = "string"
        parsed_value = out
        return 1
      } else out = out c
    }
    return 0
  }
  if (c == "\047") {
    i = index(substr(text, 2), "\047")
    if (!i || !value_end(substr(text, i + 2))) return 0
    parsed_kind = "string"
    parsed_value = substr(text, 2, i - 1)
    return 1
  }
  if (match(text, /^(true|false|[+-]?[0-9]+)/) && value_end(substr(text, RLENGTH + 1))) {
    parsed_value = substr(text, 1, RLENGTH)
    parsed_kind = parsed_value == "true" || parsed_value == "false" ? "boolean" : "integer"
    return 1
  }
  return 0
}
BEGIN {
  count = split(fields, list, " ")
  for (i = 1; i <= count; i++) {
    boolean = sub(/\?$/, "", list[i])
    name = env_name(list[i])
    known[name] = list[i]
    is_boolean[list[i]] = boolean
    snake[tolower(substr(name, length(prefix) + 1))] = list[i]
  }
  status = 0
  if (file != "") {
    while ((read = (getline raw < file)) > 0) {
      line_number++
      sub(/\r$/, "", raw)
      text = trim(raw)
      if (text == "" || substr(text, 1, 1) == "#") continue
      visible = text
      gsub(/\t/, " ", visible)
      if (visible ~ /[[:cntrl:]]/) {
        file_error("control characters are not allowed")
        continue
      }
      if (!match(text, /^[a-z0-9_]+[ \t]*=/)) {
        file_error("expected setting_name = value; tables and arrays are not supported")
        continue
      }
      key = text
      sub(/[ \t]*=.*/, "", key)
      if (!(key in snake)) {
        file_error(key " is not a setting rom-weaver can seed; see docs/hosting/self-hosting.md#seed-default-settings")
        continue
      }
      if (key in seen) {
        file_error(key " is set more than once")
        continue
      }
      seen[key] = 1
      field = snake[key]
      if (!parse_value(trim(substr(text, RLENGTH + 1)))) {
        file_error(key " needs a quoted string, an integer, or true or false")
      } else if (is_boolean[field] && parsed_kind != "boolean") {
        file_error(key " must be true or false")
      } else if (!is_boolean[field] && parsed_kind == "boolean") {
        file_error(key " must be a quoted string or an integer, not true or false")
      } else seeded[field] = parsed_kind == "boolean" ? parsed_value : json_string(parsed_value)
    }
    if (read < 0) {
      print "cannot read " file > "/dev/stderr"
      status = 66
    }
    close(file)
  }
  for (name in ENVIRON) {
    if (index(name, prefix) != 1 || ENVIRON[name] == "") continue
    value = ENVIRON[name]
    if (!(name in known)) {
      print name " is not a setting rom-weaver can seed; see docs/hosting/self-hosting.md#seed-default-settings" > "/dev/stderr"
      status = 64
    } else if (value ~ /[[:cntrl:]]/) {
      print name " must not contain control characters or line breaks" > "/dev/stderr"
      status = 64
    } else if (is_boolean[known[name]]) {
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
    "// Written by the container at startup from settings.toml and ROM_WEAVER_DEFAULT_* variables." \
    "globalThis.ROM_WEAVER_HOST_SETTINGS = $host_settings_json;" >"$host_settings_tmp" &&
  chmod 0644 "$host_settings_tmp" &&
  mv -f "$host_settings_tmp" "$host_config_dir/settings.js"; then
  :
else
  if [ -n "${host_settings_tmp:-}" ]; then rm -f "$host_settings_tmp"; fi
  if [ "$host_settings_json" != "{}" ]; then
    # Docker mounts a tmpfs root-owned and 0755 unless told otherwise, and the server user is not root.
    echo "Seeded settings need a writable $host_config_dir; with --read-only, add --tmpfs $host_config_dir:mode=1777" >&2
    exit 73
  fi
fi
if [ "$host_settings_json" != "{}" ]; then
  printf 'Seeded settings%s: visitors without a saved choice start from %s\n' \
    "${host_settings_file:+ from $host_settings_file and ROM_WEAVER_DEFAULT_*}" "$host_settings_json" >&2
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
