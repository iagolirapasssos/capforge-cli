#!/usr/bin/env pwsh

$ErrorActionPreference = 'Stop'

if ($env:OS -ne "Windows_NT") {
  Write-Error "This script is only for Windows"
  Exit 1
}

if ($null -ne $env:CAPFORGE_HOME) {
  $RushHome = $env:CAPFORGE_HOME
}
else {
  if (Get-Command "capforge.exe" -ErrorAction SilentlyContinue) {
    $RushHome = (Get-Item (Get-Command "capforge.exe").Path).Directory.Parent.FullName
  }
  else {
    $RushHome = if ($env:LOCALAPPDATA) { "$env:LOCALAPPDATA\capforge" } else { "$Home\.local\share\capforge" }
  }
}
New-Item $RushHome -ItemType Directory -Force | Out-Null

$BinDir = "$RushHome\bin"
$Version = if ($env:CAPFORGE_VERSION) { $env:CAPFORGE_VERSION } else { $env:RUSH_VERSION }
$ZipUrl = if ($Version -and $Version -ne "latest") {
  "https://github.com/iagolirapasssos/capforge-cli/releases/download/v$($Version.TrimStart('v'))/capforge-x86_64-windows.zip"
}
else {
  "https://github.com/iagolirapasssos/capforge-cli/releases/latest/download/capforge-x86_64-windows.zip"
}
$ZipLocation = "$RushHome\capforge-x86_64-windows.zip"

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

Invoke-WebRequest -OutFile $ZipLocation $ZipUrl -UseBasicParsing

if (Get-Command Expand-Archive -ErrorAction SilentlyContinue) {
  Expand-Archive $ZipLocation -DestinationPath "$RushHome" -Force
}
else {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::ExtractToDirectory($ZipLocation, $RushHome)
}
Remove-Item $ZipLocation

Write-Output "Successfully downloaded the CapForge CLI binary at $RushHome\bin\capforge.exe"

$Yes = New-Object System.Management.Automation.Host.ChoiceDescription "&Yes"
$No = New-Object System.Management.Automation.Host.ChoiceDescription "&No"
$Options = [System.Management.Automation.Host.ChoiceDescription[]]($Yes, $No)

$Title = "CapForge CLI now needs the App Inventor runtime and build tools (about 140 MB)."
$Message = "Download them now?"
$Result = $host.ui.PromptForChoice($Title, $Message, $Options, 0)
if ($Result -eq 0) {
  Start-Process -NoNewWindow -FilePath "$BinDir\capforge.exe" -ArgumentList "deps", "sync", "--dev-deps" -Wait
}

$User = [EnvironmentVariableTarget]::User
$Path = [Environment]::GetEnvironmentVariable('Path', $User)
if (!(";$Path;".ToLower() -like "*;$BinDir;*".ToLower())) {
  [Environment]::SetEnvironmentVariable('Path', "$Path;$BinDir", $User)
  $Env:Path += ";$BinDir"
}

if ($Result -eq 0) {
  Write-Output "`nSuccess! Installed CapForge CLI at $BinDir\capforge.exe!"
  Write-Output "Run ``capforge --help`` to get started."
}
else {
  Write-Output "`nCapForge CLI has been partially installed at $BinDir\capforge.exe!"
  Write-Output "Please run ``capforge deps sync --dev-deps`` to download necessary Java libraries."
}
