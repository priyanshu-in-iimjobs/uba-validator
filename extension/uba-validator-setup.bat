<# : batch part. One-time setup, no admin rights: lets the UBA Validator extension start relay\relay.exe.
@echo off
rem The panel's "Set up" button downloads this file; it can also be double-clicked inside the extension folder.
set "UBA_BAT=%~f0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "iex (Get-Content -LiteralPath $env:UBA_BAT -Raw)"
echo.
pause
exit /b
#>
$id = 'ojpfmibpaoobgcbdcdfdfckmggegemga'
# Run from the extension folder: relay\ is next to this file. Downloaded: ask Chrome's profiles where the
# extension was loaded from (unpacked extensions keep their folder in "Secure Preferences").
$dirs = @(Split-Path -LiteralPath $env:UBA_BAT)
foreach ($f in Get-ChildItem "$env:LOCALAPPDATA\Google\Chrome\User Data\*\*Preferences" -ErrorAction SilentlyContinue) {
  foreach ($m in [regex]::Matches((Get-Content -LiteralPath $f.FullName -Raw), "`"$id`":\{.*?`"path`":(`"(?:[^`"\\]|\\.)*`")")) {
    $dirs += $m.Groups[1].Value | ConvertFrom-Json
  }
}
$dir = $dirs | Where-Object { Test-Path -LiteralPath "$_\relay\relay.exe" } | Select-Object -First 1
if (-not $dir) {
  Write-Host 'Could not find the UBA Validator folder (the one with relay\relay.exe).'
  Write-Host 'Unzip the UBA Validator zip, load its uba-validator folder in chrome://extensions, then run this again.'
  exit 1
}
$hostDir = "$env:LOCALAPPDATA\UBA Validator"
New-Item -ItemType Directory -Force $hostDir | Out-Null
$manifest = "$hostDir\com.iimjobs.uba_relay.json"
$json = [ordered]@{ name = 'com.iimjobs.uba_relay'; description = 'UBA Validator relay'; path = "$dir\relay\relay.exe";
  type = 'stdio'; allowed_origins = @("chrome-extension://$id/") } | ConvertTo-Json
[IO.File]::WriteAllText($manifest, $json)   # UTF-8 without BOM: Chrome reads it as JSON
$key = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.iimjobs.uba_relay'
New-Item -Force $key | Out-Null
Set-ItemProperty -LiteralPath $key -Name '(default)' -Value $manifest
Write-Host "Done. Chrome can now start $dir\relay\relay.exe."
Write-Host 'Go back to Chrome: the UBA Validator panel starts the inspector by itself.'
