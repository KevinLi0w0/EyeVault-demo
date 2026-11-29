<#
EyeVault 停止脚本（Windows 原生 PowerShell 版，对应 stop.sh）
  .\stop.ps1
#>
$ROOT = $PSScriptRoot
$RUN_DIR = Join-Path $ROOT '.run'

function Info($m) { Write-Host "[EyeVault] $m" -ForegroundColor Green }

foreach ($name in @('frontend', 'backend')) {
  $pidFile = Join-Path $RUN_DIR "$name.pid"
  if (-not (Test-Path $pidFile)) { continue }
  $procId = 0
  $raw = (Get-Content $pidFile -Raw).Trim()
  if ($raw) { [int]::TryParse($raw, [ref]$procId) | Out-Null }
  if ($procId -le 0) {
    Remove-Item $pidFile -ErrorAction SilentlyContinue
    continue
  }
  $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
  if ($proc) {
    # 连带子进程一起结束（vite 会派生子进程）
    & taskkill /PID $procId /T /F 2>&1 | Out-Null
    Info "已停止 $name（PID $procId）"
  }
  Remove-Item $pidFile -ErrorAction SilentlyContinue
  Remove-Item (Join-Path $RUN_DIR "$name.port") -ErrorAction SilentlyContinue
}

Info 'EyeVault 已停止'
