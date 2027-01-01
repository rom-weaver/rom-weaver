# Release provenance

Why ROM Weaver downloads can be verified, what that verification actually proves, and why the checks are shaped the way they are.

The steps themselves live in [Verify a download](../how-to/verify-downloads.md); nothing here is a procedure.

<!-- START doctoc -->
## Table of contents

- [What build provenance proves](#what-build-provenance-proves)
- [Why the predicate type filter is mandatory](#why-the-predicate-type-filter-is-mandatory)
- [Why there is no `.sha256` sidecar](#why-there-is-no-sha256-sidecar)
- [Why the install scripts skip `gh` and `cosign`](#why-the-install-scripts-skip-gh-and-cosign)
- [Why an unanswered check installs anyway](#why-an-unanswered-check-installs-anyway)

<!-- END doctoc -->

## What build provenance proves

Platform archives and the webapp ZIP carry signed [build provenance][slsa]—a tamper-evident receipt from GitHub proving the official automated build created that file from our public code. npm packages and container images carry it too. Uploading a file by hand to a release does not create this build receipt.

The install scripts ask GitHub over an encrypted HTTPS (TLS) connection for the SLSA build receipt matching the downloaded file's fingerprint (digest). They trust GitHub's HTTPS response without checking the cryptographic signature locally or locking to a specific workflow file. You can run a full signature check yourself if you want stricter verification. Build provenance proves where a download was built, not that its code is bug-free.

Because the release workflow creates this receipt automatically, it only exists for releases published after provenance was added. Verifying a file from an earlier release correctly reports NOT VERIFIED because no build receipt exists for it.

## Why the predicate type filter is mandatory

GitHub automatically attaches a generic release note to every file in a release, listing all file fingerprints in that release—even if someone uploaded or swapped a file manually using a stolen token. Checking without a filter would match any file in a release, whether the official build created it or not. Filtering specifically for SLSA build provenance ignores those generic release notes and accepts only files created by the automated build. Restricting the signer to one specific workflow is a separate check.

## Why there is no `.sha256` sidecar

Any change to a download's bytes produces a different fingerprint that no build receipt covers, so the provenance check refuses it. That is why ROM Weaver no longer publishes separate `.sha256` checksum text files (sidecars) beside downloads. A checksum file hosted in the same place as the download cannot protect you if an attacker can replace both files.

## Why the install scripts skip `gh` and `cosign`

The digest query trusts GitHub's API response over TLS, which is the same trust the download itself already places in GitHub. Checking the Sigstore signature, certificate chain, and transparency-log inclusion needs `gh` or `cosign` - and requiring a tool most machines lack, in order to install a tool, is not a trade worth making in a `curl | sh`. Online `gh` queries also need authentication. The stronger check stays available to anyone who wants it: [Check the signature](../how-to/verify-downloads.md#check-the-signature).

## Why an unanswered check installs anyway

The unauthenticated GitHub API allows 60 requests an hour per address, so "the check could not run" is reachable by ordinary use rather than only by attack. That is why the scripts warn and install on an unreachable or rate-limited API, while a definite "nothing attested these bytes" always refuses. `ROM_WEAVER_REQUIRE_ATTESTATION=1` turns that warning into a refusal when verification is required.

[slsa]: https://slsa.dev/spec/v1.0/provenance
