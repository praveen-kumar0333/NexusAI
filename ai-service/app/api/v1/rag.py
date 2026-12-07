"""
NexusAI - RAG Endpoints
Document ingestion, vector indexing, similarity search, vector inspection, and collection stats.
"""

import base64
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from typing import Optional
from app.core.security import verify_internal_secret, redact_sensitive
from app.rag.chroma_rag import rag_service

router = APIRouter(prefix="/rag", tags=["RAG"], dependencies=[Depends(verify_internal_secret)])

class DocumentIngestRequest(BaseModel):
    document_id: str
    workspace_id: str
    filename: str
    content_base64: Optional[str] = None
    content_text: Optional[str] = None
    mime_type: Optional[str] = None
    chunk_size: Optional[int] = Field(default=1000)
    chunk_overlap: Optional[int] = Field(default=150)

class SimilaritySearchRequest(BaseModel):
    workspace_id: str
    query: str
    top_k: Optional[int] = Field(default=4)

@router.post("/ingest")
async def ingest_document(req: DocumentIngestRequest):
    """
    Ingests document: extracts text, cleans, chunks, generates real Gemini embeddings,
    and upserts vectors into persistent ChromaDB.
    """
    if not req.document_id or not req.workspace_id or not req.filename:
        raise HTTPException(status_code=400, detail="document_id, workspace_id, and filename are required.")

    if req.content_base64:
        try:
            content_bytes = base64.b64decode(req.content_base64)
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid base64 encoded document content.")
    elif req.content_text is not None:
        content_bytes = req.content_text.encode("utf-8")
    else:
        raise HTTPException(status_code=400, detail="Either content_base64 or content_text must be provided.")

    try:
        result = await rag_service.ingest_document(
            document_id=req.document_id,
            workspace_id=req.workspace_id,
            filename=req.filename,
            content_bytes=content_bytes,
            mime_type=req.mime_type,
            chunk_size=req.chunk_size,
            chunk_overlap=req.chunk_overlap
        )
        return {"success": True, "result": result}
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except PermissionError as pe:
        raise HTTPException(status_code=401, detail=str(pe))
    except TimeoutError as te:
        raise HTTPException(status_code=504, detail=str(te))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to ingest document into vector index: {redact_sensitive(e)}")

@router.post("/query")
async def query_knowledge_base(req: SimilaritySearchRequest):
    """
    Performs semantic vector query over workspace knowledge base.
    """
    if not req.workspace_id or not req.query.strip():
        raise HTTPException(status_code=400, detail="workspace_id and non-empty query are required.")

    try:
        results = await rag_service.similarity_search(
            workspace_id=req.workspace_id,
            query=req.query,
            top_k=req.top_k or 4
        )
        return {"success": True, "results": results}
    except ValueError as ve:
        raise HTTPException(status_code=503, detail=str(ve))
    except PermissionError as pe:
        raise HTTPException(status_code=401, detail=str(pe))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Knowledge query error: {redact_sensitive(e)}")

@router.get("/documents/{document_id}")
async def inspect_document_vectors(
    document_id: str,
    workspace_id: str = Query(..., description="Workspace ID owning the document")
):
    """
    Inspects stored vector chunks for a document in ChromaDB.
    """
    try:
        info = await rag_service.get_document_vectors(workspace_id, document_id)
        return {"success": True, "data": info}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to inspect document vectors: {redact_sensitive(e)}")

@router.delete("/documents/{document_id}")
async def delete_document_vectors(
    document_id: str,
    workspace_id: str = Query(..., description="Workspace ID owning the document")
):
    """
    Deletes all vector embeddings for a document from ChromaDB.
    """
    try:
        deleted = await rag_service.delete_document_vectors(workspace_id, document_id)
        return {
            "success": True,
            "deleted": deleted,
            "document_id": document_id,
            "workspace_id": workspace_id
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to delete document vectors: {redact_sensitive(e)}")

@router.get("/documents")
async def get_workspace_documents_stats(
    workspace_id: str = Query(..., description="Workspace ID")
):
    """
    Returns indexed document collection statistics for a workspace.
    """
    stats = rag_service.get_workspace_stats(workspace_id)
    return {"success": True, "data": stats}

@router.get("/stats")
async def get_rag_global_stats():
    """
    Returns global vector store system statistics.
    """
    stats = rag_service.get_global_stats()
    return {"success": True, "data": stats}
