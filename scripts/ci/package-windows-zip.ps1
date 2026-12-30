#Requires -Version 7
# This package reaches winget as a .zip and runs no install script.
# The binary includes the identify data, so the archive needs no data tree.
param(
  [Parameter(Mandatory)] [string] $Package,
  [Parameter(Mandatory)] [string] $Destination
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$packageRoot = Join-Path $PSScriptRoot "../../packages/rom-weaver-cli-platforms/$Package"
$destinationPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Destination)

Push-Location $packageRoot
try {
  Compress-Archive -LiteralPath bin, LICENSE, CLI_NOTICE, third_party -DestinationPath $destinationPath -Force
} finally {
  Pop-Location
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($destinationPath)
try {
  $entries = $zip.Entries.FullName -replace '\\', '/'
} finally {
  $zip.Dispose()
}
if ($entries -notcontains 'bin/rom-weaver.exe') {
  Remove-Item -LiteralPath $destinationPath
  throw "$destinationPath is missing bin/rom-weaver.exe"
}
Write-Output "Packaged $destinationPath ($($entries.Count) entries)"
