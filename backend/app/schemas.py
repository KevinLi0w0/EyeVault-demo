from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class APIModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        from_attributes=True,
    )


class ProfilePayload(APIModel):
    age_range: str = "18-22"
    gender: Optional[str] = None
    screen_hours: float = 8.0
    wears_glasses: str = "none"
    symptoms: List[str] = Field(default_factory=list)
    sleep_hours: float = 7.0
    last_optometry: Optional[str] = None
    eye_history: List[str] = Field(default_factory=list)
    onboarded: bool = False


class ProfileOut(ProfilePayload):
    id: int = 1
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class ScreeningPayload(APIModel):
    type: str
    eye: str = "both"
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    calibration_px_per_cm: Optional[float] = None
    distance_cm: Optional[float] = None
    distance_source: str = "manual"
    distance_valid: bool = True
    lens_mode: str = "not_recorded"
    metrics: Dict[str, Any] = Field(default_factory=dict)
    score: Optional[float] = None
    confidence: str = "medium"
    flags: Dict[str, Any] = Field(default_factory=dict)


class ScreeningOut(ScreeningPayload):
    id: int


class TrainingPayload(APIModel):
    level_id: int
    duration_sec: float = 30
    score: float = 0
    stars: int = 0
    completed_at: Optional[datetime] = None


class TrainingOut(TrainingPayload):
    id: int


class Citation(APIModel):
    doc_id: str = ""
    chunk_id: str = ""
    title: str = ""
    section: str = ""
    url: str = ""
    snippet: str = ""


class Recommendation(APIModel):
    priority: int = 2
    category: str = "behavior"
    action: str = ""
    frequency: str = ""
    rationale: str = ""
    citations: List[Citation] = Field(default_factory=list)
    evidence_status: str = "general"


class DimensionScore(APIModel):
    key: str
    score: int
    level: str = "watch"
    interpretation: str = ""
    source: str = "rule"


class SevenDayItem(APIModel):
    day: int
    theme: str
    tasks: List[str] = Field(default_factory=list)


class AnalysisRequest(APIModel):
    profile: ProfilePayload
    current: Dict[str, Any] = Field(default_factory=dict)
    history: Dict[str, Any] = Field(default_factory=dict)
    session_ids: List[int] = Field(default_factory=list)
    scope: str = "single"


class ReportOut(APIModel):
    id: int
    scope: str = "single"
    session_ids: List[int] = Field(default_factory=list)
    profile_snapshot: Dict[str, Any] = Field(default_factory=dict)
    overall_risk: str = "low"
    headline: str = ""
    dimension_scores: List[DimensionScore] = Field(default_factory=list)
    findings: List[str] = Field(default_factory=list)
    recommendations: List[Recommendation] = Field(default_factory=list)
    seven_day_plan: List[SevenDayItem] = Field(default_factory=list)
    plan_tasks: List[Dict[str, Any]] = Field(default_factory=list)
    red_flags: List[str] = Field(default_factory=list)
    follow_up: str = ""
    disclaimer: str = "仅供健康参考，不构成医疗诊断。"
    model: str = "mock"
    mode: str = "mock"
    citation_coverage: float = 0
    created_at: Optional[datetime] = None


class ChatTurn(APIModel):
    role: str
    content: str


class ChatRequest(APIModel):
    message: str
    history: List[ChatTurn] = Field(default_factory=list)


class ChatResponse(APIModel):
    reply: str
    citations: List[Citation] = Field(default_factory=list)
    mode: str = "mock"
    model: str = "mock"
    orchestrator: str = "rules"


class AgentRequest(APIModel):
    message: str
    history: List[ChatTurn] = Field(default_factory=list)


class KnowledgeSearchRequest(APIModel):
    query: str
    top_k: int = 6


class KnowledgeChunkOut(APIModel):
    chunk_id: str
    doc_id: str
    title: str
    source: str
    section: str
    url: str
    year: Optional[int] = None
    text: str
    score: float


class KnowledgeSearchResponse(APIModel):
    query: str
    results: List[KnowledgeChunkOut] = Field(default_factory=list)


class KnowledgeDocOut(APIModel):
    doc_id: str
    title: str
    source: str
    url: str
    year: Optional[int] = None
    topic: List[str] = Field(default_factory=list)
    age_range: str = "adult"
    evidence_level: str = "review"
    chunk_count: int = 0
    status: str = "indexed"


class KnowledgeUploadResponse(APIModel):
    doc: KnowledgeDocOut
    chunks: int = 0
    backend: str = ""
    replaced: bool = False


class PlanToggleRequest(APIModel):
    task_id: int
    done: bool


class SummaryOut(APIModel):
    profile: ProfileOut
    latest_screening: Optional[ScreeningOut] = None
    latest_report: Optional[ReportOut] = None
    screenings: List[ScreeningOut] = Field(default_factory=list)
    training: List[TrainingOut] = Field(default_factory=list)
    reports: List[ReportOut] = Field(default_factory=list)
    plan_completion: Dict[str, int] = Field(default_factory=lambda: {"done": 0, "total": 0})
    training_progress: Dict[str, int] = Field(default_factory=lambda: {"completed": 0, "stars": 0})
    trends: List[Dict[str, Any]] = Field(default_factory=list)


class HealthOut(APIModel):
    status: str = "ok"
    model: str = ""
    ai_mode: str = "mock"
    orchestration: str = "direct"
    embedding: str = "local-hash"
    knowledge_docs: int = 0
    knowledge_chunks: int = 0