<#
.SYNOPSIS
  Remove the scale-bridge scheduled task and stop the bridge.

  powershell -ExecutionPolicy Bypass -File .\uninstall.ps1              # keep folder (config + logs)
  powershell -ExecutionPolicy Bypass -File .\uninstall.ps1 -RemoveFiles # delete C:\ScaleBridge too
#>
param(
  [string]$InstallDir = "C:\ScaleBridge",
  [string]$TaskName = "ScaleBridge",
  [switch]$RemoveFiles
)

$ErrorActionPreference = "Stop"
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host "Jalankan PowerShell sebagai Administrator." -ForegroundColor Red
  exit 1
}

if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
  Write-Host "Task '$TaskName' dihapus."
} else {
  Write-Host "Task '$TaskName' tidak ditemukan."
}

$exe = Join-Path $InstallDir "scale-bridge.exe"
Get-CimInstance Win32_Process -Filter "Name='scale-bridge.exe'" |
  Where-Object { $_.ExecutablePath -eq $exe } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

if ($RemoveFiles) {
  Start-Sleep -Seconds 1
  Remove-Item -Path $InstallDir -Recurse -Force -ErrorAction SilentlyContinue
  Write-Host "Folder $InstallDir dihapus."
} else {
  Write-Host "Folder $InstallDir dibiarkan (config dan log). Pakai -RemoveFiles untuk menghapus."
}
Write-Host "Selesai."
