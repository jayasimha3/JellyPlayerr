# Builds a portable (no-installer) folder build of JellyPlayerr.
#
# Usage (from repo root or src-tauri):
#   .\src-tauri\build-portable.ps1   # builds release + assembles the portable folder
#
# Output: dist-portable/JellyPlayerr-<version>-portable/
#   jellyplayerr.exe
#   lib/libmpv-2.dll
#   lib/libmpv-wrapper.dll
#
# This mirrors the relative layout Tauri's NSIS installer produces (exe +
# resources/lib next to it) — see "resources" in src-tauri/tauri.conf.json.
# If a local, untracked src-tauri/dev-env.ps1 exists (machine-specific MSVC
# toolchain pins), it is run first, unless CC is already set.

$repoRoot = Split-Path -Parent $PSScriptRoot
$tauriDir = Join-Path $repoRoot "src-tauri"

$devEnv = Join-Path $tauriDir "dev-env.ps1"
if (-not $env:CC -and (Test-Path $devEnv)) {
    . $devEnv
}

# $ErrorActionPreference stays at its default here: "tauri build" writes
# routine "Info" lines to stderr, which PowerShell 5.1 wraps as a
# NativeCommandError under ErrorActionPreference = Stop even on success.
# $LASTEXITCODE is the only trustworthy signal for a native command's result.
Push-Location $repoRoot
try {
    npm run tauri build
    if ($LASTEXITCODE -ne 0) { throw "tauri build failed with exit code $LASTEXITCODE" }
} finally {
    Pop-Location
}

$version = (Get-Content (Join-Path $tauriDir "tauri.conf.json") -Raw | ConvertFrom-Json).version
$outDir = Join-Path $repoRoot "dist-portable\JellyPlayerr-$version-portable"
$libOutDir = Join-Path $outDir "lib"

# Overwrite files in place rather than deleting the folder first — a
# fresh .exe can still be briefly locked by Windows Defender's on-write
# scan, which makes Remove-Item on the containing folder fail spuriously.
New-Item -ItemType Directory -Force -Path $libOutDir | Out-Null

Copy-Item (Join-Path $tauriDir "target\release\jellyplayerr.exe") $outDir -Force -ErrorAction Stop
Copy-Item (Join-Path $tauriDir "lib\*.dll") $libOutDir -Force -ErrorAction Stop

Write-Host "Portable build ready: $outDir"
