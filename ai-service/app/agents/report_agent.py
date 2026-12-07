"""
NexusAI - Report Agent
Transforms research evidence and verified quantitative analytics into structured executive business reports.
"""

from typing import List, Dict, Any, Optional
from app.agents.base_agent import BaseAgent, AgentTask, AgentResult
from app.tools.registry import tool_registry


class ReportAgent(BaseAgent):
    def __init__(self):
        super().__init__(
            agent_id="agent_report_01",
            name="Report Agent",
            role="Executive Report Synthesis & Recommendations",
            description="Converts retrieved research evidence and quantitative analysis into executive summaries, key findings, strategic recommendations, and grounded citations."
        )

    def get_capabilities(self) -> List[str]:
        return [
            "executive_summary_generation",
            "findings_synthesis",
            "recommendation_drafting",
            "citation_formatting",
        ]

    async def compile_report(
        self,
        request: str,
        research_summary: str = "",
        evidence_text: str = "",
        analytical_results: Optional[Dict[str, Any]] = None,
        review_feedback: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Calls generate_structured_report tool to synthesize a comprehensive report.
        """
        combined_evidence = "\n\n".join(
            p for p in [research_summary, evidence_text] if p and p.strip()
        )
        recommendations_hint = (
            f"Address this reviewer feedback carefully: {review_feedback}"
            if review_feedback
            else "Provide clear, actionable executive recommendations grounded in the retrieved metrics."
        )

        call_record = await tool_registry.invoke(
            "generate_structured_report",
            title="Executive Business Intelligence Report",
            objective=request,
            research_evidence=combined_evidence,
            analytical_results=analytical_results or {},
            recommendations_hint=recommendations_hint,
        )
        call_record["agentId"] = self.agent_id

        report_text = ""
        if call_record["status"] == "completed":
            report_text = call_record.get("result", {}).get("report_text", "")
        else:
            raise RuntimeError(call_record.get("error") or "Failed to generate structured report.")

        return {
            "report_text": report_text,
            "tool_calls": [call_record],
        }

    async def process_task(self, task: AgentTask) -> AgentResult:
        try:
            res = await self.compile_report(
                request=task.description,
                research_summary=task.context.get("research_summary", ""),
                evidence_text=task.context.get("evidence_text", ""),
                analytical_results=task.context.get("analytical_results", {}),
                review_feedback=task.context.get("review_feedback"),
            )
            return AgentResult(
                task_id=task.id,
                agent_id=self.agent_id,
                status="completed",
                actions_taken=[
                    {"step": "compile_executive_report", "status": "completed"},
                ],
                output=res,
            )
        except Exception as exc:
            return AgentResult(
                task_id=task.id,
                agent_id=self.agent_id,
                status="failed",
                error_message=str(exc),
            )
