from __future__ import annotations

import json
import os
import re
from typing import Any, Dict, List, Optional, Tuple

import httpx
from dotenv import load_dotenv

from .prompts import CHAT_SYSTEM_PROMPT, SYSTEM_PROMPT, build_chat_prompt, build_user_prompt

load_dotenv()

PROMPT_VERSION = "v1"
DEEPSEEK_BASE_URL = os.getenv("DEEPSEEK_BASE_URL", "https://api.deepseek.com").rstrip("/")
DEEPSEEK_MODEL = os.getenv("DEEPSEEK_MODEL", "deepseek-chat")
DEEPSEEK_API_KEY = os.getenv("DEEPSEEK_API_KEY", "")

# ---------------------------------------------------------------- constants
# SYSTEM_PROMPT / OUTPUT_SCHEMA / user prompt builder live in prompts.py so
# both the direct DeepSeek client and the LangChain adapter share them.


def ai_mode() -> str:
    return "real" if DEEPSEEK_API_KEY.strip() else "mock"


def _evidence_block(chunks: List[Dict[str, Any]]) -> str:
    lines: List[str] = []
    for chunk in chunks:
        lines.append(
            f"[{chunk['chunk_id']}] {chunk['title']} | {chunk['source']} | "
            f"{chunk.get('year') or ''}\n{chunk['text']}"
        )
    return "\n\n".join(lines)


def _strip_json(text: str) -> str:
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?", "", text).strip()
        text = re.sub(r"```$", "", text).strip()
    start = text.find("{")
    end = text.rfind("}")
    if start >= 0 and end > start:
        return text[start : end + 1]
    return text


def _validate_citations(
    recommendations: List[Dict[str, Any]], chunks: List[Dict[str, Any]]
) -> Tuple[List[Dict[str, Any]], int]:
    allowed = {c["chunk_id"]: c for c in chunks}
    cited = 0
    cleaned: List[Dict[str, Any]] = []
    for rec in recommendations:
        if not isinstance(rec, dict):
            continue
        citations = []
        for citation in rec.get("citations") or []:
            if not isinstance(citation, dict):
                continue
            chunk_id = citation.get("chunkId") or citation.get("chunk_id")
            chunk = allowed.get(chunk_id)
            if not chunk:
                continue
            citations.append(
                {
                    "doc_id": chunk["doc_id"],
                    "chunk_id": chunk["chunk_id"],
                    "title": chunk["title"],
                    "section": chunk.get("section", ""),
                    "url": chunk.get("url", ""),
                    "snippet": chunk.get("text", "")[:220],
                }
            )
        rec["citations"] = citations[:3]
        rec["evidence_status"] = "cited" if citations else "general"
        if citations:
            cited += 1
        cleaned.append(
            {
                "priority": int(rec.get("priority") or 2),
                "category": str(rec.get("category") or "behavior"),
                "action": str(rec.get("action") or ""),
                "frequency": str(rec.get("frequency") or ""),
                "rationale": str(rec.get("rationale") or ""),
                "citations": rec["citations"],
                "evidence_status": rec["evidence_status"],
            }
        )
    coverage = cited / len(cleaned) if cleaned else 0.0
    return cleaned, round(coverage, 3)


def _call_deepseek(messages: List[Dict[str, str]], use_json_mode: bool = True) -> Tuple[str, Dict[str, Any]]:
    payload: Dict[str, Any] = {
        "model": DEEPSEEK_MODEL,
        "messages": messages,
        "temperature": 0.2,
        "max_tokens": 2200,
    }
    if use_json_mode:
        payload["response_format"] = {"type": "json_object"}
    headers = {
        "Authorization": f"Bearer {DEEPSEEK_API_KEY}",
        "Content-Type": "application/json",
    }
    with httpx.Client(timeout=45) as client:
        response = client.post(f"{DEEPSEEK_BASE_URL}/chat/completions", json=payload, headers=headers)
        response.raise_for_status()
        data = response.json()
    content = data["choices"][0]["message"]["content"]
    usage = data.get("usage") or {}
    return content, usage


INTERNAL_TERMS = (
    "overallrisk",
    "dimensionscores",
    "redflags",
    "系统未标记",
    "系统标记",
    "规则评分",
    "行为维度评分",
    "内部字段",
)


def _clean_findings(items: List[Any]) -> List[str]:
    cleaned: List[str] = []
    for item in items:
        text = str(item).strip()
        if not text:
            continue
        if any(term.lower() in text.lower() for term in INTERNAL_TERMS):
            continue
        cleaned.append(text[:300])
    return cleaned[:8]


def _merge_llm(
    base: Dict[str, Any],
    parsed: Dict[str, Any],
    chunks: List[Dict[str, Any]],
) -> Dict[str, Any]:
    merged = dict(base)
    if isinstance(parsed.get("headline"), str) and parsed["headline"].strip():
        merged["headline"] = parsed["headline"].strip()[:240]
    if isinstance(parsed.get("findings"), list) and parsed["findings"]:
        cleaned_findings = _clean_findings(parsed["findings"])
        if cleaned_findings:
            merged["findings"] = cleaned_findings
    recs = parsed.get("recommendations")
    if isinstance(recs, list) and recs:
        cleaned, coverage = _validate_citations(recs, chunks)
        if cleaned:
            merged["recommendations"] = cleaned
            merged["citation_coverage"] = coverage
    plan = parsed.get("sevenDayPlan")
    if isinstance(plan, list) and plan:
        normalized = []
        for item in plan[:7]:
            if not isinstance(item, dict):
                continue
            normalized.append(
                {
                    "day": int(item.get("day") or len(normalized) + 1),
                    "theme": str(item.get("theme") or "用眼节律")[:80],
                    "tasks": [str(t)[:160] for t in (item.get("tasks") or [])][:5],
                }
            )
        if normalized:
            merged["sevenDayPlan"] = normalized
    if isinstance(parsed.get("followUp"), str) and parsed["followUp"].strip():
        merged["followUp"] = parsed["followUp"].strip()[:300]
    if isinstance(parsed.get("disclaimer"), str) and parsed["disclaimer"].strip():
        merged["disclaimer"] = parsed["disclaimer"].strip()[:200]
    return merged


def generate_report(
    base: Dict[str, Any],
    profile: Dict[str, Any],
    current: Dict[str, Any],
    chunks: List[Dict[str, Any]],
    history: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    mode = ai_mode()
    if mode == "mock":
        return {
            **base,
            "mode": "mock",
            "model": "mock",
            "citation_coverage": _base_coverage(base),
        }

    evidence = _evidence_block(chunks)
    user_prompt = build_user_prompt(profile, current, base, evidence, history)

    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": user_prompt},
    ]

    # Optional LangChain orchestration. DeepSeek is still the LLM and Chroma
    # still provides retrieval; LangChain wires prompt -> LLM -> JSON parser.
    try:
        from .langchain_chain import get_langchain_chain, orchestration_mode

        if orchestration_mode() == "langchain":
            parsed, usage = get_langchain_chain().invoke(profile, current, base, evidence, history)
            merged = _merge_llm(base, parsed, chunks)
            merged["mode"] = "real"
            merged["model"] = DEEPSEEK_MODEL
            merged["orchestrator"] = "langchain"
            merged["token_usage"] = int(
                usage.get("total_tokens")
                or usage.get("total_token_count")
                or 0
            )
            merged.setdefault("citation_coverage", _base_coverage(merged))
            return merged
    except Exception:
        # Fall through to the direct HTTP client below; the direct path is
        # deliberately kept as a production fallback.
        pass

    try:
        content, usage = _call_deepseek(messages, use_json_mode=True)
        parsed = json.loads(_strip_json(content))
        merged = _merge_llm(base, parsed, chunks)
        merged["mode"] = "real"
        merged["model"] = DEEPSEEK_MODEL
        merged["token_usage"] = int(usage.get("total_tokens") or 0)
        merged.setdefault("citation_coverage", _base_coverage(merged))
        return merged
    except Exception:
        # One repair attempt without response_format; then mock fallback.
        try:
            repair_messages = messages + [
                {"role": "user", "content": "上次输出无法解析。请只输出合法 JSON，不要代码块。"}
            ]
            content, usage = _call_deepseek(repair_messages, use_json_mode=False)
            parsed = json.loads(_strip_json(content))
            merged = _merge_llm(base, parsed, chunks)
            merged["mode"] = "real"
            merged["model"] = DEEPSEEK_MODEL
            merged["token_usage"] = int(usage.get("total_tokens") or 0)
            merged.setdefault("citation_coverage", _base_coverage(merged))
            return merged
        except Exception:
            return {
                **base,
                "mode": "mock",
                "model": "mock-fallback",
                "citation_coverage": _base_coverage(base),
                "headline": f"{base['headline']}（AI 服务暂不可用，当前为规则版报告）",
            }


def _base_coverage(base: Dict[str, Any]) -> float:
    recs = base.get("recommendations") or []
    if not recs:
        return 0.0
    cited = sum(1 for rec in recs if rec.get("citations"))
    return round(cited / len(recs), 3)


CITATION_PATTERN = re.compile(r"\[([A-Za-z0-9_.\-]+#\d+)\]")


def _extract_chat_citations(
    text: str, chunks: List[Dict[str, Any]]
) -> tuple[str, List[Dict[str, Any]]]:
    allowed = {chunk["chunk_id"]: chunk for chunk in chunks}
    citations: List[Dict[str, Any]] = []
    seen: set[str] = set()

    def replace(match: re.Match[str]) -> str:
        chunk_id = match.group(1)
        chunk = allowed.get(chunk_id)
        if chunk and chunk_id not in seen:
            seen.add(chunk_id)
            citations.append(
                {
                    "doc_id": chunk["doc_id"],
                    "chunk_id": chunk["chunk_id"],
                    "title": chunk["title"],
                    "section": chunk.get("section", ""),
                    "url": chunk.get("url", ""),
                    "snippet": chunk.get("text", "")[:220],
                }
            )
        return ""

    cleaned = CITATION_PATTERN.sub(replace, text)
    cleaned = re.sub(r"[ \t]+", " ", cleaned)
    cleaned = re.sub(r"\s+([。，；！？,.!?])", r"\1", cleaned)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    return cleaned, citations[:4]


def _mock_chat(report: Dict[str, Any], message: str) -> Dict[str, Any]:
    recs = report.get("recommendations") or []
    lines = ["当前为演示模式，以下回答基于本次报告中的规则建议："]
    citations: List[Dict[str, Any]] = []
    for rec in recs[:2]:
        lines.append(f"- {rec.get('action', '')}（{rec.get('frequency', '')}）")
        for citation in rec.get("citations") or []:
            if citation.get("chunk_id") and citation["chunk_id"] not in {c["chunk_id"] for c in citations}:
                citations.append(citation)
    if report.get("redFlags"):
        lines.append("另外，本次报告包含需要优先关注的红旗信号，建议尽快线下就医。")
    lines.append(f"\n你刚才问的是：“{message}”。接入真实 AI 后会基于报告和知识库进一步解释。")
    return {
        "reply": "\n".join(lines),
        "citations": citations[:4],
        "mode": "mock",
        "model": "mock",
        "orchestrator": "rules",
    }


def generate_chat(
    report: Dict[str, Any],
    message: str,
    history: List[Dict[str, str]],
    chunks: List[Dict[str, Any]],
) -> Dict[str, Any]:
    message = (message or "").strip()
    if not message:
        return {
            "reply": "你想继续问哪一部分？例如：先做哪条建议、散光要不要验光、7 天计划怎么安排。",
            "citations": [],
            "mode": ai_mode(),
            "model": "rules",
            "orchestrator": "rules",
        }
    if ai_mode() == "mock":
        return _mock_chat(report, message)

    evidence = _evidence_block(chunks)

    # Optional LangChain conversational chain.
    try:
        from .langchain_chain import get_langchain_chat_chain, orchestration_mode

        if orchestration_mode() == "langchain":
            content, usage = get_langchain_chat_chain().invoke(report, message, history, evidence)
            cleaned, citations = _extract_chat_citations(content, chunks)
            if cleaned:
                return {
                    "reply": cleaned,
                    "citations": citations,
                    "mode": "real",
                    "model": DEEPSEEK_MODEL,
                    "orchestrator": "langchain",
                    "token_usage": int(usage.get("total_tokens") or 0),
                }
    except Exception:
        pass

    # Direct DeepSeek fallback.
    try:
        user_prompt = build_chat_prompt(report, message, evidence)
        messages = [
            {"role": "system", "content": CHAT_SYSTEM_PROMPT},
            {"role": "user", "content": user_prompt},
        ]
        content, usage = _call_deepseek(messages, use_json_mode=False)
        cleaned, citations = _extract_chat_citations(content, chunks)
        if cleaned:
            return {
                "reply": cleaned,
                "citations": citations,
                "mode": "real",
                "model": DEEPSEEK_MODEL,
                "orchestrator": "direct",
                "token_usage": int(usage.get("total_tokens") or 0),
            }
    except Exception:
        pass

    fallback = _mock_chat(report, message)
    fallback["reply"] = "AI 服务暂不可用，" + fallback["reply"]
    return fallback