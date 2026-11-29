# EyeVault 快速部署

本文档面向拿到 `EyeVault-demo.zip` 后，在另一台机器上快速启动演示的场景。

## 1. 环境要求

- macOS / Linux（Windows 建议使用 WSL2）
- Python **3.10+**（推荐安装 `uv`，脚本会自动用 3.11 创建 venv）
- Node.js 18+ / npm
- 首次安装依赖需要网络（pip / npm）
- 可选：DeepSeek API Key（真实 AI、Agent 模式需要）

检查：

```bash
python3 --version   # 或 python3.11 --version
node --version
npm --version
```

> `start.sh` 依赖 `lsof` 检查端口；macOS 自带，Linux 通常已安装。
> Windows 直接用仓库内的 `start.ps1 / stop.ps1 / status.ps1`（原生 PowerShell 版，参数与 `start.sh` 对应）：
>
> ```powershell
> .\start.ps1 -Full
> .\status.ps1
> .\stop.ps1
> ```
>
> 也仍可用 WSL2 或 Git Bash 运行 `start.sh`（Git Bash 需自行安装 `lsof`）。

## 2. 解压并启动

```bash
unzip EyeVault-demo.zip
cd EyeVault-demo

cp backend/.env.example backend/.env
# 编辑 backend/.env，填入 DEEPSEEK_API_KEY
# 不填也能启动，自动 mock 模式

chmod +x start.sh stop.sh status.sh
./start.sh --full
```

`--full` 会安装：

- Chroma + sentence-transformers（神经 RAG）
- LangChain 编排层

首次安装可能需要几分钟。

启动后：

- 前端：<http://127.0.0.1:5174>
- 后端：<http://127.0.0.1:8000/api/health>
- Agent：工作台向下滚动到「问 Agent」

## 3. 包里已经带了什么

为了减少首次演示等待：

- `seed/eyevault.db`：预置演示数据（画像、检测、报告、计划）
- `vendor/bge-small-zh-v1.5/`：离线 Embedding 模型
- `frontend/public/models/`、`frontend/public/wasm/`：MediaPipe 浏览器模型

首次启动时：

1. 如果没有 `backend/data/eyevault.db`，自动复制 `seed/eyevault.db`
2. 如果存在 `vendor/bge-small-zh-v1.5`，自动设置本地 Embedding 路径
3. 如果 `backend/data/chroma/` 不存在，会用知识库文档重建索引

如果包内没有 `vendor/bge-small-zh-v1.5`，首次启动会从 HuggingFace 下载模型。

## 4. 常用命令

```bash
./start.sh              # 开发模式启动
./start.sh --open       # 启动后打开浏览器
./start.sh --full       # 安装可选 RAG/LangChain 依赖（首次推荐）
./start.sh --prod       # 构建生产前端并用 vite preview 启动
./start.sh --restart    # 停止后重启
./stop.sh               # 停止
./status.sh             # 查看进程与健康状态
```

日志：

```text
.run/backend.log
.run/frontend.log
```

## 5. 端口冲突

```bash
BACKEND_PORT=8010 FRONTEND_PORT=5180 ./start.sh
```

前端会自动把 `/api` 代理到对应后端端口。

## 6. 恢复干净演示数据

```bash
./stop.sh
rm -f backend/data/eyevault.db
rm -rf backend/data/chroma
./start.sh --full
```

重新启动时会再次复制 `seed/eyevault.db`。

也可以在设置页使用「清空本机数据」或「载入演示数据」。

## 7. 常见问题

### 首次启动很慢

通常是 pip / npm / Embedding 模型加载导致。看日志：

```bash
tail -f .run/backend.log
tail -f .run/frontend.log
```

### Agent 显示 MCP 未连接

确认：

```bash
curl http://127.0.0.1:8000/api/agent/tools
```

并确认后端 Python 版本 ≥3.10：

```bash
backend/.venv/bin/python --version
```

### 知识库上传后没有变化

上传成功后会自动重建 Chroma；如果失败，查看后端日志。PDF 需要可提取文本，扫描版 PDF 暂不支持 OCR。

### 摄像头不可用

浏览器摄像头需要在 `localhost` 或 HTTPS 下运行。无摄像头时仍可用键盘和手动距离完成检测。

## 8. 安全提示

- 不要把含真实 `DEEPSEEK_API_KEY` 的 `backend/.env` 打包或发给别人。
- 本项目为本地演示，不收集真实健康数据，不构成医疗诊断。
- 红旗下症状请直接就医。