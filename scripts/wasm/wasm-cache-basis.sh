#!/usr/bin/env bash
# Prints every input of the WASM module at COMMIT, with the workspace's own version pinned. Equal
# output means an equal module: .github/actions/wasm-cache hashes it into the cache key, and
# scripts/ci/reuse-main-wasm.mjs compares it between two commits.
#
# Usage: wasm-cache-basis.sh COMMIT
set -euo pipefail

commit=$(git rev-parse --verify --quiet "${1:?usage: wasm-cache-basis.sh COMMIT}^{commit}") || {
  echo "wasm-cache-basis: no such commit: $1" >&2
  exit 1
}
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
cd "$(git rev-parse --show-toplevel)"

inputs=$(
  git ls-tree -r "$commit" -- \
    Cargo.lock Cargo.toml .cargo scripts/wasm crates \
    .github/actions/setup-build-env |
    node "$script_dir/wasm-compiler-inputs.mjs" --cache-inputs
)
if [ -z "$inputs" ]; then
  echo "wasm-cache-basis: $commit has no WASM inputs" >&2
  exit 1
fi
printf '%s\nmise-wasm-config\n' "$inputs"
git show "$commit:.config/mise.toml" | awk '
  /^\[tools\]/ { section = "tools"; next }
  /^\[env\]/ { section = "env"; next }
  /^\[tasks\./ { section = $0 }
  section == "tools" && /^(node|rust|"github:WebAssembly\/binaryen") =/ { print }
  section == "env" && /^(WASI_|CC_|CXX_|AR_|RANLIB_|CFLAGS_|CXXFLAGS_|CARGO_INCREMENTAL)/ { print }
  (section == "[tasks.build-wasm]" || section == "[tasks.build-wasm-prod]") && /^(env\.|run =)/ { print }
'
