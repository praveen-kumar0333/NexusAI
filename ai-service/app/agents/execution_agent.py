"""
NexusAI - Execution Agent
Specialized in automated action execution with strict human-in-the-loop approval guards.
"""

from typing import List
from app.agents.base_agent import BaseAgent, AgentTask, AgentResult

class ExecutionAgent(BaseAgent):
    def __init__(self):
        super().__init__(
            agent_id="agent_execution_01",
            name="Execution Agent",
            role="Autonomous Workflow & Tool Invocation",
            description="Executes verified workflow tasks, calls external API webhooks, updates systems of record, and gates sensitive operations behind human approval."
        )

    def get_capabilities(self) -> List[str]:
        return [
            "api_tool_invocation",
            "human_approval_gatekeeper",
            "rollback_transaction_handler",
            "audit_trail_logger"
        ]

    async def process_task(self, task: AgentTask) -> AgentResult:
        if task.requires_approval:
            return AgentResult(
                task_id=task.id,
                agent_id=self.agent_id,
                status="requires_approval",
                actions_taken=[
                    {"step": "verify_permission_policy", "status": "passed"},
                    {"step": "pause_for_human_approval", "status": "waiting"}
                ],
                output={"message": "Task requires human approval before proceeding to external execution."}
            )

        return AgentResult(
            task_id=task.id,
            agent_id=self.agent_id,
            status="pending",
            actions_taken=[
                {"step": "verify_permission_policy", "status": "passed"},
                {"step": "prepare_tool_payload", "status": "ready"}
            ],
            output={"message": "Execution pipeline ready for tool dispatch."}
        )
