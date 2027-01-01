# Install the CLI

Install the `rom-weaver` CLI on macOS, Linux, or Windows with one command, then check that it runs. Every method installs the same program.

<!-- START doctoc -->
## Table of contents

- [Pick your install command](#pick-your-install-command)
- [Homebrew (macOS arm64/Intel, Linux arm64/x86-64)](#homebrew-macos-arm64intel-linux-arm64x86-64)
- [Scoop (Windows)](#scoop-windows)
- [Install script (macOS, Linux)](#install-script-macos-linux)
- [Install script (Windows)](#install-script-windows)
- [npm](#npm)
- [cargo-binstall](#cargo-binstall)
- [mise](#mise)
- [Run in Docker](#run-in-docker)
- [Source install](#source-install)
  - [Install the data without a network](#install-the-data-without-a-network)
- [What each method installs](#what-each-method-installs)
- [Install shell completions](#install-shell-completions)
- [Update or remove](#update-or-remove)
- [Development checkout](#development-checkout)

<!-- END doctoc -->


## Pick your install command

**macOS or Linux with Homebrew:**

```bash
brew install rom-weaver/tap/rom-weaver
```

**macOS or Linux without Homebrew:**

```bash
curl -fsSL https://rom-weaver.com/install.sh | sh
```

**Windows with Scoop:**

```powershell
scoop bucket add rom-weaver https://github.com/rom-weaver/scoop-bucket
scoop install rom-weaver
```

**Windows without Scoop:**

```powershell
irm https://raw.githubusercontent.com/rom-weaver/rom-weaver/main/install.ps1 | iex
```

**Any [supported platform](#what-each-method-installs) with Node.js 22 or newer:**

```bash
npm install --global rom-weaver
```

Check that it works, then run your [first apply](../tutorials/cli-first-weave.md#first-apply):

```bash
rom-weaver --version
```

You can also use [Docker](#run-in-docker), [mise](#mise), [cargo-binstall](#cargo-binstall), or [build from source](#source-install). [What each method installs](#prebuilt-install) covers system requirements, man pages, and data.

## Homebrew (macOS arm64/Intel, Linux arm64/x86-64)

```bash
brew install rom-weaver/tap/rom-weaver
```

## Scoop (Windows)

```powershell
scoop bucket add rom-weaver https://github.com/rom-weaver/scoop-bucket
scoop install rom-weaver
```

Scoop stores the command manual pages under the app directory's `docs\man` folder. Find that directory with `scoop prefix rom-weaver`.

## Install script (macOS, Linux)

```bash
curl -fsSL https://rom-weaver.com/install.sh | sh
```

The script installs the latest release to `~/.local/bin`, with man pages and shell completions in the standard per-user folders. In a shell that does not accept this line, wrap it: `sh -c 'curl -fsSL https://rom-weaver.com/install.sh | sh'`.

It automatically checks that the download came from an official ROM Weaver build and refuses a binary that fails. If the check cannot reach GitHub, it warns and continues. [Verify a download](verify-downloads.md) shows how to run the check yourself.

Put options directly before `sh`. Putting them before `curl` never passes them to the script, so it installs the latest release with no warning:

```bash
curl -fsSL https://rom-weaver.com/install.sh | ROM_WEAVER_VERSION=X.Y.Z sh
```

| Option | What it does |
| --- | --- |
| `ROM_WEAVER_VERSION=X.Y.Z` | Installs that release. |
| `ROM_WEAVER_INSTALL_DIR="$HOME/bin"` | Installs to another folder. |
| `ROM_WEAVER_WITH_EMULATOR=1` | Also installs the [emulator runtime](test-roms-cli.md) for `rom-weaver test`. |
| `ROM_WEAVER_REQUIRE_ATTESTATION=1` | Stops when the official-build check cannot run. |
| `ROM_WEAVER_SKIP_ATTESTATION=1` | Skips the official-build check. Use only if you trust the download and the check is blocking a needed install. |
| `ROM_WEAVER_MAN_DIR` | Changes the command manual page folder, `~/.local/share/man/man1`. |
| `ROM_WEAVER_BASH_COMPLETION_DIR`, `ROM_WEAVER_ZSH_COMPLETION_DIR`, `ROM_WEAVER_FISH_COMPLETION_DIR`, `ROM_WEAVER_ELVISH_COMPLETION_DIR` | Change the Tab autocomplete folder for that shell. |

A downloaded copy lists them all with `sh install.sh --help`.

The script also checks the data and documentation archives. It skips data that fails and carries on. If the documentation fails, it stops there, with the binary already installed. For an older release without built-in databases, it downloads them, which needs `brotli` on `PATH`.

## Install script (Windows)

The PowerShell equivalent installs to `%LOCALAPPDATA%\rom-weaver\bin`. It supports `ROM_WEAVER_VERSION`, `ROM_WEAVER_INSTALL_DIR`, `ROM_WEAVER_SKIP_ATTESTATION`, and `ROM_WEAVER_REQUIRE_ATTESTATION`, and runs the same checks. The binary has the game-identify and cheat databases built in. Older releases without built-in databases download them separately, which needs `brotli` on `PATH`. Set `$env:ROM_WEAVER_WITH_EMULATOR = '1'` to install the [emulator runtime](test-roms-cli.md) too. Command manual pages go under `docs\man`, and the PowerShell Tab autocomplete script goes under `completions`.

```powershell
irm https://raw.githubusercontent.com/rom-weaver/rom-weaver/main/install.ps1 | iex
```

Set variables in the session before you run it. To install one release:

```powershell
$env:ROM_WEAVER_VERSION = 'X.Y.Z'
irm https://raw.githubusercontent.com/rom-weaver/rom-weaver/main/install.ps1 | iex
Remove-Item Env:ROM_WEAVER_VERSION
```

## npm

Covers every supported platform in one package. Needs Node.js 22 or newer. On macOS and Linux, a global install also adds command manual pages. A local install keeps them under the package's `docs/man` directory.

```bash
npm install --global rom-weaver
```

Run `rom-weaver` once without installing it globally, or add `@rom-weaver/cli` as a project dev dependency:

```bash
npx rom-weaver probe --input game.iso
npm install --save-dev @rom-weaver/cli
```

## cargo-binstall

Fetches the released binary instead of compiling from source, which `cargo install rom-weaver-cli` would otherwise do.

```bash
cargo binstall rom-weaver-cli
```

`cargo-binstall` installs only the executable. The identify database and cheat shards are built into it; install the manpages after:

```bash
rom-weaver man --install
```

With a release binary, `rom-weaver setup` reports the built-in data and downloads nothing; `--force` installs a separate per-user copy.

## mise

Manages the CLI per project in `mise.toml` and verifies the release's GitHub artifact attestations on install. [Install mise](https://mise.jdx.dev/installing-mise.html) first. The `minimum_release_age=0s` option lets new releases resolve immediately on release day; omit it if you prefer mise's default release-age delay.

```bash
mise use 'github:rom-weaver/rom-weaver[minimum_release_age=0s]'
```

The generic GitHub backend installs only one release asset. The identify and cheat databases are built into it; install the generated manpages after it finishes:

```bash
rom-weaver man --install
```

## Run in Docker

A Linux CLI image is published for each release. It carries its own runtime, so nothing but Docker is required:

```bash
docker run --rm \
  --user "$(id -u):$(id -g)" \
  --volume "$PWD:/work" \
  ghcr.io/rom-weaver/rom-weaver-cli:latest \
  probe --input /work/game.iso
```

The image's working directory is `/work`; mount the directory holding your ROMs there and pass paths under `/work`. Arguments after the image name go straight to `rom-weaver`, so `--help` and every subcommand work unchanged. The generated manpages are present under `/usr/local/share/man/man1`; the image has no `man(1)` program, so use the [CLI reference](../reference/cli.md) or copy a page out with `docker cp`.

`--user "$(id -u):$(id -g)"` keeps output files owned by your normal user account on your computer. Without that flag, the container runs as an isolated container account (`uid 65532`). The container may lack permission to read your ROMs, and any files it writes end up owned by a user ID your computer does not recognize. `rom-weaver` needs no user config file, and the image already includes its databases, so normal commands need no container home folder.

The image contains only the `rom-weaver` tool, its runtime libraries, databases, and manual pages—there is no interactive shell inside. `--entrypoint sh` cannot start a shell in this image.

Mount read-only sources with `:ro` and give writes their own destination:

```bash
docker run --rm \
  --user "$(id -u):$(id -g)" \
  --volume "$HOME/roms:/work/in:ro" \
  --volume "$PWD/out:/work/out" \
  ghcr.io/rom-weaver/rom-weaver-cli:latest \
  patch apply --input /work/in/game.sfc --patch /work/in/hack.bps --output /work/out/patched.sfc
```

Tags follow the release: `latest`, the exact version (`X.Y.Z`), and the minor series (`X.Y`). Stable releases also receive a major-series tag once the project reaches 1.0. Prereleases publish under `beta` instead of `latest`. The image is built for `linux/amd64` and `linux/arm64`; Docker selects the native variant on Apple Silicon and other arm64 hosts.

## Source install

Build from source only when no release binary fits your system, or to try unreleased changes. This requires Rust 1.95, CMake, Clang, and a native compiler toolchain.

```bash
git clone https://github.com/rom-weaver/rom-weaver.git
cd rom-weaver
cargo install --path crates/rom-weaver-cli --locked
rom-weaver --version
```

Cargo installs the executable only. Install the generated manpages after it finishes:

```bash
rom-weaver man --install
```

Install the identify and cheat databases:

```bash
rom-weaver setup
```

`setup` downloads them from the matching GitHub release, so a source build of an unreleased commit has no data to fetch. Build the data locally in that case with `node scripts/ensure-identify-data.mjs`; see [Identify data](../development/identify-data.md).

### Install the data without a network

For a machine that cannot reach GitHub, download `rom-weaver-identify-data.tar.br` on one that can. Get it from the [release page](https://github.com/rom-weaver/rom-weaver/releases). Copy it across, then point `setup` at it:

```bash
rom-weaver setup --from rom-weaver-identify-data.tar.br
```

One archive serves as many machines as you like. Use the archive built for the version you installed; `setup` verifies the packs against the archive's own index. It does not compare the archive's release version with the CLI version.

<a id="prebuilt-install"></a>

## What each method installs

Every method here installs a binary built for the release: macOS arm64 and x86-64; Linux x86-64 GNU plus x86-64, arm64, and i686 musl; and Windows arm64, x86-64, and x86.

The macOS builds need macOS 11 or later. On Linux, the install script, Homebrew, npm, and the static `musl` archives on the [release page](https://github.com/rom-weaver/rom-weaver/releases) bundle what they need and work on almost any Linux system. Pick the `x86-64 GNU` archive only if you specifically need a system-linked build on a newer Linux with `glibc` 2.39 or later.

Release binaries have the identify and cheat databases built in. Some install methods deliver only the executable, so `rom-weaver man --install` adds the manpages. A source build has no built-in data and needs `rom-weaver setup`.

`identify` and cheat baking read that data; other operations can also use it for title lookup and weave checks. Raw cheat codes supplied with `--code` do not need the database.

| Method | Manpages | Identify and cheat data |
| --- | --- | --- |
| Homebrew | included | included |
| Scoop | included | included |
| Install script (macOS, Linux) | included | included |
| Install script (Windows) | included | included |
| npm | included | included |
| Docker | included | included |
| Release archive, by hand | `rom-weaver man --install` | included |
| cargo-binstall | `rom-weaver man --install` | included |
| mise | `rom-weaver man --install` | included |
| `cargo install` (source) | `rom-weaver man --install` | `rom-weaver setup` |

Cargo, cargo-binstall, and mise install the executable only; run `rom-weaver man --install` after any of them. [Man pages](../reference/cli.md#man-pages) lists where each install method puts the pages. See [Install shell completions](#install-shell-completions) for completion files.

## Install shell completions

Set up Tab autocomplete for `rom-weaver` commands.

The Homebrew and script installers already save completion files for you. On Windows and for zsh, you also need to load them in your profile as shown below. The `@rom-weaver/cli` npm package includes them under `docs/completions`. For other install methods, save the script for your shell where it looks for completions, then open a new terminal:

```bash
# bash
mkdir -p ~/.local/share/bash-completion/completions
rom-weaver completions bash > ~/.local/share/bash-completion/completions/rom-weaver

# zsh
mkdir -p ~/.zfunc
rom-weaver completions zsh > ~/.zfunc/_rom-weaver

# fish
mkdir -p ~/.config/fish/completions
rom-weaver completions fish > ~/.config/fish/completions/rom-weaver.fish
```

`bash`, `zsh`, `fish`, `powershell`, and `elvish` are supported.

Zsh only loads completion files from `~/.zfunc` if that folder is in `fpath` before autocomplete starts. Add `fpath=(~/.zfunc $fpath)` to `~/.zshrc`, above the `compinit` line. Do this even if you used the install script.

The Windows install script saves the PowerShell completion but does not load it. Add this line to your PowerShell profile, the file `$PROFILE` names. Use your own folder if you set `ROM_WEAVER_INSTALL_DIR`:

```powershell
. "$env:LOCALAPPDATA\rom-weaver\bin\completions\rom-weaver.ps1"
```

With another install method on PowerShell, save the script yourself. Then add the line `. "$HOME\rom-weaver.ps1"` to the file `$PROFILE` names:

```powershell
rom-weaver completions powershell > "$HOME\rom-weaver.ps1"
```

## Update or remove

Use the method you installed with:

| Method | Update | Remove |
| --- | --- | --- |
| Homebrew | `brew upgrade rom-weaver` | `brew uninstall rom-weaver` |
| Scoop | `scoop update rom-weaver` | `scoop uninstall rom-weaver` |
| Install scripts | Run the script again | Delete the files listed below |
| npm | `npm install --global rom-weaver@latest` | `npm uninstall --global rom-weaver` |
| cargo-binstall | `cargo binstall rom-weaver-cli` | `cargo uninstall rom-weaver-cli` |
| mise | `mise upgrade github:rom-weaver/rom-weaver` | `mise unuse github:rom-weaver/rom-weaver` |
| `cargo install` (source) | `git pull`, then `cargo install` again | `cargo uninstall rom-weaver-cli` |
| Docker | `docker pull ghcr.io/rom-weaver/rom-weaver-cli:latest` | `docker rmi ghcr.io/rom-weaver/rom-weaver-cli:latest` |

After you update a method that ships only the executable, refresh the manpages with `rom-weaver man --install`. A source build also needs `rom-weaver setup --force` to refresh the databases.

The macOS and Linux install script writes these files. If you set one of its `ROM_WEAVER_` folder variables, look in that folder instead:

- `~/.local/bin/rom-weaver`, and the data license (or an older release's databases) in `~/.local/bin/share/rom-weaver`
- `rom-weaver.1` and `rom-weaver-*.1` in `~/.local/share/man/man1`
- `~/.local/share/bash-completion/completions/rom-weaver`
- `~/.zfunc/_rom-weaver`
- `~/.config/fish/completions/rom-weaver.fish`
- `~/.config/elvish/lib/rom-weaver.elv`

The Windows script keeps everything in `%LOCALAPPDATA%\rom-weaver\bin`. Delete that folder and remove it from your user `Path`. Also remove the completion line from `$PROFILE`.

`rom-weaver setup`, `database`, and `emulator install` also save per-user data that no package manager removes. Delete that folder as well:

- Linux: `~/.local/share/rom-weaver`, or `$XDG_DATA_HOME/rom-weaver`
- macOS: `~/Library/Application Support/rom-weaver`
- Windows: `%APPDATA%\rom-weaver`

## Development checkout

For a development checkout, follow the [development guide](../development/development.md) and use `cargo run -p rom-weaver-cli --bin rom-weaver --` in place of `rom-weaver`.

Installed? Run your [first apply](../tutorials/cli-first-weave.md#first-apply), then continue with the task guides or the [CLI reference](../reference/cli.md).
