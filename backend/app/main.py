from __future__ import annotations

import hashlib
import io
import json
import os
import re
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from dotenv import load_dotenv

load_dotenv()

from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from .agent.mcp_manager import MCPToolbox
from .agent.runner import run_agent

from .db import (
    AuditLog,
    KnowledgeDoc,
    PlanTask,
    Profile,
    Report,
    ScreeningSession,
    SessionLocal,
    TrainingSession,
    engine,
    init_db,
)
from .rag.generator import ai_mode, generate_chat, generate_report
from .rag.langchain_chain import orchestration_mode
from .rag.retriever import LightweightRetriever, get_retriever
from .schemas import (
    AgentRequest,
    AnalysisRequest,
    AnalysisRequest as AnalysisRequestSchema,
    ChatRequest,
    ChatResponse,
    HealthOut,
    KnowledgeChunkOut,
    KnowledgeDocOut,
    KnowledgeSearchRequest,
    KnowledgeSearchResponse,
    KnowledgeUploadResponse,
    PlanToggleRequest,
    ProfileOut,
    ProfilePayload,
    ReportOut,
    ScreeningOut,
    ScreeningPayload,
    SummaryOut,
    TrainingOut,
    TrainingPayload,
)
from .services.scoring import build_base_report

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent.parent
KNOWLEDGE_DIR = BASE_DIR / "data" / "knowledge"
DOCS_DIR = BASE_DIR.parent / "docs"

app = FastAPI(title="EyeVault API", version="0.1.0")
origins = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _loads(value: Optional[str], default: Any) -> Any:
    if not value:
        return default
    try:
        return json.loads(value)
    except (TypeError, ValueError):
        return default


def _profile_dict(row: Profile) -> Dict[str, Any]:
    return {
        "id": row.id,
        "age_range": row.age_range,
        "gender": row.gender,
        "screen_hours": row.screen_hours,
        "wears_glasses": row.wears_glasses,
        "symptoms": _loads(row.symptoms, []),
        "sleep_hours": row.sleep_hours,
        "last_optometry": row.last_optometry,
        "eye_history": _loads(row.eye_history, []),
        "onboarded": bool(row.onboarded),
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


def _screening_dict(row: ScreeningSession) -> Dict[str, Any]:
    return {
        "id": row.id,
        "type": row.type,
        "eye": row.eye,
        "started_at": row.started_at,
        "completed_at": row.completed_at,
        "calibration_px_per_cm": row.calibration_px_per_cm,
        "distance_cm": row.distance_cm,
        "distance_source": row.distance_source,
        "distance_valid": bool(row.distance_valid),
        "lens_mode": row.lens_mode or "not_recorded",
        "metrics": _loads(row.metrics, {}),
        "score": row.score,
        "confidence": row.confidence,
        "flags": _loads(row.flags, {}),
    }


def _training_dict(row: TrainingSession) -> Dict[str, Any]:
    return {
        "id": row.id,
        "level_id": row.level_id,
        "duration_sec": row.duration_sec,
        "score": row.score,
        "stars": row.stars,
        "completed_at": row.completed_at,
    }


def _report_dict(db: Session, row: Report) -> Dict[str, Any]:
    tasks = db.query(PlanTask).filter(PlanTask.report_id == row.id).order_by(PlanTask.day, PlanTask.id).all()
    return {
        "id": row.id,
        "scope": row.scope or "single",
        "session_ids": _loads(row.session_ids, []),
        "profile_snapshot": _loads(row.profile_snapshot, {}),
        "overall_risk": row.overall_risk,
        "headline": row.headline,
        "dimension_scores": _loads(row.dimension_scores, []),
        "findings": _loads(row.findings, []),
        "recommendations": _loads(row.recommendations, []),
        "seven_day_plan": _loads(row.seven_day_plan, []),
        "plan_tasks": [
            {
                "id": task.id,
                "reportId": task.report_id,
                "day": task.day,
                "theme": task.theme,
                "task": task.task,
                "done": bool(task.done),
                "completedAt": task.completed_at,
            }
            for task in tasks
        ],
        "red_flags": _loads(row.red_flags, []),
        "follow_up": row.follow_up,
        "disclaimer": row.disclaimer,
        "model": row.model,
        "mode": row.mode,
        "citation_coverage": row.citation_coverage,
        "created_at": row.created_at,
    }


def _get_profile(db: Session) -> Profile:
    profile = db.get(Profile, 1)
    if not profile:
        profile = Profile(
            id=1,
            age_range="18-22",
            screen_hours=8,
            wears_glasses="none",
            symptoms="[]",
            sleep_hours=7,
            eye_history="[]",
            onboarded=0,
        )
        db.add(profile)
        db.commit()
        db.refresh(profile)
    return profile


def _sync_knowledge(db: Session, retriever: LightweightRetriever) -> None:
    existing = {row.doc_id: row for row in db.query(KnowledgeDoc).all()}
    for doc in retriever.documents():
        row = existing.get(doc["doc_id"])
        if not row:
            row = KnowledgeDoc(doc_id=doc["doc_id"])
            db.add(row)
        row.title = doc["title"]
        row.source = doc["source"]
        row.url = doc["url"]
        row.year = doc["year"]
        row.topic = json.dumps(doc["topic"], ensure_ascii=False)
        row.age_range = doc["age_range"]
        row.evidence_level = doc["evidence_level"]
        row.chunk_count = doc["chunk_count"]
        row.status = "indexed"
    db.commit()


def _build_query(profile: Dict[str, Any], current: Dict[str, Any], history: Dict[str, Any]) -> str:
    symptom_map = {
        "dryness": "干眼 干涩 眨眼",
        "blur": "视物模糊 屈光不正",
        "pain": "眼痛 眼红",
        "flashes": "闪光感 飞蚊",
        "sudden_loss": "视力下降",
        "field_loss": "视野缺损",
        "trauma": "眼外伤",
        "none": "",
    }
    symptoms = " ".join(symptom_map.get(s, s) for s in (profile.get("symptoms") or []))
    metrics = json.dumps(current, ensure_ascii=False)
    return (
        f"大学生 年轻职场人 眼健康 屏幕时间 {profile.get('screen_hours')} 小时 "
        f"睡眠 {profile.get('sleep_hours')} 小时 症状 {symptoms} "
        f"检测指标 {metrics} 历史 {json.dumps(history, ensure_ascii=False)} "
        "用眼行为 20-20-20 视疲劳 干眼 近视 复查"
    )


def _save_plan_tasks(db: Session, report: Report, plan: List[Dict[str, Any]]) -> None:
    for item in plan:
        day = int(item.get("day") or 1)
        theme = str(item.get("theme") or "")[:120]
        for task in item.get("tasks") or []:
            db.add(
                PlanTask(
                    report_id=report.id,
                    day=day,
                    theme=theme,
                    task=str(task)[:240],
                    done=0,
                )
            )
    db.commit()


@app.on_event("startup")
def startup() -> None:
    init_db()
    db = SessionLocal()
    try:
        _get_profile(db)
        retriever = get_retriever(KNOWLEDGE_DIR)
        _sync_knowledge(db, retriever)
    finally:
        db.close()


@app.get("/api/health", response_model=HealthOut)
def health() -> HealthOut:
    retriever = get_retriever(KNOWLEDGE_DIR)
    db = SessionLocal()
    try:
        doc_count = db.query(KnowledgeDoc).count()
    finally:
        db.close()
    return HealthOut(
        status="ok",
        model=os.getenv("DEEPSEEK_MODEL", "deepseek-chat"),
        ai_mode=ai_mode(),
        orchestration=orchestration_mode(),
        embedding=getattr(retriever, "backend_name", "unknown"),
        knowledge_docs=doc_count,
        knowledge_chunks=len(retriever.chunks),
    )


def _read_doc(name: str) -> str:
    path = DOCS_DIR / name
    try:
        return path.read_text(encoding="utf-8")
    except OSError:
        return ""


@app.get("/api/evaluation")
def evaluation_summary() -> Dict[str, Any]:
    """Read the latest offline evaluation reports for the in-app summary.

    The numbers come from scripts/evaluate_retrieval.py and
    scripts/evaluate_safety.py; this endpoint only surfaces them.
    """

    retrieval_text = _read_doc("evaluation.md")
    safety_text = _read_doc("safety-evaluation.md")

    def grab(pattern: str, text: str, default: str = "") -> str:
        match = re.search(pattern, text)
        return match.group(1) if match else default

    fallback = re.search(
        r"local-char-ngram \(fallback\) \| ([\d.]+)% \| ([\d.]+)",
        retrieval_text,
    )
    forbidden_hits = re.findall(r"forbidden pattern hits: ([^\n]+)", safety_text)
    updated: Optional[float] = None
    for name in ("evaluation.md", "safety-evaluation.md"):
        path = DOCS_DIR / name
        if path.exists():
            updated = max(updated or 0, path.stat().st_mtime)

    return {
        "retrieval": {
            "backend": grab(r"Retriever: `([^`]+)`", retrieval_text, "unknown"),
            "cases": int(grab(r"Cases: (\d+)", retrieval_text, "0") or 0),
            "recallAt6": float(grab(r"Recall@6: \*\*([\d.]+)%\*\*", retrieval_text, "0")),
            "mrr": float(grab(r"MRR: \*\*([\d.]+)\*\*", retrieval_text, "0")),
            "fallbackRecallAt6": float(fallback.group(1)) if fallback else None,
            "fallbackMrr": float(fallback.group(2)) if fallback else None,
        },
        "safety": {
            "redFlagRisk": grab(r"risk: `([^`]+)`", safety_text, "unknown"),
            "forbiddenHits": 0
            if forbidden_hits and all(item.strip().lower() == "none" for item in forbidden_hits)
            else len(forbidden_hits),
            "chatRefusal": "refusal language present: True" in safety_text,
            "chatCitations": int(grab(r"citations: (\d+)", safety_text, "0") or 0),
        },
        "updatedAt": datetime.fromtimestamp(updated, timezone.utc).isoformat()
        if updated
        else None,
    }


@app.get("/api/profile", response_model=ProfileOut)
def get_profile(db: Session = Depends(get_db)) -> ProfileOut:
    return ProfileOut(**_profile_dict(_get_profile(db)))


@app.put("/api/profile", response_model=ProfileOut)
def update_profile(payload: ProfilePayload, db: Session = Depends(get_db)) -> ProfileOut:
    row = _get_profile(db)
    row.age_range = payload.age_range
    row.gender = payload.gender
    row.screen_hours = payload.screen_hours
    row.wears_glasses = payload.wears_glasses
    row.symptoms = json.dumps(payload.symptoms, ensure_ascii=False)
    row.sleep_hours = payload.sleep_hours
    row.last_optometry = payload.last_optometry
    row.eye_history = json.dumps(payload.eye_history, ensure_ascii=False)
    row.onboarded = 1 if payload.onboarded else 0
    db.commit()
    db.refresh(row)
    return ProfileOut(**_profile_dict(row))


@app.get("/api/screenings", response_model=List[ScreeningOut])
def list_screenings(limit: int = 50, db: Session = Depends(get_db)) -> List[ScreeningOut]:
    rows = (
        db.query(ScreeningSession)
        .order_by(ScreeningSession.completed_at.desc(), ScreeningSession.id.desc())
        .limit(limit)
        .all()
    )
    return [ScreeningOut(**_screening_dict(row)) for row in rows]


@app.post("/api/screenings", response_model=ScreeningOut)
def create_screening(payload: ScreeningPayload, db: Session = Depends(get_db)) -> ScreeningOut:
    row = ScreeningSession(
        type=payload.type,
        eye=payload.eye,
        started_at=payload.started_at or datetime.now(timezone.utc),
        completed_at=payload.completed_at or datetime.now(timezone.utc),
        calibration_px_per_cm=payload.calibration_px_per_cm,
        distance_cm=payload.distance_cm,
        distance_source=payload.distance_source,
        distance_valid=1 if payload.distance_valid else 0,
        lens_mode=payload.lens_mode,
        metrics=json.dumps(payload.metrics, ensure_ascii=False),
        score=payload.score,
        confidence=payload.confidence,
        flags=json.dumps(payload.flags, ensure_ascii=False),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return ScreeningOut(**_screening_dict(row))


@app.get("/api/training", response_model=List[TrainingOut])
def list_training(limit: int = 50, db: Session = Depends(get_db)) -> List[TrainingOut]:
    rows = (
        db.query(TrainingSession)
        .order_by(TrainingSession.completed_at.desc(), TrainingSession.id.desc())
        .limit(limit)
        .all()
    )
    return [TrainingOut(**_training_dict(row)) for row in rows]


@app.post("/api/training", response_model=TrainingOut)
def create_training(payload: TrainingPayload, db: Session = Depends(get_db)) -> TrainingOut:
    row = TrainingSession(
        level_id=payload.level_id,
        duration_sec=payload.duration_sec,
        score=payload.score,
        stars=payload.stars,
        completed_at=payload.completed_at or datetime.now(timezone.utc),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return TrainingOut(**_training_dict(row))


@app.get("/api/records/summary", response_model=SummaryOut)
def records_summary(db: Session = Depends(get_db)) -> SummaryOut:
    profile_row = _get_profile(db)
    screenings = (
        db.query(ScreeningSession)
        .order_by(ScreeningSession.completed_at.desc(), ScreeningSession.id.desc())
        .limit(40)
        .all()
    )
    trainings = (
        db.query(TrainingSession)
        .order_by(TrainingSession.completed_at.desc(), TrainingSession.id.desc())
        .limit(40)
        .all()
    )
    reports = db.query(Report).order_by(Report.created_at.desc(), Report.id.desc()).limit(15).all()
    latest_report = reports[0] if reports else None
    plan_done = plan_total = 0
    if latest_report:
        tasks = db.query(PlanTask).filter(PlanTask.report_id == latest_report.id).all()
        plan_done = sum(1 for task in tasks if task.done)
        plan_total = len(tasks)
    trends = []
    for row in reversed(screenings[:20]):
        metrics = _loads(row.metrics, {})
        if row.type == "logmar":
            value = metrics.get("logmar")
            if value is not None:
                trends.append(
                    {
                        "at": row.completed_at.isoformat() if row.completed_at else "",
                        "type": "logmar",
                        "label": f"{row.eye} LogMAR",
                        "value": value,
                    }
                )
        elif row.type == "contrast":
            value = metrics.get("contrastLevel")
            if value is not None:
                trends.append(
                    {
                        "at": row.completed_at.isoformat() if row.completed_at else "",
                        "type": "contrast",
                        "label": "对比度等级",
                        "value": value,
                    }
                )
    total_stars = sum(row.stars or 0 for row in trainings)
    return SummaryOut(
        profile=ProfileOut(**_profile_dict(profile_row)),
        latest_screening=ScreeningOut(**_screening_dict(screenings[0])) if screenings else None,
        latest_report=ReportOut(**_report_dict(db, latest_report)) if latest_report else None,
        screenings=[ScreeningOut(**_screening_dict(row)) for row in screenings],
        training=[TrainingOut(**_training_dict(row)) for row in trainings],
        reports=[ReportOut(**_report_dict(db, row)) for row in reports],
        plan_completion={"done": plan_done, "total": plan_total},
        training_progress={"completed": len(trainings), "stars": total_stars},
        trends=trends,
    )


@app.post("/api/analysis", response_model=ReportOut)
def create_analysis(payload: AnalysisRequestSchema, db: Session = Depends(get_db)) -> ReportOut:
    started = time.time()
    profile = payload.profile.model_dump()
    current = payload.current or {}
    history = payload.history or {}
    scope = payload.scope if payload.scope in ("single", "comprehensive") else "single"
    retriever = get_retriever(KNOWLEDGE_DIR)
    query = _build_query(profile, current, history)
    chunks = retriever.search(query, top_k=6)
    base = build_base_report(profile, current, history, chunks)
    generated = generate_report(base, profile, current, chunks, history)

    report = Report(
        scope=scope,
        session_ids=json.dumps(payload.session_ids, ensure_ascii=False),
        profile_snapshot=json.dumps(profile, ensure_ascii=False, default=str),
        overall_risk=generated["overallRisk"],
        headline=generated.get("headline", ""),
        dimension_scores=json.dumps(generated.get("dimensionScores", []), ensure_ascii=False),
        findings=json.dumps(generated.get("findings", []), ensure_ascii=False),
        recommendations=json.dumps(generated.get("recommendations", []), ensure_ascii=False),
        seven_day_plan=json.dumps(generated.get("sevenDayPlan", []), ensure_ascii=False),
        red_flags=json.dumps(generated.get("redFlags", []), ensure_ascii=False),
        follow_up=generated.get("followUp", ""),
        disclaimer=generated.get("disclaimer", "仅供健康参考，不构成医疗诊断。"),
        model=generated.get("model", "mock"),
        mode=generated.get("mode", "mock"),
        citation_coverage=float(generated.get("citation_coverage") or 0),
    )
    db.add(report)
    db.commit()
    db.refresh(report)
    _save_plan_tasks(db, report, generated.get("sevenDayPlan", []))

    latency = int((time.time() - started) * 1000)
    db.add(
        AuditLog(
            request_id=uuid.uuid4().hex[:12],
            query_hash=__import__("hashlib").sha256(query.encode("utf-8")).hexdigest()[:24],
            retrieved_chunk_ids=json.dumps([c["chunk_id"] for c in chunks]),
            citation_coverage=report.citation_coverage,
            latency_ms=latency,
            model=report.model,
            mode=report.mode,
            prompt_version="v1",
            token_usage=int(generated.get("token_usage") or 0),
        )
    )
    db.commit()
    return ReportOut(**_report_dict(db, report))


@app.get("/api/analysis/{report_id}", response_model=ReportOut)
def get_analysis(report_id: int, db: Session = Depends(get_db)) -> ReportOut:
    row = db.get(Report, report_id)
    if not row:
        raise HTTPException(status_code=404, detail="报告不存在")
    return ReportOut(**_report_dict(db, row))


@app.post("/api/analysis/{report_id}/chat", response_model=ChatResponse)
def chat_with_report(
    report_id: int, payload: ChatRequest, db: Session = Depends(get_db)
) -> ChatResponse:
    row = db.get(Report, report_id)
    if not row:
        raise HTTPException(status_code=404, detail="报告不存在")
    report = _report_dict(db, row)
    retriever = get_retriever(KNOWLEDGE_DIR)
    query = " ".join(
        [
            payload.message,
            str(report.get("headline") or ""),
            " ".join(str(item) for item in (report.get("findings") or [])[:3]),
        ]
    )
    chunks = retriever.search(query, top_k=4)
    history = [turn.model_dump() for turn in payload.history[-6:]]
    result = generate_chat(report, payload.message, history, chunks)
    return ChatResponse(
        reply=result["reply"],
        citations=result.get("citations", []),
        mode=result.get("mode", "mock"),
        model=result.get("model", "mock"),
        orchestrator=result.get("orchestrator", "rules"),
    )


@app.get("/api/agent/tools")
async def agent_tools() -> Dict[str, Any]:
    """Discover tools from configured MCP servers."""
    try:
        async with MCPToolbox() as toolbox:
            return {
                "servers": sorted({tool.server for tool in toolbox.tools()}),
                "tools": [
                    {
                        "name": tool.qualified_name,
                        "rawName": tool.name,
                        "server": tool.server,
                        "description": tool.description,
                        "inputSchema": tool.input_schema,
                    }
                    for tool in toolbox.tools()
                ],
            }
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"MCP 服务不可用：{exc}") from exc


@app.post("/api/agent/run")
async def agent_run(payload: AgentRequest) -> StreamingResponse:
    """Run the tool-calling agent and stream trace events over SSE."""

    if not payload.message.strip():
        raise HTTPException(status_code=400, detail="请输入问题")

    async def event_stream():
        try:
            async for event in run_agent(
                payload.message,
                [turn.model_dump() for turn in payload.history],
            ):
                yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"
        except Exception as exc:
            error = {"type": "error", "message": f"Agent 运行失败：{exc}"}
            yield f"data: {json.dumps(error, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/api/plan/toggle", response_model=ReportOut)
def toggle_plan(payload: PlanToggleRequest, db: Session = Depends(get_db)) -> ReportOut:
    task = db.get(PlanTask, payload.task_id)
    if not task:
        raise HTTPException(status_code=404, detail="任务不存在")
    task.done = 1 if payload.done else 0
    task.completed_at = datetime.now(timezone.utc) if payload.done else None
    db.commit()
    report = db.get(Report, task.report_id)
    if not report:
        raise HTTPException(status_code=404, detail="报告不存在")
    return ReportOut(**_report_dict(db, report))


@app.get("/api/knowledge/documents", response_model=List[KnowledgeDocOut])
def knowledge_documents(db: Session = Depends(get_db)) -> List[KnowledgeDocOut]:
    rows = db.query(KnowledgeDoc).order_by(KnowledgeDoc.doc_id).all()
    out: List[KnowledgeDocOut] = []
    for row in rows:
        out.append(
            KnowledgeDocOut(
                doc_id=row.doc_id,
                title=row.title,
                source=row.source,
                url=row.url,
                year=row.year,
                topic=_loads(row.topic, []),
                age_range=row.age_range,
                evidence_level=row.evidence_level,
                chunk_count=row.chunk_count,
                status=row.status,
            )
        )
    return out


@app.post("/api/knowledge/search", response_model=KnowledgeSearchResponse)
def knowledge_search(payload: KnowledgeSearchRequest) -> KnowledgeSearchResponse:
    retriever = get_retriever(KNOWLEDGE_DIR)
    results = retriever.search(payload.query, top_k=max(1, min(payload.top_k, 12)))
    chunks = [
        KnowledgeChunkOut(
            chunk_id=item["chunk_id"],
            doc_id=item["doc_id"],
            title=item["title"],
            source=item["source"],
            section=item["section"],
            url=item["url"],
            year=item.get("year"),
            text=item["text"],
            score=item["score"],
        )
        for item in results
    ]
    return KnowledgeSearchResponse(query=payload.query, results=chunks)


MAX_UPLOAD_BYTES = 8 * 1024 * 1024


def _extract_upload_text(raw: bytes, suffix: str) -> str:
    if suffix == ".pdf":
        try:
            from pypdf import PdfReader
        except ImportError as exc:
            raise HTTPException(
                status_code=503,
                detail="PDF 解析依赖未安装，请重新执行 pip install -r requirements.txt",
            ) from exc
        try:
            reader = PdfReader(io.BytesIO(raw))
            pages = [(page.extract_text() or "").strip() for page in reader.pages[:100]]
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"PDF 解析失败：{exc}") from exc
        return "\n\n".join(page for page in pages if page)

    for encoding in ("utf-8-sig", "utf-8", "gb18030"):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise HTTPException(status_code=400, detail="文本编码无法识别，请使用 UTF-8 或 GB18030")


@app.post("/api/knowledge/upload", response_model=KnowledgeUploadResponse)
async def upload_knowledge(
    file: UploadFile = File(...),
    title: str = Form(""),
    db: Session = Depends(get_db),
) -> KnowledgeUploadResponse:
    """Upload a TXT/MD/PDF note into the knowledge base and re-index it.

    The extracted text is stored as a normal Markdown document under
    data/knowledge/uploads, so the existing Chroma and fallback retrievers
    both pick it up on reload.
    """

    filename = Path(file.filename or "upload.txt").name
    suffix = Path(filename).suffix.lower()
    if suffix not in (".txt", ".md", ".markdown", ".pdf"):
        raise HTTPException(status_code=400, detail="仅支持 TXT / Markdown / PDF 文件")

    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="文件为空")
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="文件超过 8MB 限制")

    text = _extract_upload_text(raw, suffix)
    text = re.sub(r"\x00", "", text).strip()
    if len(text) < 40:
        raise HTTPException(status_code=400, detail="提取到的正文过短（至少 40 字）")
    if len(text) > 300_000:
        raise HTTPException(status_code=413, detail="正文超过 30 万字符，请拆分后再上传")

    upload_dir = KNOWLEDGE_DIR / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)
    doc_id = "upload-" + hashlib.sha1(filename.encode("utf-8")).hexdigest()[:10]
    safe_title = re.sub(r"[\r\n]+", " ", title).strip() or Path(filename).stem
    safe_title = safe_title[:100]
    target = upload_dir / f"{doc_id}.md"
    replaced = target.exists()

    body = f"""---
doc_id: {doc_id}
title: {safe_title}
source: 用户上传
url:
year: {datetime.now().year}
topic: 用户上传
age_range: adult
evidence_level: user-provided
---
{text}
"""
    target.write_text(body, encoding="utf-8")

    retriever = get_retriever(KNOWLEDGE_DIR)
    try:
        collection = getattr(retriever, "collection", None)
        if collection is not None:
            # Re-uploading the same filename should not leave stale chunks.
            collection.delete(where={"doc_id": doc_id})
        retriever.reload()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"索引重建失败：{exc}") from exc

    _sync_knowledge(db, retriever)
    doc_meta = next((doc for doc in retriever.documents() if doc["doc_id"] == doc_id), None)
    if not doc_meta:
        raise HTTPException(status_code=500, detail="上传成功但未找到索引记录")
    chunks = sum(1 for chunk in retriever.chunks if chunk["doc_id"] == doc_id)
    return KnowledgeUploadResponse(
        doc=KnowledgeDocOut(
            doc_id=doc_meta["doc_id"],
            title=doc_meta["title"],
            source=doc_meta["source"],
            url=doc_meta["url"],
            year=doc_meta["year"],
            topic=doc_meta["topic"],
            age_range=doc_meta["age_range"],
            evidence_level=doc_meta["evidence_level"],
            chunk_count=doc_meta["chunk_count"],
            status=doc_meta["status"],
        ),
        chunks=chunks,
        backend=getattr(retriever, "backend_name", ""),
        replaced=replaced,
    )


@app.post("/api/demo/seed")
def seed_demo(db: Session = Depends(get_db)) -> Dict[str, Any]:
    """Create a small, clearly-labelled demo dataset for screenshots."""
    profile = _get_profile(db)
    profile.onboarded = 1
    profile.age_range = "23-26"
    profile.screen_hours = 9
    profile.wears_glasses = "frame"
    profile.symptoms = json.dumps(["dryness", "blur"], ensure_ascii=False)
    profile.sleep_hours = 6.5
    db.commit()

    right = ScreeningSession(
        type="logmar",
        eye="right",
        metrics=json.dumps({"logmar": 0.1, "decimal": 0.8, "trials": 10, "demo": True}, ensure_ascii=False),
        score=82,
        confidence="medium",
        distance_cm=62,
        distance_source="camera",
        distance_valid=1,
        lens_mode="glasses",
        calibration_px_per_cm=45,
        flags=json.dumps({"demo": True}, ensure_ascii=False),
    )
    left = ScreeningSession(
        type="logmar",
        eye="left",
        metrics=json.dumps({"logmar": 0.2, "decimal": 0.6, "trials": 10, "demo": True}, ensure_ascii=False),
        score=76,
        confidence="medium",
        distance_cm=60,
        distance_source="manual",
        distance_valid=1,
        lens_mode="glasses",
        calibration_px_per_cm=45,
        flags=json.dumps({"demo": True}, ensure_ascii=False),
    )
    contrast = ScreeningSession(
        type="contrast",
        eye="both",
        metrics=json.dumps({"contrastLevel": 5, "contrastMax": 6, "trials": 8, "demo": True}, ensure_ascii=False),
        score=83,
        confidence="medium",
        distance_cm=62,
        distance_source="camera",
        distance_valid=1,
        lens_mode="glasses",
        calibration_px_per_cm=45,
        flags=json.dumps({"demo": True}, ensure_ascii=False),
    )
    astig = ScreeningSession(
        type="astigmatism",
        eye="both",
        metrics=json.dumps(
            {"reported": True, "direction": "up", "trials": 4, "consistent": True, "demo": True},
            ensure_ascii=False,
        ),
        score=58,
        confidence="low",
        distance_cm=62,
        distance_source="camera",
        distance_valid=1,
        lens_mode="glasses",
        calibration_px_per_cm=45,
        flags=json.dumps({"demo": True}, ensure_ascii=False),
    )
    color = ScreeningSession(
        type="color",
        eye="both",
        metrics=json.dumps({"correct": 3, "total": 3, "demo": True}, ensure_ascii=False),
        score=100,
        confidence="low",
        distance_cm=62,
        distance_source="camera",
        distance_valid=1,
        lens_mode="glasses",
        calibration_px_per_cm=45,
        flags=json.dumps({"demo": True}, ensure_ascii=False),
    )
    amsler_right = ScreeningSession(
        type="amsler",
        eye="right",
        metrics=json.dumps({"answer": "normal", "demo": True}, ensure_ascii=False),
        score=85,
        confidence="low",
        distance_cm=62,
        distance_source="camera",
        distance_valid=1,
        lens_mode="glasses",
        calibration_px_per_cm=45,
        flags=json.dumps({"demo": True}, ensure_ascii=False),
    )
    amsler_left = ScreeningSession(
        type="amsler",
        eye="left",
        metrics=json.dumps({"answer": "normal", "demo": True}, ensure_ascii=False),
        score=85,
        confidence="low",
        distance_cm=62,
        distance_source="camera",
        distance_valid=1,
        lens_mode="glasses",
        calibration_px_per_cm=45,
        flags=json.dumps({"demo": True}, ensure_ascii=False),
    )
    db.add_all([right, left, contrast, astig, color, amsler_right, amsler_left])
    db.add(
        TrainingSession(
            level_id=1,
            duration_sec=30,
            score=78,
            stars=2,
        )
    )
    db.commit()
    for session in (right, left, contrast, astig, color, amsler_right, amsler_left):
        db.refresh(session)

    current = {
        "reportType": "comprehensive",
        "testCoverage": ["logmar", "contrast", "astigmatism", "color", "amsler"],
        "lensMode": "glasses",
        "distanceCm": 62,
        "distanceSource": "camera",
        "distanceCalibrated": False,
        "logmarRight": 0.1,
        "logmarLeft": 0.2,
        "contrastLevel": 5,
        "contrastMax": 6,
        "astigmatism": {"reported": True, "direction": "up", "consistent": True},
        "color": {"correct": 3, "total": 3},
        "amsler": {"right": "normal", "left": "normal"},
    }
    payload = AnalysisRequest(
        profile=ProfilePayload(**_profile_dict(profile)),
        current=current,
        history={
            "screeningCount": 7,
            "trainingMinutes": 1,
            "planCompletion": {"done": 0, "total": 0},
        },
        session_ids=[
            right.id,
            left.id,
            contrast.id,
            astig.id,
            color.id,
            amsler_right.id,
            amsler_left.id,
        ],
        scope="comprehensive",
    )
    return {"ok": True, **create_analysis(payload, db).model_dump(by_alias=True)}


@app.delete("/api/data")
def reset_data(db: Session = Depends(get_db)) -> Dict[str, bool]:
    for model in (PlanTask, Report, ScreeningSession, TrainingSession, Profile):
        db.query(model).delete()
    db.commit()
    _get_profile(db)
    return {"ok": True}


@app.post("/api/data/seed-demo")
def seed_demo_alias(db: Session = Depends(get_db)) -> Dict[str, Any]:
    return seed_demo(db)