"""
NexusAI - Health & Readiness Endpoints
Provides system status, AI engine readiness, and dependency health checks.
"""

from fastapi import APIRouter
from app.core.config import settings
from app.services.gemini_service import gemini_service
from app.rag.chroma_rag import rag_service

router = APIRouter(tags=["Health"])

@router.get("/health")
async def health_check():
    return {
        "status": "healthy",
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "environment": settings.ENVIRONMENT,
    }

@router.get("/ready")
async def readiness_check():
    gemini_ready = gemini_service.is_configured()
    chroma_ready = rag_service.client is not None
    return {
        "ready": True,
        "dependencies": {
            "gemini_api_configured": gemini_ready,
            "vector_store_chromadb": chroma_ready
        }
    }
