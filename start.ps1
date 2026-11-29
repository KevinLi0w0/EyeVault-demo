<#
EyeVault 一键启动（Windows 原生 PowerShell 版，对应 start.sh）

  .\start.ps1                 开发模式（Vite dev，默认）
  .\start.ps1 -Prod           生产构建 + vite preview
  .\start.ps1 -Full           安装 Chroma / LangChain 可选依赖
  .\start.ps1 -Restart        先停止再启动
  .\start.ps1 -Open           启动后打开浏览器

端口可用参数覆盖：
  .\start.ps1 -BackendPort 8010 -FrontendPort 5180
#>
[CmdletBinding()]
param(
  [switch]$Prod,
  [switch]$Full,
  [switch]$Restart,
  [switch]$Open,
  [int]$BackendPort = 0,
  [int]$FrontendPort = 0
)

$ErrorActionPreference = 'Continue'  # 原生命令的 stderr 不应中断脚本，靠 $LASTEXITCODE 判断
$ROOT = $PSScriptRoot
$RUN_DIR = Join-Path $ROOT '.run'
$BACKEND_DIR = Join-Path $ROOT 'backend'
$FRONTEND_DIR = Join-Path $ROOT 'frontend'
$VENV_PY = Join-Path $BACKEND_DIR '.venv\Scripts\python.exe'

function Read-PortFile($name) {
  $p = Join-Path $RUN_DIR "$name.port"
  if (Test-Path $p) {
    $v = (Get-Content $p -Raw).Trim()
    if ($v) { return [int]$v }
  }
  return 0
}
if ($BackendPort -le 0) {
  $BackendPort = Read-PortFile 'backend'
  if ($BackendPort -le 0) { $BackendPort = 8000 }
}
if ($FrontendPort -le 0) {
  $FrontendPort = Read-PortFile 'frontend'
  if ($FrontendPort -le 0) { $FrontendPort = 5174 }
}

function Info($m) { Write-Host "[EyeVault] $m" -ForegroundColor Green }
function Warn($m) { Write-Host "[EyeVault] $m" -ForegroundColor Yellow }
function Fail($m) { Write-Host "[EyeVault] $m" -ForegroundColor Red; exit 1 }
function Port-InUse($port) {
  $conn = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
  return [bool]$conn
}
function Get-PidFile($name) {
  $p = Join-Path $RUN_DIR "$name.pid"
  if (-not (Test-Path $p)) { return 0 }
  $v = (Get-Content $p -Raw).Trim()
  if (-not $v) { return 0 }
  return [int]$v
}
function Test-Alive($procId) {
  if ($procId -le 0) { return $false }
  $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
  return [bool]$proc
}
function Test-BackendHealth {
  try {
    $r = Invoke-RestMethod "http://127.0.0.1:$BackendPort/api/health" -TimeoutSec 2
    return ($r.status -eq 'ok')
  } catch { return $false }
}

New-Item -ItemType Directory -Force $RUN_DIR | Out-Null

if ($Restart) {
  & (Join-Path $ROOT 'stop.ps1') | Out-Null
  Start-Sleep -Seconds 1
}

# 上次启动仍然健康则复用
$alreadyBackend = Test-Alive (Get-PidFile 'backend')
$alreadyFront = Test-Alive (Get-PidFile 'frontend')
if ($alreadyBackend -and $alreadyFront -and (Test-BackendHealth)) {
  $savedFront = Read-PortFile 'frontend'
  if ($savedFront -le 0) { $savedFront = $FrontendPort }
  Info 'EyeVault 已在运行'
  Write-Host "  前端: http://127.0.0.1:$savedFront"
  Write-Host "  后端: http://127.0.0.1:$BackendPort/api/health"
  if ($Open) { Start-Process "http://127.0.0.1:$savedFront" }
  exit 0
}

# ---------------------------------------------------------------- 后端
if (-not (Test-Path $VENV_PY)) {
  Info '创建 Python 虚拟环境（backend\.venv，需要 Python 3.10+）...'
  python -m venv (Join-Path $BACKEND_DIR '.venv')
}
& $VENV_PY -c 'import sys; raise SystemExit(0 if sys.version_info >= (3,10) else 1)'
if ($LASTEXITCODE -ne 0) { Fail 'backend\.venv 的 Python 低于 3.10，Agent/MCP 需要 3.10+' }

& $VENV_PY -c 'import fastapi, sqlalchemy, pydantic, uvicorn, multipart, pypdf, mcp' 2>$null
if ($LASTEXITCODE -ne 0) {
  Info '安装后端依赖（首次可能需要几分钟）...'
  Push-Location $BACKEND_DIR
  & $VENV_PY -m pip install -r requirements.txt
  Pop-Location
}

if ($Full) {
  Info '安装可选 RAG / LangChain 依赖...'
  Push-Location $BACKEND_DIR
  & $VENV_PY -m pip install -r requirements-rag.txt -r requirements-langchain.txt
  Pop-Location
}

$envFile = Join-Path $BACKEND_DIR '.env'
if (-not (Test-Path $envFile)) {
  Copy-Item (Join-Path $BACKEND_DIR '.env.example') $envFile
  Warn '已创建 backend\.env；如需真实 AI，请填入 DEEPSEEK_API_KEY（不填则 mock 模式运行）'
}
if (-not (Select-String -Path $envFile -Pattern '^DEEPSEEK_API_KEY=.+$' -Quiet)) {
  Warn '未检测到 DEEPSEEK_API_KEY，后端将以 mock 模式运行（流程仍完整）'
}

$SEED_DB = Join-Path $ROOT 'seed\eyevault.db'
$DATA_DB = Join-Path $BACKEND_DIR 'data\eyevault.db'
if ((Test-Path $SEED_DB) -and -not (Test-Path $DATA_DB)) {
  New-Item -ItemType Directory -Force (Join-Path $BACKEND_DIR 'data') | Out-Null
  Copy-Item $SEED_DB $DATA_DB
  Info '已载入打包的演示数据（seed\eyevault.db）'
}

$RAG_STATUS = '轻量回退'
& $VENV_PY -c 'import chromadb, sentence_transformers' 2>$null
if ($LASTEXITCODE -eq 0) { $RAG_STATUS = 'Chroma + bge-small-zh' }
$LC_STATUS = '直连 DeepSeek'
& $VENV_PY -c 'import langchain, langchain_openai' 2>$null
if ($LASTEXITCODE -eq 0) { $LC_STATUS = 'LangChain 编排' }
if ($RAG_STATUS -eq '轻量回退') { Warn '未安装 Chroma / sentence-transformers，回退轻量检索；需要神经 RAG 请运行 .\start.ps1 -Full' }
if ($LC_STATUS -eq '直连 DeepSeek') { Warn '未安装 LangChain，直连 DeepSeek；需要编排层请运行 .\start.ps1 -Full' }

$backendBusy = Port-InUse $BackendPort
if ($backendBusy) {
  if (Test-BackendHealth) {
    Info "复用已运行的后端：http://127.0.0.1:$BackendPort"
  } else {
    Fail "端口 $BackendPort 已被其他程序占用；请关闭占用，或用 .\start.ps1 -BackendPort 其他端口"
  }
} else {
  Info "启动 FastAPI 后端（端口 $BackendPort）..."
  $env:EYEVAULT_API = "http://127.0.0.1:$BackendPort/api"
  $vendorModel = Join-Path $ROOT 'vendor\bge-small-zh-v1.5'
  if (Test-Path $vendorModel) {
    if (-not $env:EMBEDDING_MODEL) { $env:EMBEDDING_MODEL = $vendorModel }
    $env:HF_HUB_OFFLINE = '1'
    $env:TRANSFORMERS_OFFLINE = '1'
  }
  Add-Content (Join-Path $RUN_DIR 'backend.log') "`n[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] starting backend"
  $bp = Start-Process -FilePath $VENV_PY `
    -ArgumentList '-m','uvicorn','app.main:app','--host','127.0.0.1','--port',"$BackendPort" `
    -WorkingDirectory $BACKEND_DIR -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $RUN_DIR 'backend.log') `
    -RedirectStandardError (Join-Path $RUN_DIR 'backend.err.log')
  Set-Content (Join-Path $RUN_DIR 'backend.pid') $bp.Id -Encoding ascii
}
Set-Content (Join-Path $RUN_DIR 'backend.port') $BackendPort -Encoding ascii

if (-not (Test-BackendHealth)) {
  Info '等待后端就绪（首次加载 Embedding 模型可能较慢）...'
  $ok = $false
  for ($i = 0; $i -lt 120; $i++) {
    Start-Sleep -Seconds 1
    if (Test-BackendHealth) { $ok = $true; break }
    if (-not (Test-Alive (Get-PidFile 'backend'))) {
      Get-Content (Join-Path $RUN_DIR 'backend.err.log') -Tail 30
      Fail '后端进程已退出，请查看 .run\backend.err.log'
    }
  }
  if (-not $ok) {
    Get-Content (Join-Path $RUN_DIR 'backend.log') -Tail 40
    Fail '后端 120s 内未就绪，请查看 .run\backend.log'
  }
}

# ---------------------------------------------------------------- 前端
if (-not (Test-Path (Join-Path $FRONTEND_DIR 'node_modules'))) {
  Info '安装前端依赖（首次可能需要几分钟）...'
  Push-Location $FRONTEND_DIR
  npm install --registry=https://registry.npmmirror.com
  Pop-Location
}

$frontBusy = Port-InUse $FrontendPort
if ($frontBusy) {
  $found = 0
  for ($p = $FrontendPort + 1; $p -le 5199; $p++) {
    if (-not (Port-InUse $p)) { $found = $p; break }
  }
  if ($found -eq 0) { Fail '5174-5199 没有可用端口' }
  Warn "端口 $FrontendPort 已被占用，改用 $found"
  $FrontendPort = $found
}

$nodeExe = (Get-Command node).Source
$viteJs = Join-Path $FRONTEND_DIR 'node_modules\vite\bin\vite.js'
$viteArgs = @($viteJs)
if ($Prod) {
  Info '构建前端生产包...'
  Push-Location $FRONTEND_DIR
  npm run build
  Pop-Location
  $viteArgs += 'preview'
}
$viteArgs += @('--host','127.0.0.1','--port',"$FrontendPort",'--strictPort')

$MODE = 'dev'
if ($Prod) { $MODE = 'prod' }
Info "启动前端（$MODE 模式，端口 $FrontendPort）..."
$env:VITE_API_TARGET = "http://127.0.0.1:$BackendPort"
Add-Content (Join-Path $RUN_DIR 'frontend.log') "`n[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] starting frontend ($MODE)"
$fp = Start-Process -FilePath $nodeExe -ArgumentList $viteArgs -WorkingDirectory $FRONTEND_DIR -WindowStyle Hidden -PassThru `
  -RedirectStandardOutput (Join-Path $RUN_DIR 'frontend.log') `
  -RedirectStandardError (Join-Path $RUN_DIR 'frontend.err.log')
Set-Content (Join-Path $RUN_DIR 'frontend.pid') $fp.Id -Encoding ascii
Set-Content (Join-Path $RUN_DIR 'frontend.port') $FrontendPort -Encoding ascii

Info '等待前端就绪...'
$frontOk = $false
for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Seconds 1
  try {
    $r = Invoke-WebRequest "http://127.0.0.1:$FrontendPort/" -TimeoutSec 2 -UseBasicParsing
    if ($r.StatusCode -eq 200) { $frontOk = $true; break }
  } catch { }
  if (-not (Test-Alive (Get-PidFile 'frontend'))) {
    Get-Content (Join-Path $RUN_DIR 'frontend.err.log') -Tail 30
    Fail '前端进程已退出，请查看 .run\frontend.err.log'
  }
}
if (-not $frontOk) {
  Get-Content (Join-Path $RUN_DIR 'frontend.log') -Tail 40
  Fail '前端 60s 内未就绪，请查看 .run\frontend.log'
}

Write-Host ''
Info 'EyeVault 已启动'
Write-Host "  前端:   http://127.0.0.1:$FrontendPort"
Write-Host "  后端:   http://127.0.0.1:$BackendPort/api/health"
Write-Host "  模式:   $MODE · $RAG_STATUS · $LC_STATUS"
Write-Host '  日志:   .run\backend.log / .run\frontend.log'
Write-Host '  停止:   .\stop.ps1'
Write-Host '  状态:   .\status.ps1'
if ($Open) { Start-Process "http://127.0.0.1:$FrontendPort" }
