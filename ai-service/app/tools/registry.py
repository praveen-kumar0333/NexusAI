"""
NexusAI - Tool Calling Registry
Centralized registry of validated, workspace-isolated async tools for multi-agent execution.
Includes timeout guards, bounded retries, and redacted execution telemetry.
"""

import asyncio
import inspect
import time
from typing import Dict, Any, Callable, List, Optional
from app.tools.business_tools import (
    search_knowledge_base_tool,
    retrieve_document_chunks_tool,
    calculate_business_metric_tool,
    calculate_percentage_growth_tool,
    compare_values_tool,
    analyze_tabular_data_tool,
    generate_structured_report_tool,
)

SENSITIVE_KEYS = {"api_key", "secret", "token", "password", "authorization", "gemini_api_key"}


def sanitize_for_log(payload: Any) -> Any:
    """Recursively redacts sensitive keys before storing tool arguments or outputs."""
    if isinstance(payload, dict):
        sanitized = {}
        for k, v in payload.items():
            if str(k).lower() in SENSITIVE_KEYS:
                sanitized[k] = "[REDACTED]"
            else:
                sanitized[k] = sanitize_for_log(v)
        return sanitized
    if isinstance(payload, list):
        return [sanitize_for_log(item) for item in payload]
    if isinstance(payload, str) and len(payload) > 2000:
        return payload[:2000] + "... [truncated]"
    return payload


class Tool:
    def __init__(
        self,
        name: str,
        description: str,
        parameters: Dict[str, Any],
        func: Callable,
        timeout_seconds: float = 25.0,
        max_retries: int = 1,
    ):
        self.name = name
        self.description = description
        self.parameters = parameters
        self.func = func
        self.timeout_seconds = timeout_seconds
        self.max_retries = max_retries

    def to_gemini_declaration(self) -> Dict[str, Any]:
        return {
            "name": self.name,
            "description": self.description,
            "parameters": self.parameters,
        }

    async def execute(self, **kwargs) -> Dict[str, Any]:
        started = time.perf_counter()
        last_error: Optional[str] = None

        for attempt in range(self.max_retries + 1):
            try:
                if inspect.iscoroutinefunction(self.func):
                    coro = self.func(**kwargs)
                    result = await asyncio.wait_for(coro, timeout=self.timeout_seconds)
                else:
                    result = self.func(**kwargs)
                return {
                    "toolName": self.name,
                    "status": "completed" if result.get("success", True) else "failed",
                    "args": sanitize_for_log(kwargs),
                    "result": sanitize_for_log(result),
                    "durationMs": round((time.perf_counter() - started) * 1000, 1),
                    "error": result.get("error") if isinstance(result, dict) and not result.get("success", True) else None,
                }
            except asyncio.TimeoutError:
                last_error = f"Tool '{self.name}' timed out after {self.timeout_seconds}s."
            except Exception as exc:
                last_error = str(exc)

            if attempt < self.max_retries:
                await asyncio.sleep(0.4)

        return {
            "toolName": self.name,
            "status": "failed",
            "args": sanitize_for_log(kwargs),
            "result": {"success": False, "error": last_error},
            "durationMs": round((time.perf_counter() - started) * 1000, 1),
            "error": last_error,
        }


class ToolRegistry:
    def __init__(self):
        self._tools: Dict[str, Tool] = {}
        self._register_default_tools()

    def register(self, tool: Tool):
        self._tools[tool.name] = tool

    def get_tool(self, name: str) -> Optional[Tool]:
        return self._tools.get(name)

    def list_tools(self) -> List[str]:
        return list(self._tools.keys())

    def list_declarations(self) -> List[Dict[str, Any]]:
        return [tool.to_gemini_declaration() for tool in self._tools.values()]

    async def invoke(self, name: str, **kwargs) -> Dict[str, Any]:
        tool = self.get_tool(name)
        if not tool:
            return {
                "toolName": name,
                "status": "failed",
                "args": sanitize_for_log(kwargs),
                "result": {"success": False, "error": f"Tool '{name}' is not registered."},
                "durationMs": 0.0,
                "error": f"Tool '{name}' is not registered.",
            }
        return await tool.execute(**kwargs)

    def _register_default_tools(self):
        self.register(Tool(
            name="search_knowledge_base",
            description="Searches indexed workspace documents in ChromaDB using real Gemini semantic embeddings.",
            parameters={
                "type": "object",
                "properties": {
                    "workspace_id": {"type": "string", "description": "Active workspace ID"},
                    "query": {"type": "string", "description": "Search keywords or natural language query"},
                    "top_k": {"type": "integer", "description": "Maximum chunks to retrieve (1-12)"},
                },
                "required": ["workspace_id", "query"],
            },
            func=search_knowledge_base_tool,
        ))

        self.register(Tool(
            name="retrieve_document_chunks",
            description="Retrieves stored chunks for a workspace or specific document ID from ChromaDB.",
            parameters={
                "type": "object",
                "properties": {
                    "workspace_id": {"type": "string", "description": "Active workspace ID"},
                    "document_id": {"type": "string", "description": "Optional target document ID"},
                    "limit": {"type": "integer", "description": "Max chunks to return"},
                },
                "required": ["workspace_id"],
            },
            func=retrieve_document_chunks_tool,
        ))

        self.register(Tool(
            name="calculate_business_metric",
            description="Safely evaluates numeric arithmetic formulas (+, -, *, /, **) using AST validation.",
            parameters={
                "type": "object",
                "properties": {
                    "expression": {"type": "string", "description": "Arithmetic expression e.g. '(800000 - 700000) / 700000 * 100'"},
                    "label": {"type": "string", "description": "Human-readable label for the calculation"},
                    "unit": {"type": "string", "description": "Optional unit suffix e.g. '%' or 'INR'"},
                },
                "required": ["expression"],
            },
            func=calculate_business_metric_tool,
        ))

        self.register(Tool(
            name="calculate_percentage_growth",
            description="Computes exact variance and percentage growth from previous_value to current_value.",
            parameters={
                "type": "object",
                "properties": {
                    "current_value": {"type": "number", "description": "Current period value"},
                    "previous_value": {"type": "number", "description": "Baseline previous period value"},
                    "metric_name": {"type": "string", "description": "Name of the metric"},
                },
                "required": ["current_value", "previous_value"],
            },
            func=calculate_percentage_growth_tool,
        ))

        self.register(Tool(
            name="compare_values",
            description="Compares named entities by numeric metric value and ranks best/lowest performers.",
            parameters={
                "type": "object",
                "properties": {
                    "items": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "name": {"type": "string"},
                                "value": {"type": "number"},
                            },
                            "required": ["name", "value"],
                        },
                    },
                    "metric_name": {"type": "string", "description": "Metric being compared"},
                },
                "required": ["items"],
            },
            func=compare_values_tool,
        ))

        self.register(Tool(
            name="analyze_tabular_data",
            description="Computes aggregate statistics (sum, mean, min, max, sorted order) over structured rows.",
            parameters={
                "type": "object",
                "properties": {
                    "records": {"type": "array", "items": {"type": "object"}},
                    "value_field": {"type": "string"},
                    "label_field": {"type": "string"},
                },
                "required": ["records"],
            },
            func=analyze_tabular_data_tool,
        ))

        self.register(Tool(
            name="generate_structured_report",
            description="Generates an executive business report grounded in retrieved research evidence and verified analytics.",
            parameters={
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "objective": {"type": "string"},
                    "research_evidence": {"type": "string"},
                    "analytical_results": {"type": "object"},
                    "recommendations_hint": {"type": "string"},
                },
                "required": ["title", "objective", "research_evidence", "analytical_results"],
            },
            func=generate_structured_report_tool,
            timeout_seconds=35.0,
        ))


tool_registry = ToolRegistry()
