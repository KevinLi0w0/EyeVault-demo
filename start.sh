#!/usr/bin/env bash
#
# EyeVault 一键启动（本地演示）
#
#   ./start.sh                 开发模式（Vite dev，默认）
#   ./start.sh --prod          生产构建 + vite preview
#   ./start.sh --full          首次安装时同时安装 Chroma / LangChain 可选依赖
#   ./start.sh --restart       先停止本脚本启动的进程，再启动
#   ./start.sh --open          启动后打开浏览器
#
# 端口可用环境变量覆盖：
#   BACKEND_PORT=8000 FRONTEND_PORT=5174 ./start.sh
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RUN_DIR="$ROOT/.run"
BACKEND_DIR="$ROOT/backend"
FRONTEND_DIR="$ROOT/frontend"
VENV_PY="$BACKEND_DIR/.venv/bin/python"
BACKEND_PORT="${BACKEND_PORT:-$(cat "$RUN_DIR/backend.port" 2>/dev/null || echo 8000)}"
FRONTEND_PORT="${FRONTEND_PORT:-$(cat "$RUN_DIR/frontend.port" 2>/dev/null || echo 5174)}"
START_TIMEOUT="${START_TIMEOUT:-90}"

MODE="dev"
INSTALL_FULL=0
RESTART=0
OPEN_BROWSER=0

usage() {
  cat <<'EOF'
EyeVault 一键启动（本地演示）

  ./start.sh                 开发模式（Vite dev，默认）
  ./start.sh --prod          生产构建 + vite preview
  ./start.sh --full          首次安装时同时安装 Chroma / LangChain 可选依赖
  ./start.sh --restart       先停止本脚本启动的进程，再启动
  ./start.sh --open          启动后打开浏览器

端口可用环境变量覆盖：
  BACKEND_PORT=8000 FRONTEND_PORT=5174 ./start.sh
EOF
}

for arg in "$@"; do
  case "$arg" in
    --prod) MODE="prod" ;;
    --full) INSTALL_FULL=1 ;;
    --restart) RESTART=1 ;;
    --open) OPEN_BROWSER=1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "未知参数：$arg（使用 --help 查看）" >&2; exit 1 ;;
  esac
done

info() { printf '\033[1;32m[EyeVault]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[EyeVault]\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31m[EyeVault]\033[0m %s\n' "$*" >&2; exit 1; }

need() { command -v "$1" >/dev/null 2>&1 || fail "缺少 $1，请先安装后重试"; }
need python3
need node
need npm
need curl
need lsof

port_in_use() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }
pid_alive() { [[ -f "$1" ]] && kill -0 "$(cat "$1" 2>/dev/null || echo 0)" 2>/dev/null; }
health_ok() { curl -fsS --max-time 2 "http://127.0.0.1:$BACKEND_PORT/api/health" 2>/dev/null | grep -q '"status":"ok"'; }
front_ok() { [[ -n "${1:-}" ]] && curl -fsS --max-time 2 "http://127.0.0.1:$1/" >/dev/null 2>&1; }

find_free_port() {
  local port
  for port in $(seq "$1" "$2"); do
    if ! port_in_use "$port"; then
      echo "$port"
      return 0
    fi
  done
  return 1
}

open_url() {
  if command -v open >/dev/null 2>&1; then
    open "$1" >/dev/null 2>&1 || true
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$1" >/dev/null 2>&1 || true
  fi
}

mkdir -p "$RUN_DIR"

BACKEND_STARTED=0
FRONTEND_STARTED=0
cleanup_on_error() {
  if [[ "${BACKEND_STARTED:-0}" == "1" || "${FRONTEND_STARTED:-0}" == "1" ]]; then
    printf '\033[1;33m[EyeVault]\033[0m 启动失败，正在停止本次启动的进程...\n' >&2
    "$ROOT/stop.sh" >/dev/null 2>&1 || true
  fi
}
trap cleanup_on_error ERR

if [[ "$RESTART" == "1" && -x "$ROOT/stop.sh" ]]; then
  "$ROOT/stop.sh" || true
fi

# 如果上一次启动的两个服务都还活着，直接复用。
if pid_alive "$RUN_DIR/backend.pid" && pid_alive "$RUN_DIR/frontend.pid" && health_ok; then
  saved_front="$(cat "$RUN_DIR/frontend.port" 2>/dev/null || echo "$FRONTEND_PORT")"
  if front_ok "$saved_front"; then
    info "EyeVault 已在运行"
    echo "  前端: http://127.0.0.1:$saved_front"
    echo "  后端: http://127.0.0.1:$BACKEND_PORT/api/health"
    echo "  停止: $ROOT/stop.sh"
    [[ "$OPEN_BROWSER" == "1" ]] && open_url "http://127.0.0.1:$saved_front"
    exit 0
  fi
fi

# ---------------------------------------------------------------- 后端
install_requirements() {
  if command -v uv >/dev/null 2>&1; then
    (cd "$BACKEND_DIR" && uv pip install --python "$VENV_PY" --index-url https://pypi.org/simple "$@")
  else
    (cd "$BACKEND_DIR" && "$VENV_PY" -m pip install --index-url https://pypi.org/simple "$@")
  fi
}

if [[ ! -x "$VENV_PY" ]]; then
  info "创建 Python 虚拟环境（backend/.venv，需要 Python 3.10+）..."
  if command -v uv >/dev/null 2>&1; then
    uv venv --python 3.11 "$BACKEND_DIR/.venv"
  else
    PYTHON_BIN=""
    for candidate in python3.12 python3.11 python3.10; do
      if command -v "$candidate" >/dev/null 2>&1; then
        PYTHON_BIN="$candidate"
        break
      fi
    done
    [[ -n "$PYTHON_BIN" ]] || fail "Agent/MCP 需要 Python 3.10+；请安装 uv 或 Python 3.11 后重试"
    "$PYTHON_BIN" -m venv "$BACKEND_DIR/.venv"
  fi
fi

if ! "$VENV_PY" -c 'import sys; raise SystemExit(0 if sys.version_info >= (3, 10) else 1)'; then
  fail "backend/.venv 是 Python $("$VENV_PY" -c 'import sys; print(sys.version.split()[0])')，Agent/MCP 需要 3.10+。请删除 backend/.venv 后重试"
fi

if ! "$VENV_PY" -c 'import fastapi, sqlalchemy, pydantic, uvicorn, multipart, pypdf, mcp' >/dev/null 2>&1; then
  info "安装后端依赖（首次可能需要几分钟）..."
  install_requirements -r requirements.txt
fi

if [[ "$INSTALL_FULL" == "1" ]]; then
  info "安装可选 RAG / LangChain 依赖..."
  install_requirements -r requirements-rag.txt -r requirements-langchain.txt
fi

if [[ ! -f "$BACKEND_DIR/.env" ]]; then
  cp "$BACKEND_DIR/.env.example" "$BACKEND_DIR/.env"
  warn "已创建 backend/.env；如需真实 AI，请填入 DEEPSEEK_API_KEY（不填则以 mock 模式运行）"
fi
if ! grep -Eq '^DEEPSEEK_API_KEY=.+$' "$BACKEND_DIR/.env" 2>/dev/null; then
  warn "未检测到 DEEPSEEK_API_KEY，后端将以 mock 模式运行（流程仍完整）"
fi

SEED_DB="$ROOT/seed/eyevault.db"
if [[ -f "$SEED_DB" && ! -f "$BACKEND_DIR/data/eyevault.db" ]]; then
  mkdir -p "$BACKEND_DIR/data"
  cp "$SEED_DB" "$BACKEND_DIR/data/eyevault.db"
  info "已载入打包的演示数据（seed/eyevault.db）"
fi

RAG_STATUS="轻量回退"
if "$VENV_PY" -c 'import chromadb, sentence_transformers' >/dev/null 2>&1; then
  RAG_STATUS="Chroma + bge-small-zh"
fi
LC_STATUS="直连 DeepSeek"
if "$VENV_PY" -c 'import langchain, langchain_openai' >/dev/null 2>&1; then
  LC_STATUS="LangChain 编排"
fi
if [[ "$RAG_STATUS" == "轻量回退" ]]; then
  warn "未安装 Chroma / sentence-transformers，将回退轻量检索；需要神经 RAG 请运行 ./start.sh --full"
fi
if [[ "$LC_STATUS" == "直连 DeepSeek" ]]; then
  warn "未安装 LangChain，将直连 DeepSeek；需要编排层请运行 ./start.sh --full"
fi

if port_in_use "$BACKEND_PORT"; then
  if health_ok; then
    info "复用已运行的后端：http://127.0.0.1:$BACKEND_PORT"
  else
    fail "端口 $BACKEND_PORT 已被其他程序占用。请关闭占用，或使用 BACKEND_PORT=其他端口 ./start.sh"
  fi
else
  info "启动 FastAPI 后端（端口 $BACKEND_PORT）..."
  printf '\n[%s] starting backend\n' "$(date '+%Y-%m-%d %H:%M:%S')" >>"$RUN_DIR/backend.log"
  (
    cd "$BACKEND_DIR"
    export EYEVAULT_API="http://127.0.0.1:$BACKEND_PORT/api"
    if [[ -d "$ROOT/vendor/bge-small-zh-v1.5" ]]; then
      export EMBEDDING_MODEL="${EMBEDDING_MODEL:-$ROOT/vendor/bge-small-zh-v1.5}"
      export HF_HUB_OFFLINE=1
      export TRANSFORMERS_OFFLINE=1
    fi
    nohup "$VENV_PY" -m uvicorn app.main:app --host 127.0.0.1 --port "$BACKEND_PORT" \
      >>"$RUN_DIR/backend.log" 2>&1 &
    echo $! >"$RUN_DIR/backend.pid"
  )
  BACKEND_STARTED=1
fi

printf '%s' "$BACKEND_PORT" >"$RUN_DIR/backend.port"

if [[ "$BACKEND_STARTED" == "1" ]]; then
  info "等待后端就绪（首次加载 Embedding 模型可能较慢）..."
  for _ in $(seq 1 "$START_TIMEOUT"); do
    if health_ok; then break; fi
    if ! pid_alive "$RUN_DIR/backend.pid"; then
      tail -30 "$RUN_DIR/backend.log" || true
      fail "后端进程已退出，请查看 $RUN_DIR/backend.log"
    fi
    sleep 1
  done
  if ! health_ok; then
    tail -40 "$RUN_DIR/backend.log" || true
    fail "后端 ${START_TIMEOUT}s 内未就绪，请查看 $RUN_DIR/backend.log"
  fi
fi

# ---------------------------------------------------------------- 前端
if [[ ! -d "$FRONTEND_DIR/node_modules" ]]; then
  info "安装前端依赖（首次可能需要几分钟）..."
  (cd "$FRONTEND_DIR" && npm install --registry=https://registry.npmjs.org)
fi

if port_in_use "$FRONTEND_PORT"; then
  warn "端口 $FRONTEND_PORT 已被占用，自动寻找下一个可用端口"
  FRONTEND_PORT="$(find_free_port $((FRONTEND_PORT + 1)) 5199)" || fail "5174–5199 没有可用端口"
fi

if [[ "$MODE" == "prod" ]]; then
  info "构建前端生产包..."
  (cd "$FRONTEND_DIR" && npm run build)
  FRONTEND_CMD=("$FRONTEND_DIR/node_modules/.bin/vite" preview --host 127.0.0.1 --port "$FRONTEND_PORT" --strictPort)
else
  FRONTEND_CMD=("$FRONTEND_DIR/node_modules/.bin/vite" --host 127.0.0.1 --port "$FRONTEND_PORT" --strictPort)
fi

info "启动前端（$MODE 模式，端口 $FRONTEND_PORT）..."
printf '\n[%s] starting frontend (%s)\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$MODE" >>"$RUN_DIR/frontend.log"
(
  cd "$FRONTEND_DIR"
  export VITE_API_TARGET="http://127.0.0.1:$BACKEND_PORT"
  nohup "${FRONTEND_CMD[@]}" >>"$RUN_DIR/frontend.log" 2>&1 &
  echo $! >"$RUN_DIR/frontend.pid"
)
FRONTEND_STARTED=1
printf '%s' "$FRONTEND_PORT" >"$RUN_DIR/frontend.port"

info "等待前端就绪..."
for _ in $(seq 1 45); do
  if front_ok "$FRONTEND_PORT"; then break; fi
  if ! pid_alive "$RUN_DIR/frontend.pid"; then
    tail -30 "$RUN_DIR/frontend.log" || true
    fail "前端进程已退出，请查看 $RUN_DIR/frontend.log"
  fi
  sleep 1
done
if ! front_ok "$FRONTEND_PORT"; then
  tail -40 "$RUN_DIR/frontend.log" || true
  fail "前端 45s 内未就绪，请查看 $RUN_DIR/frontend.log"
fi

if ! curl -fsS --max-time 3 "http://127.0.0.1:$FRONTEND_PORT/api/health" 2>/dev/null | grep -q '"status":"ok"'; then
  warn "前端已启动，但 /api 代理检查失败；请确认后端在 $BACKEND_PORT"
fi

echo
info "EyeVault 已启动"
echo "  前端:   http://127.0.0.1:$FRONTEND_PORT"
echo "  后端:   http://127.0.0.1:$BACKEND_PORT/api/health"
echo "  模式:   $MODE · $RAG_STATUS · $LC_STATUS"
echo "  日志:   $RUN_DIR/backend.log"
echo "          $RUN_DIR/frontend.log"
echo "  停止:   $ROOT/stop.sh"
echo "  状态:   $ROOT/status.sh"
if [[ "$OPEN_BROWSER" == "1" ]]; then
  open_url "http://127.0.0.1:$FRONTEND_PORT"
fi