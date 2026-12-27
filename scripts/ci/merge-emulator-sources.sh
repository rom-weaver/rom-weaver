#!/usr/bin/env bash
# Replaces the per-platform emulator source archives in a directory with one shared archive.
#
# Every platform packages the same pinned upstream sources, so a release needs one copy. That copy
# is the corresponding source for all four runtimes, so this fails when any platform's files differ.
# The archives' bytes can differ between runners' tar and gzip, so the files inside are compared.
#
# Usage: merge-emulator-sources.sh <directory>
set -euo pipefail

directory=${1:?usage: merge-emulator-sources.sh <directory>}
sources=$(dirname "${BASH_SOURCE[0]}")/../emulator-runtime/sources.json
platforms=$(jq -r '.platforms[]' "$sources" | tr -d '\r')
[ -n "$platforms" ] || { echo "::error::sources.json lists no platforms."; exit 1; }
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

# The SHA-256 and name of every file in an archive, sorted by name.
contents() {
  # shellcheck disable=SC2016 # tar's shell expands these, once per file.
  tar -xzf "$1" -C "$scratch" \
    --to-command='printf "%s %s\n" "$(sha256sum | cut -d" " -f1)" "$TAR_FILENAME"' |
    LC_ALL=C sort -k2
}

first=""
for platform in $platforms; do
  archive=$directory/rom-weaver-emulator-sources-$platform.tar.gz
  [ -f "$archive" ] || { echo "::error::$archive is missing."; exit 1; }
  contents "$archive" >"$scratch/$platform"
  [ -s "$scratch/$platform" ] || { echo "::error::$archive holds no files."; exit 1; }
  if [ -z "$first" ]; then
    first=$platform
  elif ! diff "$scratch/$first" "$scratch/$platform"; then
    echo "::error::The $first and $platform source archives hold different files, so one archive cannot cover both."
    exit 1
  fi
done

mv "$directory/rom-weaver-emulator-sources-$first.tar.gz" "$directory/rom-weaver-emulator-sources.tar.gz"
for platform in $platforms; do
  rm -f "$directory/rom-weaver-emulator-sources-$platform.tar.gz"
done
