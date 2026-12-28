# Inspect the built installer without running installation hooks or changing
# any Windows defaults. Use check-explorer.ps1 for the user's current setup.
$ErrorActionPreference = "Stop"
$desktop = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$dist = Join-Path $desktop 'src-tauri/target/release'
$exe = Get-ChildItem -LiteralPath (Join-Path $dist 'bundle/nsis') -Filter '*-setup.exe' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (!$exe) { throw 'NSIS installer missing' }
$nsis = Get-Content (Join-Path $dist 'nsis/x64/installer.nsi') -Raw
if ($nsis -match '!insertmacro APP_(UN)?ASSOCIATE' -or $nsis -notmatch 'associations.nsh' -or $nsis -notmatch '!define INSTALLMODE "currentUser"') {
  throw 'Unexpected association or installation policy'
}
$destination = Join-Path $desktop ('.audit/installer-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $destination -Force | Out-Null
7z x $exe.FullName "-o$destination" -y | Select-Object -Last 5
if ($LASTEXITCODE -ne 0) { throw 'Installer extraction failed' }
$setup = Get-ChildItem -LiteralPath (Join-Path $dist 'bundle/setup') -Filter '*-setup.exe' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (!$setup) { throw 'Virelo Setup missing' }
node (Join-Path $PSScriptRoot 'verify-windows-icons.mjs') (Join-Path $dist 'virelo-desktop.exe') (Join-Path $destination 'virelo-desktop.exe') $exe.FullName $setup.FullName
if ($LASTEXITCODE -ne 0) { throw 'The Windows icon resources differ from the current Virelo icon' }
foreach ($path in @('virelo-desktop.exe','runtime/bin/ffmpeg.exe','runtime/bin/ffprobe.exe','runtime/bin/node.exe','runtime/mpv/libmpv-2.dll','runtime/desktop/manager.mjs','runtime/server/dist/cli.js','runtime/server/dist/web/index.html','runtime/licenses/THIRD_PARTY.md')) {
  $expected = Get-FileHash -LiteralPath (Join-Path $dist $path)
  $actual = Get-FileHash -LiteralPath (Join-Path $destination $path)
  if ($path -eq 'virelo-desktop.exe' -and $expected.Hash -ne $actual.Hash) {
    # Tauri patches the NSIS bundle marker only while running makensis.
    # Model that one substitution in memory and still check the entire PE.
    $image = [System.IO.File]::ReadAllBytes((Join-Path $dist $path))
    $marker = '__TAURI_BUNDLE_TYPE_VAR_UNK'
    $offset = [Text.Encoding]::ASCII.GetString($image).IndexOf($marker, [StringComparison]::Ordinal)
    if ($offset -lt 0) { throw 'Tauri bundle marker missing' }
    [Text.Encoding]::ASCII.GetBytes('NSS').CopyTo($image, $offset + $marker.Length - 3)
    $stream = [System.IO.MemoryStream]::new($image)
    try { $expected = Get-FileHash -InputStream $stream } finally { $stream.Dispose() }
  }
  if ($expected.Hash -ne $actual.Hash) { throw "Installer bytes differ for $path" }
}
$node = Join-Path $destination 'runtime/bin/node.exe'
$cli = Join-Path $destination 'runtime/server/dist/cli.js'
$profile = Join-Path $destination 'test-profile'
$manager = Join-Path $destination 'runtime/desktop/manager.mjs'
$env:VIRELO_TEST_RUNTIME = Join-Path $destination 'runtime'
try {
  cargo test --locked --manifest-path (Join-Path $desktop 'src-tauri/Cargo.toml') packaged_server_status -- --ignored
  if ($LASTEXITCODE -ne 0) { throw 'Packaged Rust server adapter failed' }
} finally {
  Remove-Item Env:VIRELO_TEST_RUNTIME
}
foreach ($tool in @('ffmpeg','ffprobe')) {
  & (Join-Path $destination "runtime/bin/$tool.exe") -version | Select-Object -First 1
  if ($LASTEXITCODE -ne 0) { throw "$tool did not start" }
}
try {
  & $node $cli --background --host 127.0.0.1 --random-port --no-open --data $profile
  if ($LASTEXITCODE -ne 0) { throw 'Could not start the packaged CLI' }
  $status = '{"action":"status"}' | & $node $manager $profile | ConvertFrom-Json
  if (!$status.ok -or $status.result.current.host -ne '127.0.0.1') { throw 'The control adapter did not confirm the loopback server' }
  $setup = Invoke-RestMethod -Uri ($status.result.current.url + '/api/auth/status') -TimeoutSec 8
  if (!$setup.setupRequired -or !$setup.localAccess) { throw 'Unexpected account state' }
  Write-Output 'PASS installer contents, native media tools, loopback server, control IPC and first-run authentication'
} finally {
  & $node $cli stop --data $profile
}
Get-FileHash -LiteralPath $exe.FullName
