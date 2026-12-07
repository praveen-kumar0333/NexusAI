"""
NexusAI - Chat Completion & Streaming Endpoints
Supports General AI Mode and Grounded Knowledge Base Mode using Google Gemini and ChromaDB.
"""

import json
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from typing import List, Dict, Any, Optional
from app.core.security import verify_internal_secret, redact_sensitive
from app.services.gemini_service import gemini_service
from app.rag.chroma_rag import rag_service

router = APIRouter(prefix="/chat", tags=["Chat"], dependencies=[Depends(verify_internal_secret)])

class ChatMessage(BaseModel):
    role: str
    content: str

class ChatCompletionRequest(BaseModel):
    workspace_id: str
    conversation_id: str
    messages: List[ChatMessage]
    mode: Optional[str] = Field(default="general", description="Mode: 'general' or 'knowledge'")
    use_rag: Optional[bool] = Field(default=None)
    agent_id: Optional[str] = None
    model: Optional[str] = None
    temperature: Optional[float] = Field(default=0.2)

async def _execute_chat(req: ChatCompletionRequest) -> Dict[str, Any]:
    if not req.messages:
        raise HTTPException(status_code=400, detail="Messages array cannot be empty.")

    if not gemini_service.is_configured():
        raise HTTPException(
            status_code=503,
            detail=(
                "Google Gemini API key is not configured. Please add GEMINI_API_KEY to your environment variables "
                "to execute live AI model reasoning."
            )
        )

    latest_user_message = req.messages[-1].content
    is_knowledge_mode = (req.mode == "knowledge") or (req.use_rag is True)

    retrieved_docs: List[Dict[str, Any]] = []
    if is_knowledge_mode:
        try:
            retrieved_docs = await rag_service.similarity_search(
                workspace_id=req.workspace_id,
                query=latest_user_message,
                top_k=4
            )
        except PermissionError as pe:
            raise HTTPException(status_code=401, detail=str(pe))
        except Exception as e:
            print(f"⚠️ [Chat] Vector search warning: {e}")
            retrieved_docs = []

    history_messages = [
        {"role": m.role, "content": m.content}
        for m in req.messages[:-1]
    ]

    try:
        response = await gemini_service.generate_response(
            prompt=latest_user_message,
            system_instruction=(
                "You are NexusAI, an enterprise autonomous business intelligence assistant. "
                "Provide analytical, concise, highly structured executive answers."
            ),
            context_documents=retrieved_docs if is_knowledge_mode else None,
            history=history_messages,
            model_name=req.model,
            temperature=req.temperature if req.temperature is not None else 0.2
        )

        return {
            "success": True,
            "response": response,
            "sources": [
                {
                    "documentId": doc.get("metadata", {}).get("document_id"),
                    "filename": doc.get("metadata", {}).get("filename", "Document"),
                    "pageNumber": doc.get("metadata", {}).get("page_number"),
                    "chunkIndex": doc.get("metadata", {}).get("chunk_index"),
                    "excerpt": doc.get("content", "")[:350],
                    "relevanceScore": doc.get("relevance_score"),
                }
                for doc in retrieved_docs
            ],
            "mode": "knowledge" if is_knowledge_mode else "general",
            "model_used": response.get("model")
        }
    except PermissionError as pe:
        raise HTTPException(status_code=401, detail=str(pe))
    except TimeoutError as te:
        raise HTTPException(status_code=504, detail=str(te))
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Gemini execution error: {redact_sensitive(e)}")

@router.post("")
async def generate_chat_root(req: ChatCompletionRequest):
    return await _execute_chat(req)

@router.post("/completions")
async def generate_chat_completion(req: ChatCompletionRequest):
    return await _execute_chat(req)

@router.post("/stream")
async def stream_chat_completion(req: ChatCompletionRequest):
    if not req.messages:
        raise HTTPException(status_code=400, detail="Messages array cannot be empty.")
    if not gemini_service.is_configured():
        raise HTTPException(status_code=503, detail="Google Gemini API key is not configured.")

    latest_user_message = req.messages[-1].content
    is_knowledge_mode = (req.mode == "knowledge") or (req.use_rag is True)

    retrieved_docs: List[Dict[str, Any]] = []
    if is_knowledge_mode:
        retrieved_docs = await rag_service.similarity_search(
            workspace_id=req.workspace_id,
            query=latest_user_message,
            top_k=4
        )

    history_messages = [
        {"role": m.role, "content": m.content}
        for m in req.messages[:-1]
    ]

    sources_payload = [
        {
            "documentId": doc.get("metadata", {}).get("document_id"),
            "filename": doc.get("metadata", {}).get("filename", "Document"),
            "pageNumber": doc.get("metadata", {}).get("page_number"),
            "chunkIndex": doc.get("metadata", {}).get("chunk_index"),
            "excerpt": doc.get("content", "")[:350],
            "relevanceScore": doc.get("relevance_score"),
        }
        for doc in retrieved_docs
    ]

    async def event_generator():
        yield f"data: {json.dumps({'type': 'sources', 'sources': sources_payload})}\n\n"
        try:
            async for chunk_text in gemini_service.generate_response_stream(
                prompt=latest_user_message,
                system_instruction="You are NexusAI, an enterprise autonomous business intelligence assistant.",
                context_documents=retrieved_docs if is_knowledge_mode else None,
                history=history_messages,
                model_name=req.model,
                temperature=req.temperature if req.temperature is not None else 0.2
            ):
                yield f"data: {json.dumps({'type': 'token', 'text': chunk_text})}\n\n"
            yield f"data: {json.dumps({'type': 'done', 'mode': 'knowledge' if is_knowledge_mode else 'general'})}\n\n"
        except Exception as e:
            yield f"data: {json.dumps({'type': 'error', 'detail': redact_sensitive(e)})}\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")
