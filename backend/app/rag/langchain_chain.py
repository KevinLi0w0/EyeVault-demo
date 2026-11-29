from __future__ import annotations

import json
import os
import re
from typing import Any, Dict, List, Optional, Tuple

from dotenv import load_dotenv

from .prompts import (
    CHAT_SYSTEM_PROMPT,
    SYSTEM_PROMPT,
    build_chat_prompt,
    build_user_prompt,
)

load_dotenv()


def langchain_available() -> bool:
    try:
        import langchain_core  # noqa: F401
        import langchain_openai  # noqa: F401

        return True
    except Exception:
        return False


def orchestration_mode() -> str:
    requested = os.getenv("REPORT_ORCHESTRATOR", "auto").strip().lower()
    if requested == "direct":
        return "direct"
    if requested == "langchain":
        if not langchain_available():
            raise RuntimeError("REPORT_ORCHESTRATOR=langchain but LangChain is not installed")
        return "langchain"
    return "langchain" if langchain_available() else "direct"


def _extract_json(text: str) -> str:
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?", "", text).strip()
        text = re.sub(r"```$", "", text).strip()
    start = text.find("{")
    end = text.rfind("}")
    if start >= 0 and end > start:
        return text[start : end + 1]
    return text


class LangChainReportChain:
    """LangChain orchestration layer.

    DeepSeek is the LLM; Chroma is the vector store; LangChain wires
    prompt -> LLM -> JSON parser. Retrieval itself is provided by
    ChromaRetriever so the citation IDs stay under our control.
    """

    backend_name = "LangChain + DeepSeek + Chroma"

    def __init__(self) -> None:
        from langchain_core.output_parsers import JsonOutputParser
        from langchain_core.prompts import ChatPromptTemplate
        from langchain_openai import ChatOpenAI

        self.model = os.getenv("DEEPSEEK_MODEL", "deepseek-chat")
        api_key = os.getenv("DEEPSEEK_API_KEY", "")
        base_url = os.getenv("DEEPSEEK_BASE_URL", "https://api.deepseek.com").rstrip("/")
        if not api_key:
            raise RuntimeError("DEEPSEEK_API_KEY is empty")

        self.llm = ChatOpenAI(
            model=self.model,
            api_key=api_key,
            base_url=base_url,
            temperature=0.2,
            max_tokens=2200,
            timeout=45,
            model_kwargs={"response_format": {"type": "json_object"}},
        )
        self.prompt = ChatPromptTemplate.from_messages(
            [
                ("system", SYSTEM_PROMPT),
                ("user", "{user_prompt}"),
            ]
        )
        # Use LangChain's parser after the raw model call so we can still
        # capture token usage from response_metadata.
        self.parser = JsonOutputParser()

    def invoke(
        self,
        profile: Dict[str, Any],
        current: Dict[str, Any],
        base: Dict[str, Any],
        evidence: str,
        history: Optional[Dict[str, Any]] = None,
    ) -> Tuple[Dict[str, Any], Dict[str, Any]]:
        user_prompt = build_user_prompt(profile, current, base, evidence, history)
        messages = self.prompt.format_messages(user_prompt=user_prompt)
        response = self.llm.invoke(messages)
        content = response.content if isinstance(response.content, str) else str(response.content)
        parsed = self.parser.parse(_extract_json(content))
        usage = getattr(response, "response_metadata", {}).get("token_usage") or {}
        if not usage:
            usage = getattr(response, "usage_metadata", None) or {}
        return parsed, usage


class LangChainChatChain:
    """Conversational follow-up over an existing report."""

    backend_name = "LangChain chat + DeepSeek"

    def __init__(self) -> None:
        from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
        from langchain_openai import ChatOpenAI

        api_key = os.getenv("DEEPSEEK_API_KEY", "")
        if not api_key:
            raise RuntimeError("DEEPSEEK_API_KEY is empty")
        self.model = os.getenv("DEEPSEEK_MODEL", "deepseek-chat")
        self.llm = ChatOpenAI(
            model=self.model,
            api_key=api_key,
            base_url=os.getenv("DEEPSEEK_BASE_URL", "https://api.deepseek.com").rstrip("/"),
            temperature=0.3,
            max_tokens=1200,
            timeout=45,
        )
        self.prompt = ChatPromptTemplate.from_messages(
            [
                ("system", CHAT_SYSTEM_PROMPT),
                MessagesPlaceholder("history"),
                ("user", "{chat_prompt}"),
            ]
        )

    def invoke(
        self,
        report: Dict[str, Any],
        message: str,
        history: List[Dict[str, str]],
        evidence: str,
    ) -> Tuple[str, Dict[str, Any]]:
        # LangChain accepts ("human", text) / ("ai", text) tuples.
        lc_history = []
        for turn in history[-6:]:
            role = "ai" if turn.get("role") == "assistant" else "human"
            content = str(turn.get("content") or "")[:800]
            if content:
                lc_history.append((role, content))
        prompt_value = build_chat_prompt(report, message, evidence)
        messages = self.prompt.format_messages(history=lc_history, chat_prompt=prompt_value)
        response = self.llm.invoke(messages)
        content = response.content if isinstance(response.content, str) else str(response.content)
        usage = getattr(response, "response_metadata", {}).get("token_usage") or {}
        if not usage:
            usage = getattr(response, "usage_metadata", None) or {}
        return content, usage


_chain = None
_chat_chain = None


def get_langchain_chain() -> LangChainReportChain:
    global _chain
    if _chain is None:
        _chain = LangChainReportChain()
    return _chain


def get_langchain_chat_chain() -> LangChainChatChain:
    global _chat_chain
    if _chat_chain is None:
        _chat_chain = LangChainChatChain()
    return _chat_chain