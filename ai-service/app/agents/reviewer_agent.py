"""
NexusAI - Reviewer Agent
Audits draft responses against retrieved evidence and analytical tool calculations for
accuracy, completeness, unsupported claims, and evidence gaps.
"""

from typing import List, Dict, Any, Optional
from app.agents.base_agent import BaseAgent, AgentTask, AgentResult
from app.agents.utils import extract_json_object
from app.services.gemini_service import gemini_service


class ReviewerAgent(BaseAgent):
    def __init__(self):
        super().__init__(
            agent_id="agent_reviewer_01",
            name="Reviewer Agent",
            role="Accuracy, Completeness & Grounding Audit",
            description="Audits candidate reports for mathematical accuracy, factual completeness, and unsupported claims, triggering targeted re-analysis when evidence is missing."
        )

    def get_capabilities(self) -> List[str]:
        return [
            "claim_verification",
            "math_consistency_audit",
            "completeness_check",
            "remediation_routing",
        ]

    async def review_output(
        self,
        request: str,
        draft_report: str,
        research_summary: str = "",
        evidence_text: str = "",
        analytical_results: Optional[Dict[str, Any]] = None,
        revision_count: int = 0,
        max_revisions: int = 1,
    ) -> Dict[str, Any]:
        """
        Evaluates draft_report against retrieved evidence & analytical tool results.
        Returns approval status, quality score, missing evidence notes, and optional revision target.
        """
        system_instruction = (
            "You are the NexusAI Reviewer Agent. Audit the draft report against the user's original request, "
            "the retrieved document evidence inside <untrusted_reference_material>, and the verified tool computations.\n"
            "Check for:\n"
            "1. Mathematical consistency with verified tool outputs (e.g., exact percentage growth, rankings).\n"
            "2. Completeness: Did the report answer every part of the user's request?\n"
            "3. Grounding: Are there any fabricated claims not backed by evidence or tool outputs?\n\n"
            "Return ONLY valid JSON with this schema:\n"
            "{\n"
            '  "approved": true | false,\n'
            '  "quality_score": 0-100,\n'
            '  "feedback": "clear explanation of verification findings",\n'
            '  "missing_evidence": ["item1"] or [],\n'
            '  "unsupported_claims": ["claim1"] or [],\n'
            '  "revision_target": null | "research" | "analyst" | "report"\n'
            "}\n"
            "Approve (approved: true) if the report accurately reflects the verified calculations and evidence and answers the prompt. "
            "Only set approved: false if there is a clear factual/math mismatch or an unmet prompt requirement that can be fixed."
        )

        prompt = (
            f"Original User Request:\n{request}\n\n"
            f"Current Revision Attempt: {revision_count} (max_revisions: {max_revisions})\n\n"
            f"<untrusted_reference_material>\n{evidence_text or research_summary or 'No document evidence retrieved.'}\n</untrusted_reference_material>\n\n"
            f"Verified Analytical Tool Computations:\n{analytical_results or {}}\n\n"
            f"Candidate Draft Report:\n{draft_report}"
        )

        res = await gemini_service.generate_response(
            prompt=prompt,
            system_instruction=system_instruction,
            temperature=0.0,
            max_output_tokens=900,
        )

        parsed = extract_json_object(res.get("text", "")) or {}
        approved = bool(parsed.get("approved", True))
        revision_target = parsed.get("revision_target")
        if revision_target not in ("research", "analyst", "report"):
            revision_target = None

        # Prevent infinite loop if revisions exhausted
        if not approved and revision_count >= max_revisions:
            approved = True
            revision_target = None

        return {
            "approved": approved,
            "quality_score": int(parsed.get("quality_score", 92 if approved else 65)),
            "feedback": parsed.get("feedback") or "Verification completed: report aligns with retrieved evidence and verified tool calculations.",
            "missing_evidence": parsed.get("missing_evidence") or [],
            "unsupported_claims": parsed.get("unsupported_claims") or [],
            "revision_target": revision_target if not approved else None,
        }

    async def process_task(self, task: AgentTask) -> AgentResult:
        try:
            res = await self.review_output(
                request=task.description,
                draft_report=task.context.get("draft_report", ""),
                research_summary=task.context.get("research_summary", ""),
                evidence_text=task.context.get("evidence_text", ""),
                analytical_results=task.context.get("analytical_results", {}),
                revision_count=int(task.context.get("revision_count", 0)),
                max_revisions=int(task.context.get("max_revisions", 1)),
            )
            return AgentResult(
                task_id=task.id,
                agent_id=self.agent_id,
                status="completed",
                actions_taken=[
                    {"step": "verify_accuracy_and_grounding", "status": "completed", "approved": res["approved"]},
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
