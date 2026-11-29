from __future__ import annotations

import json
import os
import sys
from contextlib import AsyncExitStack
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

BACKEND_DIR = Path(__file__).resolve().parents[2]
DEFAULT_CONFIG = BACKEND_DIR / "mcp_servers.json"


@dataclass
class MCPTool:
    server: str
    name: str
    qualified_name: str
    description: str
    input_schema: Dict[str, Any]


class MCPToolbox:
    """Per-request MCP stdio connections.

    A fresh subprocess is started for each agent run. This keeps tool servers
    isolated and makes failures easy to reason about; the server itself is
    lightweight because tools call the local FastAPI API.
    """

    def __init__(self, config_path: Optional[Path] = None):
        self.config_path = Path(
            os.getenv("MCP_SERVERS_CONFIG", str(config_path or DEFAULT_CONFIG))
        )
        self._stack = AsyncExitStack()
        self._sessions: Dict[str, ClientSession] = {}
        self._tools: List[MCPTool] = []
        self._by_qualified: Dict[str, MCPTool] = {}

    async def __aenter__(self) -> "MCPToolbox":
        config = json.loads(self.config_path.read_text(encoding="utf-8"))
        servers = config.get("servers") or []
        if not servers:
            raise RuntimeError(f"MCP 配置为空：{self.config_path}")

        raw_tools: List[Tuple[str, Any]] = []
        for server in servers:
            if server.get("transport", "stdio") != "stdio":
                continue
            name = server.get("name") or "mcp"
            command = server.get("command") or "python"
            if command in ("python", "python3"):
                command = sys.executable
            cwd = Path(server.get("cwd") or ".")
            if not cwd.is_absolute():
                cwd = BACKEND_DIR / cwd
            env = {**os.environ, **{k: str(v) for k, v in (server.get("env") or {}).items()}}
            env.setdefault("EYEVAULT_API", "http://127.0.0.1:8000/api")
            params = StdioServerParameters(
                command=command,
                args=list(server.get("args") or []),
                cwd=cwd,
                env=env,
            )
            read, write = await self._stack.enter_async_context(stdio_client(params))
            session = await self._stack.enter_async_context(ClientSession(read, write))
            await session.initialize()
            self._sessions[name] = session
            listed = await session.list_tools()
            for tool in listed.tools:
                raw_tools.append((name, tool))

        counts: Dict[str, int] = {}
        for _, tool in raw_tools:
            counts[tool.name] = counts.get(tool.name, 0) + 1
        for server_name, tool in raw_tools:
            qualified = tool.name if counts[tool.name] == 1 else f"{server_name}__{tool.name}"
            item = MCPTool(
                server=server_name,
                name=tool.name,
                qualified_name=qualified,
                description=tool.description or "",
                input_schema=tool.inputSchema or {"type": "object", "properties": {}},
            )
            self._tools.append(item)
            self._by_qualified[qualified] = item
        return self

    async def __aexit__(self, exc_type, exc, tb) -> None:
        await self._stack.aclose()

    def tools(self) -> List[MCPTool]:
        return list(self._tools)

    async def call_tool(self, qualified_name: str, arguments: Dict[str, Any]) -> Tuple[str, bool]:
        tool = self._by_qualified.get(qualified_name)
        if not tool:
            return f"未知工具：{qualified_name}", True
        session = self._sessions[tool.server]
        result = await session.call_tool(tool.name, arguments)
        texts: List[str] = []
        for content in result.content or []:
            text = getattr(content, "text", None)
            if text is not None:
                texts.append(str(text))
            else:
                texts.append(str(content))
        if not texts:
            structured = getattr(result, "structuredContent", None)
            if structured is not None:
                texts.append(json.dumps(structured, ensure_ascii=False))
        return "\n".join(texts) or "(empty tool result)", bool(result.isError)