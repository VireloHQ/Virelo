[CmdletBinding()]
param([Parameter(Mandatory = $true)][string]$Installer)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
  throw 'Installation checks require a disposable GitHub-hosted runner'
}

function Get-RegistryValue($Path, $Name) {
  $key = Get-Item -LiteralPath $Path -ErrorAction SilentlyContinue
  if ($key) { $key.GetValue($Name) }
}

$config = Get-Content -LiteralPath (Join-Path $PSScriptRoot '../src-tauri/tauri.conf.json') -Raw | ConvertFrom-Json
$extensions = $config.bundle.fileAssociations[0].ext
$classes = 'Registry::HKEY_CLASSES_ROOT'
$userClasses = 'HKCU:\Software\Classes'
$registeredApps = 'HKCU:\Software\RegisteredApplications'
$profile = Join-Path $env:LOCALAPPDATA $config.identifier
if (Get-RegistryValue $registeredApps 'Virelo') {
  throw 'The test runner already has Virelo installed'
}

function Get-VideoDefaults {
  foreach ($extension in $extensions) {
    $choice = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.$extension\UserChoice"
    [pscustomobject]@{
      Extension = $extension
      ProgId = Get-RegistryValue "$classes\.$extension" ''
      PerceivedType = Get-RegistryValue "$classes\.$extension" 'PerceivedType'
      UserChoice = Get-RegistryValue $choice 'ProgId'
      ChoiceHash = Get-RegistryValue $choice 'Hash'
    }
  }
}

$defaults = @(Get-VideoDefaults)
$before = ConvertTo-Json -InputObject $defaults -Compress
$providers = @(
  '{E357FCCD-A995-4576-B01F-234630154E96}',
  '{BB2E617C-0920-11D1-9A0B-00C04FC2D6C1}',
  '{8895B1C6-B41F-4C1C-A562-0D564250836F}'
)
$installDir = Join-Path $env:RUNNER_TEMP ('Virelo install ' + [guid]::NewGuid().ToString('N'))
$uninstaller = Join-Path $installDir 'uninstall.exe'
$executable = Join-Path $installDir 'virelo-desktop.exe'
$sentinel = Join-Path $profile 'installation-test.txt'
if (Test-Path -LiteralPath $sentinel) { throw 'The setup test data file already exists' }
New-Item -ItemType Directory -Path $profile -Force | Out-Null
Set-Content -LiteralPath $sentinel -Value 'Virelo user data'

try {
  $arguments = '--silent --install-dir "{0}"' -f $installDir
  $setup = Start-Process -FilePath (Resolve-Path -LiteralPath $Installer).Path -ArgumentList $arguments -WindowStyle Hidden -Wait -PassThru
  if ($setup.ExitCode -ne 0 -or !(Test-Path -LiteralPath $executable -PathType Leaf)) {
    throw "Virelo setup did not finish successfully (status $($setup.ExitCode))"
  }
  if ((Get-RegistryValue $registeredApps 'Virelo') -ne 'Software\Virelo\Capabilities') {
    throw 'Virelo is missing from the current user application list'
  }
  if ((ConvertTo-Json -InputObject @(Get-VideoDefaults) -Compress) -cne $before) {
    throw 'Installing Virelo changed the existing Windows defaults'
  }
  foreach ($item in $defaults) {
    $extension = $item.Extension
    $id = "Virelo.Video.$extension"
    $command = Get-RegistryValue "$userClasses\$id\shell\open\command" ''
    if ($command -cne ('"{0}" "%1"' -f $executable) -or
        $null -eq (Get-RegistryValue "$userClasses\.$extension\OpenWithProgids" $id)) {
      throw "The .$extension Open With registration is incomplete"
    }
    $previous = if ($item.UserChoice) { $item.UserChoice } else { $item.ProgId }
    foreach ($provider in $providers) {
      $locations = @("$classes\.$extension", "$classes\SystemFileAssociations\.$extension")
      if ($previous) { $locations += "$classes\$previous" }
      $locations += "$classes\SystemFileAssociations\video"
      $expected = $locations | ForEach-Object { Get-RegistryValue "$_\ShellEx\$provider" '' } |
        Where-Object { $_ } | Select-Object -First 1
      if ($expected -and (Get-RegistryValue "$userClasses\$id\ShellEx\$provider" '') -ne $expected) {
        throw "Virelo did not retain the .$extension shell handler $provider"
      }
    }
  }
  Write-Output 'PASS per-user Windows installation, Open With registrations, Windows defaults and available Explorer handlers'
} finally {
  if (Test-Path -LiteralPath $uninstaller -PathType Leaf) {
    # Run the uninstaller from outside the installation so it can remove its original copy.
    $copy = Join-Path $env:RUNNER_TEMP ('virelo-uninstall-' + [guid]::NewGuid().ToString('N') + '.exe')
    Copy-Item -LiteralPath $uninstaller -Destination $copy
    $uninstall = Start-Process -FilePath $copy -ArgumentList "/S _?=$installDir" -WindowStyle Hidden -Wait -PassThru
    Remove-Item -LiteralPath $copy
    if ($uninstall.ExitCode -ne 0) { throw "Virelo uninstall returned status $($uninstall.ExitCode)" }
  }
}
if ((Test-Path -LiteralPath $executable) -or (Test-Path -LiteralPath $uninstaller) -or
    (Get-RegistryValue $registeredApps 'Virelo') -or
    (Get-Content -LiteralPath $sentinel -Raw).Trim() -cne 'Virelo user data' -or
    (ConvertTo-Json -InputObject @(Get-VideoDefaults) -Compress) -cne $before) {
  throw 'Removing Virelo left its app registration or changed user data or defaults'
}
foreach ($extension in $extensions) {
  if ((Test-Path -LiteralPath "$userClasses\Virelo.Video.$extension") -or
      $null -ne (Get-RegistryValue "$userClasses\.$extension\OpenWithProgids" "Virelo.Video.$extension")) {
    throw "Uninstall did not clear the .$extension Open With registration"
  }
}
Write-Output 'PASS Windows uninstall removes Virelo registrations and preserves user data and defaults'
