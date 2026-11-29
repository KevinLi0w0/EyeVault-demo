<#
EyeVault 状态脚本（Windows 原生 PowerShell 版，对应 status.sh）
  .\status.ps1
#>
$ROOT = $PSScriptRoot
$RUN_DIR = Join-Path $ROOT '.run'

function Read-File($p) {
  if (Test-Path $p) { return (Get-Content $p -Raw).Trim() }
  return ''
}

$bPort = Read-File (Join-Path $RUN_DIR 'backend.port')
if (-not $bPort) { $bPort = '8000' }
$fPort = Read-File (Join-Path $RUN_DIR 'frontend.port')
if (-not $fPort) { $fPort = '5174' }

foreach ($name in @('backend', 'frontend')) {
  $procId = Read-File (Join-Path $RUN_DIR "$name.pid")
  $alive = $false
  if ($procId) { $alive = [bool](Get-Process -Id ([int]$procId) -ErrorAction SilentlyContinue) }
  if ($alive) {
    Write-Host ("{0,-9} 运行中  PID {1}" -f $name, $procId) -ForegroundColor Green
  } else {
    Write-Host ("{0,-9} 未运行" -f $name) -ForegroundColor DarkGray
  }
}

try {
  $h = Invoke-RestMethod "http://127.0.0.1:$bPort/api/health" -TimeoutSec 3
  Write-Host ''
  Write-Host "后端健康  http://127.0.0.1:$bPort/api/health"
  $h | Format-List
} catch {
  Write-Host "后端不健康: $($_.Exception.Message)" -ForegroundColor Yellow
}

try {
  $r = Invoke-WebRequest "http://127.0.0.1:$fPort/" -TimeoutSec 3 -UseBasicParsing
  Write-Host "前端      http://127.0.0.1:$fPort/  (HTTP $($r.StatusCode))"
} catch {
  Write-Host "前端不可访问: $($_.Exception.Message)" -ForegroundColor Yellow
}
