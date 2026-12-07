"""
NexusAI - Persistent LangGraph Multi-Agent Orchestrator
Implements a stateful LangGraph StateGraph coordinating:
  Planner -> Research -> Data Analyst -> Report -> Reviewer -> (conditional loop or Finalize)

Stage 4 Persistence & Reliability Enhancements:
- LangGraph AsyncSqliteSaver persistent checkpointer keyed by thread_id = execution_id
- SQLite-backed execution snapshots & cancellation registry surviving FastAPI restarts
- Step-level status tracking (`step_statuses`) persisted at every graph transition
- Real checkpoint-based resume (`graph.ainvoke(None, config)`) with duplicate-run lock
- Startup reconciliation that safely transitions orphaned in-flight runs to `interrupted`
- Max-steps & max-revisions infinite loop protection
- Workspace-isolated tools & secret-free error handling
"""

import asyncio
import json
import os
import uuid
from datetime import datetime, timezone
from typing import TypedDict, Dict, Any, List, Optional

import aiosqlite
from langgraph.graph import StateGraph, END
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver

from app.core.config import settings
from app.agents.planning_agent import PlanningAgent
from app.agents.research_agent import ResearchAgent
from app.agents.analyst_agent import DataAnalystAgent
from app.agents.report_agent import ReportAgent
from app.agents.reviewer_agent import ReviewerAgent


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class OrchestrationState(TypedDict, total=False):
    execution_id: str
    workspace_id: str
    user_id: str
    request: str
    enabled_agents: List[str]
    max_steps: int
    max_revisions: int
    step_count: int
    revision_count: int
    current_agent: str
    status: str  # "running", "completed", "failed", "cancelled", "interrupted"
    step_statuses: Dict[str, str]
    plan: Dict[str, Any]
    selected_agents: List[str]
    research_summary: str
    evidence_text: str
    sources: List[Dict[str, Any]]
    analysis_summary: str
    analytical_computations: Dict[str, Any]
    draft_report: str
    review_summary: Dict[str, Any]
    approved: bool
    revision_target: Optional[str]
    final_response: str
    activities: List[Dict[str, Any]]
    tool_calls: List[Dict[str, Any]]
    error: Optional[str]
    cancelled: bool


class LangGraphOrchestrator:
    def __init__(self):
        self.planner = PlanningAgent()
        self.researcher = ResearchAgent()
        self.analyst = DataAnalystAgent()
        self.reporter = ReportAgent()
        self.reviewer = ReviewerAgent()
        self._executions: Dict[str, Dict[str, Any]] = {}
        self._cancel_flags: Dict[str, bool] = {}
        self._tasks: Dict[str, asyncio.Task] = {}
        self._active_ids: set[str] = set()
        self._db_conn: Optional[aiosqlite.Connection] = None
        self._checkpointer: Optional[AsyncSqliteSaver] = None
        self._init_lock = asyncio.Lock()
        self._workflow = self._build_workflow()
        self.graph = self._workflow.compile()

    async def _ensure_initialized(self):
        if self._checkpointer is not None and self._db_conn is not None:
            return
        async with self._init_lock:
            if self._checkpointer is not None and self._db_conn is not None:
                return
            db_path = settings.LANGGRAPH_CHECKPOINT_DB
            db_dir = os.path.dirname(db_path)
            if db_dir:
                os.makedirs(db_dir, exist_ok=True)
            conn = await aiosqlite.connect(db_path)
            await conn.execute("PRAGMA journal_mode=WAL;")
            await conn.execute("PRAGMA synchronous=NORMAL;")
            await conn.execute(
                """
                CREATE TABLE IF NOT EXISTS execution_snapshots (
                    execution_id TEXT PRIMARY KEY,
                    workspace_id TEXT NOT NULL,
                    user_id TEXT NOT NULL,
                    status TEXT NOT NULL,
                    snapshot_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            await conn.execute(
                """
                CREATE TABLE IF NOT EXISTS cancelled_executions (
                    execution_id TEXT PRIMARY KEY,
                    cancelled_at TEXT NOT NULL
                )
                """
            )
            await conn.commit()

            saver = AsyncSqliteSaver(conn)
            await saver.setup()

            self._db_conn = conn
            self._checkpointer = saver
            self.graph = self._workflow.compile(checkpointer=saver)

    async def close(self):
        if self._db_conn is not None:
            await self._db_conn.close()
            self._db_conn = None
            self._checkpointer = None

    def _config_for(self, execution_id: str) -> Dict[str, Any]:
        return {"configurable": {"thread_id": execution_id}}

    def _is_cancelled(self, execution_id: str) -> bool:
        return bool(self._cancel_flags.get(execution_id, False))

    async def _is_cancelled_persistent(self, execution_id: str) -> bool:
        if self._is_cancelled(execution_id):
            return True
        await self._ensure_initialized()
        if not self._db_conn:
            return False
        async with self._db_conn.execute(
            "SELECT 1 FROM cancelled_executions WHERE execution_id = ?",
            (execution_id,),
        ) as cur:
            row = await cur.fetchone()
            if row:
                self._cancel_flags[execution_id] = True
                return True
        return False

    async def _persist_snapshot_async(self, snapshot: Dict[str, Any]):
        try:
            await self._ensure_initialized()
            if not self._db_conn:
                return
            await self._db_conn.execute(
                """
                INSERT INTO execution_snapshots (execution_id, workspace_id, user_id, status, snapshot_json, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(execution_id) DO UPDATE SET
                    status = excluded.status,
                    snapshot_json = excluded.snapshot_json,
                    updated_at = excluded.updated_at
                """,
                (
                    snapshot["execution_id"],
                    snapshot.get("workspace_id", ""),
                    snapshot.get("user_id", ""),
                    snapshot.get("status", "running"),
                    json.dumps(snapshot, default=str),
                    _utc_iso(),
                ),
            )
            await self._db_conn.commit()
        except Exception as exc:
            print(f"⚠️ [LangGraph] Snapshot persist warning: {exc}")

    def _build_snapshot_dict(self, state: OrchestrationState) -> Dict[str, Any]:
        exec_id = state.get("execution_id", "")
        existing = self._executions.get(exec_id, {})
        snap = {
            **existing,
            "execution_id": exec_id,
            "workspace_id": state.get("workspace_id", existing.get("workspace_id", "")),
            "user_id": state.get("user_id", existing.get("user_id", "")),
            "request": state.get("request", existing.get("request", "")),
            "status": "cancelled" if self._is_cancelled(exec_id) else state.get("status", existing.get("status", "running")),
            "current_agent": state.get("current_agent", existing.get("current_agent", "")),
            "step_count": state.get("step_count", existing.get("step_count", 0)),
            "revision_count": state.get("revision_count", existing.get("revision_count", 0)),
            "step_statuses": dict(state.get("step_statuses", existing.get("step_statuses", {}))),
            "plan": state.get("plan", existing.get("plan")),
            "selected_agents": state.get("selected_agents", existing.get("selected_agents", [])),
            "activities": list(state.get("activities", existing.get("activities", []))),
            "tool_calls": list(state.get("tool_calls", existing.get("tool_calls", []))),
            "sources": list(state.get("sources", existing.get("sources", []))),
            "analytical_computations": state.get("analytical_computations", existing.get("analytical_computations", {})),
            "review_summary": state.get("review_summary", existing.get("review_summary")),
            "final_response": state.get("final_response", existing.get("final_response", "")),
            "error": state.get("error", existing.get("error")),
            "checkpoint_available": True,
            "created_at": existing.get("created_at") or _utc_iso(),
            "completed_at": existing.get("completed_at"),
        }
        return snap

    async def _sync_live_snapshot(self, state: OrchestrationState):
        exec_id = state.get("execution_id")
        if not exec_id:
            return
        snap = self._build_snapshot_dict(state)
        self._executions[exec_id] = snap
        await self._persist_snapshot_async(snap)

    def _append_activity(
        self,
        state: OrchestrationState,
        agent_id: str,
        agent_name: str,
        action: str,
        status: str,
        summary: str,
    ) -> List[Dict[str, Any]]:
        activities = list(state.get("activities") or [])
        activities.append({
            "agentId": agent_id,
            "agentName": agent_name,
            "action": action,
            "status": status,
            "summary": summary,
            "timestamp": _utc_iso(),
        })
        return activities

    async def _check_guard(self, state: OrchestrationState) -> Optional[OrchestrationState]:
        exec_id = state.get("execution_id", "")
        if await self._is_cancelled_persistent(exec_id) or state.get("cancelled"):
            return {
                **state,
                "status": "cancelled",
                "cancelled": True,
                "error": "Execution cancelled by user.",
            }
        if state.get("error"):
            return {
                **state,
                "status": "failed",
            }
        if state.get("step_count", 0) >= state.get("max_steps", 12):
            return {
                **state,
                "error": f"Execution stopped: reached max_steps limit ({state.get('max_steps', 12)}).",
                "status": "failed",
            }
        return None

    async def _planner_node(self, state: OrchestrationState) -> OrchestrationState:
        guard = await self._check_guard(state)
        if guard:
            return guard

        step_count = state.get("step_count", 0) + 1
        enabled = state.get("enabled_agents") or [
            "agent_planning_01",
            "agent_research_01",
            "agent_analyst_01",
            "agent_report_01",
            "agent_reviewer_01",
        ]
        step_statuses = dict(state.get("step_statuses") or {})
        step_statuses["planner"] = "running"

        activities = self._append_activity(
            state,
            "agent_planning_01",
            "Planner Agent",
            "decompose_request",
            "running",
            "Decomposing request and constructing multi-agent execution plan.",
        )
        running_state: OrchestrationState = {
            **state,
            "step_count": step_count,
            "current_agent": "agent_planning_01",
            "status": "running",
            "step_statuses": step_statuses,
            "activities": activities,
        }
        await self._sync_live_snapshot(running_state)

        try:
            plan = await self.planner.create_execution_plan(
                request=state["request"],
                workspace_id=state["workspace_id"],
                enabled_agents=enabled,
            )
            step_statuses = dict(running_state.get("step_statuses") or {})
            step_statuses["planner"] = "completed"
            if not plan.get("requires_research"):
                step_statuses.setdefault("research", "skipped")
            if not plan.get("requires_analysis"):
                step_statuses.setdefault("analyst", "skipped")
            if not plan.get("requires_report"):
                step_statuses.setdefault("report", "skipped")
            if not plan.get("requires_review"):
                step_statuses.setdefault("reviewer", "skipped")

            activities = self._append_activity(
                running_state,
                "agent_planning_01",
                "Planner Agent",
                "execution_plan_ready",
                "completed",
                f"Planned {len(plan.get('steps', []))} step(s) across {', '.join(plan.get('selected_agents', []))}.",
            )
            next_state: OrchestrationState = {
                **running_state,
                "plan": plan,
                "selected_agents": plan.get("selected_agents", []),
                "step_statuses": step_statuses,
                "activities": activities,
            }
            await self._sync_live_snapshot(next_state)
            return next_state
        except Exception as exc:
            step_statuses["planner"] = "failed"
            activities = self._append_activity(
                running_state,
                "agent_planning_01",
                "Planner Agent",
                "plan_failed",
                "failed",
                str(exc),
            )
            fail_state: OrchestrationState = {
                **running_state,
                "status": "failed",
                "step_statuses": step_statuses,
                "error": str(exc),
                "activities": activities,
            }
            await self._sync_live_snapshot(fail_state)
            return fail_state

    async def _research_node(self, state: OrchestrationState) -> OrchestrationState:
        guard = await self._check_guard(state)
        if guard:
            return guard

        step_count = state.get("step_count", 0) + 1
        step_statuses = dict(state.get("step_statuses") or {})
        step_statuses["research"] = "running"

        activities = self._append_activity(
            state,
            "agent_research_01",
            "Research Agent",
            "knowledge_retrieval",
            "running",
            "Searching workspace knowledge base via ChromaDB vector RAG.",
        )
        running_state: OrchestrationState = {
            **state,
            "step_count": step_count,
            "current_agent": "agent_research_01",
            "step_statuses": step_statuses,
            "activities": activities,
        }
        await self._sync_live_snapshot(running_state)

        try:
            plan = state.get("plan") or {}
            review_feedback = (state.get("review_summary") or {}).get("feedback") if state.get("revision_count", 0) > 0 else None
            res = await self.researcher.gather_evidence(
                request=state["request"],
                workspace_id=state["workspace_id"],
                search_queries=plan.get("search_queries"),
                review_feedback=review_feedback,
            )
            tool_calls = list(state.get("tool_calls") or []) + res.get("tool_calls", [])
            sources = res.get("sources", [])
            step_statuses["research"] = "completed"
            activities = self._append_activity(
                running_state,
                "agent_research_01",
                "Research Agent",
                "evidence_extracted",
                "completed",
                f"Retrieved {len(sources)} grounded document chunk(s) from workspace knowledge base.",
            )
            next_state: OrchestrationState = {
                **running_state,
                "research_summary": res.get("summary", ""),
                "evidence_text": res.get("evidence_text", ""),
                "sources": sources,
                "tool_calls": tool_calls,
                "step_statuses": step_statuses,
                "activities": activities,
            }
            await self._sync_live_snapshot(next_state)
            return next_state
        except Exception as exc:
            step_statuses["research"] = "failed"
            activities = self._append_activity(
                running_state,
                "agent_research_01",
                "Research Agent",
                "retrieval_failed",
                "failed",
                str(exc),
            )
            fail_state: OrchestrationState = {
                **running_state,
                "status": "failed",
                "step_statuses": step_statuses,
                "error": str(exc),
                "activities": activities,
            }
            await self._sync_live_snapshot(fail_state)
            return fail_state

    async def _analyst_node(self, state: OrchestrationState) -> OrchestrationState:
        guard = await self._check_guard(state)
        if guard:
            return guard

        step_count = state.get("step_count", 0) + 1
        step_statuses = dict(state.get("step_statuses") or {})
        step_statuses["analyst"] = "running"

        activities = self._append_activity(
            state,
            "agent_analyst_01",
            "Data Analyst Agent",
            "quantitative_analysis",
            "running",
            "Extracting numeric figures and running deterministic growth and comparison calculations.",
        )
        running_state: OrchestrationState = {
            **state,
            "step_count": step_count,
            "current_agent": "agent_analyst_01",
            "step_statuses": step_statuses,
            "activities": activities,
        }
        await self._sync_live_snapshot(running_state)

        try:
            res = await self.analyst.analyze_data(
                request=state["request"],
                research_summary=state.get("research_summary", ""),
                evidence_text=state.get("evidence_text", ""),
            )
            tool_calls = list(state.get("tool_calls") or []) + res.get("tool_calls", [])
            comps = res.get("computations", {})
            step_statuses["analyst"] = "completed"
            activities = self._append_activity(
                running_state,
                "agent_analyst_01",
                "Data Analyst Agent",
                "analysis_completed",
                "completed",
                f"Executed {len(res.get('tool_calls', []))} analytical tool call(s) ({len(comps.get('comparisons', []))} comparisons, {len(comps.get('growth_metrics', []))} growth calculations).",
            )
            next_state: OrchestrationState = {
                **running_state,
                "analysis_summary": res.get("summary", ""),
                "analytical_computations": comps,
                "tool_calls": tool_calls,
                "step_statuses": step_statuses,
                "activities": activities,
            }
            await self._sync_live_snapshot(next_state)
            return next_state
        except Exception as exc:
            step_statuses["analyst"] = "failed"
            activities = self._append_activity(
                running_state,
                "agent_analyst_01",
                "Data Analyst Agent",
                "analysis_failed",
                "failed",
                str(exc),
            )
            fail_state: OrchestrationState = {
                **running_state,
                "status": "failed",
                "step_statuses": step_statuses,
                "error": str(exc),
                "activities": activities,
            }
            await self._sync_live_snapshot(fail_state)
            return fail_state

    async def _report_node(self, state: OrchestrationState) -> OrchestrationState:
        guard = await self._check_guard(state)
        if guard:
            return guard

        step_count = state.get("step_count", 0) + 1
        step_statuses = dict(state.get("step_statuses") or {})
        step_statuses["report"] = "running"

        activities = self._append_activity(
            state,
            "agent_report_01",
            "Report Agent",
            "compile_report",
            "running",
            "Synthesizing retrieved evidence and verified analytical calculations into an executive report.",
        )
        running_state: OrchestrationState = {
            **state,
            "step_count": step_count,
            "current_agent": "agent_report_01",
            "step_statuses": step_statuses,
            "activities": activities,
        }
        await self._sync_live_snapshot(running_state)

        try:
            review_feedback = (state.get("review_summary") or {}).get("feedback") if state.get("revision_count", 0) > 0 else None
            analytical_payload = {
                "summary": state.get("analysis_summary", ""),
                "computations": state.get("analytical_computations", {}),
            }
            res = await self.reporter.compile_report(
                request=state["request"],
                research_summary=state.get("research_summary", ""),
                evidence_text=state.get("evidence_text", ""),
                analytical_results=analytical_payload,
                review_feedback=review_feedback,
            )
            tool_calls = list(state.get("tool_calls") or []) + res.get("tool_calls", [])
            step_statuses["report"] = "completed"
            activities = self._append_activity(
                running_state,
                "agent_report_01",
                "Report Agent",
                "report_drafted",
                "completed",
                "Compiled executive summary, quantitative findings, recommendations, and citations.",
            )
            next_state: OrchestrationState = {
                **running_state,
                "draft_report": res.get("report_text", ""),
                "tool_calls": tool_calls,
                "step_statuses": step_statuses,
                "activities": activities,
            }
            await self._sync_live_snapshot(next_state)
            return next_state
        except Exception as exc:
            step_statuses["report"] = "failed"
            activities = self._append_activity(
                running_state,
                "agent_report_01",
                "Report Agent",
                "report_failed",
                "failed",
                str(exc),
            )
            fail_state: OrchestrationState = {
                **running_state,
                "status": "failed",
                "step_statuses": step_statuses,
                "error": str(exc),
                "activities": activities,
            }
            await self._sync_live_snapshot(fail_state)
            return fail_state

    async def _reviewer_node(self, state: OrchestrationState) -> OrchestrationState:
        guard = await self._check_guard(state)
        if guard:
            return guard

        step_count = state.get("step_count", 0) + 1
        revision_count = state.get("revision_count", 0)
        max_revisions = state.get("max_revisions", 1)
        step_statuses = dict(state.get("step_statuses") or {})
        step_statuses["reviewer"] = "running"

        activities = self._append_activity(
            state,
            "agent_reviewer_01",
            "Reviewer Agent",
            "audit_report",
            "running",
            "Auditing draft report for mathematical consistency, completeness, and evidence grounding.",
        )
        running_state: OrchestrationState = {
            **state,
            "step_count": step_count,
            "current_agent": "agent_reviewer_01",
            "step_statuses": step_statuses,
            "activities": activities,
        }
        await self._sync_live_snapshot(running_state)

        try:
            candidate = state.get("draft_report") or state.get("analysis_summary") or state.get("research_summary") or ""
            review = await self.reviewer.review_output(
                request=state["request"],
                draft_report=candidate,
                research_summary=state.get("research_summary", ""),
                evidence_text=state.get("evidence_text", ""),
                analytical_results=state.get("analytical_computations", {}),
                revision_count=revision_count,
                max_revisions=max_revisions,
            )

            approved = bool(review.get("approved", True))
            revision_target = review.get("revision_target")
            next_revision_count = revision_count if approved else revision_count + 1
            step_statuses["reviewer"] = "completed"

            activities = self._append_activity(
                running_state,
                "agent_reviewer_01",
                "Reviewer Agent",
                "audit_completed",
                "completed" if approved else "revision_requested",
                review.get("feedback", "Review completed."),
            )

            next_state: OrchestrationState = {
                **running_state,
                "review_summary": review,
                "approved": approved,
                "revision_target": revision_target,
                "revision_count": next_revision_count,
                "step_statuses": step_statuses,
                "activities": activities,
            }
            await self._sync_live_snapshot(next_state)
            return next_state
        except Exception as exc:
            step_statuses["reviewer"] = "failed"
            activities = self._append_activity(
                running_state,
                "agent_reviewer_01",
                "Reviewer Agent",
                "audit_failed",
                "failed",
                str(exc),
            )
            fail_state: OrchestrationState = {
                **running_state,
                "status": "failed",
                "step_statuses": step_statuses,
                "error": str(exc),
                "activities": activities,
            }
            await self._sync_live_snapshot(fail_state)
            return fail_state

    async def _finalize_node(self, state: OrchestrationState) -> OrchestrationState:
        exec_id = state.get("execution_id", "")
        step_statuses = dict(state.get("step_statuses") or {})

        if await self._is_cancelled_persistent(exec_id) or state.get("cancelled"):
            step_statuses["finalize"] = "cancelled"
            final_state: OrchestrationState = {
                **state,
                "status": "cancelled",
                "current_agent": "",
                "step_statuses": step_statuses,
                "error": state.get("error") or "Execution cancelled by user.",
            }
            if exec_id in self._executions:
                self._executions[exec_id]["completed_at"] = _utc_iso()
            await self._sync_live_snapshot(final_state)
            return final_state

        if state.get("error"):
            step_statuses["finalize"] = "failed"
            final_state = {
                **state,
                "status": "failed",
                "current_agent": "",
                "step_statuses": step_statuses,
            }
            if exec_id in self._executions:
                self._executions[exec_id]["completed_at"] = _utc_iso()
            await self._sync_live_snapshot(final_state)
            return final_state

        step_statuses["finalize"] = "completed"
        final_text = (
            state.get("draft_report")
            or state.get("analysis_summary")
            or state.get("research_summary")
            or "Execution completed with no generated content."
        )
        final_state = {
            **state,
            "status": "completed",
            "current_agent": "",
            "step_statuses": step_statuses,
            "final_response": final_text,
        }
        if exec_id in self._executions:
            self._executions[exec_id]["completed_at"] = _utc_iso()
        await self._sync_live_snapshot(final_state)
        return final_state

    def _route_after_planner(self, state: OrchestrationState) -> str:
        if state.get("error") or state.get("cancelled") or self._is_cancelled(state.get("execution_id", "")):
            return "finalize"
        plan = state.get("plan") or {}
        if plan.get("requires_research"):
            return "research"
        if plan.get("requires_analysis"):
            return "analyst"
        if plan.get("requires_report"):
            return "report"
        if plan.get("requires_review"):
            return "reviewer"
        return "finalize"

    def _route_after_research(self, state: OrchestrationState) -> str:
        if state.get("error") or state.get("cancelled") or self._is_cancelled(state.get("execution_id", "")):
            return "finalize"
        plan = state.get("plan") or {}
        if plan.get("requires_analysis"):
            return "analyst"
        if plan.get("requires_report"):
            return "report"
        if plan.get("requires_review"):
            return "reviewer"
        return "finalize"

    def _route_after_analyst(self, state: OrchestrationState) -> str:
        if state.get("error") or state.get("cancelled") or self._is_cancelled(state.get("execution_id", "")):
            return "finalize"
        plan = state.get("plan") or {}
        if plan.get("requires_report"):
            return "report"
        if plan.get("requires_review"):
            return "reviewer"
        return "finalize"

    def _route_after_report(self, state: OrchestrationState) -> str:
        if state.get("error") or state.get("cancelled") or self._is_cancelled(state.get("execution_id", "")):
            return "finalize"
        plan = state.get("plan") or {}
        if plan.get("requires_review"):
            return "reviewer"
        return "finalize"

    def _route_after_reviewer(self, state: OrchestrationState) -> str:
        if state.get("error") or state.get("cancelled") or self._is_cancelled(state.get("execution_id", "")):
            return "finalize"
        if state.get("step_count", 0) >= state.get("max_steps", 12):
            return "finalize"
        if state.get("approved", True):
            return "finalize"

        target = state.get("revision_target")
        enabled = state.get("enabled_agents") or []
        if target == "research" and "agent_research_01" in enabled:
            return "research"
        if target == "analyst" and "agent_analyst_01" in enabled:
            return "analyst"
        if target == "report" and "agent_report_01" in enabled:
            return "report"
        return "finalize"

    def _build_workflow(self) -> StateGraph:
        workflow = StateGraph(OrchestrationState)

        workflow.add_node("planner", self._planner_node)
        workflow.add_node("research", self._research_node)
        workflow.add_node("analyst", self._analyst_node)
        workflow.add_node("report", self._report_node)
        workflow.add_node("reviewer", self._reviewer_node)
        workflow.add_node("finalize", self._finalize_node)

        workflow.set_entry_point("planner")

        workflow.add_conditional_edges(
            "planner",
            self._route_after_planner,
            {
                "research": "research",
                "analyst": "analyst",
                "report": "report",
                "reviewer": "reviewer",
                "finalize": "finalize",
            },
        )
        workflow.add_conditional_edges(
            "research",
            self._route_after_research,
            {
                "analyst": "analyst",
                "report": "report",
                "reviewer": "reviewer",
                "finalize": "finalize",
            },
        )
        workflow.add_conditional_edges(
            "analyst",
            self._route_after_analyst,
            {
                "report": "report",
                "reviewer": "reviewer",
                "finalize": "finalize",
            },
        )
        workflow.add_conditional_edges(
            "report",
            self._route_after_report,
            {
                "reviewer": "reviewer",
                "finalize": "finalize",
            },
        )
        workflow.add_conditional_edges(
            "reviewer",
            self._route_after_reviewer,
            {
                "research": "research",
                "analyst": "analyst",
                "report": "report",
                "finalize": "finalize",
            },
        )
        workflow.add_edge("finalize", END)

        return workflow

    def _prepare_initial_state(
        self,
        execution_id: str,
        workspace_id: str,
        user_id: str,
        request: str,
        enabled_agents: Optional[List[str]] = None,
        max_steps: int = 12,
        max_revisions: int = 1,
    ) -> OrchestrationState:
        all_agents = [
            "agent_planning_01",
            "agent_research_01",
            "agent_analyst_01",
            "agent_report_01",
            "agent_reviewer_01",
        ]
        effective_enabled = enabled_agents if enabled_agents is not None else all_agents

        initial_step_statuses = {
            "planner": "pending",
            "research": "pending",
            "analyst": "pending",
            "report": "pending",
            "reviewer": "pending",
            "finalize": "pending",
        }

        initial_state: OrchestrationState = {
            "execution_id": execution_id,
            "workspace_id": workspace_id,
            "user_id": user_id,
            "request": request.strip(),
            "enabled_agents": effective_enabled,
            "max_steps": max(2, min(int(max_steps), 20)),
            "max_revisions": max(0, min(int(max_revisions), 3)),
            "step_count": 0,
            "revision_count": 0,
            "current_agent": "agent_planning_01",
            "status": "running",
            "step_statuses": initial_step_statuses,
            "plan": None,
            "selected_agents": [],
            "research_summary": "",
            "evidence_text": "",
            "sources": [],
            "analysis_summary": "",
            "analytical_computations": {},
            "draft_report": "",
            "review_summary": None,
            "approved": False,
            "revision_target": None,
            "final_response": "",
            "activities": [],
            "tool_calls": [],
            "error": None,
            "cancelled": False,
        }
        self._cancel_flags[execution_id] = False
        self._executions[execution_id] = {
            "execution_id": execution_id,
            "workspace_id": workspace_id,
            "user_id": user_id,
            "request": request.strip(),
            "status": "running",
            "current_agent": "agent_planning_01",
            "step_count": 0,
            "revision_count": 0,
            "step_statuses": initial_step_statuses,
            "plan": None,
            "selected_agents": [],
            "activities": [],
            "tool_calls": [],
            "sources": [],
            "analytical_computations": {},
            "review_summary": None,
            "final_response": "",
            "error": None,
            "checkpoint_available": True,
            "created_at": _utc_iso(),
            "completed_at": None,
        }
        return initial_state

    async def reconcile_interrupted_on_startup(self) -> int:
        """
        Safely detects any execution left in 'running'/'queued' when the previous Python process stopped,
        inspects its LangGraph SQLite checkpoint, and transitions it to 'interrupted' without re-running it automatically.
        """
        await self._ensure_initialized()
        if not self._db_conn:
            return 0
        count = 0
        async with self._db_conn.execute(
            "SELECT execution_id, snapshot_json FROM execution_snapshots WHERE status IN ('running', 'queued')"
        ) as cur:
            rows = await cur.fetchall()

        for exec_id, snap_json in rows:
            if exec_id in self._active_ids:
                continue
            try:
                snap = json.loads(snap_json)
            except Exception:
                continue
            ckpt_info = await self.get_checkpoint_info(exec_id)
            snap["status"] = "interrupted"
            snap["current_agent"] = ""
            snap["checkpoint_available"] = bool(ckpt_info.get("resumable"))
            snap["error"] = (
                "Execution interrupted by AI service restart. Persistent checkpoint available for safe resume."
                if ckpt_info.get("resumable")
                else "Execution interrupted by AI service restart."
            )
            snap.setdefault("activities", []).append({
                "agentId": "orchestrator",
                "agentName": "LangGraph Orchestrator",
                "action": "execution_interrupted",
                "status": "interrupted",
                "summary": snap["error"],
                "timestamp": _utc_iso(),
            })
            self._executions[exec_id] = snap
            await self._persist_snapshot_async(snap)
            count += 1
        return count

    async def run_orchestration(
        self,
        workspace_id: str,
        user_id: str,
        request: str,
        execution_id: Optional[str] = None,
        enabled_agents: Optional[List[str]] = None,
        max_steps: int = 12,
        max_revisions: int = 1,
    ) -> Dict[str, Any]:
        await self._ensure_initialized()
        exec_id = execution_id or f"exec_{uuid.uuid4().hex[:12]}"

        if exec_id in self._active_ids:
            existing = await self.get_execution(exec_id)
            if existing:
                return existing

        initial_state = self._prepare_initial_state(
            execution_id=exec_id,
            workspace_id=workspace_id,
            user_id=user_id,
            request=request,
            enabled_agents=enabled_agents,
            max_steps=max_steps,
            max_revisions=max_revisions,
        )
        await self._persist_snapshot_async(self._executions[exec_id])

        if not initial_state["enabled_agents"]:
            self._executions[exec_id].update({
                "status": "failed",
                "error": "No specialist agents are enabled in this workspace.",
                "completed_at": _utc_iso(),
            })
            await self._persist_snapshot_async(self._executions[exec_id])
            return self._executions[exec_id]

        self._active_ids.add(exec_id)
        try:
            await self.graph.ainvoke(initial_state, config=self._config_for(exec_id))
        except asyncio.CancelledError:
            self._executions[exec_id].update({
                "status": "cancelled",
                "current_agent": "",
                "error": "Execution cancelled by user.",
                "completed_at": _utc_iso(),
            })
            await self._persist_snapshot_async(self._executions[exec_id])
        except Exception as exc:
            self._executions[exec_id].update({
                "status": "failed",
                "current_agent": "",
                "error": str(exc),
                "completed_at": _utc_iso(),
            })
            await self._persist_snapshot_async(self._executions[exec_id])
        finally:
            self._active_ids.discard(exec_id)

        return self._executions[exec_id]

    async def start_background_orchestration(
        self,
        workspace_id: str,
        user_id: str,
        request: str,
        execution_id: Optional[str] = None,
        enabled_agents: Optional[List[str]] = None,
        max_steps: int = 12,
        max_revisions: int = 1,
    ) -> Dict[str, Any]:
        await self._ensure_initialized()
        exec_id = execution_id or f"exec_{uuid.uuid4().hex[:12]}"

        if exec_id in self._active_ids:
            existing = await self.get_execution(exec_id)
            if existing:
                return existing

        initial_state = self._prepare_initial_state(
            execution_id=exec_id,
            workspace_id=workspace_id,
            user_id=user_id,
            request=request,
            enabled_agents=enabled_agents,
            max_steps=max_steps,
            max_revisions=max_revisions,
        )
        await self._persist_snapshot_async(self._executions[exec_id])

        if not initial_state["enabled_agents"]:
            self._executions[exec_id].update({
                "status": "failed",
                "error": "No specialist agents are enabled in this workspace.",
                "completed_at": _utc_iso(),
            })
            await self._persist_snapshot_async(self._executions[exec_id])
            return self._executions[exec_id]

        async def _runner():
            self._active_ids.add(exec_id)
            try:
                await self.graph.ainvoke(initial_state, config=self._config_for(exec_id))
            except asyncio.CancelledError:
                self._executions[exec_id].update({
                    "status": "cancelled",
                    "current_agent": "",
                    "error": "Execution cancelled by user.",
                    "completed_at": _utc_iso(),
                })
                await self._persist_snapshot_async(self._executions[exec_id])
            except Exception as exc:
                self._executions[exec_id].update({
                    "status": "failed",
                    "current_agent": "",
                    "error": str(exc),
                    "completed_at": _utc_iso(),
                })
                await self._persist_snapshot_async(self._executions[exec_id])
            finally:
                self._active_ids.discard(exec_id)

        task = asyncio.create_task(_runner())
        self._tasks[exec_id] = task
        return self._executions[exec_id]

    async def get_checkpoint_info(self, execution_id: str) -> Dict[str, Any]:
        await self._ensure_initialized()
        try:
            state_snap = await self.graph.aget_state(self._config_for(execution_id))
            next_nodes = list(getattr(state_snap, "next", ()) or ())
            values = dict(getattr(state_snap, "values", {}) or {})
            is_cancelled = await self._is_cancelled_persistent(execution_id)
            return {
                "execution_id": execution_id,
                "exists": bool(values or next_nodes),
                "resumable": bool(next_nodes) and not is_cancelled and values.get("status") != "completed",
                "next_nodes": next_nodes,
                "step_count": values.get("step_count", 0),
                "step_statuses": values.get("step_statuses", {}),
                "checkpoint_backend": "langgraph.checkpoint.sqlite.aio.AsyncSqliteSaver",
            }
        except Exception as exc:
            return {
                "execution_id": execution_id,
                "exists": False,
                "resumable": False,
                "next_nodes": [],
                "error": str(exc),
            }

    async def resume_execution(self, execution_id: str, async_mode: bool = True) -> Optional[Dict[str, Any]]:
        await self._ensure_initialized()
        snap = await self.get_execution(execution_id)
        if not snap:
            return None

        if await self._is_cancelled_persistent(execution_id) or snap.get("status") == "cancelled":
            raise ValueError("Cancelled executions cannot be resumed.")
        if snap.get("status") == "completed":
            return snap
        if execution_id in self._active_ids:
            return snap

        ckpt = await self.get_checkpoint_info(execution_id)
        if not ckpt.get("resumable"):
            raise ValueError("No resumable LangGraph checkpoint exists for this execution.")

        snap["status"] = "running"
        snap["error"] = None
        snap.setdefault("activities", []).append({
            "agentId": "orchestrator",
            "agentName": "LangGraph Orchestrator",
            "action": "execution_resumed",
            "status": "running",
            "summary": f"Resuming from persistent SQLite checkpoint (next: {', '.join(ckpt.get('next_nodes', []))}).",
            "timestamp": _utc_iso(),
        })
        self._executions[execution_id] = snap
        await self._persist_snapshot_async(snap)

        async def _resume_runner():
            self._active_ids.add(execution_id)
            try:
                await self.graph.ainvoke(None, config=self._config_for(execution_id))
            except asyncio.CancelledError:
                self._executions[execution_id].update({
                    "status": "cancelled",
                    "current_agent": "",
                    "error": "Execution cancelled by user.",
                    "completed_at": _utc_iso(),
                })
                await self._persist_snapshot_async(self._executions[execution_id])
            except Exception as exc:
                self._executions[execution_id].update({
                    "status": "failed",
                    "current_agent": "",
                    "error": str(exc),
                    "completed_at": _utc_iso(),
                })
                await self._persist_snapshot_async(self._executions[execution_id])
            finally:
                self._active_ids.discard(execution_id)

        if async_mode:
            task = asyncio.create_task(_resume_runner())
            self._tasks[execution_id] = task
            return self._executions[execution_id]

        await _resume_runner()
        return self._executions[execution_id]

    async def get_execution(self, execution_id: str) -> Optional[Dict[str, Any]]:
        if execution_id in self._executions:
            return self._executions[execution_id]
        await self._ensure_initialized()
        if not self._db_conn:
            return None
        async with self._db_conn.execute(
            "SELECT snapshot_json FROM execution_snapshots WHERE execution_id = ?",
            (execution_id,),
        ) as cur:
            row = await cur.fetchone()
        if not row:
            return None
        try:
            snap = json.loads(row[0])
            self._executions[execution_id] = snap
            return snap
        except Exception:
            return None

    async def cancel_execution(self, execution_id: str) -> Optional[Dict[str, Any]]:
        await self._ensure_initialized()
        self._cancel_flags[execution_id] = True
        if self._db_conn:
            await self._db_conn.execute(
                "INSERT OR IGNORE INTO cancelled_executions (execution_id, cancelled_at) VALUES (?, ?)",
                (execution_id, _utc_iso()),
            )
            await self._db_conn.commit()

        snap = await self.get_execution(execution_id)
        if not snap:
            return None
        if snap["status"] in ("running", "queued", "interrupted"):
            snap["status"] = "cancelled"
            snap["current_agent"] = ""
            snap["error"] = "Execution cancelled by user."
            snap["completed_at"] = _utc_iso()
            snap.setdefault("activities", []).append({
                "agentId": "orchestrator",
                "agentName": "LangGraph Orchestrator",
                "action": "execution_cancelled",
                "status": "cancelled",
                "summary": "Execution safely cancelled upon user request.",
                "timestamp": _utc_iso(),
            })
            await self._persist_snapshot_async(snap)

        task = self._tasks.get(execution_id)
        if task and not task.done():
            task.cancel()
        return snap


langgraph_orchestrator = LangGraphOrchestrator()
