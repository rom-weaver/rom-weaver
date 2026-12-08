#!/usr/bin/env bash
# Cap mutated test address space so runaway allocations abort instead of crashing runners.
set -euo pipefail
export MALLOC_ARENA_MAX="${MALLOC_ARENA_MAX:-2}"
ulimit -v "${QUALITY_MUTATION_MEM_LIMIT_KB:-6291456}"
exec "$@"
