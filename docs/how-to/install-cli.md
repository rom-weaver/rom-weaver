# Install the CLI

Every way to install the rom-weaver CLI: package managers, verified install scripts, npm, and Docker. Building from source is the fallback.

Each method installs the same `rom-weaver` CLI; pick the one that fits your machine and move on to your [first apply](../tutorials/cli-first-weave.md#first-apply).

<!-- START doctoc -->
## Table of contents

- [Prebuilt install](#prebuilt-install)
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
- [Install shell completions](#install-shell-completions)
- [Update or remove](#update-or-remove)
- [Development checkout](#development-checkout)

<!-- END doctoc -->


## Prebuilt install

Every method here installs a binary built for the release: macOS arm64 and x86-64; Linux x86-64 GNU plus x86-64, arm64, and i686 musl; and Windows arm64, x86-64, and x86.

The macOS builds need macOS 11 or later. The install script, Homebrew, and npm use the static musl builds on Linux, which need no particular C library. The x86-64 GNU archive on the [release page](https://github.com/rom-weaver/rom-weaver/releases) needs glibc 2.39 or later.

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

## Homebrew (macOS arm64/Intel, Linux arm64/x86-64)

```bash
brew install rom-weaver/tap/rom-weaver
```

## Scoop (Windows)

```powershell
scoop bucket add rom-weaver https://github.com/rom-weaver/scoop-bucket
scoop install rom-weaver
```

Scoop stores the generated manpages under the app directory's `docs\man` folder. Find that directory with `scoop prefix rom-weaver`; Windows has no standard manpath.

## Install script (macOS, Linux)

Downloads the latest release to `~/.local/bin` and checks its build provenance, refusing a binary that definitely fails the check. If the check cannot run, it warns and continues unless `ROM_WEAVER_REQUIRE_ATTESTATION=1` is set. Set `ROM_WEAVER_INSTALL_DIR` to choose another directory, or `ROM_WEAVER_VERSION` to install a specific release. See [Verify a download](verify-downloads.md) to run that check yourself or change how strict it is.

The script also checks the identify-data and documentation archives before extracting them. If the identify data fails the check, the script skips it and carries on. If the documentation archive fails, the script stops there, with the binary already installed. The binary has the identify and cheat databases built in. For an older release that lacks them, the script also downloads them. That download needs `brotli` on `PATH`.

The script also installs manpages under `~/.local/share/man/man1` and completions under the standard per-user shell directories. To change those places, set `ROM_WEAVER_MAN_DIR`, `ROM_WEAVER_BASH_COMPLETION_DIR`, `ROM_WEAVER_ZSH_COMPLETION_DIR`, `ROM_WEAVER_FISH_COMPLETION_DIR`, or `ROM_WEAVER_ELVISH_COMPLETION_DIR`.

```bash
sh -c 'curl -fsSL \
  https://rom-weaver.com/install.sh | sh'
```

The outer `sh -c` runs the command with POSIX shell syntax.

Put any variable directly before the second `sh`. Before `curl`, the variable never reaches the script. The script then installs the latest release without a message. To install one release into another folder:

```bash
sh -c 'curl -fsSL \
  https://rom-weaver.com/install.sh |
  ROM_WEAVER_VERSION=X.Y.Z ROM_WEAVER_INSTALL_DIR="$HOME/bin" sh'
```

A downloaded copy lists its variables with `sh install.sh --help`.

To install the [emulator runtime](test-roms-cli.md) for `rom-weaver test` in the same run, set `ROM_WEAVER_WITH_EMULATOR=1`:

```bash
sh -c 'curl -fsSL \
  https://rom-weaver.com/install.sh | ROM_WEAVER_WITH_EMULATOR=1 sh'
```

## Install script (Windows)

The PowerShell equivalent, installing to `%LOCALAPPDATA%\rom-weaver\bin`. It reads `ROM_WEAVER_VERSION`, `ROM_WEAVER_INSTALL_DIR`, `ROM_WEAVER_SKIP_ATTESTATION`, and `ROM_WEAVER_REQUIRE_ATTESTATION`, and runs the same checks. The binary has the identify and cheat databases built in. For an older release that lacks them, the script downloads them. That needs `brotli` on `PATH`. Set `$env:ROM_WEAVER_WITH_EMULATOR = '1'` to install the [emulator runtime](test-roms-cli.md) too. Manpages go under `docs\man` (Windows has no standard manpath), and PowerShell completion goes under `completions`.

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

The only channel covering every supported target at once. Needs Node.js 22+. The unscoped `rom-weaver` package points at the `@rom-weaver/cli` launcher, whose binary arrives through a platform-specific optional dependency, so only your platform's binary is downloaded.

Global installs of either package install the generated manpages on Unix. A local npm install keeps the pages under the package's `docs/man` directory.

```bash
npm install --global rom-weaver
```

Use the scoped launcher directly for a one-off run, or as a dev dependency for a repository's scripts:

```bash
npx @rom-weaver/cli probe --input game.iso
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

`--user "$(id -u):$(id -g)"` is what makes the output usable. Bind-mounted files keep their host ownership. Without that flag, the container runs as the base image's `nonroot` user (uid 65532). The container may refuse permission to read your files, and anything it writes ends up owned by a uid that does not exist on the host. rom-weaver reads no user config, and the image bundles its databases under `/usr/local/share`. Normal commands therefore need no home directory or matching container account.

The image is distroless. It contains the CLI, runtime libraries, databases, and packaged documentation, but no shell. `--entrypoint sh` cannot start a shell in this image.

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

## Install shell completions

The Homebrew and script installers already place completion files. On Windows and for zsh you also load them, as below. The `@rom-weaver/cli` npm package ships them under `docs/completions`. For the other install methods, print the script for your shell and save it where that shell looks for one. Then start a new shell:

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

Zsh reads `~/.zfunc` only when it is on `fpath`. Add `fpath=(~/.zfunc $fpath)` to `~/.zshrc`, above the `compinit` line. This also applies to the completion file the install script writes there.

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
