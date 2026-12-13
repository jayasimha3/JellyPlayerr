# Dev environment helper for building the Rust/Tauri backend on this machine.
#
# Why this exists: this machine has two overlapping Visual Studio installs —
# "Visual Studio 18" (C:\Program Files\Microsoft Visual Studio\18\Community), whose
# MSVC toolset folder is present but incomplete (no lib\x64, missing headers), and
# the working "VS 2022 BuildTools" (C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools)
# with a complete MSVC 14.44 toolset + Windows 10 SDK 10.0.26100.0. Rust's linker/cc-rs
# auto-detection picks the newer-numbered "18" install first and fails with errors like
# "LINK : fatal error LNK1104: cannot open file 'msvcrt.lib'" or
# "fatal error C1083: Cannot open include file: 'excpt.h'".
#
# This script pins CC/CXX/LIB/INCLUDE/PATH at the known-good VS 2022 BuildTools toolset
# for the current shell session. Dot-source it before running cargo/tauri commands:
#   . .\dev-env.ps1
#   cargo check
#   npm run tauri dev
#
# Longer-term fix: repair/uninstall the broken "VS 18" install, or tell vswhere/cargo to
# prefer the BuildTools install permanently (e.g. via a .cargo/config.toml [target] linker
# override, or VSCMD_VER pinning) — not done here since it touches machine-wide VS state.

$msvc = "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Tools\MSVC\14.44.35207"
$sdk  = "C:\Program Files (x86)\Windows Kits\10"

$env:PATH = "$msvc\bin\HostX64\x64;$env:PATH"
$env:LIB = "$msvc\lib\x64;$sdk\Lib\10.0.26100.0\um\x64;$sdk\Lib\10.0.26100.0\ucrt\x64"
$env:INCLUDE = "$msvc\include;$sdk\Include\10.0.26100.0\ucrt;$sdk\Include\10.0.26100.0\shared;$sdk\Include\10.0.26100.0\um;$sdk\Include\10.0.26100.0\winrt;$sdk\Include\10.0.26100.0\cppwinrt"
$env:CC = "$msvc\bin\HostX64\x64\cl.exe"
$env:CXX = "$msvc\bin\HostX64\x64\cl.exe"

Write-Host "MSVC build environment pinned to VS 2022 BuildTools 14.44.35207 / SDK 10.0.26100.0 for this session."
