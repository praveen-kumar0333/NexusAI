"""
NexusAI - Python AI Service Main Application
Autonomous Business Intelligence & Multi-Agent Orchestration Service.
Built with FastAPI, LangChain, LangGraph, and Google Gemini SDK.
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
from app.core.config import settings
from app.api.health import router as health_router
from app.api.v1.agents import router as agents_router
from app.api.v1.rag import router as rag_router
from app.api.v1.chat import router as chat_router
from app.api.v1.reports import router as reports_router
from app.orchestration.langgraph_orchestrator import langgraph_orchestrator


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    reconciled = await langgraph_orchestrator.reconcile_interrupted_on_startup()
    print(f"🚀 [NexusAI Python Service] Started on port {settings.PORT} in {settings.ENVIRONMENT} mode (reconciled {reconciled} interrupted run(s)).")
    yield
    # Shutdown
    await langgraph_orchestrator.close()
    print("🛑 [NexusAI Python Service] Shutting down.")

app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="NexusAI Autonomous Multi-Agent and RAG Service",
    lifespan=lifespan
)

# CORS Middleware (internal RPC service accepts cross-origin only from explicit allowlist, without browser cookies)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-AI-Service-Secret"],
)

# Mount Routes
app.include_router(health_router)
app.include_router(agents_router, prefix="/api/v1")
app.include_router(rag_router, prefix="/api/v1")
app.include_router(chat_router, prefix="/api/v1")
app.include_router(reports_router, prefix="/api/v1")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host=settings.HOST, port=settings.PORT, reload=settings.DEBUG)
