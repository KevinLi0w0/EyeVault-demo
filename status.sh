#!/usr/bin/env bash
#
# 查看 start.sh 启动的 EyeVault 运行状态。
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RUN_DIR="$ROOT/.run"
BACKEND_PORT="${BACKEND_PORT:-$(cat "$RUN_DIR/backend.port" 2>/dev/null || echo 8000)}"
FRONTEND_PORT="${FRONTEND_PORT:-$(cat "$RUN_DIR/frontend.port" 2>/dev/null || echo 5174)}"

info() { printf '\033[1;32m[EyeVault]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[EyeVault]\033[0m %s\n' "$*"; }

pid_alive() {
  [[ -f "$1" ]] && kill -0 "$(cat "$1" 2>/dev/null || echo 0)" 2>/dev/null
}

echo "EyeVault 状态"
echo "  前端: http://127.0.0.1:$FRONTEND_PORT"
echo "  后端: http://127.0.0.1:$BACKEND_PORT/api/health"

if pid_alive "$RUN_DIR/backend.pid"; then
  echo "  后端进程: 运行中（pid $(cat "$RUN_DIR/backend.pid")）"
else
  warn "后端进程: 未由 start.sh 启动或已退出"
fi

if pid_alive "$RUN_DIR/frontend.pid"; then
  echo "  前端进程: 运行中（pid $(cat "$RUN_DIR/frontend.pid")）"
else
  warn "前端进程: 未由 start.sh 启动或已退出"
fi

health="$(curl -fsS --max-time 3 "http://127.0.0.1:$BACKEND_PORT/api/health" 2>/dev/null || true)"
if [[ -n "$health" ]]; then
  echo "  健康检查: $health"
else
  warn "健康检查: 后端不可达"
fi

if curl -fsS --max-time 3 "http://127.0.0.1:$FRONTEND_PORT/" >/dev/null 2>&1; then
  echo "  页面检查: 正常"
else
  warn "页面检查: 前端不可达"
fi