$ErrorActionPreference = 'Stop'
$Repo = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$Version = (Get-Content (Join-Path $Repo 'src/package.json') -Raw | ConvertFrom-Json).version
$Setup = Join-Path $Repo "dist/Keyvotion-Console-Setup-$Version-x64.exe"
$Install = Join-Path $env:LOCALAPPDATA 'Programs/Keyvotion Console'
$DesktopLink = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Keyvotion Console.lnk'
$StartLink = Join-Path ([Environment]::GetFolderPath('Programs')) 'Keyvotion Console/Keyvotion Console.lnk'
# This verification runs only on a fresh GitHub Actions runner.
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'Setup verification requires an isolated GitHub Actions runner.' }
if (Test-Path $Install) { throw 'Refusing to overwrite an existing installation during a test.' }
$Process = Start-Process -FilePath $Setup -ArgumentList '/S' -Wait -PassThru
if ($Process.ExitCode -ne 0) { throw "Setup failed: $($Process.ExitCode)" }
$Exe = Join-Path $Install 'Keyvotion Console.exe'
foreach ($Required in @($Exe, $DesktopLink, $StartLink)) {
  if (-not (Test-Path -LiteralPath $Required)) { throw "Installed file missing: $Required" }
}
$Shell = New-Object -ComObject WScript.Shell
foreach ($Link in @($DesktopLink, $StartLink)) {
  $Shortcut = $Shell.CreateShortcut($Link)
  if ($Shortcut.TargetPath -ne $Exe) { throw 'Shortcut target does not match installed app.' }
  if ($Shortcut.IconLocation -notmatch 'assets\\icon\.ico') { throw 'Shortcut does not use the Keyvotion icon.' }
}
$Registry = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\KeyvotionConsole'
if ($Registry.DisplayVersion -ne $Version -or $Registry.DisplayIcon -notmatch 'icon\.ico') { throw 'Installed application metadata is missing.' }
$Profile = Join-Path $env:APPDATA 'keyvotion-console'
New-Item -ItemType Directory -Path $Profile -Force | Out-Null
$Marker = Join-Path $Profile 'setup-verification.txt'
Set-Content -LiteralPath $Marker -Value 'Profile must remain after uninstall.'
Start-Process -FilePath (Join-Path $Install 'Uninstall.exe') -ArgumentList '/S' -Wait | Out-Null
$Deadline = (Get-Date).AddSeconds(30)
while ((Test-Path -LiteralPath $DesktopLink) -and (Get-Date) -lt $Deadline) { Start-Sleep -Milliseconds 250 }
if ((Test-Path -LiteralPath $DesktopLink) -or (Test-Path -LiteralPath $StartLink)) { throw 'Uninstaller left application shortcuts.' }
if (-not (Test-Path -LiteralPath $Marker)) { throw 'Uninstall removed user profile data.' }
Write-Host 'PASS: actual Windows setup, desktop/Start shortcuts, Keyvotion icons, installed metadata, uninstall and profile preservation.'
