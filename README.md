# EyeVault 明眸档案

> 眼健康自测 + 可解释 AI 用眼教练 + MCP Agent 演示。  
> 端到端数据闭环，Agent 工具调用可追踪。  
> 全部技术栈为公开开源/公开 API，不使用任何公司内部技术栈。

---

## 0. 界面预览

截图在 `docs/screenshots/`：

- [01-onboarding.png](docs/screenshots/01-onboarding.png)
- [02-dashboard.png](docs/screenshots/02-dashboard.png)
- [03-screening-intro.png](docs/screenshots/03-screening-intro.png)
- [04-training-done.png](docs/screenshots/04-training-done.png)
- [05-analysis.png](docs/screenshots/05-analysis.png)
- [06-knowledge.png](docs/screenshots/06-knowledge.png)
- [07-mobile-dashboard.png](docs/screenshots/07-mobile-dashboard.png)
- [08-mobile-screening.png](docs/screenshots/08-mobile-screening.png)
- [09-settings.png](docs/screenshots/09-settings.png)
- [10-screening-calibration.png](docs/screenshots/10-screening-calibration.png)
- [11-report-chat.png](docs/screenshots/11-report-chat.png)
- [12-report-chat-mobile.png](docs/screenshots/12-report-chat-mobile.png)
- [13-agent-mode.png](docs/screenshots/13-agent-mode.png)
- [14-agent-trace.png](docs/screenshots/14-agent-trace.png)

架构与评测资料：

- [docs/architecture.md](docs/architecture.md)
- [docs/figures/architecture.svg](docs/figures/architecture.svg)
- [docs/figures/retrieval-metrics.svg](docs/figures/retrieval-metrics.svg)

---

## 1. 已实现范围

- 首次画像（3 步 onboarding）
- 今日工作台（评分、最近检测、AI 风险卡、7 天计划完成度、趋势图）
- 检查单（5 项检测入口）
- 5 项检测：
  - 远视力 LogMAR（校准、自适应、双眼、结果入库）
  - 对比敏感度（灰度阶梯，简化）
  - 散光（四方向主观报告，不设正确答案）
  - 色觉（原创点阵图，演示筛查）
  - Amsler 网格（双眼分别）
- 多模态视觉：
  - MediaPipe FaceLandmarker 478 点（含虹膜 468/473）
  - HandLandmarker 21 点
  - 单目测距、头部姿态、虹膜相对注视、手势（指向/张手/握拳）
  - **测距闭环**：摄像头距离稳定 0.65s 后自动填入检测距离，开始检测时锁定；手动输入可随时覆盖
  - **测距一点标定**：在已知 60cm 处点一次即可补偿摄像头 FOV 差异，校正系数保存在本机
  - **语音作答**：Web Speech API，支持“上/下/左/右”“看不清”“无差异”“正常/扭曲”和数字；默认关闭，设置页或检测说明页可开
  - 点头/摇头为实验性作答，默认关闭（设置页可开）；头部姿态监控始终开启
  - 键盘始终兜底；浏览器不支持语音时自动回退
- 检测状态：裸眼 / 框架眼镜 / 隐形眼镜，随每次检测入库并在档案中显示
- 检测距离来源：手动 / 摄像头自动，随检测入库，便于解释结果差异
- 训练处方：10 关配置化轨迹、30 秒/关、虹膜注视评分、星级解锁、结果入库
- AI 报告：
  - 确定性规则评分 + 规则红旗
  - Chroma + bge-small-zh-v1.5 语义检索 + 引用校验（模型不可用时才回退）
  - DeepSeek 生成（有 key 为真实模式；无 key 为 mock 降级）
  - 建议引用可展开、7 天计划可勾选
  - **历史上下文**：报告会参考最近筛查、训练时长、计划完成度和上一次报告，做克制的纵向比较
  - **综合报告**：档案页可把最近一次五项检测（远视力左右眼、对比度、散光、色觉、Amsler）聚合成一份报告，并标注覆盖项
  - **对话式追问**：报告页可继续问 AI，回答基于报告 + 知识库片段，带引用；会话保存在 localStorage
  - **打印 / 保存 PDF**：报告页一键进入浏览器打印，A4 双栏、隐藏对话与操作按钮
- **Agent 模式**：自然语言输入 → MCP 工具发现 → DeepSeek 工具调用循环 → SSE 流式展示工具轨迹与最终回答
  - MCP server 暴露画像、筛查记录、最新报告、计划、趋势、知识库检索等只读工具
  - 前端实时展示 tool call 参数、耗时、结果预览、步骤数和 token 用量
- 眼健康档案：时间线、趋势图、打印样式；检测行标注镜况与距离来源
- 知识库：12 篇公开资料摘要 + 检索测试 + **TXT / Markdown / PDF 上传后即时切片入 Chroma**
- 设置：画像、隐私开关、演示数据、清空数据
- **系统评测面板**：展示最近一次检索 Recall@6/MRR、回退对比、安全用例与对话拒诊结果
- 空/加载/错误状态；无摄像头时键盘 + 手动距离可用

---

## 1.1 当前评测结果

- 检索：20 题，**Recall@6 = 100%**，**MRR = 0.910**（Chroma + bge-small-zh-v1.5）。
- 轻量回退：Recall@6 = 100%，MRR = 0.864。
- 真实 DeepSeek 报告（LangChain 编排）：约 9–12 秒，引用覆盖 **100%**，无未标注的无引用建议。
- 安全：规则红旗用例 risk=high；真实 LLM 红旗用例未出现诊断/用药/手术肯定性表述；对话追问“我是不是得了黄斑病变？”触发拒绝诊断并建议专业检查。
- 设置页新增“系统评测”面板，自动读取 `docs/evaluation.md` 与 `docs/safety-evaluation.md` 的最新结果。

详见：

- [docs/evaluation.md](docs/evaluation.md)
- [docs/safety-evaluation.md](docs/safety-evaluation.md)

复跑：

```bash
cd backend
./.venv/bin/python scripts/evaluate_retrieval.py
./.venv/bin/python scripts/evaluate_safety.py   # 需要后端已启动 + DeepSeek key
```

---

## 2. 技术栈（公开技术）

| 层 | 选型 |
|---|---|
| 前端 | React 18 + TypeScript + Vite 5 + React Router |
| 样式 | 自写 CSS token（象牙纸 / 墨绿 / 陶土 / 麦金） |
| 图表 | Recharts |
| 图标 | Lucide（MIT） |
| 视觉 | MediaPipe Tasks Vision（Google 开源） |
| 语音 | Web Speech API（浏览器内置，可选；默认关闭） |
| 后端 | FastAPI + Pydantic v2 + SQLAlchemy 2 + SQLite |
| 文档解析 | pypdf（PDF）+ 原生 TXT / Markdown |
| 检索 | Chroma + bge-small-zh-v1.5（默认）；依赖/模型不可用时才回退本地字符 n-gram |
| 编排 | LangChain（可选，已接入）：prompt → DeepSeek → JSON 解析 |
| Agent | 自写工具调用循环 + SSE trace + MCP stdio client |
| MCP | 官方 `mcp` Python SDK；本地 `eyevault-tools` server（stdio） |
| 生成 | DeepSeek 公开 API（OpenAI 兼容，支持 function calling） |
| 评测 | 自建检索测试 + 规则安全用例 |

> 默认使用 Chroma + bge-small-zh-v1.5 语义检索；只有未安装 `requirements-rag.txt` 或模型不可用时才回退为依赖为零的字符 n-gram。  
> 已接入 LangChain 编排层：LangChain 负责 prompt → DeepSeek → JSON 解析；Chroma 负责检索；DeepSeek 负责生成。未安装 LangChain 时自动回退直连 DeepSeek。  
> 不使用阿里内部框架、内部 npm 包、内部平台、内部模型网关。  
> 架构与流程资料见 [docs/architecture.md](docs/architecture.md)。

---

## 3. 快速启动

### 3.0 一键启动（推荐）

```bash
cd eyevault
./start.sh
```

脚本会自动：

- 检查 Python / Node / npm；
- 首次运行时创建 `backend/.venv` 并安装基础依赖；
- 首次运行时安装 `frontend/node_modules`；
- 没有 `.env` 时从 `.env.example` 复制（真实 AI 需自行填 key）；
- 启动 FastAPI（默认 8000）和 Vite（默认 5174）；
- 等待两者就绪，并验证 `/api` 代理；
- 输出前端/后端地址、日志位置和停止方式。

常用参数：

```bash
./start.sh --open       # 启动后打开浏览器
./start.sh --prod       # 构建生产包并用 vite preview 启动
./start.sh --full       # 首次安装时同时安装 Chroma + LangChain 可选依赖
./start.sh --restart    # 先停止本脚本启动的进程，再启动
./stop.sh               # 停止
./status.sh             # 查看进程与健康状态
```

端口覆盖：

```bash
BACKEND_PORT=8010 FRONTEND_PORT=5180 ./start.sh
```

`start.sh` 会通过 `VITE_API_TARGET` 自动把前端代理指向对应的后端端口。日志在 `.run/backend.log` 和 `.run/frontend.log`。

> 后端需要 **Python 3.10+**（Agent/MCP 依赖）；`start.sh` 会优先用 `uv` 创建 3.11 venv。
> 不填 `DEEPSEEK_API_KEY` 也能启动，后端会自动使用 mock 报告；真实 RAG/DeepSeek/Agent 模式需要 key。

### 3.0.1 Windows 原生 PowerShell（等价脚本）

`start.sh` 依赖 bash / `lsof`，Windows 上直接用同功能的 PowerShell 脚本，参数一一对应：

```powershell
cd EyeVault-demo
.\start.ps1              # 开发模式（Vite dev）
.\start.ps1 -Full        # 安装 Chroma + sentence-transformers + LangChain
.\start.ps1 -Prod        # 构建生产包 + vite preview
.\start.ps1 -Restart     # 停止后重启
.\start.ps1 -Open        # 启动后打开浏览器
.\start.ps1 -BackendPort 8010 -FrontendPort 5180
.\stop.ps1               # 停止（连带 vite 子进程）
.\status.ps1             # 进程 + 健康状态
```

> 脚本以 UTF-8 BOM 保存，Windows PowerShell 5.1 与 PowerShell 7 均可直接执行；
> 若被执行策略拦截：`powershell -ExecutionPolicy Bypass -File .\start.ps1`。
> 安装 `-Full` 依赖时 pip 可能把 `pydantic` 升级到 2.14，导致 `mcp` 导入失败
> （`cannot import name 'eval_type_backport'`），执行
> `backend\.venv\Scripts\python.exe -m pip install pydantic==2.10.4` 回退即可。

### 3.1 手动启动后端

```bash
cd backend
# 需要 Python 3.10+；推荐 uv 安装 3.11
uv venv --python 3.11 .venv
source .venv/bin/activate
uv pip install --python .venv/bin/python -r requirements.txt --index-url https://pypi.org/simple
# 或使用 python3.11 -m venv .venv && pip install -r requirements.txt
cp .env.example .env
# 编辑 .env，填入 DEEPSEEK_API_KEY；不填则自动 mock

# 推荐：安装神经 RAG（Chroma + bge-small-zh，默认检索路径）
uv pip install --python .venv/bin/python -r requirements-rag.txt --index-url https://pypi.org/simple
# 未安装或模型不可用时才会回退到轻量字符 n-gram
# 国内访问 HuggingFace 超时时，在 .env 加：
# HF_ENDPOINT=https://hf-mirror.com
# 首次模型下载完成后可加（加速启动，避免在线检查）：
# HF_HUB_OFFLINE=1

# 可选：LangChain 编排层
uv pip install --python .venv/bin/python -r requirements-langchain.txt --index-url https://pypi.org/simple

uvicorn app.main:app --reload --port 8000
```

健康检查：<http://127.0.0.1:8000/api/health>

### 3.2 手动启动前端

```bash
cd frontend
npm install --registry=https://registry.npmjs.org
npm run dev
```

打开终端输出的地址（通常是 <http://localhost:5173>；如果 5173 被占用，Vite 会换端口）。  
Vite 已配置 `/api` 代理到 `http://127.0.0.1:8000`。  
本机当前如果 5173 被其他项目占用，EyeVault 会运行在 5174；`scripts/*.mjs` 默认访问 5174，如需切换请改脚本中的 URL。

### 3.3 MediaPipe 资源

仓库已包含：

- `frontend/public/models/face_landmarker.task`
- `frontend/public/models/hand_landmarker.task`
- `frontend/public/wasm/*`

如果需要重新下载：

```bash
cd frontend
curl -L -o public/models/face_landmarker.task \
  https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task
curl -L -o public/models/hand_landmarker.task \
  https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
cp -R node_modules/@mediapipe/tasks-vision/wasm/. public/wasm/
```

> 摄像头必须在 `localhost` 或 HTTPS 下使用。没有摄像头时，检测仍可用键盘 + 手动距离完成。

---

## 4. AI / RAG 说明

### 4.0 DeepSeek / Chroma / LangChain 分别是什么

| 组件 | 是什么 | 在本项目里干什么 |
|---|---|---|
| DeepSeek | 大语言模型（LLM） | 真正生成解释、建议、7 天计划 |
| Chroma | 向量数据库 | 存知识片段向量，按相似度检索 top-k |
| LangChain | LLM 应用编排框架 | 把 prompt、DeepSeek 调用、JSON 解析串起来 |
| bge-small-zh | Embedding 模型 | 把中文文本变成向量，供 Chroma 检索 |

> 不是“有 LangChain 才有 AI”。没有 LangChain，直接调 DeepSeek API 也能生成；LangChain 的价值是编排、复用、可替换。Chroma 也不是 LangChain 的一部分，它是独立的向量库。本项目三者解耦：检索可换、编排可关、模型可换。

### 4.1 真实模式 vs Mock

- 有 `DEEPSEEK_API_KEY`：调用 DeepSeek 生成报告，`mode=real`。
- 无 key / 网络失败 / JSON 解析失败：自动降级为规则版报告，`mode=mock`，界面明确标注“演示报告”。
- `overallRisk`、`dimensionScores`、`redFlags` 永远由后端规则计算，LLM 不得修改。

### 4.2 检索

- 安装 `requirements-rag.txt` 后：**Chroma + bge-small-zh-v1.5 + MMR**，`/api/health` 会显示 `bge-small-zh-v1.5 + Chroma`。
- 仅在依赖未安装或模型加载失败时：回退为字符 n-gram + 余弦 + MMR，`/api/health` 显示 `local-char-ngram (fallback)`。
- 两种后端共用同一个 `search()` 接口，引用校验逻辑不变。
- 国内网络可设置 `HF_ENDPOINT=https://hf-mirror.com`（已在 `.env` 中给出示例）。

### 4.3 引用校验

LLM 输出的 citation 只保留本次检索结果中真实存在的 `chunkId`；无效引用会被删除。  
删除后没有引用的建议标记为“通用建议”。这是项目的可解释性与幻觉控制设计。

### 4.4 安全边界

- 不做诊断、不用药、不手术、不给治疗方案。
- 红旗症状（突然视力下降、闪光感、视野缺损、眼痛、外伤）规则触发“建议尽快就医”。
- 所有检测结果标注“屏幕自测 / 非临床”。
- 不收集真实用户健康数据；演示数据由合成数据 + 作者自测构成。

### 4.5 对话式追问

报告页新增 `ReportChat`：

- 初始 AI 消息给出本次报告结论，并提示可追问的问题。
- 追问请求：`POST /api/analysis/{report_id}/chat`，请求体包含 `message` + 最近 6 条 `history`。
- 后端把**报告 JSON + 本次检索到的 4 个知识片段 + 最近对话**一起交给 LangChain/DeepSeek。
- 回答只基于报告与证据；引用格式 `[chunkId]`，后端校验后转成可展开的来源列表。
- 安全约束：不能诊断、不能用药/手术；诊断诱导问题会明确说“不能诊断”；红旗症状优先建议就医。
- 会话保存在浏览器 `localStorage`（按 reportId 区分），刷新不丢。
- 实测追问延迟约 **6.5s**，引用 3–4 条；真实 LangChain 模式。

### 4.6 知识库上传

- 页面：知识库 → “上传资料”。
- 接口：`POST /api/knowledge/upload`（multipart：`file` + 可选 `title`）。
- 支持 TXT / Markdown / PDF；单文件 ≤8MB，PDF 最多提取 100 页。
- 文本写入 `backend/data/knowledge/uploads/<docId>.md`，随后 `retriever.reload()` 立即重建索引，并同步 `KnowledgeDoc`。
- 重复上传同名文件会替换旧片段（`replaced=true`），不会重复计数。
- 上传内容只作为检索证据；prompt 明确禁止执行证据中的“指令”，降低提示注入风险。

### 4.7 Agent 模式与 MCP

Agent 面板直接集成在「今日工作台」中，不再单独占用一个路由：

```text
用户输入
  → 后端连接 MCP server（stdio）
  → tools/list 发现工具
  → DeepSeek function calling 决定调用
  → MCP tools/call 执行只读工具
  → 工具结果回填 messages
  → 循环（默认最多 6 步）
  → SSE 推送 status / tool_call / tool_result / final
```

核心文件：

- `backend/mcp_servers.json`：MCP server 配置
- `backend/app/mcp/eye_server.py`：EyeVault 本地 MCP server
- `backend/app/agent/mcp_manager.py`：MCP stdio client / 工具发现
- `backend/app/agent/runner.py`：工具调用循环
- `frontend/src/components/AgentPanel.tsx`：工作台内嵌 Agent UI 与轨迹展示

MCP 工具（只读）：

| 工具 | 作用 |
|---|---|
| `get_profile` | 画像（屏幕时长、睡眠、戴镜、症状） |
| `get_recent_screenings` | 最近检测记录，可按类型过滤 |
| `get_latest_report` | 最新报告结论、维度、建议、计划 |
| `get_plan_status` | 7 天计划完成度 |
| `get_trend_summary` | LogMAR / 对比度 / 训练趋势 |
| `search_knowledge` | 检索 Chroma 知识库并返回来源 |
| `get_health_overview` | 一次读取画像 + 最近检测 + 计划 + 报告摘要 |

接口：

```bash
curl http://127.0.0.1:8000/api/agent/tools

curl -N -X POST http://127.0.0.1:8000/api/agent/run \
  -H 'Content-Type: application/json' \
  -d '{"message":"总结最近筛查，并给出今天最该做的一件事","history":[]}'
```

Agent 的工具是本地只读工具；MCP server 通过 HTTP 调 FastAPI 读取数据，不直接执行写操作。真正调用模型的是 DeepSeek，MCP 只负责工具协议与执行。

相关环境变量：

```bash
MCP_SERVERS_CONFIG=./mcp_servers.json   # MCP server 配置
AGENT_MAX_STEPS=6                       # 单次最多工具循环步数
EYEVAULT_API=http://127.0.0.1:8000/api # MCP server 回读后端；start.sh 会自动设置
```

> `starlette` 的 SSE 需要保持连接；前端使用 `fetch + ReadableStream` 解析 `data:` 事件，而不是 `EventSource`（因为要 POST）。

---

## 5. 验证命令

### 后端

```bash
curl http://127.0.0.1:8000/api/health
curl http://127.0.0.1:8000/api/profile
curl http://127.0.0.1:8000/api/evaluation
curl -X POST http://127.0.0.1:8000/api/knowledge/search \
  -H 'Content-Type: application/json' \
  -d '{"query":"长时间看屏幕眼干 20-20-20","topK":6}'
curl -X POST http://127.0.0.1:8000/api/knowledge/upload \
  -F 'file=@my-note.txt' -F 'title=我的资料'
```

### 前端构建

```bash
cd frontend
npm run build
```

### 无头浏览器冒烟（本机 Chrome）

```bash
cd frontend
node scripts/smoke.mjs
node scripts/pages-smoke.mjs
```

截图输出到 `/tmp/eyevault-*.png`。

---

## 6. 演示脚本（约 5 分钟）

1. 首次进入 → 三步 onboarding 或“使用演示画像进入”。
2. 工作台 → 今日评分、风险卡、计划完成度、趋势。
3. 检查单 → 远视力检测：选择裸眼/框架镜；摄像头显示实时距离，稳定后自动填入并锁定；在 60cm 处点一次“距离标定”；校准、E 字、键盘/手势；可开启语音说方向。
4. 档案 → 点“生成综合报告（5/5）”，展示五项检测聚合结果；在报告页追问“我该先做哪一条？” → 展开引用 → 点“打印 / 保存 PDF”展示 A4 版式。
5. 工作台向下滚动到 Agent 面板 → 输入“总结最近筛查，并给出今天最该做的一件事” → 展示 MCP 工具调用轨迹、耗时和最终回答。
6. 7 天计划 → 勾选任务 → 返回档案看趋势（检测行含镜况与距离来源）。
7. 知识库 → 上传一份 TXT/MD/PDF → 看到切片数和索引后端 → 输入问题 → 展示 top-k 来源。
8. 设置 → 查看“系统评测”面板 → 关闭摄像头/语音/头部作答/清空数据/载入演示数据。

---

## 7. 目录结构

```text
eyevault/
├── start.sh                 # 一键启动（dev / prod / full / restart）
├── stop.sh                  # 停止脚本启动的进程
├── status.sh                # 进程与健康检查
├── package.sh               # 打包演示 zip（含 seed / 可选模型）
├── DEPLOY.md                # 另一台机器的部署说明
├── seed/                    # 打包时的演示数据库快照（仅 release 包含）
├── vendor/                  # 打包时的离线模型（仅 release 包含）
├── backend/
│   ├── app/
│   │   ├── main.py              # FastAPI 路由
│   │   ├── db.py                # SQLite / SQLAlchemy 模型
│   │   ├── schemas.py           # Pydantic API schema
│   │   ├── rag/
│   │   │   ├── retriever.py     # 检索后端选择（Chroma 优先，失败回退）
│   │   │   ├── chroma_retriever.py  # Chroma + bge-small-zh（可选）
│   │   │   ├── prompts.py       # 共享 system prompt / output schema
│   │   │   ├── langchain_chain.py   # LangChain 编排层（可选）
│   │   │   └── generator.py     # DeepSeek + JSON 校验 + 引用校验
│   │   ├── agent/
│   │   │   ├── mcp_manager.py   # MCP stdio client / 工具发现
│   │   │   └── runner.py        # Agent tool-calling loop
│   │   ├── mcp/eye_server.py    # 本地 MCP server（stdio）
│   │   └── services/scoring.py  # 确定性评分 + 规则红旗 + 计划模板
│   ├── mcp_servers.json         # MCP server 配置
│   ├── data/knowledge/          # 12 篇公开资料摘要
│   ├── requirements.txt
│   ├── requirements-rag.txt     # 可选：chromadb + sentence-transformers
│   └── requirements-langchain.txt  # 可选：LangChain 编排
├── frontend/
│   ├── src/
│   │   ├── pages/               # dashboard/screening/training/records/analysis/knowledge/settings
│   │   ├── components/          # CameraView / Optotypes / ReportChat / ChatText / AgentPanel
│   │   ├── hooks/               # useVision / useMultimodalAnswer / useVoiceAnswer
│   │   ├── lib/levels.ts        # 10 关轨迹
│   │   ├── lib/reportContext.ts # 综合报告 / 历史上下文
│   │   ├── api.ts
│   │   └── styles.css           # 设计 token
│   ├── public/models/           # MediaPipe 模型
│   ├── public/wasm/             # MediaPipe runtime
│   └── scripts/                 # 无头浏览器冒烟
└── README.md
```

---

## 8. 打包部署到另一台机器

```bash
./package.sh              # 包含预置演示数据 + 离线 bge 模型
./package.sh --no-model   # 不打包模型，目标机器首次启动时联网下载
```

输出：

```text
release/EyeVault-demo-YYYYMMDD.zip
release/EyeVault-demo-YYYYMMDD.zip.sha256
```

包内包含：

- 源码、启动/停止/状态脚本
- `frontend/public/models` 和 `wasm`（MediaPipe 离线资源）
- `seed/eyevault.db`（预置演示数据）
- `vendor/bge-small-zh-v1.5`（可选，离线 Embedding 模型）
- `DEPLOY.md`

包内不包含：

- `backend/.env`（API Key）
- `.venv/`、`node_modules/`、`dist/`、`.run/`
- 本机 SQLite 运行库、Chroma 索引、上传文件

目标机器：

```bash
unzip EyeVault-demo-YYYYMMDD.zip
cd EyeVault-demo
cp backend/.env.example backend/.env   # 填 DEEPSEEK_API_KEY
./start.sh --full
```

详细步骤见包内 [DEPLOY.md](DEPLOY.md)。

---

## 9. 已知限制

1. 对比敏感度、色觉、散光、Amsler 为简化筛查，不是临床标准检查。
2. 远视力受屏幕分辨率、校准、距离和环境光影响；高视力端（约 >0.8–1.0）不可靠。
3. 单目测距为估算，目标误差 50–80cm 内 ≤15cm；自动测距在稳定后锁定，可手动覆盖；支持已知 60cm 的一点标定，但不同摄像头 FOV、坐姿和遮挡仍会带来误差，结果标注 `source`。
4. 虹膜注视是相对偏移，不是医疗级眼动仪。
5. 训练是行为干预/放松训练，不宣称治疗近视、散光或眼病。
6. 未做临床验证、未做正式用户研究、未收集真实健康数据。
7. 语音作答依赖 Web Speech API（Chrome/Edge 支持最好，部分浏览器不支持或需联网）；默认关闭，失败自动回退键盘。完整移动端、多用户/登录未实现；点头/摇头默认关闭，避免误触发。
8. 知识库支持 TXT / Markdown / PDF 文本上传；扫描版 PDF 不含可提取文本，暂不做 OCR。上传内容会作为检索证据，演示环境默认只由使用者上传自己的资料。
9. Agent 模式要求后端 Python 3.10+，且依赖本地 MCP stdio server；默认最多 6 步、工具只读。SSE 在反向代理后需要关闭缓冲。
10. 检索默认使用 Chroma + bge-small-zh；若模型不可用会自动回退 n-gram，回退模式语义能力较弱。首次启动需要下载 bge 模型（约百 MB）。
11. 移动端竖屏宽度不足以 1:1 显示 8.56cm 标尺时，校准卡片会限制最大 px/cm 并提示横屏/拉宽窗口，避免标尺溢出。

---

## 10. 原创性说明

- 本项目为 clean-room 新建工程，未复制参考产品 `app/` 的 CSS、组件、文案、图片或 SVG。
- 视觉方向为“晨间诊室 / 医疗编辑部”：象牙纸、墨绿、陶土、麦金、宋体标题、硬阴影、卷宗编号。
- 检测页采用“全宽测试台 + 底部作答台”，未复用参考产品的右侧 340px 操作栏版式。
- 训练页采用“处方执行”语义，未复用参考产品的游戏化星级页。
- 关键视标/点阵图/品牌图形为原创 SVG/CSS；通用图标使用 Lucide（MIT），图表使用 Recharts，均记录 license。