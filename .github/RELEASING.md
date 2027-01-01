# Releases

This is the release *decision* and its one-time setup. For the pipeline that executes it - workflows, jobs, caching, and the publish fan-out - see [`docs/development/ci.md`](../docs/development/ci.md).

Start `release.yml` manually to open or refresh the Release Please pull request after `CI gate` passes for the exact `main` commit. Conventional commits of every allowed type update that pull request and `CHANGELOG.md`; the [commit type table](../docs/development/commits.md#types) lists each type's release effect. Merging it creates a **draft** GitHub Release and starts the publish fan-out. The final job publishes the draft, which creates the `vX.Y.Z` tag and then triggers the crates.io publication. The release process publishes:

- the Cargo workspace to crates.io;
- 11 npm packages: `@rom-weaver/cli`, its nine `@rom-weaver/<platform>` binaries, and the unscoped `rom-weaver` alias that depends on the launcher;
- the `rom-weaver` formula in `rom-weaver/homebrew-tap` for stable releases;
- the `rom-weaver` manifest in `rom-weaver/scoop-bucket` for stable releases;
- a `RomWeaver.RomWeaver` pull request to `microsoft/winget-pkgs` for stable releases;
- `ghcr.io/rom-weaver/rom-weaver-cli`;
- `ghcr.io/rom-weaver/rom-weaver-webapp`.

The npm packages include npm provenance, Cargo authenticates with crates.io's GitHub OIDC trusted publisher, and both container images include an SBOM plus signed SLSA build provenance. Publishers check the registry before writing, so reruns skip versions that already exist instead of failing halfway through a release.

<!-- START doctoc -->
## Table of contents

- [One-time repository setup](#one-time-repository-setup)
- [winget](#winget)
- [Cargo trusted publishing](#cargo-trusted-publishing)
- [npm trusted publishing](#npm-trusted-publishing)
- [Webapp hosting and the channel domains](#webapp-hosting-and-the-channel-domains)
- [Normal release flow](#normal-release-flow)
  - [How a prerelease differs](#how-a-prerelease-differs)
- [Retry a failed publication](#retry-a-failed-publication)
  - [Recover a draft that a retry skips](#recover-a-draft-that-a-retry-skips)
  - [Republish crates or images](#republish-crates-or-images)
- [Run the containers locally](#run-the-containers-locally)

<!-- END doctoc -->

## One-time repository setup

1. In GitHub Actions settings, allow workflows to read and write the repository and to create pull requests.
2. Add a fine-grained `RELEASE_PLEASE_TOKEN` Actions secret owned by the `rom-weaver` organization, limited to `rom-weaver/rom-weaver`, with Contents, Issues, and Pull requests read/write access. Release Please needs a non-`GITHUB_TOKEN` credential so its release pull requests trigger the required CI checks.
3. Require `CI gate`, `PR Title Lint`, `CLA Signed`, and `Release Notes Current` on `main`. Use squash merges so the validated pull request title is the commit subject that lands on `main`.
4. Enable **Immutable releases** in Settings → General. The fan-out is built for it: releases are created as drafts and published only after every asset is attached. Read the warning under [normal release flow](#normal-release-flow) before touching a draft by hand.
5. Create a fine-grained token owned by the `rom-weaver` organization, limited to `rom-weaver/homebrew-tap` and `rom-weaver/scoop-bucket`, with Contents read/write access. Store it as the `PACKAGE_MANAGER_TOKEN` Actions secret. Stable releases update `Formula/rom-weaver.rb` and `bucket/rom-weaver.json`; prereleases leave both repositories unchanged.

The tap and bucket repositories are public. The token must target the organization-owned repositories; a fine-grained token limited to the former personal repositories cannot push after the transfer.

## winget

`publish-winget` updates an existing package. It fails until the first version is merged into `microsoft/winget-pkgs`.

1. Create a classic personal access token with the `public_repo` scope. The token can push to every public repository its account can. Use a dedicated account with no write access to `rom-weaver` repositories. That account holds the `winget-pkgs` fork, which Komac creates on first use. A fine-grained token cannot open the pull request, because `microsoft/winget-pkgs` is outside its resource owner. Store the token as the `WINGET_TOKEN` Actions secret.
2. After the first stable release that carries the `rom-weaver-win32-<arch>-msvc.zip` assets, submit that version with [Komac](https://github.com/russellbanks/Komac). Set `VERSION` to the release version without the `v`:

   ```bash
   base="https://github.com/rom-weaver/rom-weaver/releases/download/v$VERSION"
   komac new RomWeaver.RomWeaver --version "$VERSION" \
     --publisher rom-weaver --publisher-url https://github.com/rom-weaver \
     --package-name rom-weaver --package-url https://rom-weaver.com \
     --moniker rom-weaver --license AGPL-3.0-or-later \
     --short-description "ROM patcher and toolkit CLI: apply or create BPS, IPS, UPS, xdelta, and PPF patches; convert CHD, RVZ, Z3DS, PBP, and ISO; identify ROMs; bake cheats; edit or convert saves. No telemetry." \
     --urls "$base/rom-weaver-win32-x64-msvc.zip" \
       "$base/rom-weaver-win32-ia32-msvc.zip" \
       "$base/rom-weaver-win32-arm64-msvc.zip"
   ```

3. At the prompts, pick `bin/rom-weaver.exe` as the portable nested installer and leave the command alias empty; winget names the command after the file. Choose **Edit** before submitting. Add `ArchiveBinariesDependOnPath: true` at the top level of the installer manifest, beside `NestedInstallerFiles`. The `rom-weaver.exe` binary finds its identify data relative to its own path. Without this field, winget starts the binary through a symlink in a separate `Links` directory.

In later versions, Komac rebuilds each `Installers` entry and keeps the top-level fields. A field placed inside an `Installers` entry is lost on the next update.

## Cargo trusted publishing

The workspace publishes six crates: `rom-weaver-core`, `rom-weaver-checksum`, `rom-weaver-containers`, `rom-weaver-patches`, `rom-weaver-save`, and `rom-weaver-cli`. All except `rom-weaver-save` are published and configured for trusted publishing. `rom-weaver-save` still needs the bootstrap publish below before the first release that contains it. Each crates.io publisher uses:

- repository: `rom-weaver/rom-weaver`;
- workflow: `cargo-publish.yml`;
- environment: empty.

crates.io requires a crate to be published once before its trusted publisher can be configured. If a new crate is added, publish its first version from the release pull request's final commit:

```bash
cargo login
mise run identify-data
cargo publish --locked --allow-dirty --package <crate>
```

Cargo checks the crate against its workspace dependencies on crates.io. A new crate MUST be published together with any unreleased workspace crate it needs. `rom-weaver-save` depends on `rom-weaver-core`, so its first publish names both:

```bash
cargo publish --locked --allow-dirty --package rom-weaver-core --package rom-weaver-save
```

Do not change the release pull request after this bootstrap publish. Configure the trusted publisher above, then merge. The automated Cargo job skips versions that already exist. Later releases use short-lived OIDC credentials and need no stored Cargo token.

## npm trusted publishing

Trusted publishing (OIDC) is enabled for all 11 npm packages, so publishing uses short-lived GitHub Actions credentials and no stored npm token.

The optional `NPM_BOOTSTRAP_TOKEN` secret remains available for a new package's first publication. Set `bootstrap: true` on only that package's publish matrix entry, publish it once, configure its trusted publisher, then remove the flag. Existing packages must continue through OIDC.

The publish jobs already meet the mechanical requirements - `id-token: write` is set, and the Node 24 toolchain ships npm 11.16.0, above the 11.5.1 minimum.

One caveat decides the configuration. npm validates the OIDC claim against the **calling** workflow's filename, and `release.yml` reaches the publisher through `workflow_call`, so npm sees `release.yml` rather than `npm-publish.yml`. Only one trusted publisher may be configured per package, so register:

- repository: `rom-weaver/rom-weaver`;
- workflow: `release.yml` (filename only, no path);
- environment: empty.

That covers the release path and the "re-run failed jobs" retry, both of which execute under `release.yml`. Direct dispatch of `npm-publish.yml` is not available because npm would see the wrong workflow name. See "Retry a failed publication".

The publish helper keeps its explicit `--provenance` flag; npm also generates provenance automatically for trusted publishing.

## Webapp hosting and the channel domains

The deploy job in `ci.yml` publishes the tested webapp to **Cloudflare Pages** with `wrangler pages deploy` (Direct Upload). Cloudflare does not build the project, so it needs no WASI SDK and consumes no Cloudflare build minutes.

Three permanent channels and one pull-request preview project use separate Cloudflare Pages origins. They are not subpaths of one site because OPFS, service-worker scope, and Cache Storage are all per-origin; a shared origin would let a nightly build read and corrupt production's OPFS state.

| Channel | Domain | Publishes on | Pages project |
| --- | --- | --- | --- |
| Production | `rom-weaver.com` | stable tag `vX.Y.Z` | `rom-weaver` |
| Beta | `beta.rom-weaver.com` | any release tag, stable or prerelease | `rom-weaver-beta` |
| Nightly | `nightly.rom-weaver.com` | every webapp or runtime push to `main`, and any release tag | `rom-weaver-nightly` |
| Preview | `pr-<n>.rom-weaver-preview.pages.dev` | every first-party pull-request commit | `rom-weaver-preview` |

The three permanent channels are a stability ladder, and a deploy refreshes its own channel **plus every less-stable one below it**. A stable release therefore publishes to production, beta *and* nightly; a prerelease publishes to beta and nightly. Without that cascade a quiet stretch on `main` would leave beta and nightly serving code older than production - the opposite of what their names promise, and useless for reproducing a release-day bug.

Production is CI-gated by construction: only a release pull request whose required checks are green can reach the draft-first fan-out, and its tag does not exist until the final job publishes the draft. After that pull request merges, the release workflow starts from the merged PR event rather than waiting for a duplicate full CI run on the merge commit. `workflow_dispatch` accepts a `deploy_channel` input to force one channel manually; that override deploys only the channel named and does not cascade.

Required repository secrets: `CLOUDFLARE_API_TOKEN` (needs **Account - Cloudflare Pages - Edit**, plus **Zone - DNS - Edit** to attach custom domains) and `CLOUDFLARE_ACCOUNT_ID`.

The optional `CLOUDFLARE_ZONE_ID` secret enables zone Cache Rules for immutable `/assets/*` and the exact published homepage, tool, and documentation routes. When it is set, the API token also needs **Zone - Cache Rules - Edit** and **Zone - Cache Purge - Purge** ([Cloudflare API permission](https://developers.cloudflare.com/api/resources/cache/methods/purge/)). The nightly deployment provisions all five rules for all three custom domains. Deploy nightly before manually deploying another channel for the first time.

Pages are static files that send `no-cache`, so browsers and the edge revalidate them. The page rules respect the origin browser TTL, so the zone default cannot extend it. Create the two hand-made zone URL Rewrite Rules before the first deployment ([rules](../docs/development/ci.md#markdown-for-page-urls)). They serve Markdown at page URLs. After each successful custom-domain deployment, CI purges only the published HTML and Markdown URLs; Cloudflare URL purges clear all Vary variants. Trailing-slash URLs of those routes are purged too. A fourth rule caches the offline copy's directory fetches for one hour. A fifth caches the Model Context Protocol (MCP) discovery documents for their one-hour `max-age`. Deploys do not purge them. Builds from before the revision query still fetch the plain URLs. Immutable assets are never purged. A purge failure fails the deployment step. Without the zone secret, CI skips rule provisioning and purging. Origin cache headers then remain authoritative. Pages preview domains have no zone rules.

The workflow creates its own Pages project on first run for a channel, so there is no manual bootstrap and no local `wrangler login` - which matters because `wrangler login` needs a localhost OAuth callback and cannot complete on a headless machine. An API token is the only credential this setup requires.

DNS lives in the same Cloudflare account, so adding a custom domain to a Pages project creates the record automatically. Unlike the previous GitHub Pages setup, records should stay **proxied** (orange) - Pages is Cloudflare-native, so there is no origin-certificate chicken-and-egg and TLS is issued automatically.

The webapp builds with a relative base (`base: "./"` in `vite.config.mjs`), so it works unchanged at an apex domain, a project subpath, or the Forgejo mirror.

One value is **not** relative: each weave schema's `$id` points at its public GitHub raw-content URL. The constants in `crates/rom-weaver-cli/src/weave_schema.rs` mirror those URLs, and unit tests assert that they match. Custom `$schema` values are preserved verbatim. A v1-to-v2 upgrade replaces the official v1 URL with the official v2 URL. Treat each new weave version as a new schema file. Never change an existing schema's identity.

Cloudflare Pages reads the generated `dist/_headers` file. It applies the COOP/COEP headers on the first response, blocks indexing outside production (in production, only the `.md` and `.schema.json` files send `X-Robots-Tag: noindex`, so they stay fetchable for LLMs but out of search results), caches content-hashed assets, and keeps the service worker revalidating. The service worker in `packages/rom-weaver-webapp/src/webapp/rom-weaver-service-worker.ts` remains the fallback for hosts that cannot set response headers and chooses the compatible COEP mode at runtime. Preserve and test both paths on Safari and iOS.

## Normal release flow

Land changes on `main` through squash-merged pull requests. Use a Conventional Commit title for the pull request, because that title becomes the commit Release Please reads.

Use `feat(scope): ...` for a minor release, `fix(scope): ...` for a patch, and `feat(scope)!: ...` (or a `BREAKING CHANGE:` footer) for a breaking release. Before 1.0, breaking changes bump the minor version. The [commit type table](../docs/development/commits.md#types) lists the other release effects.

Merging to `main` runs CI but does not open a release pull request. When you want to release, go to **Actions → Release → Run workflow** (branch `main`). The workflow waits for `CI gate` to pass in a push or manual `CI` run of that exact commit. If that job fails or is cancelled, no release pull request is opened. Otherwise the workflow creates or refreshes the release pull request. It then syncs the generated version metadata and captures the release screenshots.

A change merged to `main` after the release pull request opens fails the required `Release Notes Current` status. Re-dispatch the workflow to refresh the notes; **Update branch** does not. Never rebase the release branch, by hand or with **Update with rebase**. The status then passes without new notes.

After a Dependabot auto-merge, the status takes a minute or two to fail. Such a merge starts no CI run, so the Release workflow starts one.

The screenshot step reuses the `wasm-prod` artifact from that commit's CI run; if changed-path classification did not produce one, it rebuilds WASM from source and the run takes ~6.5 min longer.

The optional **Version to release as** input forces a specific version - the dispatch equivalent of a `Release-As:` footer. Leave it blank to let Release Please compute the bump from the commits.

Merging the release pull request creates a **draft** GitHub Release and runs every asset-producing publisher against that draft. The `publish-release` job publishes it, which is what creates the `vX.Y.Z` tag and in turn triggers the crates.io publish. The Homebrew, Scoop, and winget updates run after that, because the manifests they write point at release download URLs that do not resolve while the release is a draft. Follow progress under GitHub's **Actions → Release** page.

> **Never publish a draft release by hand, and never re-cut a version whose release was published.** Immutable releases are enabled, so publication cannot be undone: the release accepts no further assets *and permanently reserves its tag name*, even if the release is later deleted. v0.6.0 was lost exactly that way - it published before its assets were uploaded, every upload came back `HTTP 422`, and the version could never be re-cut. A failed fan-out leaves a draft. Follow [Retry a failed publication](#retry-a-failed-publication) to resume the original run.

### How a prerelease differs

Every publisher keys off one thing: whether the version contains a hyphen (`0.6.0-alpha.1` is a prerelease, `0.6.0` is not). Nothing else needs setting - a `Release-As: X.Y.Z-alpha.N` footer, or the same value in the dispatch's **Version to release as** input, is enough to route the whole pipeline.

| Target | Release `0.6.0` | Prerelease `0.6.0-alpha.1` |
| --- | --- | --- |
| Webapp | production, beta, and nightly | beta and nightly |
| npm dist-tag | `latest` | `beta` |
| Docker tags | `0.6.0`, `0.6`, `latest`, `beta`, `nightly` | `0.6.0-alpha.1`, `beta`, `nightly` |
| crates.io | published | published |

Docker also publishes a major series tag (`1`, `2`, ...), but **only from `1.0.0` on**. Pre-1.0 it is suppressed: a `0` tag would float across `0.5` -> `0.6`, and semver treats a pre-1.0 minor bump as breaking, so the tag would promise compatibility it cannot keep. It starts publishing itself once the first `1.0.0` ships. Before v1.0, Release Please treats breaking changes as minor bumps because `bump-minor-pre-major` is enabled.

When a stable release follows one or more prereleases, the release workflow folds all same-version prerelease entries into the stable `CHANGELOG.md` section and into the GitHub Release notes. The prerelease sections are removed from the canonical changelog to avoid listing the same changes twice; the individual prerelease GitHub Releases retain their own notes.

The rule exists because a prerelease that takes `latest` is effectively a shipped regression: `npm i @rom-weaver/cli` and `docker pull ghcr.io/rom-weaver/rom-weaver-cli` both resolve `latest` by default. Cargo needs no equivalent guard - crates.io has no dist-tags and Cargo will not resolve a prerelease unless a version request explicitly asks for one.

Note the npm dist-tag is derived from the **version field**, never from the `name@version` spec: several package names contain hyphens (`darwin-arm64`, `linux-x64-gnu`), and matching the spec would tag every platform package as a prerelease.

## Retry a failed publication

Run **Actions → Retry release**, enter the numeric run ID from the failed **Release** workflow URL, and start it. This reruns the failed jobs and their dependents while preserving successful jobs and the artifacts they produced. Do not choose **Re-run all jobs**: that needlessly repeats the native builds.

Because the release is still a draft, `publish-release` will not have run, so nothing is stamped immutable and the retry can still attach assets. A `publish-homebrew`, `publish-scoop`, or `publish-winget` failure is the exception: those run after the release is published, so the release itself is fine and rerunning the one job is the whole fix. From the CLI, set `FAILED_RUN_ID` to the numeric ID of the failed run, then use:

```bash
gh workflow run release-retry.yml -f run_id="$FAILED_RUN_ID"
```

If a retry still fails, inspect the failed job before changing release state. An already merged pull request cannot be merged again. Preserve the draft and original run while diagnosing the failure.

### Recover a draft that a retry skips

The `release` job can fail after it creates the draft. Its rerun then fails at **Require a release for the merged pull request**. Release Please has already labeled the pull request `autorelease: tagged`, so it does not return the draft again.

A manual Release run that was still waiting when the pull request merged can also create the draft. Check the other recent Release runs first. If one of them created it, let that run finish or retry its failed jobs, and leave this run failed.

Otherwise, check that the release is still a draft. Never do this for a published release. Then delete the draft, restore the label, and run **Retry release** again:

```bash
gh run list --workflow release.yml --limit 5
gh release view "v$VERSION" --json isDraft
gh release delete "v$VERSION"
gh pr edit "$RELEASE_PR" --remove-label 'autorelease: tagged' --add-label 'autorelease: pending'
```

### Republish crates or images

Manual `workflow_dispatch` remains available for Cargo and Docker, taking the version without a `v` prefix, such as `0.6.1`:

- Publish Cargo crates;
- Publish Docker images.

These dispatches check out `v<version>`, so they only work **after** the release has been published and the tag exists. While the release is still a draft, rerun the jobs from the original Release run instead. Registry checks make Cargo retries safe when a previous attempt published only some packages.

Re-run failed npm jobs from the original Release run. npm validates the calling workflow's filename, so the reusable publisher must run under the registered `release.yml` trusted publisher rather than through a direct dispatch.

## Run the containers locally

Build and run the CLI image:

```bash
docker build -t rom-weaver-cli .
docker run --rm rom-weaver-cli --help
```

Build and serve the webapp:

```bash
docker compose up --build
```

Open `http://localhost:8080`.
