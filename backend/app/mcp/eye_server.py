"""EyeVault MCP server (stdio transport).

Run directly for debugging:
  cd backend
  ./.venv/bin/python -m app.mcp.eye_server

The server exposes read-only tools over MCP. Tool implementations call the
local FastAPI API so the MCP process does not duplicate Chroma/model state.
"""
import os
from typing import Any, Dict, Optional

import httpx
from mcp.server.fastmcp import FastMCP

API_BASE = os.getenv("EYEVAULT_API", "http://127.0.0.1:8000/api").rstrip("/")
mcp = FastMCP(
    "eyevault-tools",
    instructions=(
        "EyeVault 本地眼健康工具。所有工具只读，不修改用户档案。"
        "回答时先查工具，不要编造检测数据。"
    ),
    log_level="ERROR",
)


async def _get(path: str) -> Any:
    async with httpx.AsyncClient(timeout=12) as client:
        response = await client.get(f"{API_BASE}{path}")
        response.raise_for_status()
        return response.json()


async def _post(path: str, payload: Dict[str, Any]) -> Any:
    async with httpx.AsyncClient(timeout=20) as client:
        response = await client.post(f"{API_BASE}{path}", json=payload)
        response.raise_for_status()
        return response.json()


def _compact_screening(item: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": item.get("id"),
        "type": item.get("type"),
        "eye": item.get("eye"),
        "completedAt": item.get("completedAt"),
        "score": item.get("score"),
        "lensMode": item.get("lensMode"),
        "distanceCm": item.get("distanceCm"),
        "distanceSource": item.get("distanceSource"),
        "metrics": item.get("metrics") or {},
    }


@mcp.tool()
async def get_profile() -> Dict[str, Any]:
    """读取用户画像：屏幕时长、睡眠、戴镜情况、症状、上次验光。"""
    profile = await _get("/profile")
    return {
        "ageRange": profile.get("ageRange"),
        "screenHours": profile.get("screenHours"),
        "sleepHours": profile.get("sleepHours"),
        "wearsGlasses": profile.get("wearsGlasses"),
        "symptoms": profile.get("symptoms") or [],
        "lastOptometry": profile.get("lastOptometry"),
        "eyeHistory": profile.get("eyeHistory") or [],
    }


@mcp.tool()
async def get_recent_screenings(
    limit: int = 10,
    screening_type: Optional[str] = None,
) -> Dict[str, Any]:
    """读取最近的检测记录。

    Args:
        limit: 返回条数，1-20。
        screening_type: 可选过滤：logmar/contrast/astigmatism/color/amsler。
    """
    rows = await _get("/screenings?limit=50")
    if screening_type:
        rows = [row for row in rows if row.get("type") == screening_type]
    result = [_compact_screening(row) for row in rows[: max(1, min(limit, 20))]]
    return {"count": len(result), "screenings": result}


@mcp.tool()
async def get_latest_report() -> Dict[str, Any]:
    """读取最近一份 AI 报告的核心结论、维度分数、建议和 7 天计划。"""
    summary = await _get("/records/summary")
    latest = summary.get("latestReport")
    if not latest:
        return {"exists": False, "message": "还没有 AI 报告"}
    report = await _get(f"/analysis/{latest['id']}")
    return {
        "exists": True,
        "id": report.get("id"),
        "scope": report.get("scope"),
        "overallRisk": report.get("overallRisk"),
        "headline": report.get("headline"),
        "findings": report.get("findings") or [],
        "dimensionScores": [
            {
                "key": item.get("key"),
                "score": item.get("score"),
                "level": item.get("level"),
                "interpretation": item.get("interpretation"),
            }
            for item in (report.get("dimensionScores") or [])
        ],
        "recommendations": [
            {
                "priority": item.get("priority"),
                "category": item.get("category"),
                "action": item.get("action"),
                "frequency": item.get("frequency"),
                "rationale": item.get("rationale"),
                "citations": [
                    {
                        "chunkId": citation.get("chunkId"),
                        "title": citation.get("title"),
                        "section": citation.get("section"),
                    }
                    for citation in (item.get("citations") or [])
                ],
            }
            for item in (report.get("recommendations") or [])
        ],
        "sevenDayPlan": report.get("sevenDayPlan") or [],
        "redFlags": report.get("redFlags") or [],
        "followUp": report.get("followUp"),
        "planTasks": [
            {
                "day": task.get("day"),
                "task": task.get("task"),
                "done": task.get("done"),
            }
            for task in (report.get("planTasks") or [])
        ],
        "createdAt": report.get("createdAt"),
    }


@mcp.tool()
async def get_plan_status() -> Dict[str, Any]:
    """读取 7 天用眼计划的完成度与任务清单。"""
    summary = await _get("/records/summary")
    latest = summary.get("latestReport") or {}
    tasks = latest.get("planTasks") or []
    return {
        "completion": summary.get("planCompletion") or {"done": 0, "total": 0},
        "tasks": [
            {
                "day": task.get("day"),
                "task": task.get("task"),
                "done": task.get("done"),
            }
            for task in tasks
        ],
    }


@mcp.tool()
async def get_trend_summary() -> Dict[str, Any]:
    """读取近期趋势：LogMAR、对比度、训练次数、筛查次数。"""
    summary = await _get("/records/summary")
    return {
        "screeningCount": len(summary.get("screenings") or []),
        "trainingCount": len(summary.get("training") or []),
        "planCompletion": summary.get("planCompletion") or {"done": 0, "total": 0},
        "trends": summary.get("trends") or [],
    }


@mcp.tool()
async def search_knowledge(query: str, top_k: int = 4) -> Dict[str, Any]:
    """检索本地眼健康知识库，返回带来源的片段。

    Args:
        query: 中文检索问题。
        top_k: 返回片段数，1-8。
    """
    data = await _post(
        "/knowledge/search",
        {"query": query, "topK": max(1, min(top_k, 8))},
    )
    results = []
    for item in data.get("results") or []:
        results.append(
            {
                "chunkId": item.get("chunkId"),
                "docId": item.get("docId"),
                "title": item.get("title"),
                "section": item.get("section"),
                "source": item.get("source"),
                "url": item.get("url"),
                "score": item.get("score"),
                "text": (item.get("text") or "")[:700],
            }
        )
    return {"query": data.get("query"), "results": results}


@mcp.tool()
async def get_health_overview() -> Dict[str, Any]:
    """一次读取综合概况：画像 + 最近检测 + 计划完成度 + 最近报告摘要。"""
    summary = await _get("/records/summary")
    profile = summary.get("profile") or {}
    latest_report = summary.get("latestReport") or {}
    screenings = summary.get("screenings") or []
    return {
        "profile": {
            "screenHours": profile.get("screenHours"),
            "sleepHours": profile.get("sleepHours"),
            "wearsGlasses": profile.get("wearsGlasses"),
            "symptoms": profile.get("symptoms") or [],
        },
        "screeningCount": len(screenings),
        "latestScreenings": [_compact_screening(item) for item in screenings[:8]],
        "planCompletion": summary.get("planCompletion") or {"done": 0, "total": 0},
        "latestReport": {
            "id": latest_report.get("id"),
            "scope": latest_report.get("scope"),
            "overallRisk": latest_report.get("overallRisk"),
            "headline": latest_report.get("headline"),
        }
        if latest_report
        else None,
    }


def main() -> None:
    mcp.run(transport="stdio")


if __name__ == "__main__":
    main()