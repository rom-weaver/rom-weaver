<p align="center">
  <a href="https://rom-weaver.com/apply-rom-patches">
    <picture>
      <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="packages/rom-weaver-webapp/design/readme-banner-mobile-dark.svg">
      <source media="(max-width: 600px)" srcset="packages/rom-weaver-webapp/design/readme-banner-mobile.svg">
      <source media="(prefers-color-scheme: dark)" srcset="packages/rom-weaver-webapp/design/readme-banner-dark.svg">
      <img src="packages/rom-weaver-webapp/design/readme-banner.svg" alt="rom-weaver — Your ROM workflow. One toolkit. Patch, Convert, Compress, Identify, Cheat, Edit saves, Play. rom-weaver.com." width="100%">
    </picture>
  </a>
</p>

[CHD to ISO](https://rom-weaver.com/docs/extract-chd) · [RVZ to ISO](https://rom-weaver.com/docs/convert-rvz-to-iso) · [ISO to CHD](https://rom-weaver.com/docs/convert-to-chd)

Your ROM workflow. One toolkit.

An open-source ROM, cheat, patch, and save toolkit for desktop browsers, supported mobile browsers, and CLI.

Drop in a compressed ROM and your patches, apply them in order, and recompress the result. One workflow, without unpacking each file by hand.

Files stay on your device. There are no uploads, accounts, or tracking. The webapp works offline once the browser's offline copy finishes downloading. That copy holds the app, built-in emulators, and any game-recognition lists you turn on. The CLI also works offline after you set it up.

<p>
  <a href="https://rom-weaver.com/apply-rom-patches"><img alt="Open the webapp" src="https://img.shields.io/badge/Open_the_webapp-d9690f?logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSJ3aGl0ZSIgc3Ryb2tlLXdpZHRoPSIyIiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxwYXRoIGQ9Ik0xNCAzaDd2N00yMSAzIDEwIDE0Ii8%2BPHBhdGggZD0iTTEwIDNINWEyIDIgMCAwIDAtMiAydjE0YTIgMiAwIDAgMCAyIDJoMTRhMiAyIDAgMCAwIDItMnYtNSIvPjwvc3ZnPg%3D%3D"></a>
  <a href="https://github.com/sponsors/brandonocasey"><img alt="Sponsor on GitHub" src="https://img.shields.io/badge/Sponsor_on_GitHub-365d82?logo=githubsponsors&amp;logoColor=white"></a>
  <a href="https://ko-fi.com/brandonocasey"><img alt="Support on Ko-fi" src="https://img.shields.io/badge/Support_on_Ko--fi-365d82?logo=kofi&amp;logoColor=white"></a>
  <a href="https://www.npmjs.com/package/rom-weaver"><img alt="npm version" src="https://img.shields.io/npm/v/rom-weaver?logo=npm&amp;logoColor=white&amp;label=npm&amp;color=d9690f"></a>
  <a href="https://crates.io/crates/rom-weaver-cli"><img alt="crates.io version" src="https://img.shields.io/crates/v/rom-weaver-cli?logo=rust&amp;logoColor=white&amp;label=crates.io&amp;color=d9690f"></a>
  <a href="https://github.com/orgs/rom-weaver/packages/container/package/rom-weaver-cli"><img alt="Container images on GitHub Container Registry" src="https://img.shields.io/badge/ghcr.io-rom--weaver-d9690f?logo=docker&amp;logoColor=white"></a>
  <a href="https://github.com/rom-weaver/homebrew-tap"><img alt="Homebrew tap" src="https://img.shields.io/badge/homebrew-rom--weaver%2Ftap-d9690f?logo=homebrew&amp;logoColor=white"></a>
  <a href="https://github.com/rom-weaver/rom-weaver/actions/workflows/ci.yml"><img alt="CI status" src="https://github.com/rom-weaver/rom-weaver/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/rom-weaver/rom-weaver/actions/workflows/ci.yml?query=event%3Aschedule"><img alt="Nightly native build status" src="https://img.shields.io/github/actions/workflow/status/rom-weaver/rom-weaver/ci.yml?branch=main&amp;event=schedule&amp;logo=githubactions&amp;logoColor=white&amp;label=Nightly&amp;color=365d82"></a>
  <a href="package.json"><img alt="Node.js 22 or newer" src="https://img.shields.io/badge/Node.js-22%2B-365d82?logo=nodedotjs&amp;logoColor=white"></a>
  <a href=".config/mise.toml"><img alt="Rust 1.97.1" src="https://img.shields.io/badge/Rust-1.97.1-2c323b?logo=rust&amp;logoColor=white"></a>
  <a href="LICENSE"><img alt="AGPL-3.0-or-later license" src="https://img.shields.io/badge/license-AGPL--3.0--or--later-365d82"></a>
</p>

**[Try the two-patch demo in your browser](https://rom-weaver.com/apply-rom-patches?guide=apply-sample)**. The demo loads a tiny homebrew (free, community-made) ROM and both patches for you. Choose **Apply & download** to get the patched ROM.

<!-- apply-video:start -->
Apply two sample patches, test the result in the browser, and download it as 7z.

<https://github.com/user-attachments/assets/9a515e5a-3623-461e-9ba0-43d08c5899da>
<!-- apply-video:end -->

<details>
<summary>Table of Contents</summary>

<!-- START doctoc -->

- [Install](#install)
- [Webapp](#webapp)
- [Self-hosting](#self-hosting)
- [CLI](#cli)
- [Why](#why)
- [Performance](#performance)
- [Features](#features)
- [Notices](#notices)
- [Screenshots](#screenshots)
- [Documentation](#documentation)
- [Contributing and support](#contributing-and-support)
- [License](#license)

<!-- END doctoc -->

</details>

## Install

Choose the [webapp](#webapp), [self-hosting](#self-hosting), or [CLI](#cli) path below.

## Webapp

Open [rom-weaver.com/apply-rom-patches](https://rom-weaver.com/apply-rom-patches). Add your ROM and patches, then download the result. Files are processed on your device. No install or account is needed.

For offline use, wait for the offline copy to finish downloading. It is on by default and saves the app and every built-in emulator on your device. Turn on any extra game-recognition lists you want. Files loaded from web links still need a connection. See [offline behavior](docs/explanation/local-first.md#offline) and [privacy](docs/legal/privacy.md).

Start with [your first patch](docs/tutorials/first-patch.md) to practice on supplied homebrew (free, community-made) test files. For your own files:

- [Apply a BPS, IPS, UPS, or xdelta patch](docs/how-to/apply-rom-patches.md).
- [Compare ROM compression formats](docs/explanation/compression-formats.md).
- [Identify a ROM by checksum](docs/how-to/identify-roms-browser.md).

Use the [task chooser](docs/README.md#choose-a-task) for the other browser workflows.

## Self-hosting

Use the published Docker image or static release archive. The [self-hosting guide](docs/hosting/self-hosting.md) covers both, including HTTPS, reverse proxies, and subpaths.

## CLI

macOS or Linux with Homebrew:

```bash
brew install rom-weaver/tap/rom-weaver
```

macOS or Linux without Homebrew:

```bash
curl -fsSL https://rom-weaver.com/install.sh | sh
```

Any [supported platform](docs/how-to/install-cli.md#what-each-method-installs) with Node.js 22 or newer:

```bash
npm install --global rom-weaver
```

Then run `rom-weaver --version` and try [your first apply](./docs/tutorials/cli-first-weave.md).

The install script checks that the download was genuinely built by this project's official release workflow and refuses any binary that fails. If that check cannot run, it warns you and continues; see [Verify a download](docs/how-to/verify-downloads.md).

<a name="build-from-source"></a>

[Install the CLI](./docs/how-to/install-cli.md) covers Windows (Scoop and PowerShell), Docker, mise, cargo-binstall, and install options. It also lists the supported systems and covers shell completions, updating, removing, and building from source.

Release binaries include the game-recognition and cheat databases built in, which `identify` and cheat baking read.

Hitting `Permission denied`? See [File permissions](./docs/reference/cli.md#file-permissions).

The [development guide](./docs/development/development.md) covers the full toolchain setup, webapp builds, and tests.

## Why

A patch job can require unpacking files, applying several patches in order, checking file fingerprints (checksums), and recompressing the result. rom-weaver runs those steps together and can save the recipe as a single weave file.

[Browser and CLI](docs/explanation/browser-and-cli.md) explains the two interfaces. [Comparison with similar tools](docs/explanation/comparisons.md) covers alternatives.

## Performance

The [performance guide](docs/development/performance.md) records measured compression and extraction times, output sizes, hardware, and test settings. Results vary by format and input; some compression cases are slower than the reference tool.

The CLI and browser share one Rust engine. Browser workers and storage add costs, so native timings do not predict browser performance.

## Features

- **Apply and create patches.** IPS, BPS, UPS, PPF, RUP, xdelta, and more. Chain compatible patches in order and save them as a weave (a packaged patch recipe).
- **Open archives directly.** Read ROMs and patches inside ZIP, 7z, RAR, and nested archives. Extract many archive formats (including TAR, Gzip, XZ, and Zstandard), and create ZIP and 7z.
- **Convert game images.** Extract and create GameCube/Wii RVZ, CD/DVD CHD, 3DS Z3DS, PSP CSO, PS2 ZSO, and PS1 PBP. Extract Wii WBFS (the CLI also creates WBFS), and read GameCube/Wii GCZ, WIA, and more. See [format limits](docs/reference/formats.md#container-and-compression-formats) and [benchmarks](#performance).
- **Identify and verify ROMs.** Match digital fingerprints (checksums) to known games, regions, and revisions. Compare fingerprints and check patch requirements.
- **Handle old dump differences.** Handle extra copier headers (extra bytes added by old backup devices) and different Nintendo 64 byte orders (how N64 files store their bytes). Optionally repair internal ROM header fields.
- **Bake in cheats.** Apply supported cheat codes that permanently edit the game file, or turn them into patches. Live-memory codes (codes that only work while playing in an emulator) cannot be baked in.
- **Try the result.** Play supported games in your browser with EmulatorJS. Import and export emulator saves.
- **Reuse patch weaves.** Preserve patches, order, choices, and ROM checksums. Patch-only weaves omit the ROM, so each player supplies their own matching original.
- **Trim ROMs and edit saves.** Remove unused filler bytes at the end of supported ROMs, edit supported saves, and generate saves within [game-specific limits](docs/reference/save-editor.md#save-generation). Both run in the browser by default.
- **Undo patches.** Reverse PlayStation PPF3 patches that include built-in undo data.
- **Automate or self-host.** CLI scripts, JSON output, and your own webapp hosting. Both interfaces share one Rust engine.

The [plain-language feature map](docs/reference/features.md) links every feature to its browser or CLI guide. Exact limits live in the [format tables](docs/reference/formats.md), [cheat reference](docs/reference/cheat-database.md), and [save reference](docs/reference/save-editor.md).

## Notices

### Beta status

rom-weaver is beta software and follows Semantic Versioning, but until v1.0, breaking changes may still happen between minor releases. Patching, compressing, extracting, and creating weaves are covered by automated tests. Hands-on testing happens on macOS and Linux. Windows has hosted CI but much less real-world use. Expect rougher edges there, and please report anything Windows-specific. If you rely on the APIs or CLI flags, note that those interfaces may still change as the project heads toward v1.0.

In the browser, the Save Editor shows a **Beta** badge. It needs no setting to turn on. The badge marks it as newer and more likely to change than the other tools. The [save reference](docs/reference/save-editor.md) lists its current limits.

The `rom-weaver-core`, `-checksum`, `-containers`, `-patches`, and `-save` crates are published to crates.io only so `rom-weaver-cli` can use them. The CLI and the webapp are the supported interfaces; using those crates as libraries in another project is not supported.

### First complete public release

v0.7.2 was the first complete public release. The changelog and the git history go back further, but v0.6.0 through v0.7.1 failed partway through the release pipeline or were only partially published. v0.7.1 completed most of the pipeline, but it still missed the crates.io CLI package, shipped a broken unscoped npm launcher, and built the static webapp archive with mismatched release metadata. Starting with v0.7.2, all public install methods were intended to work together. Install commands above resolve the current release unless you explicitly pin a version.

### LLM-assisted development

I am a full-time software engineer, and I build rom-weaver in my spare time. Claude and ChatGPT are used during development for brainstorming, implementation, debugging, and review. I make the engineering decisions and review and test the resulting work myself. The goal is high-quality, dependable software, but AI-assisted code may still need extra scrutiny.

### Translations

Localized translations are early and may be entirely wrong in places. Manual edits and corrections are welcome.

## Screenshots

[Screenshot inventory and capture instructions.](./docs/development/screenshots.md)

<table>
  <thead>
    <tr>
      <th scope="col">Name</th>
      <th scope="col">Screenshot</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Desktop: Apply with two ordered patches</td>
      <td>
        <picture>
          <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="docs/screenshots/apply-page-desktop-dark.avif">
          <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/apply-page-desktop-dark.webp">
          <source type="image/avif" srcset="docs/screenshots/apply-page-desktop-light.avif">
          <img src="docs/screenshots/apply-page-desktop-light.webp" alt="The whole Apply screen with a sample ROM and two ordered patches on desktop">
        </picture>
      </td>
    </tr>
    <tr>
      <td>Mobile: Apply with two ordered patches</td>
      <td align="center">
        <picture>
          <source media="(prefers-color-scheme: dark)" type="image/avif" srcset="docs/screenshots/apply-page-mobile-dark.avif">
          <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/apply-page-mobile-dark.webp">
          <source type="image/avif" srcset="docs/screenshots/apply-page-mobile-light.avif">
          <img src="docs/screenshots/apply-page-mobile-light.webp" alt="The whole Apply screen with a sample ROM and two ordered patches on mobile" width="390">
        </picture>
      </td>
    </tr>
    <tr>
      <td>Desktop: ordered patch stack</td>
      <td>
        <picture>
          <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/apply-patches-desktop-dark.webp">
          <img src="docs/screenshots/apply-patches-desktop-light.webp" alt="Focused Apply patch stack with two ordered sample patches on desktop">
        </picture>
      </td>
    </tr>
    <tr>
      <td>Desktop: create output</td>
      <td>
        <picture>
          <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/create-output-desktop-dark.webp">
          <img src="docs/screenshots/create-output-desktop-light.webp" alt="Focused Create output card with BPS selected on desktop">
        </picture>
      </td>
    </tr>
    <tr>
      <td>Mobile: Original and Modified</td>
      <td align="center">
        <picture>
          <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/create-inputs-mobile-dark.webp">
          <img src="docs/screenshots/create-inputs-mobile-light.webp" alt="Focused Create Original and Modified cards on mobile" width="390">
        </picture>
      </td>
    </tr>
    <tr>
      <td>Mobile: weave output options</td>
      <td align="center">
        <picture>
          <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/bundle-output-mobile-dark.webp">
          <img src="docs/screenshots/bundle-output-mobile-light.webp" alt="Focused patch-only weave controls on mobile" width="390">
        </picture>
      </td>
    </tr>
    <tr>
      <td>Desktop: home page</td>
      <td>
        <img src="docs/screenshots/checksum-home-light.webp" alt="The home page with its tool shortcuts and install command on desktop">
      </td>
    </tr>
    <tr>
      <td>Desktop: add cheats</td>
      <td>
        <img src="docs/screenshots/cheat-create-cheats-desktop-light.webp" alt="The Add cheats dialog listing two practice ROM cheats on desktop">
      </td>
    </tr>
  </tbody>
</table>

## Documentation

Start with the browser-first [documentation home](https://rom-weaver.com/docs) or the repository [documentation index](./docs/README.md). Both link to the task chooser, feature map, guided samples, and [FAQ](./docs/faq.md). CLI, deployment, integration, development, architecture, and format references have their own pages.

## Contributing and support

If rom-weaver saved you time, a GitHub star helps others find it. [Buy me a coffee](https://ko-fi.com/brandonocasey) or [sponsor my work](https://github.com/sponsors/brandonocasey). Both help me test patches and maintain format support.

Publish patches? [Add an Apply button to your release](https://rom-weaver.com/docs/webapp-integration#add-an-apply-button) so players can load your patches in order. They supply their own ROM.

Bug reports and contributions are welcome. Read the [contribution guide](CONTRIBUTING.md) and [code of conduct](https://github.com/rom-weaver/rom-weaver?tab=coc-ov-file#readme) before submitting a change. Because rom-weaver is dual-licensed, code and docs changes need a one-time [Contributor License Agreement](CLA.md) signature. The `CLA Signed` check asks for it on your first pull request.

One signature covers every repository in the [`rom-weaver` organization](https://github.com/rom-weaver) whose contribution process references the agreement. You keep the copyright in your work. Report suspected vulnerabilities through GitHub's private reporting form in the [security policy](.github/SECURITY.md).

## License

Copyright © Brandon Casey and rom-weaver contributors

The public distribution is licensed under [AGPL-3.0-or-later](LICENSE). [Commercial licensing](COMMERCIAL.md) is also available for first-party rom-weaver code. Bundled third-party components retain their own licenses. Release builds include a generated [combined attribution and license inventory](https://rom-weaver.com/NOTICE) and corresponding license texts. Those third-party terms continue to apply under every rom-weaver licensing option.
