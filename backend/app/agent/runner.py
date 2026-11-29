from __future__ import annotations

import asyncio
import json
import os
import time
from typing import Any, AsyncGenerator, Dict, List

import httpx
from dotenv import load_dotenv

from .mcp_manager import MCPToolbox
from .prompts import AGENT_SYSTEM_PROMPT

load_dotenv()

DEEPSEEK_BASE_URL = os.getenv("DEEPSEEK_BASE_URL", "https://api.deepseek.com").rstrip("/")
DEEPSEEK_MODEL = os.getenv("DEEPSEEK_MODEL", "deepseek-chat")
DEEPSEEK_API_KEY = os.getenv("DEEPSEEK_API_KEY", "")
AGENT_MAX_STEPS = int(os.getenv("AGENT_MAX_STEPS", "6"))
MAX_TOOL_RESULT_CHARS = 6000
MAX_TOOL_PREVIEW_CHARS = 600
MAX_TOTAL_TOOL_CALLS = 10


def _tool_specs(tools) -> List[Dict[str, Any]]:
    return [
        {
            "type": "function",
            "function": {
                "name": tool.qualified_name,
                "description": tool.description,
                "parameters": tool.input_schema,
            },
        }
        for tool in tools
    ]


async def _deepseek(messages: List[Dict[str, Any]], tools: List[Dict[str, Any]]) -> Dict[str, Any]:
    payload: Dict[str, Any] = {
        "model": DEEPSEEK_MODEL,
        "messages": messages,
        "temperature": 0.2,
        "max_tokens": 1400,
    }
    if tools:
        payload["tools"] = tools
        payload["tool_choice"] = "auto"
    async with httpx.AsyncClient(timeout=60) as client:
        response = await client.post(
            f"{DEEPSEEK_BASE_URL}/chat/completions",
            headers={
                "Authorization": f"Bearer {DEEPSEEK_API_KEY}",
                "Content-Type": "application/json",
            },
            json=payload,
        )
        response.raise_for_status()
        return response.json()


async def run_agent(
    message: str,
    history: List[Dict[str, str]],
) -> AsyncGenerator[Dict[str, Any], None]:
    """Run a bounded tool-calling loop and yield trace events."""

    message = (message or "").strip()
    if not message:
        yield {"type": "error", "message": "请输入问题"}
        return
    if not DEEPSEEK_API_KEY.strip():
        yield {
            "type": "error",
            "message": "未配置 DEEPSEEK_API_KEY，Agent 模式需要真实模型支持工具调用",
        }
        return

    yield {"type": "status", "step": 0, "message": "连接 MCP 工具服务…"}
    try:
        async with MCPToolbox() as toolbox:
            tools = toolbox.tools()
            if not tools:
                yield {"type": "error", "message": "MCP 服务没有返回任何工具"}
                return
            yield {
                "type": "tools",
                "tools": [
                    {
                        "name": tool.qualified_name,
                        "server": tool.server,
                        "description": tool.description,
                    }
                    for tool in tools
                ],
            }

            messages: List[Dict[str, Any]] = [{"role": "system", "content": AGENT_SYSTEM_PROMPT}]
            for turn in history[-6:]:
                role = turn.get("role")
                content = str(turn.get("content") or "").strip()
                if role in ("user", "assistant") and content:
                    messages.append({"role": role, "content": content[:1200]})
            messages.append({"role": "user", "content": message})

            specs = _tool_specs(tools)
            total_tool_calls = 0
            usage_total = 0

            for step in range(1, AGENT_MAX_STEPS + 1):
                yield {"type": "status", "step": step, "message": f"Agent 思考中（第 {step} 步）…"}
                data = await _deepseek(messages, specs)
                usage_total += int((data.get("usage") or {}).get("total_tokens") or 0)
                assistant = data["choices"][0]["message"]
                tool_calls = assistant.get("tool_calls") or []

                if not tool_calls:
                    content = str(assistant.get("content") or "").strip()
                    yield {
                        "type": "final",
                        "content": content or "模型没有返回内容，请重试。",
                        "steps": step,
                        "usage": usage_total,
                    }
                    return

                messages.append(
                    {
                        "role": "assistant",
                        "content": assistant.get("content") or "",
                        "tool_calls": tool_calls,
                    }
                )

                for call in tool_calls:
                    if total_tool_calls >= MAX_TOTAL_TOOL_CALLS:
                        messages.append(
                            {
                                "role": "tool",
                                "tool_call_id": call.get("id"),
                                "content": "工具调用次数已达上限，请基于已有信息回答。",
                            }
                        )
                        continue
                    total_tool_calls += 1
                    function = call.get("function") or {}
                    name = function.get("name") or ""
                    raw_args = function.get("arguments") or "{}"
                    try:
                        arguments = json.loads(raw_args) if isinstance(raw_args, str) else raw_args
                    except ValueError:
                        arguments = {}
                    if not isinstance(arguments, dict):
                        arguments = {}

                    tool = next((item for item in tools if item.qualified_name == name), None)
                    yield {
                        "type": "tool_call",
                        "id": call.get("id"),
                        "name": name,
                        "server": tool.server if tool else "unknown",
                        "arguments": arguments,
                    }

                    started = time.time()
                    if not tool:
                        result, failed = f"未知工具：{name}", True
                    else:
                        try:
                            result, failed = await asyncio.wait_for(
                                toolbox.call_tool(name, arguments),
                                timeout=25,
                            )
                        except Exception as exc:
                            result, failed = f"工具执行失败：{exc}", True
                    latency = int((time.time() - started) * 1000)
                    preview = result[:MAX_TOOL_PREVIEW_CHARS]
                    yield {
                        "type": "tool_result",
                        "id": call.get("id"),
                        "name": name,
                        "server": tool.server if tool else "unknown",
                        "ok": not failed,
                        "latencyMs": latency,
                        "preview": preview,
                    }
                    messages.append(
                        {
                            "role": "tool",
                            "tool_call_id": call.get("id"),
                            "content": result[:MAX_TOOL_RESULT_CHARS],
                        }
                    )

            # Step budget exhausted: ask for a final answer without more tools.
            yield {"type": "status", "step": AGENT_MAX_STEPS + 1, "message": "整理最终回答…"}
            messages.append(
                {
                    "role": "user",
                    "content": "请基于上面已经获得的工具结果给出最终回答；不要再调用工具。",
                }
            )
            data = await _deepseek(messages, [])
            usage_total += int((data.get("usage") or {}).get("total_tokens") or 0)
            content = str(data["choices"][0]["message"].get("content") or "").strip()
            yield {
                "type": "final",
                "content": content or "已达到工具调用上限，请缩小问题范围后重试。",
                "steps": AGENT_MAX_STEPS + 1,
                "usage": usage_total,
            }
    except Exception as exc:
        yield {"type": "error", "message": f"Agent 运行失败：{exc}"}