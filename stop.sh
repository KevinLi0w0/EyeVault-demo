#!/usr/bin/env bash
#
# 停止由 start.sh 启动的 EyeVault 前后端。
# 不会杀死不是本脚本启动的进程。
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RUN_DIR="$ROOT/.run"

info() { printf '\033[1;32m[EyeVault]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[EyeVault]\033[0m %s\n' "$*"; }

kill_tree() {
  local pid="$1"
  local child
  for child in $(pgrep -P "$pid" 2>/dev/null || true); do
    kill_tree "$child"
  done
  kill "$pid" 2>/dev/null || true
}

stop_one() {
  local name="$1"
  local pid_file="$RUN_DIR/$name.pid"
  if [[ ! -f "$pid_file" ]]; then
    warn "$name: 没有 PID 记录（可能不是 start.sh 启动的，未处理）"
    return 0
  fi
  local pid
  pid="$(cat "$pid_file" 2>/dev/null || true)"
  if [[ -z "$pid" ]] || ! kill -0 "$pid" 2>/dev/null; then
    rm -f "$pid_file"
    info "$name: 进程已退出"
    return 0
  fi

  info "停止 $name（pid $pid）..."
  kill_tree "$pid"
  for _ in $(seq 1 25); do
    if ! kill -0 "$pid" 2>/dev/null; then
      break
    fi
    sleep 0.2
  done
  if kill -0 "$pid" 2>/dev/null; then
    warn "$name 未在 5s 内退出，发送 SIGKILL"
    kill -9 "$pid" 2>/dev/null || true
  fi
  rm -f "$pid_file"
}

stop_one frontend
stop_one backend
rm -f "$RUN_DIR/frontend.port" "$RUN_DIR/backend.port"

info "已停止（日志保留在 $RUN_DIR）"