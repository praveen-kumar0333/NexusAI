"""
NexusAI - Agent & LangGraph Orchestration Endpoints
Coordinates specialist agent discovery, single-agent execution, tool registry listing,
and multi-agent LangGraph orchestration runs.
"""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from typing import List, Dict, Any, Optional
from app.core.security import verify_internal_secret
from app.agents.base_agent import AgentTask, AgentResult
from app.agents.planning_agent import PlanningAgent
from app.agents.research_agent import ResearchAgent
from app.agents.analyst_agent import DataAnalystAgent
from app.agents.report_agent import ReportAgent
from app.agents.reviewer_agent import ReviewerAgent
from app.agents.execution_agent import ExecutionAgent
from app.tools.registry import tool_registry
from app.orchestration.langgraph_orchestrator import langgraph_orchestrator

router = APIRouter(prefix="/agents", tags=["Agents"], dependencies=[Depends(verify_internal_secret)])

# Agent registry (supports lookups by role key or full agent_id)
AGENTS = {
    "planning": PlanningAgent(),
    "research": ResearchAgent(),
    "analyst": DataAnalystAgent(),
    "report": ReportAgent(),
    "reviewer": ReviewerAgent(),
    "execution": ExecutionAgent(),
}

AGENT_ID_MAP = {agent.agent_id: agent for agent in AGENTS.values()}


class OrchestrateRequest(BaseModel):
    execution_id: Optional[str] = None
    workspace_id: str = Field(..., min_length=1)
    user_id: str = Field(default="system")
    request: str = Field(..., min_length=2, max_length=8000)
    enabled_agents: Optional[List[str]] = None
    max_steps: int = Field(default=12, ge=2, le=20)
    max_revisions: int = Field(default=1, ge=0, le=3)
    async_mode: bool = Field(default=False)


@router.get("/list", response_model=List[Dict[str, Any]])
async def list_available_agents():
    return [agent.get_metadata() for agent in AGENTS.values()]


@router.get("/tools", response_model=List[Dict[str, Any]])
async def list_registered_tools():
    return tool_registry.list_declarations()


@router.post("/execute", response_model=AgentResult)
async def execute_agent_task(agent_type: str, task: AgentTask):
    key = agent_type.strip().lower()
    agent = AGENTS.get(key) or AGENT_ID_MAP.get(agent_type.strip())
    if not agent:
        return AgentResult(
            task_id=task.id,
            agent_id=agent_type,
            status="failed",
            error_message=f"Agent '{agent_type}' is not registered.",
        )
    return await agent.process_task(task)


@router.post("/orchestrate")
async def orchestrate_multi_agent(payload: OrchestrateRequest):
    if not payload.request.strip():
        raise HTTPException(status_code=400, detail="Orchestration request cannot be empty.")

    if payload.async_mode:
        snapshot = await langgraph_orchestrator.start_background_orchestration(
            workspace_id=payload.workspace_id,
            user_id=payload.user_id,
            request=payload.request,
            execution_id=payload.execution_id,
            enabled_agents=payload.enabled_agents,
            max_steps=payload.max_steps,
            max_revisions=payload.max_revisions,
        )
        return {"success": True, "execution": snapshot}

    result = await langgraph_orchestrator.run_orchestration(
        workspace_id=payload.workspace_id,
        user_id=payload.user_id,
        request=payload.request,
        execution_id=payload.execution_id,
        enabled_agents=payload.enabled_agents,
        max_steps=payload.max_steps,
        max_revisions=payload.max_revisions,
    )
    return {"success": True, "execution": result}


class ResumeRequest(BaseModel):
    async_mode: bool = Field(default=True)


@router.get("/orchestrate/{execution_id}")
async def get_orchestration_status(execution_id: str):
    snapshot = await langgraph_orchestrator.get_execution(execution_id)
    if not snapshot:
        raise HTTPException(status_code=404, detail=f"Execution '{execution_id}' not found.")
    return {"success": True, "execution": snapshot}


@router.get("/orchestrate/{execution_id}/checkpoint")
async def get_orchestration_checkpoint(execution_id: str):
    info = await langgraph_orchestrator.get_checkpoint_info(execution_id)
    return {"success": True, "checkpoint": info}


@router.post("/orchestrate/{execution_id}/resume")
async def resume_orchestration(execution_id: str, payload: Optional[ResumeRequest] = None):
    async_mode = payload.async_mode if payload is not None else True
    try:
        snapshot = await langgraph_orchestrator.resume_execution(execution_id, async_mode=async_mode)
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    if not snapshot:
        raise HTTPException(status_code=404, detail=f"Execution '{execution_id}' not found.")
    return {"success": True, "execution": snapshot}


@router.post("/orchestrate/{execution_id}/cancel")
async def cancel_orchestration(execution_id: str):
    snapshot = await langgraph_orchestrator.cancel_execution(execution_id)
    if not snapshot:
        raise HTTPException(status_code=404, detail=f"Execution '{execution_id}' not found.")
    return {"success": True, "execution": snapshot}
