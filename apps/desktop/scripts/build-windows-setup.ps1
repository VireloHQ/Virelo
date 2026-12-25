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

$references = @(
  'System.dll', 'System.Core.dll', 'System.Xaml.dll', 'System.Web.Extensions.dll', 'System.Windows.Forms.dll',
  'WPF\WindowsBase.dll', 'WPF\PresentationCore.dll', 'WPF\PresentationFramework.dll'
) | ForEach-Object { '/reference:' + (Join-Path $framework $_) }
$compilerArguments = @(
  '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/utf8output',
  "/out:$outputPath", "/win32manifest:$setup\Setup.manifest", "/win32icon:$desktop\src-tauri\icons\icon.ico",
  "/resource:$setup\Setup.xaml,Virelo.Setup.View", "/resource:$setup\strings.json,Virelo.Setup.Strings",
  "/resource:$logo,Virelo.Setup.Logo", "/resource:$payloadPath,Virelo.Setup.Payload",
  "$setup\Setup.cs", "$setup\WindowsInstaller.cs"
) + $references
& (Join-Path $framework 'csc.exe') @compilerArguments
if ($LASTEXITCODE -ne 0) { throw 'Could not compile the Virelo setup wizard' }
