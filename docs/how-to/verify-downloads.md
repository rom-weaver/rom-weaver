# Verify a download

Confirm that a `rom-weaver` release archive, npm package, or container image was built by this project and was not tampered with.

The install scripts run a quick official-build check automatically. Use this page to check a downloaded archive, npm package, or Docker image yourself, verify its full cryptographic signature, or change how strict the install scripts are. For background on how these checks work, see [Release provenance](../explanation/release-provenance.md).

<!-- START doctoc -->
## Table of contents

- [Verify with one command (recommended)](#verify-with-one-command-recommended)
- [Verify without GitHub CLI (API lookup)](#verify-without-github-cli-api-lookup)
- [Control the install scripts' check](#control-the-install-scripts-check)

<!-- END doctoc -->

<a id="check-the-signature"></a>

## Verify with one command (recommended)

Use the GitHub CLI (`gh`) to check both the official build record and its cryptographic signature. Sign in to `gh` before running these commands:

```bash
gh attestation verify rom-weaver-linux-x64-musl.tar.gz --repo rom-weaver/rom-weaver
gh attestation verify oci://ghcr.io/rom-weaver/rom-weaver-cli:latest \
  --repo rom-weaver/rom-weaver
```

To verify that only a specific GitHub Actions workflow built the file, add `--signer-workflow` with the workflow path. See the [GitHub CLI verification reference](https://cli.github.com/manual/gh_attestation_verify).

If you installed `rom-weaver` with npm, run this from the folder containing the package to check its signature and build record:

```bash
npm audit signatures
```

<a id="verify-a-file-you-downloaded-by-hand"></a>

## Verify without GitHub CLI (API lookup)

If you do not have `gh`, hash the downloaded file and ask GitHub's API whether an official build record exists for those exact bytes. This checks GitHub's API response over HTTPS rather than verifying the cryptographic signature locally:

```bash
file=rom-weaver-linux-x64-musl.tar.gz

# macOS ships shasum rather than sha256sum. Probe the command because a failed
# command in this pipeline can still leave the pipeline with a zero status.
if command -v sha256sum >/dev/null 2>&1; then
  digest=$(sha256sum "$file" | cut -d ' ' -f 1)
else
  digest=$(shasum -a 256 "$file" | cut -d ' ' -f 1)
fi

if curl -fsS "https://api.github.com/repos/rom-weaver/rom-weaver/attestations/sha256:$digest?predicate_type=https://slsa.dev/provenance/v1" \
  | grep -q '"repository_id"'
then
  echo "FOUND: rom-weaver repository build provenance"
else
  echo "NOT VERIFIED: no matching provenance or the query failed" >&2
fi
```

The PowerShell equivalent:

```powershell
$file = 'rom-weaver-win32-x64-msvc.tar.gz'
$digest = (Get-FileHash -Path $file -Algorithm SHA256).Hash.ToLower()
$uri = "https://api.github.com/repos/rom-weaver/rom-weaver/attestations/sha256:${digest}" +
  '?predicate_type=https://slsa.dev/provenance/v1'
# GitHub returns 404 when no attestation exists. This script reports that and
# an unreachable API as NOT VERIFIED.
# Check for the property first: `@($null).Count` is 1, which would otherwise
# treat an unrelated successful response as verified.
$count = 0
try {
  $response = Invoke-RestMethod -Uri $uri
  if ($response.PSObject.Properties['attestations']) {
    $count = @($response.attestations).Count
  }
} catch { }
if ($count -gt 0) {
  Write-Host 'FOUND: rom-weaver repository build provenance'
} else {
  Write-Error 'NOT VERIFIED: no matching provenance or the query failed'
}
```

Keep the `?predicate_type=https://slsa.dev/provenance/v1` filter in the URL. Without it, GitHub can match a release-tag record even when no official build record exists. See [Why the predicate type filter is mandatory](../explanation/release-provenance.md#why-the-predicate-type-filter-is-mandatory).

Older releases published before build records were added always report `NOT VERIFIED`. See [What build provenance proves](../explanation/release-provenance.md#what-build-provenance-proves).

## Control the install scripts' check

The install scripts automatically run the API lookup above on the downloaded `rom-weaver` binary:

| Result | What the script does |
| --- | --- |
| Official build record found | Installs normally |
| No build record found (empty response or HTTP 404) | **Refuses** to install |
| Check could not reach GitHub (offline, rate-limited, or server error) | Warns and installs anyway |

After installing the binary, the script runs the same check on the documentation archive (a missing record stops the script, leaving the binary installed) and, on older releases, on the game-identify data (a missing record skips the data; run `rom-weaver setup` later). See [Why an unanswered check installs anyway](../explanation/release-provenance.md#why-an-unanswered-check-installs-anyway) for why unreachable checks warn instead of failing.

If the script refuses a download you trust and need to install anyway, you can bypass the check with `ROM_WEAVER_SKIP_ATTESTATION=1`. **Warning:** this skips tampering and origin verification, so only use it when you trust the file and know why the check failed.

```bash
sh -c 'curl -fsSL \
  https://rom-weaver.com/install.sh |
  ROM_WEAVER_SKIP_ATTESTATION=1 sh'
```

Put the variable right before `sh`, not before `curl`. Putting it before `curl` never reaches the install script, so the install refuses again.

In PowerShell, set the variable in your session first, then run the script:

```powershell
$env:ROM_WEAVER_SKIP_ATTESTATION = '1'
irm https://raw.githubusercontent.com/rom-weaver/rom-weaver/main/install.ps1 | iex
Remove-Item Env:ROM_WEAVER_SKIP_ATTESTATION
```

To make the install script refuse whenever GitHub is unreachable too, set `ROM_WEAVER_REQUIRE_ATTESTATION=1` before running it. Under that setting, an unreachable binary check cancels the install, an unreachable data check skips the data, and an unreachable docs check stops the script.
