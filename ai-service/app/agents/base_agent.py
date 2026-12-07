"""
NexusAI - Base Agent Architecture
Foundation interface for autonomous agents in LangChain / LangGraph orchestration.
"""

from abc import ABC, abstractmethod
from typing import Dict, Any, List, Optional
from pydantic import BaseModel, Field

class AgentTask(BaseModel):
    id: str
    description: str
    workspace_id: str
    context: Dict[str, Any] = Field(default_factory=dict)
    requires_approval: bool = False

class AgentResult(BaseModel):
    task_id: str
    agent_id: str
    status: str  # "pending", "running", "requires_approval", "completed", "failed"
    output: Optional[Any] = None
    actions_taken: List[Dict[str, Any]] = Field(default_factory=list)
    error_message: Optional[str] = None

class BaseAgent(ABC):
    def __init__(self, agent_id: str, name: str, role: str, description: str):
        self.agent_id = agent_id
        self.name = name
        self.role = role
        self.description = description
        self.status = "idle"  # "idle", "busy", "offline"

    @abstractmethod
    async def process_task(self, task: AgentTask) -> AgentResult:
        """Executes or plans the assigned task."""
        pass

    @abstractmethod
    def get_capabilities(self) -> List[str]:
        """Returns the list of tools and capabilities this agent supports."""
        pass

    def get_metadata(self) -> Dict[str, Any]:
        return {
            "agent_id": self.agent_id,
            "name": self.name,
            "role": self.role,
            "description": self.description,
            "status": self.status,
            "capabilities": self.get_capabilities()
        }
