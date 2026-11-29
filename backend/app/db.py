from __future__ import annotations

import os
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import (
    Column,
    DateTime,
    Float,
    Integer,
    String,
    Text,
    create_engine,
)
from sqlalchemy.orm import declarative_base, sessionmaker

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)

DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{DATA_DIR / 'eyevault.db'}")

engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {},
)
SessionLocal = sessionmaker(bind=engine, autocommit=False, autoflush=False)
Base = declarative_base()


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Profile(Base):
    __tablename__ = "profiles"

    id = Column(Integer, primary_key=True, default=1)
    age_range = Column(String(32), default="18-22")
    gender = Column(String(32), nullable=True)
    screen_hours = Column(Float, default=8.0)
    wears_glasses = Column(String(32), default="none")
    symptoms = Column(Text, default="[]")
    sleep_hours = Column(Float, default=7.0)
    last_optometry = Column(String(64), nullable=True)
    eye_history = Column(Text, default="[]")
    onboarded = Column(Integer, default=0)
    created_at = Column(DateTime, default=utcnow)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow)


class ScreeningSession(Base):
    __tablename__ = "screening_sessions"

    id = Column(Integer, primary_key=True, autoincrement=True)
    type = Column(String(32), nullable=False)
    eye = Column(String(16), default="both")
    started_at = Column(DateTime, default=utcnow)
    completed_at = Column(DateTime, default=utcnow)
    calibration_px_per_cm = Column(Float, nullable=True)
    distance_cm = Column(Float, nullable=True)
    distance_source = Column(String(16), default="manual")
    distance_valid = Column(Integer, default=1)
    lens_mode = Column(String(16), default="not_recorded")
    metrics = Column(Text, default="{}")
    score = Column(Float, nullable=True)
    confidence = Column(String(16), default="medium")
    flags = Column(Text, default="{}")


class TrainingSession(Base):
    __tablename__ = "training_sessions"

    id = Column(Integer, primary_key=True, autoincrement=True)
    level_id = Column(Integer, nullable=False)
    duration_sec = Column(Float, default=30)
    score = Column(Float, default=0)
    stars = Column(Integer, default=0)
    completed_at = Column(DateTime, default=utcnow)


class Report(Base):
    __tablename__ = "reports"

    id = Column(Integer, primary_key=True, autoincrement=True)
    scope = Column(String(16), default="single")
    session_ids = Column(Text, default="[]")
    profile_snapshot = Column(Text, default="{}")
    overall_risk = Column(String(16), default="low")
    headline = Column(String(256), default="")
    dimension_scores = Column(Text, default="[]")
    findings = Column(Text, default="[]")
    recommendations = Column(Text, default="[]")
    seven_day_plan = Column(Text, default="[]")
    red_flags = Column(Text, default="[]")
    follow_up = Column(Text, default="")
    disclaimer = Column(Text, default="仅供健康参考，不构成医疗诊断。")
    model = Column(String(64), default="mock")
    mode = Column(String(16), default="mock")
    citation_coverage = Column(Float, default=0)
    created_at = Column(DateTime, default=utcnow)


class PlanTask(Base):
    __tablename__ = "plan_tasks"

    id = Column(Integer, primary_key=True, autoincrement=True)
    report_id = Column(Integer, nullable=False, index=True)
    day = Column(Integer, nullable=False)
    theme = Column(String(128), default="")
    task = Column(String(256), default="")
    done = Column(Integer, default=0)
    completed_at = Column(DateTime, nullable=True)


class KnowledgeDoc(Base):
    __tablename__ = "knowledge_docs"

    doc_id = Column(String(64), primary_key=True)
    title = Column(String(256), default="")
    source = Column(String(128), default="")
    url = Column(String(512), default="")
    year = Column(Integer, nullable=True)
    topic = Column(Text, default="[]")
    age_range = Column(String(32), default="adult")
    evidence_level = Column(String(32), default="review")
    chunk_count = Column(Integer, default=0)
    status = Column(String(16), default="indexed")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, autoincrement=True)
    request_id = Column(String(64), default="")
    query_hash = Column(String(64), default="")
    retrieved_chunk_ids = Column(Text, default="[]")
    citation_coverage = Column(Float, default=0)
    latency_ms = Column(Integer, default=0)
    model = Column(String(64), default="")
    mode = Column(String(16), default="")
    prompt_version = Column(String(16), default="v1")
    token_usage = Column(Integer, default=0)
    created_at = Column(DateTime, default=utcnow)


def init_db() -> None:
    Base.metadata.create_all(bind=engine)
    if DATABASE_URL.startswith("sqlite"):
        # create_all() does not add columns to an existing demo database.
        with engine.begin() as conn:
            columns = {
                row[1]
                for row in conn.exec_driver_sql("PRAGMA table_info(screening_sessions)")
            }
            if "lens_mode" not in columns:
                conn.exec_driver_sql(
                    "ALTER TABLE screening_sessions "
                    "ADD COLUMN lens_mode VARCHAR(16) DEFAULT 'not_recorded'"
                )
            report_columns = {
                row[1]
                for row in conn.exec_driver_sql("PRAGMA table_info(reports)")
            }
            if "scope" not in report_columns:
                conn.exec_driver_sql(
                    "ALTER TABLE reports ADD COLUMN scope VARCHAR(16) DEFAULT 'single'"
                )


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()