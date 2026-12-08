#!/usr/bin/env bash
# Cap mutated test address space so runaway allocations abort instead of crashing runners.
set -euo pipefail
export MALLOC_ARENA_MAX="${MALLOC_ARENA_MAX:-2}"
limit="${QUALITY_MUTATION_MEM_LIMIT_KB:-6291456}"
if [ "$limit" != "0" ]; then
  ulimit -v "$limit"
fi
exec "$@"
