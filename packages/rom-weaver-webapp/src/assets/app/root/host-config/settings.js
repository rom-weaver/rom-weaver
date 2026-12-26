// Defaults a self-hosted server seeds for its visitors. Empty: visitors start from the built-in
// defaults. The Docker image rewrites this file from ROM_WEAVER_DEFAULT_* variables at startup;
// see docs/hosting/self-hosting.md#seed-default-settings.
globalThis.ROM_WEAVER_HOST_SETTINGS = {};
