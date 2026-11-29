#!/usr/bin/env bash
#
# 生成可拷贝到另一台机器的演示包：
#   ./package.sh              # 包含离线 embedding 模型
#   ./package.sh --no-model   # 不包含模型，首次启动时联网下载
#
# 输出：
#   release/EyeVault-demo-YYYYMMDD.zip
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RELEASE_DIR="$ROOT/release"
STAGE="$RELEASE_DIR/EyeVault-demo"
INCLUDE_MODEL=1

for arg in "$@"; do
  case "$arg" in
    --no-model) INCLUDE_MODEL=0 ;;
    -h|--help) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "未知参数：$arg" >&2; exit 1 ;;
  esac
done

info() { printf '\033[1;32m[package]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[package]\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31m[package]\033[0m %s\n' "$*" >&2; exit 1; }

command -v rsync >/dev/null 2>&1 || fail "需要 rsync"
command -v zip >/dev/null 2>&1 || fail "需要 zip"

info "清理 staging：$STAGE"
rm -rf "$STAGE"
mkdir -p "$STAGE" "$RELEASE_DIR"

info "复制项目文件（排除依赖、密钥、运行数据）..."
rsync -a \
  --exclude '.git/' \
  --exclude '.venv/' \
  --exclude '.venv*/' \
  --exclude 'node_modules/' \
  --exclude 'dist/' \
  --exclude '.run/' \
  --exclude 'release/' \
  --exclude '__pycache__/' \
  --exclude '*.pyc' \
  --exclude '.DS_Store' \
  --exclude 'backend/.env' \
  --exclude 'backend/data/eyevault.db' \
  --exclude 'backend/data/eyevault.db-*' \
  --exclude 'backend/data/chroma/' \
  --exclude 'backend/data/knowledge/uploads/' \
  "$ROOT/" "$STAGE/"

chmod +x "$STAGE/start.sh" "$STAGE/stop.sh" "$STAGE/status.sh" 2>/dev/null || true

# 用 SQLite backup API 复制一份一致的演示数据。
SEED_DB="$ROOT/backend/data/eyevault.db"
PYTHON_BIN="$ROOT/backend/.venv/bin/python"
if [[ -f "$SEED_DB" && -x "$PYTHON_BIN" ]]; then
  info "打包演示数据（seed/eyevault.db）..."
  mkdir -p "$STAGE/seed"
  "$PYTHON_BIN" - "$SEED_DB" "$STAGE/seed/eyevault.db" <<'PY'
import sqlite3
import sys

src, dst = sys.argv[1], sys.argv[2]
with sqlite3.connect(src) as source, sqlite3.connect(dst) as target:
    source.backup(target)
PY
else
  warn "没有找到 backend/data/eyevault.db，跳过演示数据"
fi

# 复制本地缓存的 bge 模型，方便目标机器离线加载。
if [[ "$INCLUDE_MODEL" == "1" ]]; then
  MODEL_ROOT="$HOME/.cache/huggingface/hub/models--BAAI--bge-small-zh-v1.5/snapshots"
  SNAPSHOT="$(find "$MODEL_ROOT" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | head -1 || true)"
  if [[ -n "$SNAPSHOT" ]]; then
    info "打包 bge-small-zh-v1.5（离线模型，约 92MB）..."
    mkdir -p "$STAGE/vendor/bge-small-zh-v1.5"
    rsync -aL "$SNAPSHOT/" "$STAGE/vendor/bge-small-zh-v1.5/"
    cat >"$STAGE/vendor/README.txt" <<'EOF'
BAAI/bge-small-zh-v1.5 is vendored for offline demo use.
Source: https://huggingface.co/BAAI/bge-small-zh-v1.5
The model files are copied from the local HuggingFace cache with symlinks dereferenced.
EOF
  else
    warn "本地没有缓存 bge 模型，包内不包含 vendor 模型"
  fi
else
  warn "已跳过 bge 模型（目标机器首次启动需要联网下载）"
fi

DATE="$(date +%Y%m%d)"
ZIP_NAME="EyeVault-demo-${DATE}.zip"
ZIP_PATH="$RELEASE_DIR/$ZIP_NAME"

info "生成 zip..."
rm -f "$ZIP_PATH"
(cd "$RELEASE_DIR" && zip -qry "$ZIP_NAME" "EyeVault-demo")

info "计算校验和..."
(cd "$RELEASE_DIR" && shasum -a 256 "$ZIP_NAME" >"$ZIP_NAME.sha256")

SIZE="$(du -sh "$ZIP_PATH" | awk '{print $1}')"
info "完成：$ZIP_PATH（$SIZE）"
echo
echo "目标机器："
echo "  unzip $ZIP_NAME"
echo "  cd EyeVault-demo"
echo "  cp backend/.env.example backend/.env   # 填 DEEPSEEK_API_KEY"
echo "  ./start.sh --full"
echo
echo "更详细的说明见包内 DEPLOY.md"