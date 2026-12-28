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
$legacyDir = Join-Path $env:LOCALAPPDATA 'Virelo'
$preferredDir = Join-Path $env:LOCALAPPDATA 'Programs\Virelo'
$installDir = Join-Path $env:LOCALAPPDATA 'Programs\Virelo (2)'
$legacyMarker = Join-Path $legacyDir 'legacy-data-fixture.txt'
$preferredMarker = Join-Path $preferredDir 'occupied-folder-fixture.txt'
$startup = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$settings = 'HKCU:\Software\Virelo\Desktop'
$desktopLink = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Virelo.lnk'
$startLink = Join-Path ([Environment]::GetFolderPath('Programs')) 'Virelo.lnk'
if ((Get-RegistryValue $startup 'Virelo') -or (Test-Path -LiteralPath $desktopLink) -or (Test-Path -LiteralPath $startLink)) {
  throw 'The installer test requires a fresh Windows account'
}
foreach ($fixture in @($legacyMarker, $preferredMarker, $installDir)) {
  if (Test-Path -LiteralPath $fixture) { throw "Unexpected existing installer test fixture at $fixture" }
}
New-Item -ItemType Directory -Path $legacyDir,$preferredDir -Force | Out-Null
Set-Content -LiteralPath $legacyMarker -Value 'Existing Virelo data'
Set-Content -LiteralPath $preferredMarker -Value 'Existing files'
$uninstaller = Join-Path $installDir 'uninstall.exe'
$executable = Join-Path $installDir 'virelo-desktop.exe'
$sentinel = Join-Path $profile 'installation-test.txt'
if (Test-Path -LiteralPath $sentinel) { throw 'The setup test data file already exists' }
New-Item -ItemType Directory -Path $profile -Force | Out-Null
Set-Content -LiteralPath $sentinel -Value 'Virelo user data'

try {
  & powershell.exe -NoProfile -STA -File (Join-Path $PSScriptRoot 'verify-windows-setup-ui.ps1') -Installer $Installer -InstallTest
  if ($LASTEXITCODE -or !(Test-Path -LiteralPath $executable -PathType Leaf)) {
    throw 'Virelo setup did not complete'
  }
  if ((Get-RegistryValue $startup 'Virelo') -ne ('"{0}"' -f $executable) -or
      (Get-RegistryValue $settings 'Language') -ne 'ja' -or
      (Test-Path -LiteralPath $desktopLink) -or !(Test-Path -LiteralPath $startLink)) {
    throw 'The setup preferences did not reach the installed application'
  }
  if ((Get-RegistryValue $registeredApps 'Virelo') -ne 'Software\Virelo\Capabilities') {
    throw 'Virelo is missing from the current user application list'
  }
  if ((ConvertTo-Json -InputObject @(Get-VideoDefaults) -Compress) -cne $before) {
    throw 'Installing Virelo changed the existing Windows defaults'
  }
  if ('' -cne (Get-RegistryValue "$userClasses\Applications\virelo-desktop.exe" 'TypeOverlay')) {
    throw 'Open With should suppress the application badge on video thumbnails'
  }
  foreach ($item in $defaults) {
    $extension = $item.Extension
    $id = "Virelo.Video.$extension"
    if ('' -cne (Get-RegistryValue "$userClasses\$id" 'TypeOverlay') -or
        (Get-RegistryValue "$userClasses\$id\DefaultIcon" '') -cne ('"{0}",0' -f $executable)) {
      throw "Unexpected .$extension thumbnail overlay or file icon"
    }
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
  # Use a process that has already exited to exercise the update handoff on a disposable host.
  $prior = Start-Process -FilePath powershell.exe -ArgumentList '-NoProfile', '-Command', 'exit 0' -PassThru -Wait -WindowStyle Hidden
  $update = Start-Process -FilePath $Installer -ArgumentList '--update', $prior.Id -PassThru -WindowStyle Hidden
  if (!$update.WaitForExit(180000) -or $update.ExitCode -ne 0) { throw 'Update handoff failed' }
  $restarted = Get-Process -Name 'virelo-desktop' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $executable }
  if (!$restarted) { throw 'Update did not restart Virelo' }
  foreach ($player in $restarted) {
    $player.Kill()
    if (!$player.WaitForExit(10000)) { throw 'Player did not exit after update verification' }
  }
  if ((Get-RegistryValue $startup 'Virelo') -ne ('"{0}"' -f $executable) -or
      (Get-RegistryValue $settings 'Language') -ne 'ja' -or
      (Test-Path -LiteralPath $desktopLink) -or !(Test-Path -LiteralPath $startLink) -or
      !(Test-Path -LiteralPath $sentinel)) { throw 'Update lost user preferences or profile' }
  Write-Output 'PASS upgrade preserves profile, shortcuts, startup and language and restarts the player'
  Write-Output 'PASS default per-user setup skips occupied folders and preserves Windows defaults and available Explorer handlers'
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
    (Test-Path -LiteralPath $startLink) -or (Get-RegistryValue $startup 'Virelo') -or
    (Get-RegistryValue $settings 'Language') -or
    (Get-RegistryValue $registeredApps 'Virelo') -or
    (Get-Content -LiteralPath $legacyMarker -Raw).Trim() -cne 'Existing Virelo data' -or
    (Get-Content -LiteralPath $preferredMarker -Raw).Trim() -cne 'Existing files' -or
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
