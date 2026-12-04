export const NIGHTLY_TOOLCHAIN = "nightly-2026-08-25";

const ALLOCATOR_API_OPT_OUT = "--cfg no_zerocopy_allocator_api_1_100_0";

// zerocopy treats every 1.100.0 nightly as having stable allocator_api, which the pinned nightly
// still gates. Remove this once the pin moves past allocator_api's stabilization.
// https://github.com/google/zerocopy/blob/v0.8.66/zerocopy/src/lib.rs#L400
export function nightlyRustflags(existing = "") {
  return `${existing} ${ALLOCATOR_API_OPT_OUT}`.trim();
}

// Cargo reads CARGO_ENCODED_RUSTFLAGS before RUSTFLAGS, so fold it into RUSTFLAGS first.
export function nightlyEnvironment(inherited) {
  const { CARGO_ENCODED_RUSTFLAGS: encoded, ...env } = inherited;
  const existing = encoded === undefined ? env.RUSTFLAGS : encoded.split("\x1f").join(" ");
  return { ...env, RUSTFLAGS: nightlyRustflags(existing) };
}
