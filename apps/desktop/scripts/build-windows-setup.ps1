[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$Payload,
  [Parameter(Mandatory = $true)][string]$Output
)
$ErrorActionPreference = 'Stop'
$desktop = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$framework = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319'
$setup = Join-Path $desktop 'setup'
$logo = (Resolve-Path -LiteralPath (Join-Path $desktop '..\web\web\public\virelo-icon-512.png')).Path
$payloadPath = (Resolve-Path -LiteralPath $Payload).Path
$outputPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Output)
if ($outputPath -ieq $payloadPath) { throw 'The setup output must differ from its payload' }

# Read the version and approximate installed size from the actual NSIS payload.
$sizes = 7z l -slt -ba $payloadPath | ForEach-Object {
  if ($_ -match '^Size = (\d+)$') { [int64]$Matches[1] }
}
if ($LASTEXITCODE -ne 0 -or !$sizes) { throw 'Unable to measure the installer payload' }
$version = (Get-Item -LiteralPath $payloadPath).VersionInfo.ProductVersion
if (!$version) { throw 'Missing installer version' }
$metadata = [IO.Path]::GetTempFileName()
$package = @{ version = $version; size = [Math]::Ceiling(($sizes | Measure-Object -Sum).Sum / 1MB) }
$references = @(
  'System.dll', 'System.Core.dll', 'System.Xaml.dll', 'System.Web.Extensions.dll', 'System.Windows.Forms.dll',
  'WPF\WindowsBase.dll', 'WPF\PresentationCore.dll', 'WPF\PresentationFramework.dll'
) | ForEach-Object { '/reference:' + (Join-Path $framework $_) }
$compilerArguments = @(
  '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/utf8output',
  "/out:$outputPath", "/win32manifest:$setup\Setup.manifest", "/win32icon:$desktop\src-tauri\icons\icon.ico",
  "/resource:$setup\Setup.xaml,Virelo.Setup.View", "/resource:$setup\strings.json,Virelo.Setup.Strings",
  "/resource:$logo,Virelo.Setup.Logo", "/resource:$payloadPath,Virelo.Setup.Payload",
  "/resource:$metadata,Virelo.Setup.Package",
  "$setup\Setup.cs", "$setup\WindowsInstaller.cs"
) + $references
try {
  $package | ConvertTo-Json -Compress | Set-Content -LiteralPath $metadata -Encoding utf8
  & (Join-Path $framework 'csc.exe') @compilerArguments
  if ($LASTEXITCODE -ne 0) { throw 'Could not compile the Virelo setup wizard' }
} finally {
  Remove-Item -LiteralPath $metadata
}
