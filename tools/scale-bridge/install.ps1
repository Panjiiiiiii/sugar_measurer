<#
.SYNOPSIS
  Install or update scale-bridge so it starts automatically at boot.

.DESCRIPTION
  - Copies scale-bridge.exe to the install folder (default C:\ScaleBridge).
  - Keeps an existing scale-bridge.config.json; creates one from the example if missing.
  - Registers the Task Scheduler task "ScaleBridge" (at startup, as LOCAL SERVICE,
    no time limit, restart on failure). The exe runs in "supervise" mode, which
    restarts the bridge if it stops and writes logs\scale-bridge.log (rotated).
  - Running it again performs an update (stops, replaces the exe, starts).

  Run in an elevated PowerShell (Run as administrator):
    powershell -ExecutionPolicy Bypass -File .\install.ps1
#>
param(
  [string]$InstallDir = "C:\ScaleBridge",
  [string]$SourceExe = (Join-Path $PSScriptRoot "scale-bridge.exe"),
  [string]$TaskName = "ScaleBridge"
)

$ErrorActionPreference = "Stop"

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host "Jalankan PowerShell sebagai Administrator (klik kanan > Run as administrator)." -ForegroundColor Red
  exit 1
}
if (-not (Test-Path $SourceExe)) {
  Write-Host "File tidak ditemukan: $SourceExe" -ForegroundColor Red
  exit 1
}

$exe = Join-Path $InstallDir "scale-bridge.exe"
$config = Join-Path $InstallDir "scale-bridge.config.json"
$example = Join-Path $InstallDir "scale-bridge.config.example.json"
$logDir = Join-Path $InstallDir "logs"
$logFile = Join-Path $logDir "scale-bridge.log"

Write-Host "== Stop versi lama (jika ada) =="
if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
}
Get-CimInstance Win32_Process -Filter "Name='scale-bridge.exe'" |
  Where-Object { $_.ExecutablePath -eq $exe } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 1

Write-Host "== Salin file ke $InstallDir =="
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
Copy-Item -Path $SourceExe -Destination $exe -Force
$srcExample = Join-Path (Split-Path $SourceExe) "scale-bridge.config.example.json"
if (Test-Path $srcExample) { Copy-Item -Path $srcExample -Destination $example -Force }
if (-not (Test-Path $config)) {
  if (Test-Path $example) {
    Copy-Item -Path $example -Destination $config
    Write-Host "Config baru dibuat: $config  -> WAJIB diedit (allowedOrigins, field)." -ForegroundColor Yellow
  } else {
    Write-Host "Tidak ada scale-bridge.config.example.json; buat $config secara manual." -ForegroundColor Yellow
  }
} else {
  Write-Host "Config lama dipakai: $config"
}

# LOCAL SERVICE only needs to write the logs folder.
& icacls $logDir /grant "*S-1-5-19:(OI)(CI)M" /T /Q | Out-Null

Write-Host "== Cek config =="
& $exe check --config $config
if ($LASTEXITCODE -ne 0) {
  Write-Host "Config belum valid. Bridge tetap dipasang dan akan mencoba lagi tiap 30 detik setelah config diperbaiki." -ForegroundColor Yellow
}

Write-Host "== Daftarkan Task Scheduler '$TaskName' =="
$action = New-ScheduledTaskAction -Execute $exe -Argument "supervise --config `"$config`" --log-file `"$logFile`"" -WorkingDirectory $InstallDir
$trigger = New-ScheduledTaskTrigger -AtStartup
$taskPrincipal = New-ScheduledTaskPrincipal -UserId "NT AUTHORITY\LOCAL SERVICE" -LogonType ServiceAccount -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -StartWhenAvailable -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $taskPrincipal -Settings $settings `
  -Description "scale-bridge: jembatan timbangan -> web app (http://localhost:17801)" -Force | Out-Null

Start-ScheduledTask -TaskName $TaskName
Start-Sleep -Seconds 3

Write-Host "== Tes http://localhost:17801/health =="
try {
  $port = 17801
  try { $port = (Get-Content $config -Raw | ConvertFrom-Json).bridgePort } catch {}
  if (-not $port) { $port = 17801 }
  $r = Invoke-RestMethod -Uri "http://localhost:$port/health" -TimeoutSec 5
  Write-Host ("OK: versi {0}, vendorReachable={1}" -f $r.version, $r.vendorReachable) -ForegroundColor Green
  if (-not $r.vendorReachable) { Write-Host "Program vendor timbangan belum menjawab. Pastikan program vendor berjalan." -ForegroundColor Yellow }
} catch {
  Write-Host "Bridge belum menjawab. Lihat log: $logFile" -ForegroundColor Yellow
}
Write-Host "Selesai."
