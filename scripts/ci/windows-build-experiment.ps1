# Temporary measurement for the Windows emulator leg: how long the workspace
# crates take to rebuild on the runner's normal disk, on a Dev Drive, and how
# long the CLI binary takes to link with link.exe against rust-lld. It runs
# after the real build, under the same VsDevCmd environment, and never touches
# the cache: rust-cache saves only on main, and this step only runs on pull
# requests. Remove it once the numbers are in.
$ErrorActionPreference = 'Stop'
$crates = @('-p', 'rom-weaver-core', '-p', 'rom-weaver-checksum', '-p', 'rom-weaver-containers', '-p', 'rom-weaver-patches', '-p', 'rom-weaver-cli')
$build = @('build', '--locked', '-p', 'rom-weaver-cli', '--no-default-features')

function Time-Cargo([string]$label, [string[]]$cargoArgs) {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  & cargo @cargoArgs
  if ($LASTEXITCODE -ne 0) { throw "$label failed: $LASTEXITCODE" }
  $sw.Stop()
  $line = "${label}: $([math]::Round($sw.Elapsed.TotalSeconds, 1)) s"
  Write-Host "::notice::$line"
  Add-Content -Path $env:GITHUB_STEP_SUMMARY -Value "- $line"
}

Add-Content -Path $env:GITHUB_STEP_SUMMARY -Value "### Windows build measurements"

# 1. Normal disk: rebuild only the workspace crates, as every warm run does.
& cargo clean @crates
Time-Cargo 'workspace rebuild, normal disk' $build

# 2. Link only: touch the binary's root and relink with each linker. link.exe
# goes last so the integration check runs the binary the real build links.
try {
  (Get-Item crates/rom-weaver-cli/src/main.rs).LastWriteTime = Get-Date
  Time-Cargo 'bin relink, rust-lld' @('rustc', '--locked', '-p', 'rom-weaver-cli', '--no-default-features', '--bin', 'rom-weaver', '--', '-C', 'linker=rust-lld')
} catch { Write-Host "::warning::rust-lld relink: $_" }
(Get-Item crates/rom-weaver-cli/src/main.rs).LastWriteTime = Get-Date
Time-Cargo 'bin relink, link.exe' @('rustc', '--locked', '-p', 'rom-weaver-cli', '--no-default-features', '--bin', 'rom-weaver')

# 3. Dev Drive: copy the warm target directory over and rebuild the same crates.
try {
  $vhd = 'C:\rom-weaver-dev-drive.vhdx'
  $script = Join-Path $env:RUNNER_TEMP 'dev-drive.txt'
  @(
    "create vdisk file=`"$vhd`" maximum=30720 type=expandable",
    'attach vdisk',
    'create partition primary',
    'assign letter=R'
  ) | Set-Content -Path $script -Encoding ascii
  diskpart /s $script | Out-Host
  if ($LASTEXITCODE -ne 0) { throw "diskpart failed: $LASTEXITCODE" }
  Format-Volume -DriveLetter R -DevDrive -Confirm:$false -Force | Out-Host
  fsutil devdrv query R: | Out-Host

  $sw = [Diagnostics.Stopwatch]::StartNew()
  robocopy target R:\target /E /NFL /NDL /NJH /NJS /NP /MT:16 | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "robocopy failed: $LASTEXITCODE" }
  $sw.Stop()
  Add-Content -Path $env:GITHUB_STEP_SUMMARY -Value "- copy target to Dev Drive: $([math]::Round($sw.Elapsed.TotalSeconds, 1)) s"

  $env:CARGO_TARGET_DIR = 'R:\target'
  & cargo clean @crates
  Time-Cargo 'workspace rebuild, Dev Drive' $build
} catch { Write-Host "::warning::Dev Drive measurement: $_" }

exit 0
