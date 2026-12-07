"""
NexusAI - ChromaDB Persistent Vector Store Service
Handles workspace-isolated collections, real Gemini semantic vector indexing,
similarity queries, vector inspection, and vector lifecycle management.
"""

import os
from typing import List, Dict, Any, Optional
from app.core.config import settings
from app.services.gemini_service import gemini_service
from app.rag.text_processor import text_processor

class ChromaRAGService:
    def __init__(self):
        self.persist_dir = os.path.abspath(settings.CHROMA_PERSIST_DIR)
        self.client = None
        self._initialize_chroma()

    def _initialize_chroma(self):
        """Initializes ChromaDB persistent client on disk."""
        import chromadb
        from chromadb.config import Settings as ChromaSettings

        os.makedirs(self.persist_dir, exist_ok=True)
        try:
            self.client = chromadb.PersistentClient(
                path=self.persist_dir,
                settings=ChromaSettings(
                    anonymized_telemetry=False,
                    allow_reset=True,
                )
            )
            print(f"⚡ [ChromaRAG] Persistent ChromaDB initialized at {self.persist_dir}")
        except Exception as e:
            print(f"❌ [ChromaRAG] Error initializing ChromaDB: {e}")
            self.client = None

    def _get_safe_collection_name(self, workspace_id: str) -> str:
        """Generates valid alphanumeric ChromaDB collection name."""
        clean = "".join(c if c.isalnum() else "_" for c in workspace_id)
        clean = f"ws_{clean}"[:60]
        while len(clean) < 3:
            clean += "_0"
        return clean

    def get_or_create_workspace_collection(self, workspace_id: str):
        """Retrieves or creates a scoped persistent collection per workspace."""
        if not self.client:
            self._initialize_chroma()
            if not self.client:
                raise RuntimeError("ChromaDB vector store client is not available.")

        collection_name = self._get_safe_collection_name(workspace_id)
        return self.client.get_or_create_collection(
            name=collection_name,
            metadata={"workspace_id": workspace_id, "hnsw:space": "cosine"}
        )

    async def ingest_document(
        self,
        document_id: str,
        workspace_id: str,
        filename: str,
        content_bytes: bytes,
        mime_type: Optional[str] = None,
        chunk_size: Optional[int] = None,
        chunk_overlap: Optional[int] = None
    ) -> Dict[str, Any]:
        """
        Full RAG Ingestion Pipeline:
        1. Extract text and compute metadata
        2. Clean and chunk text with boundary preservation
        3. Generate real Google Gemini vector embeddings (no dummy/mock fallback)
        4. Upsert vectors and metadata into persistent ChromaDB
        """
        # 1. Extract text & metadata
        pages, doc_meta = text_processor.extract_and_clean(
            filename=filename,
            file_bytes=content_bytes,
            mime_type=mime_type
        )

        # 2. Chunk text
        chunks = text_processor.chunk_document(
            document_id=document_id,
            workspace_id=workspace_id,
            filename=filename,
            pages=pages,
            chunk_size=chunk_size,
            chunk_overlap=chunk_overlap
        )

        if not chunks:
            raise ValueError("No valid text chunks could be produced from the document.")

        ids = [c["id"] for c in chunks]
        texts = [c["text"] for c in chunks]
        metadatas = [c["metadata"] for c in chunks]

        # 3. Generate Real Gemini Embeddings (raises explicit error on failure or missing key)
        embeddings = await gemini_service.generate_embedding(texts)
        embedding_model_used = settings.GEMINI_EMBEDDING_MODEL
        embedding_dim = len(embeddings[0]) if embeddings else 0

        # 4. Collection setup & atomic upsert
        collection = self.get_or_create_workspace_collection(workspace_id)

        # Clean any preexisting chunks for this document (idempotent re-indexing)
        try:
            collection.delete(where={"document_id": document_id})
        except Exception:
            pass

        collection.upsert(
            ids=ids,
            documents=texts,
            embeddings=embeddings,
            metadatas=metadatas
        )

        return {
            "document_id": document_id,
            "workspace_id": workspace_id,
            "filename": filename,
            "total_chunks": len(chunks),
            "page_count": doc_meta.get("page_count", 1),
            "character_count": doc_meta.get("character_count", 0),
            "word_count": doc_meta.get("word_count", 0),
            "embedding_model": embedding_model_used,
            "embedding_dimensions": embedding_dim,
            "status": "indexed",
        }

    async def similarity_search(
        self,
        workspace_id: str,
        query: str,
        top_k: int = 4
    ) -> List[Dict[str, Any]]:
        """
        Performs semantic vector query over workspace knowledge base using real Gemini embeddings.
        Returns top matching chunks with metadata and relevance scores.
        """
        if not self.client:
            self._initialize_chroma()
            if not self.client:
                return []

        clean_query = query.strip()
        if not clean_query:
            return []

        collection = self.get_or_create_workspace_collection(workspace_id)
        total_items = collection.count()
        if total_items == 0:
            return []

        q_embeddings = await gemini_service.generate_embedding(clean_query)
        if not q_embeddings or len(q_embeddings) == 0:
            return []

        results = collection.query(
            query_embeddings=q_embeddings,
            n_results=min(top_k, total_items),
            where={"workspace_id": workspace_id}
        )

        formatted = []
        if results and "documents" in results and results["documents"]:
            docs = results["documents"][0]
            metas = results["metadatas"][0] if "metadatas" in results else [{}] * len(docs)
            dists = results["distances"][0] if "distances" in results else [0.0] * len(docs)

            for i, doc_text in enumerate(docs):
                meta = metas[i] if i < len(metas) else {}
                distance = dists[i] if i < len(dists) else 0.0
                relevance = max(0.0, min(100.0, round((1.0 - (distance or 0.0)) * 100, 1)))

                formatted.append({
                    "content": doc_text,
                    "metadata": {
                        "document_id": meta.get("document_id"),
                        "workspace_id": meta.get("workspace_id"),
                        "filename": meta.get("filename", "Document"),
                        "chunk_index": meta.get("chunk_index", 0),
                        "page_number": meta.get("page_number") if meta.get("page_number") != -1 else None,
                    },
                    "distance": distance,
                    "relevance_score": relevance,
                })

        return formatted

    async def get_document_vectors(self, workspace_id: str, document_id: str) -> Dict[str, Any]:
        """Inspects stored vector chunks for a document in ChromaDB."""
        if not self.client:
            self._initialize_chroma()
        collection = self.get_or_create_workspace_collection(workspace_id)
        res = collection.get(
            where={"document_id": document_id},
            include=["metadatas", "documents", "embeddings"]
        )
        ids = res.get("ids") or []
        embs = res.get("embeddings")
        dims = len(embs[0]) if embs is not None and len(embs) > 0 else 0
        return {
            "document_id": document_id,
            "workspace_id": workspace_id,
            "collection_name": collection.name,
            "chunk_count": len(ids),
            "chunk_ids": ids,
            "embedding_dimensions": dims,
            "metadatas": res.get("metadatas") or [],
        }

    async def delete_document_vectors(self, workspace_id: str, document_id: str) -> bool:
        """Deletes all vector chunks associated with document_id in workspace."""
        if not self.client:
            return False

        try:
            collection = self.get_or_create_workspace_collection(workspace_id)
            collection.delete(where={"document_id": document_id})
            return True
        except Exception as e:
            print(f"⚠️ [ChromaRAG] Failed to delete document vectors: {e}")
            return False

    def get_workspace_stats(self, workspace_id: str) -> Dict[str, Any]:
        """Returns statistics for a workspace's vector collection."""
        if not self.client:
            return {"total_chunks": 0, "status": "unavailable"}

        try:
            collection = self.get_or_create_workspace_collection(workspace_id)
            count = collection.count()
            return {
                "workspace_id": workspace_id,
                "collection_name": collection.name,
                "total_chunks": count,
                "persist_dir": self.persist_dir,
                "status": "ready"
            }
        except Exception as e:
            return {"workspace_id": workspace_id, "error": str(e), "total_chunks": 0}

    def get_global_stats(self) -> Dict[str, Any]:
        """Returns system-wide vector database stats."""
        if not self.client:
            return {"initialized": False, "persist_dir": self.persist_dir}

        try:
            collections = self.client.list_collections()
            return {
                "initialized": True,
                "persist_dir": self.persist_dir,
                "total_collections": len(collections),
                "collections": [c.name for c in collections]
            }
        except Exception as e:
            return {"initialized": False, "error": str(e)}

rag_service = ChromaRAGService()
