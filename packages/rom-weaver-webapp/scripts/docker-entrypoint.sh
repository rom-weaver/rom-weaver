#!/bin/sh
set -eu

# Older docker-compose.yml files pass the previous server's `--config-file /etc/sws.toml`; drop that pair.
# Every other argument goes to nginx.
argument_count=$#
while [ "$argument_count" -gt 0 ]; do
  argument=$1
  shift
  argument_count=$((argument_count - 1))
  if [ "$argument" = --config-file ] && [ "$argument_count" -gt 0 ]; then
    shift
    argument_count=$((argument_count - 1))
  else
    set -- "$@" "$argument"
  fi
done

# The server's writable state. /dev/shm stands in on a --read-only root without a /tmp tmpfs.
runtime_dir=${ROM_WEAVER_TEST_RUNTIME_DIR:-/tmp/rom-weaver}
if ! mkdir -p "$runtime_dir" 2>/dev/null; then
  runtime_dir=/dev/shm/rom-weaver
  mkdir -p "$runtime_dir"
fi
template_dir=${ROM_WEAVER_TEST_TEMPLATE_DIR:-/etc/rom-weaver}
data_dir=${ROM_WEAVER_TEST_DATA_DIR:-/data}

# Whether something is mounted at $1, or below it.
is_mounted() {
  awk -v dir="$1" '$5 == dir || index($5, dir "/") == 1 { found = 1 } END { exit !found }' \
    "${ROM_WEAVER_TEST_MOUNTINFO:-/proc/self/mountinfo}" 2>/dev/null
}

# Storage is on when something is mounted at or under /data. A copy that mounts nothing never
# accepts uploads. ROM_WEAVER_STORAGE=on or off overrides that.
case ${ROM_WEAVER_STORAGE:-auto} in
  on) storage=1 ;;
  off) storage= ;;
  auto)
    if is_mounted "$data_dir"; then
      storage=1
    else
      storage=
    fi
    ;;
  *)
    echo "ROM_WEAVER_STORAGE must be auto, on or off" >&2
    exit 64
    ;;
esac

require_tls_files() {
  if [ ! -s "$1" ] || [ ! -r "$1" ] || [ ! -s "$2" ] || [ ! -r "$2" ]; then
    echo "HTTPS_CERT and HTTPS_KEY must point to readable certificate files" >&2
    exit 66
  fi
}

# Sets cert_path and key_path to the mounted certificate pair, or empties both when there is none.
find_certificate() {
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
  fi
}

# Started as root, the container first does what only root can: read a root-only certificate key and give
# new storage folders to PUID:PGID. It then hands the server to that user, as Linux server images do;
# `docker run --user` skips all of this.
if [ "$(id -u)" = 0 ] && [ -z "${ROM_WEAVER_TEST_HOST_CONFIG_DIR:-}" ]; then
  puid=${PUID:-1000}
  pgid=${PGID:-1000}
  case $puid$pgid in
    *[!0-9]*)
      echo "PUID and PGID must be numbers" >&2
      exit 64
      ;;
  esac
  if [ "$puid" -ne 0 ]; then
    chown "$puid:$pgid" "$runtime_dir"
    if [ -n "${HTTPS_PORT:-}" ]; then
      find_certificate
      if [ -n "$cert_path" ]; then
        mkdir -p "$runtime_dir/mounted-tls"
        rm -f "$runtime_dir/mounted-tls/cert.pem" "$runtime_dir/mounted-tls/key.pem"
        (
          umask 077
          cat "$cert_path" >"$runtime_dir/mounted-tls/cert.pem"
          cat "$key_path" >"$runtime_dir/mounted-tls/key.pem"
        )
        chown -R "$puid:$pgid" "$runtime_dir/mounted-tls"
        export HTTPS_CERT="$runtime_dir/mounted-tls/cert.pem" HTTPS_KEY="$runtime_dir/mounted-tls/key.pem"
      fi
    fi
    if [ -n "$storage" ]; then
      # Docker creates a missing bind-mount folder as root. Only an empty one, or the saves folder, which
      # the server writes, changes owner; nothing below them does.
      own_if_empty() {
        if [ -d "$1" ] && [ "$(stat -c %u "$1")" = 0 ] && [ -z "$(ls -A "$1")" ]; then
          chown "$puid:$pgid" "$1" 2>/dev/null || true
        fi
      }
      own_if_empty "$data_dir"
      mkdir -p "$data_dir/roms" "$data_dir/saves" 2>/dev/null || true
      own_if_empty "$data_dir/roms"
      if [ -d "$data_dir/saves" ] && [ "$(stat -c %u "$data_dir/saves")" = 0 ]; then
        chown "$puid:$pgid" "$data_dir/saves" 2>/dev/null || true
      fi
    fi
    exec setpriv --reuid="$puid" --regid="$pgid" --clear-groups -- "$0" "$@"
  fi
fi

# The build stamps 404.html with `<base href="/">` and root-relative links, so under a
# reverse-proxy sub-path (which the proxy strips before this server sees it) the page's
# assets and links would leave the prefix. BASE_PATH names that prefix; a copy of the page
# re-rooted on it goes to a writable directory and replaces the built one, because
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
# /srv is read-only to the server user except this directory. The file stays in the web root
# so the server sends it like the rest of the app.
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
  gsub(/\\/, "&&", value)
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
      # Windows editors can start the file with a UTF-8 byte order mark.
      if (line_number == 1) sub(/^\357\273\277/, "", raw)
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

# Built-in storage: /data over WebDAV at storage/, with only saves/ writable. A password is optional.
storage_user=${ROM_WEAVER_STORAGE_USERNAME:-}
rm -f "$runtime_dir/htpasswd"
if [ -n "${ROM_WEAVER_STORAGE_PASSWORD:-}" ]; then
  storage_user=${storage_user:-rom-weaver}
  if ! awk 'BEGIN {
    exit ENVIRON["ROM_WEAVER_STORAGE_USERNAME"] ~ /[[:cntrl:]:]/ || ENVIRON["ROM_WEAVER_STORAGE_PASSWORD"] ~ /[[:cntrl:]]/
  }'; then
    echo "ROM_WEAVER_STORAGE_USERNAME and ROM_WEAVER_STORAGE_PASSWORD must not contain line breaks or control characters, and the user name no colon" >&2
    exit 64
  fi
  if [ -n "$storage" ]; then
    password_hash=$(printf '%s\n' "$ROM_WEAVER_STORAGE_PASSWORD" | openssl passwd -6 -stdin)
    (
      umask 077
      printf '%s:%s\n' "$storage_user" "$password_hash" >"$runtime_dir/htpasswd"
    )
  fi
elif [ -n "$storage_user" ]; then
  echo "ROM_WEAVER_STORAGE_USERNAME needs ROM_WEAVER_STORAGE_PASSWORD" >&2
  exit 64
fi
storage_root=
saves_writable=
if [ -n "$storage" ]; then
  storage_root=${base_path}storage/
  # A save written outside a mount is lost when the container is recreated. Only the saves folder itself
  # or the whole of /data keeps it; a mount of another folder under /data does not.
  if awk -v data="$data_dir" '$5 == data || $5 == data "/saves" { found = 1 } END { exit !found }' \
    "${ROM_WEAVER_TEST_MOUNTINFO:-/proc/self/mountinfo}" 2>/dev/null; then
    saves_writable=1
  elif [ "${ROM_WEAVER_STORAGE:-auto}" = on ]; then
    saves_writable=1
    echo "Saves are lost when the container is recreated: nothing is mounted at $data_dir or $data_dir/saves" >&2
  else
    echo "Saves are refused: nothing is mounted at $data_dir or $data_dir/saves, so they would be lost when the container is recreated. Mount a folder there" >&2
  fi
  if [ -z "$saves_writable" ]; then
    :
  elif probe=$(mktemp "$data_dir/saves/.write-test.XXXXXX" 2>/dev/null); then
    rm -f "$probe"
  else
    echo "Saves cannot be written: $data_dir/saves is not writable by uid $(id -u). Set PUID and PGID to its owner" >&2
  fi
  if [ -s "$runtime_dir/htpasswd" ]; then
    echo "Storage: $data_dir is served at $storage_root and needs the password" >&2
  else
    echo "Storage: $data_dir is served at $storage_root. Anyone who reaches this server can read it${saves_writable:+ and overwrite saves}; set ROM_WEAVER_STORAGE_PASSWORD to require a password" >&2
  fi
elif [ -n "${ROM_WEAVER_STORAGE_PASSWORD:-}" ]; then
  echo "Storage is off, so ROM_WEAVER_STORAGE_PASSWORD is unused: mount a folder under $data_dir or set ROM_WEAVER_STORAGE=on" >&2
fi
unset ROM_WEAVER_STORAGE_PASSWORD

# The server every visitor starts with in Settings -> Your server. The app reads it from the same
# script, so it is public: a password is never preset.
if [ -n "${ROM_WEAVER_SERVER_PASSWORD:-}" ]; then
  echo "ROM_WEAVER_SERVER_PASSWORD is not supported: every visitor would receive it. Visitors type the password in Settings" >&2
  exit 64
fi
host_server_json=$(storage_root=$storage_root storage_user=$storage_user awk '
function fail(message) {
  print message > "/dev/stderr"
  exit 64
}
function json_string(value) {
  gsub(/\\/, "&&", value)
  gsub(/"/, "\\\"", value)
  return "\"" value "\""
}
BEGIN {
  url = ENVIRON["ROM_WEAVER_SERVER_URL"]
  kind = ENVIRON["ROM_WEAVER_SERVER_KIND"]
  user = ENVIRON["ROM_WEAVER_SERVER_USERNAME"]
  if (url == "") {
    if (kind != "" || user != "") fail("ROM_WEAVER_SERVER_KIND and ROM_WEAVER_SERVER_USERNAME need ROM_WEAVER_SERVER_URL")
    # Without a server of its own, the container presets its built-in storage, a path on the app address.
    if (ENVIRON["storage_root"] != "")
      print "{\"kind\":\"webdav\",\"rootUrl\":" json_string(ENVIRON["storage_root"]) ",\"username\":" \
        json_string(ENVIRON["storage_user"]) ",\"saveFolder\":\"saves/\"}"
    exit 0
  }
  if (kind == "") kind = "webdav"
  if (kind != "webdav" && kind != "http-index" && kind != "s3")
    fail("ROM_WEAVER_SERVER_KIND must be webdav, http-index or s3")
  # The value is not echoed: it may hold a password by mistake.
  if (url ~ /[[:cntrl:][:space:]]/ || tolower(url) !~ /^https?:\/\/[^\/?#@]+([\/?#].*)?$/)
    fail("ROM_WEAVER_SERVER_URL must be a whole http:// or https:// address without a user name or password in it")
  if (user ~ /[[:cntrl:]]/) fail("ROM_WEAVER_SERVER_USERNAME must not contain control characters or line breaks")
  if (kind == "s3") user = ""
  print "{\"kind\":" json_string(kind) ",\"rootUrl\":" json_string(url) ",\"username\":" json_string(user) "}"
}')

# Try the write rather than test -w: busybox test only checks permission bits, so it calls a
# directory on a --read-only root writable.
if host_settings_tmp=$(mktemp "$host_config_dir/.settings.js.XXXXXX" 2>/dev/null) &&
  {
    printf '%s\n' \
      "// Written by the container at startup from settings.toml and ROM_WEAVER_* variables." \
      "globalThis.ROM_WEAVER_HOST_SETTINGS = $host_settings_json;"
    if [ -n "$host_server_json" ]; then
      printf '%s\n' "globalThis.ROM_WEAVER_HOST_SERVER = $host_server_json;"
    fi
  } >"$host_settings_tmp" &&
  chmod 0644 "$host_settings_tmp" &&
  mv -f "$host_settings_tmp" "$host_config_dir/settings.js"; then
  :
else
  if [ -n "${host_settings_tmp:-}" ]; then rm -f "$host_settings_tmp"; fi
  if [ "$host_settings_json" != "{}" ] || [ -n "$host_server_json" ]; then
    # Docker mounts a tmpfs root-owned and 0755 unless told otherwise, and the server user is not root.
    echo "Seeded settings and a preset server need a writable $host_config_dir; with --read-only, add --tmpfs $host_config_dir:mode=1777" >&2
    exit 73
  fi
fi
if [ "$host_settings_json" != "{}" ]; then
  printf 'Seeded settings%s: visitors without a saved choice start from %s\n' \
    "${host_settings_file:+ from $host_settings_file and ROM_WEAVER_DEFAULT_*}" "$host_settings_json" >&2
fi
if [ -n "$host_server_json" ]; then
  printf 'Preset server: visitors without their own start with %s\n' "$host_server_json" >&2
fi

if [ -n "${HTTPS_PORT:-}" ]; then
  find_certificate
  if [ -z "$cert_path" ]; then
    cert_path=$runtime_dir/tls/cert.pem
    key_path=$runtime_dir/tls/key.pem
    if [ ! -s "$cert_path" ] || [ ! -s "$key_path" ]; then
      (
        umask 077
        mkdir -p "$runtime_dir/tls"
        openssl req -x509 -newkey rsa:2048 -nodes -days 7 \
          -keyout "$key_path" \
          -out "$cert_path" \
          -subj "/CN=localhost" \
          -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1"
      )
    fi
  fi
  case $cert_path$key_path in
    *[\"\\\$]*)
      echo "HTTPS_CERT and HTTPS_KEY paths must not contain quotes, backslashes or dollar signs" >&2
      exit 64
      ;;
  esac
  printf '%s\n' \
    'listen 8080 ssl http2;' \
    "ssl_certificate \"$cert_path\";" \
    "ssl_certificate_key \"$key_path\";" \
    'ssl_protocols TLSv1.2 TLSv1.3;' >"$runtime_dir/listen.conf"
else
  echo 'listen 8080;' >"$runtime_dir/listen.conf"
fi

# One WebDAV location. $1 is the URL prefix and $2 its folder. The other lines are added to it.
# A read-only one takes the upload limit too, or nginx answers a large refused save with 413, not 405.
storage_location() {
  printf '%s\n' \
    "location $1 {" \
    "  alias $2;" \
    '  brotli_static off;' \
    '  gzip off;' \
    '  client_max_body_size 128m;' \
    '  dav_ext_methods PROPFIND OPTIONS;'
  if [ -s "$runtime_dir/htpasswd" ]; then
    printf '%s\n' \
      '  auth_basic "rom-weaver storage";' \
      "  auth_basic_user_file $runtime_dir/htpasswd;"
  fi
  # A proxy strips BASE_PATH before this server sees it, so listings get it back.
  if [ "$base_path" != "/" ]; then
    printf '%s\n' \
      '  sub_filter_types text/xml;' \
      '  sub_filter_once off;' \
      "  sub_filter '<D:href>/storage/' '<D:href>${base_path}storage/';"
  fi
  shift 2
  if [ "$#" -gt 0 ]; then printf '  %s\n' "$@"; fi
  echo '}'
}

{
  if [ "$base_path" != "/" ]; then
    printf '%s\n' "location = /404.html {" "  alias $rerooted_404_dir/404.html;" '}'
  fi
  if [ -n "$storage" ]; then
    printf '%s\n' 'location = /storage {' '  return 301 /storage/;' '}'
    storage_location /storage/ "$data_dir/"
    if [ -n "$saves_writable" ]; then
      storage_location /storage/saves/ "$data_dir/saves/" \
        'dav_methods PUT;' \
        'dav_access user:rw group:rw all:r;'
    fi
  fi
} >"$runtime_dir/site.conf"

# Still root (PUID=0): without this, nginx would run its workers as www-data.
nginx_user=
if [ "$(id -u)" = 0 ]; then nginx_user='user root;'; fi
sed -e "s#@RUNTIME@#$runtime_dir#g" -e "s#@USER@#$nginx_user#" "$template_dir/rom-weaver.conf.template" >"$runtime_dir/nginx.conf"
exec nginx -e stderr -c "$runtime_dir/nginx.conf" -g 'daemon off;' "$@"
