"""
NexusAI - Planner Agent
Understands user requests, decomposes complex objectives into ordered subtasks,
selects specialist agents and tools, and constructs the LangGraph execution plan.
"""

from typing import List, Dict, Any, Optional
from app.agents.base_agent import BaseAgent, AgentTask, AgentResult
from app.agents.utils import extract_json_object
from app.services.gemini_service import gemini_service


class PlanningAgent(BaseAgent):
    def __init__(self):
        super().__init__(
            agent_id="agent_planning_01",
            name="Planner Agent",
            role="Strategic Decomposition & Workflow Design",
            description="Understands complex user requests, decomposes objectives into structured subtasks, selects specialist agents and tools, and builds an execution plan."
        )

    def get_capabilities(self) -> List[str]:
        return [
            "goal_decomposition",
            "agent_selection",
            "tool_routing",
            "execution_plan_generation",
        ]

    async def create_execution_plan(
        self,
        request: str,
        workspace_id: str,
        enabled_agents: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        """
        Uses Gemini to decompose the request into an executable multi-agent plan.
        Respects enabled_agents so disabled specialists are skipped cleanly.
        """
        available = enabled_agents if enabled_agents is not None else [
            "agent_planning_01",
            "agent_research_01",
            "agent_analyst_01",
            "agent_report_01",
            "agent_reviewer_01",
        ]

        system_instruction = (
            "You are the NexusAI Planner Agent. Your job is to decompose a user's business request "
            "into an execution plan across specialist agents.\n"
            "Available Specialist Agent Keys:\n"
            "- research (agent_research_01): Retrieves evidence and facts from the workspace knowledge base.\n"
            "- analyst (agent_analyst_01): Extracts structured numbers, compares performance, calculates percentage growth & metrics.\n"
            "- report (agent_report_01): Synthesizes research + verified analysis into an executive business report.\n"
            "- reviewer (agent_reviewer_01): Audits accuracy, completeness, calculations, and citations.\n\n"
            "Return ONLY valid JSON with this exact schema:\n"
            "{\n"
            '  "objective_summary": "short 1-sentence goal",\n'
            '  "complexity": "simple" | "moderate" | "complex",\n'
            '  "requires_research": true | false,\n'
            '  "requires_analysis": true | false,\n'
            '  "requires_report": true | false,\n'
            '  "requires_review": true | false,\n'
            '  "search_queries": ["query 1", "query 2"],\n'
            '  "selected_agents": ["research", "analyst", "report", "reviewer"],\n'
            '  "recommended_tools": ["search_knowledge_base", "compare_values", "calculate_percentage_growth", "generate_structured_report"],\n'
            '  "steps": [\n'
            '    {"step": 1, "agent": "research", "action": "...", "tool": "search_knowledge_base"},\n'
            '    {"step": 2, "agent": "analyst", "action": "...", "tool": "calculate_percentage_growth"}\n'
            "  ]\n"
            "}"
        )

        prompt = (
            f"Workspace ID: {workspace_id}\n"
            f"Enabled Agent IDs: {available}\n"
            f"User Request:\n{request}"
        )

        res = await gemini_service.generate_response(
            prompt=prompt,
            system_instruction=system_instruction,
            temperature=0.1,
            max_output_tokens=1024,
        )

        parsed = extract_json_object(res.get("text", "")) or {}

        # Normalize & honor enabled_agents constraints
        can_research = "agent_research_01" in available
        can_analyst = "agent_analyst_01" in available
        can_report = "agent_report_01" in available
        can_reviewer = "agent_reviewer_01" in available

        req_research = bool(parsed.get("requires_research", True)) and can_research
        req_analysis = bool(parsed.get("requires_analysis", True)) and can_analyst
        req_report = bool(parsed.get("requires_report", True)) and can_report
        req_review = bool(parsed.get("requires_review", True)) and can_reviewer

        selected: List[str] = ["planner"]
        if req_research:
            selected.append("research")
        if req_analysis:
            selected.append("analyst")
        if req_report:
            selected.append("report")
        if req_review:
            selected.append("reviewer")

        search_queries = parsed.get("search_queries") or [request]
        if not isinstance(search_queries, list) or not search_queries:
            search_queries = [request]
        search_queries = [str(q).strip() for q in search_queries if str(q).strip()][:3]

        steps = parsed.get("steps")
        if not isinstance(steps, list) or not steps:
            steps = []
            idx = 1
            if req_research:
                steps.append({"step": idx, "agent": "research", "action": "Retrieve grounded evidence from workspace knowledge base", "tool": "search_knowledge_base"})
                idx += 1
            if req_analysis:
                steps.append({"step": idx, "agent": "analyst", "action": "Perform quantitative comparisons and growth calculations", "tool": "calculate_percentage_growth"})
                idx += 1
            if req_report:
                steps.append({"step": idx, "agent": "report", "action": "Compile structured executive business report", "tool": "generate_structured_report"})
                idx += 1
            if req_review:
                steps.append({"step": idx, "agent": "reviewer", "action": "Verify factual grounding, calculations, and completeness", "tool": "verification_audit"})

        return {
            "objective_summary": parsed.get("objective_summary") or request[:160],
            "complexity": parsed.get("complexity", "complex"),
            "requires_research": req_research,
            "requires_analysis": req_analysis,
            "requires_report": req_report,
            "requires_review": req_review,
            "search_queries": search_queries,
            "selected_agents": selected,
            "recommended_tools": parsed.get("recommended_tools") or [
                "search_knowledge_base",
                "compare_values",
                "calculate_percentage_growth",
                "generate_structured_report",
            ],
            "steps": steps,
            "disabled_skipped": [
                a for a in ["agent_research_01", "agent_analyst_01", "agent_report_01", "agent_reviewer_01"]
                if a not in available
            ],
        }

    async def process_task(self, task: AgentTask) -> AgentResult:
        try:
            enabled = task.context.get("enabled_agents")
            plan = await self.create_execution_plan(
                request=task.description,
                workspace_id=task.workspace_id,
                enabled_agents=enabled,
            )
            return AgentResult(
                task_id=task.id,
                agent_id=self.agent_id,
                status="completed",
                actions_taken=[
                    {"step": "decompose_request", "status": "completed"},
                    {"step": "select_agents_and_tools", "status": "completed", "selected_agents": plan["selected_agents"]},
                ],
                output=plan,
            )
        except Exception as exc:
            return AgentResult(
                task_id=task.id,
                agent_id=self.agent_id,
                status="failed",
                error_message=str(exc),
            )
