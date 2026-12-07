"""
NexusAI - Document Text Processor & Chunking Pipeline
Extracts text from PDF/TXT documents, normalizes content, detects empty files,
and performs boundary-aware chunking preserving page and document metadata.
"""

import io
import re
from typing import List, Dict, Any, Optional, Tuple
from app.core.config import settings

class TextProcessor:
    def __init__(
        self,
        chunk_size: int = settings.CHUNK_SIZE,
        chunk_overlap: int = settings.CHUNK_OVERLAP,
        max_file_size: int = settings.MAX_FILE_SIZE_BYTES
    ):
        self.chunk_size = chunk_size
        self.chunk_overlap = chunk_overlap
        self.max_file_size = max_file_size

    def validate_file(self, filename: str, file_bytes: bytes, mime_type: Optional[str] = None):
        """Validates file existence, format support, and size."""
        if not file_bytes or len(file_bytes) == 0:
            raise ValueError("Document file is empty (0 bytes).")

        if len(file_bytes) > self.max_file_size:
            max_mb = self.max_file_size / (1024 * 1024)
            actual_mb = len(file_bytes) / (1024 * 1024)
            raise ValueError(
                f"File size exceeds maximum allowable limit of {max_mb:.0f} MB (uploaded {actual_mb:.2f} MB)."
            )

        lower_name = filename.lower()
        is_pdf = lower_name.endswith(".pdf") or mime_type == "application/pdf"
        is_txt = (
            lower_name.endswith(".txt")
            or lower_name.endswith(".md")
            or lower_name.endswith(".csv")
            or mime_type in ["text/plain", "text/markdown", "text/csv"]
        )

        if not is_pdf and not is_txt:
            raise ValueError(
                f"Unsupported document format '{filename}'. NexusAI currently supports PDF (.pdf) and Plain Text (.txt, .md)."
            )

    def clean_text(self, text: str) -> str:
        """Cleans null bytes, non-printable characters, and excessive whitespace."""
        if not text:
            return ""
        # Remove null characters
        cleaned = text.replace("\x00", " ")
        # Normalize carriage returns
        cleaned = cleaned.replace("\r\n", "\n").replace("\r", "\n")
        # Collapse excessive blank lines
        cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
        # Collapse multiple inline spaces
        cleaned = re.sub(r"[ \t]{2,}", " ", cleaned)
        return cleaned.strip()

    def extract_text_from_pdf(self, pdf_bytes: bytes) -> List[Dict[str, Any]]:
        """
        Extracts text from PDF page by page using pypdf.
        Returns list of pages with page_number and extracted text.
        """
        import pypdf

        pages_data = []
        try:
            stream = io.BytesIO(pdf_bytes)
            reader = pypdf.PdfReader(stream)
            total_pages = len(reader.pages)

            if total_pages == 0:
                raise ValueError("PDF document contains 0 pages.")

            for page_idx in range(total_pages):
                page = reader.pages[page_idx]
                page_text = page.extract_text() or ""
                cleaned = self.clean_text(page_text)
                if cleaned:
                    pages_data.append({
                        "page_number": page_idx + 1,
                        "text": cleaned
                    })

            if not pages_data:
                raise ValueError("Could not extract any readable text from the provided PDF. It may be scanned or empty.")

            return pages_data
        except Exception as e:
            if isinstance(e, ValueError):
                raise
            raise ValueError(f"Failed to parse PDF document: {str(e)}")

    def extract_text_from_txt(self, txt_bytes: bytes) -> List[Dict[str, Any]]:
        """Extracts and decodes plain text with fallback encoding support."""
        try:
            text = txt_bytes.decode("utf-8")
        except UnicodeDecodeError:
            try:
                text = txt_bytes.decode("latin-1")
            except Exception as e:
                raise ValueError(f"Failed to decode text file: {str(e)}")

        cleaned = self.clean_text(text)
        if not cleaned:
            raise ValueError("Text document contains no readable text.")

        return [{
            "page_number": None,
            "text": cleaned
        }]

    def extract_and_clean(
        self,
        filename: str,
        file_bytes: bytes,
        mime_type: Optional[str] = None
    ) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
        """
        Validates file, extracts page-level text, and calculates document metadata.
        """
        self.validate_file(filename, file_bytes, mime_type)

        lower_name = filename.lower()
        if lower_name.endswith(".pdf") or mime_type == "application/pdf":
            pages = self.extract_text_from_pdf(file_bytes)
            doc_type = "pdf"
        else:
            pages = self.extract_text_from_txt(file_bytes)
            doc_type = "txt"

        total_chars = sum(len(p["text"]) for p in pages)
        total_words = sum(len(p["text"].split()) for p in pages)

        meta = {
            "format": doc_type,
            "page_count": len(pages),
            "character_count": total_chars,
            "word_count": total_words,
            "size_bytes": len(file_bytes),
        }

        return pages, meta

    def chunk_document(
        self,
        document_id: str,
        workspace_id: str,
        filename: str,
        pages: List[Dict[str, Any]],
        chunk_size: Optional[int] = None,
        chunk_overlap: Optional[int] = None
    ) -> List[Dict[str, Any]]:
        """
        Splits extracted pages into overlapping chunks using boundary-aware splitting.
        """
        c_size = chunk_size or self.chunk_size
        c_overlap = chunk_overlap or self.chunk_overlap
        step = max(1, c_size - c_overlap)

        all_chunks = []
        global_chunk_idx = 0

        for page in pages:
            page_num = page.get("page_number")
            page_text = page["text"]
            text_len = len(page_text)

            if text_len <= c_size:
                # Page fits in a single chunk
                chunk_id = f"{document_id}_chk_{global_chunk_idx}"
                all_chunks.append({
                    "id": chunk_id,
                    "document_id": document_id,
                    "workspace_id": workspace_id,
                    "filename": filename,
                    "chunk_index": global_chunk_idx,
                    "page_number": page_num,
                    "text": page_text,
                    "metadata": {
                        "document_id": document_id,
                        "workspace_id": workspace_id,
                        "filename": filename,
                        "chunk_index": global_chunk_idx,
                        "page_number": page_num if page_num is not None else -1,
                    }
                })
                global_chunk_idx += 1
                continue

            # Split larger text into boundary-aware slices
            start = 0
            while start < text_len:
                target_end = min(start + c_size, text_len)
                actual_end = target_end

                # Seek natural sentence or paragraph boundary near end if not at the very end
                if target_end < text_len:
                    # Look back up to 100 characters for a period, newline, or punctuation
                    window = page_text[max(start, target_end - 100):target_end]
                    boundary_match = re.search(r"(\. |\.\n|\n\n|\n)", window)
                    if boundary_match:
                        last_idx = window.rfind(boundary_match.group(0))
                        if last_idx != -1:
                            actual_end = max(start, target_end - 100) + last_idx + len(boundary_match.group(0))

                chunk_content = page_text[start:actual_end].strip()
                if chunk_content:
                    chunk_id = f"{document_id}_chk_{global_chunk_idx}"
                    all_chunks.append({
                        "id": chunk_id,
                        "document_id": document_id,
                        "workspace_id": workspace_id,
                        "filename": filename,
                        "chunk_index": global_chunk_idx,
                        "page_number": page_num,
                        "text": chunk_content,
                        "metadata": {
                            "document_id": document_id,
                            "workspace_id": workspace_id,
                            "filename": filename,
                            "chunk_index": global_chunk_idx,
                            "page_number": page_num if page_num is not None else -1,
                        }
                    })
                    global_chunk_idx += 1

                if actual_end >= text_len:
                    break

                start += step

        return all_chunks

text_processor = TextProcessor()
