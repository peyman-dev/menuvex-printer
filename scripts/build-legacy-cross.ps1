#!/usr/bin/env pwsh
# Compiles the Legacy (Windows 7) agent from a non-Windows machine and produces the same
# per-architecture folders the CI installer stage produces, so the result can be inspected and
# downloaded without GitHub Actions or a Visual Studio installation.
#
#   pwsh scripts/build-legacy-cross.ps1                 # Zig + LLVM-MinGW, works on Linux/macOS
#   pwsh scripts/build-legacy-cross.ps1 -Installer      # additionally package the NSIS setup.exe
#
# This is a *developer convenience* path, not the release path: the release installers are still
# built with MSVC by `scripts/build-legacy.ps1` (static MSVC runtime, 6.01 subsystem). The cross
# build statically links an LLVM-MinGW runtime, is not code-signed, and its PE imports are audited
# here against the same deny-list CI uses. Test it on a real Windows 7 SP1 machine before use.
param(
  [switch]$Installer,
  [string]$ZigVersion = '0.14.1'
)
$ErrorActionPreference = 'Stop'
function Fail([string]$Message) {
  Write-Host "error: $Message"
  exit 1
}
function Run([string]$Exe, [string[]]$Arguments) {
  & $Exe @Arguments
  if ($LASTEXITCODE -ne 0) { Fail "$Exe failed with exit code $LASTEXITCODE" }
}
$Root = Split-Path -Parent $PSScriptRoot
$Work = Join-Path $Root 'target/legacy-cross'
$Deps = Join-Path $Work 'deps'
New-Item -ItemType Directory -Force -Path $Deps, $Work | Out-Null
$Python = if (Get-Command python3 -ErrorAction SilentlyContinue) { 'python3' } elseif (Get-Command python -ErrorAction SilentlyContinue) { 'python' } else { Fail 'python3 is required to fetch the pinned Zig toolchain (pip wheel).' }

# --- pinned toolchain -------------------------------------------------------------------------
$Zig = Join-Path $Work 'zig/ziglang/zig'
if (!(Test-Path $Zig)) {
  $WheelDir = Join-Path $Work 'wheel'
  New-Item -ItemType Directory -Force -Path $WheelDir | Out-Null
  # pip resolves the wheel for the host OS/architecture; no platform tag is hardcoded here.
  Run $Python @('-m', 'pip', 'download', '--only-binary=:all:', '--no-deps', '--dest', $WheelDir, "ziglang==$ZigVersion")
  $Zip = Get-ChildItem $WheelDir -Filter "ziglang-$ZigVersion-*.whl" | Select-Object -First 1
  if (!$Zip) { Fail "Could not download the ziglang $ZigVersion wheel." }
  Run $Python @('-m', 'zipfile', '-e', $Zip.FullName, (Join-Path $Work 'zig'))
  if (!(Test-Path $Zig)) { Fail 'The ziglang wheel did not contain the zig executable.' }
  chmod +x $Zig
}
Write-Host "zig: $(& $Zig version)"

# --- pinned dependencies (same immutable revisions as legacy-windows/CMakeLists.txt) -----------
# codeload 404s for some pinned commits; the GitHub tarball API resolves them by SHA.
$Dependencies = @(
  @{ Name = 'json'; Repo = 'nlohmann/json'; Sha = '9cca280a4d0ccf0c08f47a99aa71d1b0e52f8d03' },
  @{ Name = 'SQLiteCpp'; Repo = 'SRombauts/SQLiteCpp'; Sha = '3c31070f0d1b1c46ce4b5ae48bdd0279e3610fa4' },
  @{ Name = 'websocketpp'; Repo = 'zaphoyd/websocketpp'; Sha = '0e4241727c199e208ceb41134e840ba9968cf181' },
  @{ Name = 'asio'; Repo = 'chriskohlhoff/asio'; Sha = '42a93679dc4c8c5caf3d3082542f1bfa2438271d' }
)
foreach ($Dependency in $Dependencies) {
  $Source = Get-ChildItem $Deps -Directory -Filter "*-$($Dependency.Name.ToLower())-*" -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match "^$($Dependency.Repo.Split('/')[0].ToLower())-" } | Select-Object -First 1
  if ($Source) { continue }
  $Archive = Join-Path $Work "$($Dependency.Name).tar.gz"
  Write-Host "fetching $($Dependency.Repo)@$($Dependency.Sha.Substring(0, 7))"
  Run 'curl' @('-sSL', '--retry', '3', '-o', $Archive, "https://api.github.com/repos/$($Dependency.Repo)/tarball/$($Dependency.Sha)")
  Run 'tar' @('xzf', $Archive, '-C', $Deps)
}
function Dependency([string]$Name) {
  $Match = Get-ChildItem $Deps -Directory | Where-Object { $_.Name -match "^$($Name.ToLower())-" } | Select-Object -First 1
  if (!$Match) { Fail "missing dependency directory for $Name" }
  return $Match.FullName
}
$Json = Dependency 'nlohmann-json'
$Sqlite = Dependency 'SQLiteCpp'
$Websocket = Dependency 'websocketpp'
$Asio = Dependency 'asio'

# Reads the PE import directory with the .NET reader (objdump is not guaranteed on Linux/macOS).
function Get-PeImports([string]$Path) {
  $Bytes = [System.IO.File]::ReadAllBytes($Path)
  $Pe = -1
  for ($i = 0; $i -lt [Math]::Min($Bytes.Length - 4, 0x400); $i++) {
    if ($Bytes[$i] -eq 0x50 -and $Bytes[$i + 1] -eq 0x45 -and $Bytes[$i + 2] -eq 0 -and $Bytes[$i + 3] -eq 0) { $Pe = $i; break }
  }
  if ($Pe -lt 0) { return $null }
  $U16 = { param($o) [BitConverter]::ToUInt16($Bytes, $o) }
  $U32 = { param($o) [BitConverter]::ToUInt32($Bytes, $o) }
  $Machine = & $U16 ($Pe + 4)
  $Sections = & $U16 ($Pe + 6)
  $Optional = $Pe + 24
  $Magic = & $U16 $Optional
  $Dirs = $Optional + $(if ($Magic -eq 0x20b) { 112 } else { 96 })
  $ImportRva = & $U32 ($Dirs + 8)
  $Table = $Optional + (& $U16 ($Pe + 20))
  $Ranges = @()
  for ($i = 0; $i -lt $Sections; $i++) {
    $At = $Table + $i * 40
    $VirtualSize = & $U32 ($At + 8)
    $Virtual = & $U32 ($At + 12)
    $RawSize = & $U32 ($At + 16)
    $Raw = & $U32 ($At + 20)
    $Ranges += [pscustomobject]@{ Virtual = $Virtual; Size = [Math]::Max($VirtualSize, $RawSize); Raw = $Raw }
  }
  $Offset = {
    param($Rva)
    foreach ($Range in $Ranges) {
      if ($Rva -ge $Range.Virtual -and $Rva -lt ($Range.Virtual + $Range.Size)) { return $Range.Raw + ($Rva - $Range.Virtual) }
    }
    return -1
  }
  $Reader = [System.Text.Encoding]::ASCII
  $Dlls = @()
  $Cursor = & $Offset $ImportRva
  if ($Cursor -lt 0) { return [pscustomobject]@{ Machine = $Machine; Dlls = @(); Text = '' } }
  while ($true) {
    $NameRva = & $U32 ($Cursor + 12)
    if ($NameRva -eq 0) { break }
    $NameAt = & $Offset $NameRva
    if ($NameAt -lt 0) { break }
    $End = $NameAt
    while ($Bytes[$End] -ne 0) { $End++ }
    $Dlls += $Reader.GetString($Bytes, $NameAt, $End - $NameAt)
    $Cursor += 20
  }
  return [pscustomobject]@{ Machine = $Machine; Dlls = $Dlls; Text = ("imported libraries:`n  " + ($Dlls -join "`n  ")) }
}

# --- compile both architectures ---------------------------------------------------------------
$Common = @(
  '-std=c++17', '-O2', '-DWIN32_LEAN_AND_MEAN', '-DUNICODE', '-D_UNICODE',
  '-DWINVER=0x0601', '-D_WIN32_WINNT=0x0601', '-DNTDDI_VERSION=0x06010000', '-DNOMINMAX',
  '-DASIO_STANDALONE', '-D_WEBSOCKETPP_CPP11_STL_', '-D_WEBSOCKETPP_CPP11_THREAD_',
  '-DASIO_DISABLE_STD_ALIGNED_ALLOC',
  "-I$(Join-Path $Root 'legacy-windows/src')",
  "-I$(Join-Path $Json 'single_include')",
  "-I$(Join-Path $Sqlite 'sqlite3')",
  "-I$Websocket",
  "-I$(Join-Path $Asio 'asio/include')"
)
$Sources = @('core.cpp', 'html.cpp', 'html_layout.cpp', 'platform.cpp', 'server.cpp', 'main.cpp')
$Libraries = @('-luser32', '-lgdi32', '-lwinspool', '-ladvapi32', '-lshell32', '-lole32', '-loleaut32',
  '-luuid', '-lws2_32', '-lmswsock', '-lbcrypt', '-lcrypt32', '-lcomctl32', '-lusp10', '-lwindowscodecs')
foreach ($Arch in @('x86', 'x64')) {
  $Target = if ($Arch -eq 'x86') { 'i686-windows-gnu' } else { 'x86_64-windows-gnu' }
  $Objects = Join-Path $Work "obj-$Arch"
  New-Item -ItemType Directory -Force -Path $Objects | Out-Null
  Write-Host "compiling $Arch ($Target)"
  foreach ($Source in $Sources) {
    Run $Zig (@('c++', '-target', $Target) + $Common + @('-c', (Join-Path $Root "legacy-windows/src/$Source"), '-o', (Join-Path $Objects "$Source.o")))
  }
  # SQLite is plain C; it is compiled once here instead of through CMake.
  Run $Zig @('cc', '-target', $Target, '-O2', "-I$(Join-Path $Sqlite 'sqlite3')", '-DSQLITE_THREADSAFE=1',
    '-DSQLITE_OMIT_LOAD_EXTENSION', '-DSQLITE_DQS=0', '-DSQLITE_DEFAULT_MEMSTATUS=0',
    '-c', (Join-Path $Sqlite 'sqlite3/sqlite3.c'), '-o', (Join-Path $Objects 'sqlite3.o'))
  $Output = Join-Path $Root "dist/legacy-installers/$Arch"
  New-Item -ItemType Directory -Force -Path $Output | Out-Null
  $Binary = Join-Path $Output 'menuvex-printer-legacy.exe'
  $Link = @('c++', '-target', $Target, '-municode', '-mwindows', '-O2', '-o', $Binary) +
    (Get-ChildItem $Objects -Filter *.o | ForEach-Object { $_.FullName }) + $Libraries
  Run $Zig $Link
  # Same static import deny-list the MSVC build script applies. The LLVM-MinGW CRT imports
  # api-ms-win-crt-*, which Windows 7 SP1 only has with the Universal CRT update (KB2999226);
  # the MSVC candidate is the one distributed to cashiers.
  $Forbidden = 'PackageIdFromFullName|GetCurrentPackageId|WaitOnAddress|WakeByAddressSingle|WakeByAddressAll|GetOverlappedResultEx|GetCurrentThreadStackLimits|SetThreadDescription|GetDpiForWindow|SetProcessDpiAwarenessContext|VCRUNTIME\d+\.dll|MSVCP\d+\.dll|WebView2Loader'
  $Audit = Get-PeImports -Path $Binary
  if (!$Audit) { Fail "The $Arch binary could not be read as a PE image." }
  if (!$Audit.Machine) { Fail "The $Arch binary has an unexpected machine type." }
  $Audit.Text | Set-Content (Join-Path $Output 'imports-audit-cross.txt')
  if (!$Audit.Dlls) { Fail "The $Arch binary has no import table; the audit did not read the PE." }
  if ($Audit.Text -match $Forbidden) {
    Fail "Potential Windows 7-incompatible import in $Arch binary. Review imports-audit-cross.txt."
  }
  $Hasher = [System.Security.Cryptography.SHA256]::Create()
  $Stream = [System.IO.File]::OpenRead($Binary)
  try { $Hash = [BitConverter]::ToString($Hasher.ComputeHash($Stream)).Replace('-', '').ToLowerInvariant() }
  finally { $Stream.Dispose(); $Hasher.Dispose() }
  "$Hash  menuvex-printer-legacy.exe" | Set-Content -Encoding ASCII (Join-Path $Output 'SHA256SUMS.txt')
  @{ version = '1.0.0'; platform = 'windows'; architecture = $Arch; variant = 'legacy-cross'; toolchain = 'zig/LLVM-MinGW'; minimumOs = 'Windows 7 SP1 with the Universal CRT update'; channel = 'test-candidate'; win7HardwareValidated = $false; signed = $false; binary = 'menuvex-printer-legacy.exe'; sha256 = $Hash; bytes = (Get-Item $Binary).Length } |
    ConvertTo-Json | Set-Content -Encoding UTF8 (Join-Path $Output 'manifest.json')
  Write-Host "built $Binary ($Hash)"
  if ($Installer) {
    $Nsis = if (Get-Command makensis -ErrorAction SilentlyContinue) { 'makensis' } elseif ($IsWindows) { Join-Path ${env:ProgramFiles(x86)} 'NSIS/makensis.exe' } else { $null }
    if (!$Nsis -or ($IsWindows -and !(Test-Path $Nsis))) {
      Write-Host "warning: NSIS not found; skipped the $Arch setup.exe (the standalone binary above is usable)."
    } else {
      $Setup = Join-Path $Output "MenuVex-Printer-Agent-Legacy-1.0.0-windows7-$Arch-setup.exe"
      Run $Nsis @('/WX', "/DARCH=$Arch", "/DBINARY=$Binary", "/DOUTPUT=$Setup",
        "/DLICENSES=$(Join-Path $Root 'src-tauri/assets/OFL-NotoSansArabic.txt')",
        (Join-Path $Root 'legacy-windows/installer/setup.nsi'))
      Write-Host "packaged $Setup"
    }
  }
}
Write-Host 'Cross build finished. These candidates are not MSVC release installers; validate on Windows 7 SP1.'
