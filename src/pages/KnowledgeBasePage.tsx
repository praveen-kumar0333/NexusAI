import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../api/client.ts';
import {
  Upload,
  Database,
  FileText,
  File as FileIcon,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Clock,
  Layers,
  X,
  Eye,
  Plus,
  RefreshCw,
  Search,
  Cpu,
  Sparkles,
  ArrowRight,
} from 'lucide-react';
import { DocumentItem } from '../types/index.ts';

export const KnowledgeBasePage: React.FC = () => {
  const { workspace, refreshWorkspace } = useAuth();
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Upload modal & drag-and-drop state
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [documentTitle, setDocumentTitle] = useState('');
  const [textContent, setTextContent] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgressStage, setUploadProgressStage] = useState<'idle' | 'uploading' | 'processing' | 'embedding' | 'indexed' | 'failed'>('idle');
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Preview modal state
  const [previewDoc, setPreviewDoc] = useState<DocumentItem | null>(null);

  // Semantic query test sandbox
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<any[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Re-indexing state
  const [reindexingId, setReindexingId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadDocuments = async () => {
    if (!workspace) return;
    setIsLoading(true);
    const res = await api.listDocuments(workspace.id);
    if (res.success && res.data) {
      setDocuments(res.data);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    loadDocuments();
  }, [workspace]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processSelectedFile(file);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processSelectedFile(file);
    }
  };

  const processSelectedFile = (file: File) => {
    setUploadError(null);
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (ext !== 'pdf' && ext !== 'txt' && ext !== 'md') {
      setUploadError('Only PDF (.pdf) and Plain Text (.txt, .md) formats are supported.');
      return;
    }

    if (file.size > 25 * 1024 * 1024) {
      setUploadError('File exceeds the 25 MB size limit.');
      return;
    }

    setUploadFile(file);
    if (!documentTitle) {
      setDocumentTitle(file.name.replace(/\.[^/.]+$/, ''));
    }

    if (ext === 'txt' || ext === 'md') {
      const reader = new FileReader();
      reader.onload = (event) => {
        setTextContent((event.target?.result as string) || '');
      };
      reader.readAsText(file);
    } else {
      setTextContent('');
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace) return;

    if (!documentTitle.trim()) {
      setUploadError('Please provide a document title.');
      return;
    }

    if (!uploadFile && !textContent.trim()) {
      setUploadError('Please select a PDF/TXT file or paste document content.');
      return;
    }

    setUploadError(null);
    setIsUploading(true);
    setUploadProgressStage('uploading');

    try {
      let res: any;

      if (uploadFile) {
        setUploadProgressStage('processing');
        const formData = new FormData();
        formData.append('file', uploadFile);
        formData.append('workspaceId', workspace.id);
        formData.append('title', documentTitle.trim());

        setTimeout(() => setUploadProgressStage('embedding'), 800);
        res = await api.uploadDocumentFile(formData);
      } else {
        setUploadProgressStage('processing');
        setTimeout(() => setUploadProgressStage('embedding'), 600);
        res = await api.uploadDocument({
          workspaceId: workspace.id,
          title: documentTitle.trim(),
          content: textContent,
          originalFilename: `${documentTitle.replace(/\s+/g, '_')}.txt`,
          mimeType: 'text/plain',
          sizeBytes: new Blob([textContent]).size,
        });
      }

      if (res.success && res.data) {
        setUploadProgressStage('indexed');
        setDocuments((prev) => [res.data, ...prev.filter((d) => d.id !== res.data.id)]);
        setTimeout(() => {
          setIsUploadOpen(false);
          setUploadFile(null);
          setDocumentTitle('');
          setTextContent('');
          setUploadProgressStage('idle');
          setIsUploading(false);
          refreshWorkspace();
        }, 600);
      } else {
        setUploadProgressStage('failed');
        setUploadError(res.error?.message || 'Failed to index document into vector store.');
        setIsUploading(false);
        // Reload documents so any persisted failed record appears with Retry button
        loadDocuments();
        refreshWorkspace();
      }
    } catch (err: any) {
      setUploadProgressStage('failed');
      setUploadError(err.message || 'An unexpected error occurred during document upload.');
      setIsUploading(false);
    }
  };

  const handleDelete = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const res = await api.deleteDocument(id);
    if (res.success) {
      setDocuments(documents.filter((d) => d.id !== id));
      if (previewDoc?.id === id) setPreviewDoc(null);
      refreshWorkspace();
    }
  };

  const handleReindex = async (doc: DocumentItem, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setReindexingId(doc.id);
    const res = await api.reindexDocument(doc.id);
    setReindexingId(null);
    if (res.success) {
      await loadDocuments();
      refreshWorkspace();
    } else {
      await loadDocuments();
      setSearchError(`Re-indexing failed for "${doc.title}": ${res.error?.message || 'Unknown error'}`);
    }
  };

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace || !searchQuery.trim()) return;

    setIsSearching(true);
    setSearchError(null);
    const res = await api.queryKnowledgeBase(workspace.id, searchQuery.trim(), 4);
    setIsSearching(false);

    if (res.success && res.data) {
      setSearchResults(res.data);
    } else {
      setSearchError(res.error?.message || 'Semantic search failed.');
    }
  };

  const totalIndexedDocs = documents.filter((d) => d.indexingStatus === 'indexed' || d.status === 'indexed').length;
  const totalChunks = documents.reduce((sum, d) => sum + (d.chunkCount || 0), 0);

  const getStatusBadge = (doc: DocumentItem) => {
    const status =
      doc.indexingStatus ||
      (doc.status === 'indexed' ? 'indexed' : doc.status === 'error' ? 'failed' : 'uploaded');

    switch (status) {
      case 'indexed':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>Indexed</span>
          </span>
        );
      case 'processing':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200 animate-pulse">
            <RefreshCw className="w-3.5 h-3.5 text-blue-600 animate-spin" />
            <span>Processing</span>
          </span>
        );
      case 'embedding':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 animate-pulse">
            <Cpu className="w-3.5 h-3.5 text-indigo-600" />
            <span>Embedding</span>
          </span>
        );
      case 'failed':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200">
            <AlertCircle className="w-3.5 h-3.5 text-red-600" />
            <span>Failed</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
            <Clock className="w-3.5 h-3.5 text-slate-500" />
            <span>Uploaded</span>
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Knowledge Base & RAG Index
            </h1>
            <span className="px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase bg-teal-50 text-teal-700 border border-teal-200 rounded-md">
              Stage 2 RAG
            </span>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-slate-500">
            Persistent ChromaDB vector store grounded with Google Gemini embeddings & pypdf extraction
          </p>
        </div>

        <button
          onClick={() => setIsUploadOpen(true)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 active:bg-blue-800 rounded-lg shadow-xs transition-colors"
        >
          <Upload className="w-4 h-4" />
          <span>Upload Document</span>
        </button>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-xs flex items-center gap-3.5">
          <div className="p-2.5 rounded-lg bg-blue-50 text-blue-600 border border-blue-100">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xl font-bold text-slate-900">{documents.length}</div>
            <div className="text-xs text-slate-500 font-medium">Total Documents</div>
          </div>
        </div>

        <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-xs flex items-center gap-3.5">
          <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-100">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xl font-bold text-slate-900">{totalIndexedDocs}</div>
            <div className="text-xs text-slate-500 font-medium">Indexed in ChromaDB</div>
          </div>
        </div>

        <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-xs flex items-center gap-3.5">
          <div className="p-2.5 rounded-lg bg-indigo-50 text-indigo-600 border border-indigo-100">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xl font-bold text-slate-900">{totalChunks}</div>
            <div className="text-xs text-slate-500 font-medium">Active Vector Chunks</div>
          </div>
        </div>
      </div>

      {/* Semantic Vector Search Sandbox */}
      <div className="p-5 rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center gap-2 mb-3">
          <Search className="w-4 h-4 text-blue-600" />
          <h2 className="text-sm font-bold text-slate-900">Semantic Vector Query Sandbox</h2>
          <span className="text-[11px] text-slate-400">Test similarity retrieval over active workspace documents</span>
        </div>

        <form onSubmit={handleSemanticSearch} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="e.g., What were the Q3 financial margins or operational risks?"
              className="w-full pl-9 pr-4 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
            />
          </div>
          <button
            type="submit"
            disabled={isSearching || !searchQuery.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors"
          >
            {isSearching ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>Query Vector Index</span>
          </button>
        </form>

        {searchError && (
          <div className="mt-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{searchError}</span>
          </div>
        )}

        {searchResults && (
          <div className="mt-4 space-y-2">
            <div className="text-xs font-semibold text-slate-700 flex items-center justify-between">
              <span>Retrieved Chunks ({searchResults.length}):</span>
              <button onClick={() => setSearchResults(null)} className="text-[11px] text-slate-400 hover:text-slate-600">
                Clear
              </button>
            </div>
            {searchResults.length === 0 ? (
              <div className="py-4 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
                No matching semantic chunks found in this workspace.
              </div>
            ) : (
              searchResults.map((res, i) => (
                <div key={i} className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 text-xs space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-800 flex items-center gap-1.5">
                      <FileIcon className="w-3 h-3 text-blue-600" />
                      {res.metadata?.filename || 'Document'}
                      {res.metadata?.page_number && <span className="text-slate-500 font-normal">Page {res.metadata.page_number}</span>}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                      {res.relevance_score || 0}% Match
                    </span>
                  </div>
                  <p className="text-slate-600 font-mono text-[11px] leading-relaxed line-clamp-2">
                    {res.content}
                  </p>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Document Records Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/60">
          <div className="text-xs font-bold text-slate-900 uppercase tracking-wider">
            Workspace Documents & Vector Indexing Status
          </div>
          <button
            onClick={loadDocuments}
            className="p-1.5 text-slate-500 hover:text-slate-700 rounded-md hover:bg-slate-200/50 transition-colors"
            title="Refresh documents list"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {isLoading ? (
          <div className="py-16 text-center text-xs text-slate-500">
            <RefreshCw className="w-6 h-6 animate-spin mx-auto text-blue-600 mb-2" />
            Loading documents from MongoDB...
          </div>
        ) : documents.length === 0 ? (
          <div className="py-16 text-center px-4">
            <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
              <Database className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-semibold text-slate-800">No documents indexed yet</h3>
            <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto">
              Upload PDF or TXT business documents to enable semantic vector retrieval and grounded AI answers.
            </p>
            <button
              onClick={() => setIsUploadOpen(true)}
              className="mt-4 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload First Document</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-600">
              <thead className="bg-slate-50 text-[11px] font-semibold text-slate-700 uppercase tracking-wider border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">Document Title</th>
                  <th className="py-3 px-4">Format</th>
                  <th className="py-3 px-4">Size</th>
                  <th className="py-3 px-4">Chunks</th>
                  <th className="py-3 px-4">Model</th>
                  <th className="py-3 px-4">Indexing Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {documents.map((doc) => (
                  <tr
                    key={doc.id}
                    onClick={() => setPreviewDoc(doc)}
                    className="hover:bg-slate-50/70 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 truncate max-w-xs">{doc.title}</div>
                      <div className="text-[11px] text-slate-400 font-mono truncate max-w-xs">
                        {doc.originalFilename}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="uppercase text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                        {doc.originalFilename.split('.').pop() || 'TXT'}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px]">
                      {(doc.sizeBytes / 1024).toFixed(1)} KB
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] font-semibold text-slate-700">
                      {doc.chunkCount || 0}
                    </td>
                    <td className="py-3 px-4 font-mono text-[10px] text-slate-500">
                      {doc.embeddingModel ? (
                        <span className="truncate max-w-[140px] block" title={doc.embeddingModel}>
                          {doc.embeddingModel}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-3 px-4">{getStatusBadge(doc)}</td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={(e) => handleReindex(doc, e)}
                          disabled={reindexingId === doc.id}
                          className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors"
                          title="Re-index document"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${reindexingId === doc.id ? 'animate-spin' : ''}`} />
                        </button>
                        <button
                          onClick={() => setPreviewDoc(doc)}
                          className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded transition-colors"
                          title="Inspect metadata"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={(e) => handleDelete(doc.id, e)}
                          className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                          title="Delete document and purge vectors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Upload Document Modal */}
      {isUploadOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/60">
              <div className="flex items-center gap-2">
                <Upload className="w-4 h-4 text-blue-600" />
                <h3 className="text-sm font-bold text-slate-900">Upload & Vectorize Document</h3>
              </div>
              <button
                onClick={() => !isUploading && setIsUploadOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUploadSubmit} className="p-6 space-y-4 overflow-y-auto">
              {uploadError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{uploadError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Document Title
                </label>
                <input
                  type="text"
                  value={documentTitle}
                  onChange={(e) => setDocumentTitle(e.target.value)}
                  placeholder="e.g. Q3 Financial Earnings Brief"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
                />
              </div>

              {/* Drag and Drop Zone */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Document File (.pdf or .txt)
                </label>
                <div
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-colors ${
                    isDragging
                      ? 'border-blue-500 bg-blue-50/50'
                      : uploadFile
                      ? 'border-emerald-400 bg-emerald-50/30'
                      : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50/50'
                  }`}
                >
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleFileChange}
                    accept=".pdf,.txt,.md"
                    className="hidden"
                  />
                  {uploadFile ? (
                    <div className="space-y-1">
                      <FileIcon className="w-8 h-8 mx-auto text-emerald-600" />
                      <div className="text-xs font-bold text-slate-900">{uploadFile.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {(uploadFile.size / 1024).toFixed(1)} KB · Click to change file
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <Upload className="w-8 h-8 mx-auto text-slate-400" />
                      <div className="text-xs font-semibold text-slate-700">
                        Drag and drop your PDF or TXT here, or <span className="text-blue-600">browse</span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Supports PDF (pypdf text extraction) & plain text up to 25 MB
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Text content paste fallback */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Or Paste Document Text Directly
                </label>
                <textarea
                  rows={4}
                  value={textContent}
                  onChange={(e) => setTextContent(e.target.value)}
                  placeholder="Paste operational reports, corporate policies, or financial statements here..."
                  className="w-full p-2.5 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
                />
              </div>

              {/* Progress Pipeline Animation */}
              {isUploading && (
                <div className="p-3 rounded-lg bg-blue-50/60 border border-blue-100 text-xs space-y-2">
                  <div className="flex items-center justify-between text-blue-800 font-semibold">
                    <span className="flex items-center gap-2">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      Processing RAG Pipeline...
                    </span>
                    <span className="uppercase text-[10px] tracking-wider">{uploadProgressStage}</span>
                  </div>
                  <div className="w-full bg-blue-100 rounded-full h-1.5 overflow-hidden">
                    <div
                      className={`h-full bg-blue-600 transition-all duration-300 ${
                        uploadProgressStage === 'uploading'
                          ? 'w-1/4'
                          : uploadProgressStage === 'processing'
                          ? 'w-2/4'
                          : uploadProgressStage === 'embedding'
                          ? 'w-3/4'
                          : 'w-full'
                      }`}
                    />
                  </div>
                  <div className="text-[10px] text-blue-600">
                    Extracting text → Cleaning → Chunking (~1000 chars) → Vector Embedding → ChromaDB
                  </div>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => setIsUploadOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUploading}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg shadow-xs transition-colors"
                >
                  {isUploading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  <span>{isUploading ? 'Vectorizing...' : 'Index Document'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Document Detail Preview Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[85vh]">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/60">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-blue-600" />
                <h3 className="text-sm font-bold text-slate-900 truncate max-w-xs">{previewDoc.title}</h3>
              </div>
              <button
                onClick={() => setPreviewDoc(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto text-xs">
              <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200 font-mono text-[11px]">
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-sans font-bold">Filename</span>
                  <span className="text-slate-800 font-semibold truncate block">{previewDoc.originalFilename}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-sans font-bold">File Size</span>
                  <span className="text-slate-800 font-semibold">{(previewDoc.sizeBytes / 1024).toFixed(1)} KB</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-sans font-bold">Chunks Count</span>
                  <span className="text-slate-800 font-semibold">{previewDoc.chunkCount || 0} chunks</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-sans font-bold">Embedding Model</span>
                  <span className="text-slate-800 font-semibold">{previewDoc.embeddingModel || 'chroma-onnx-minilm'}</span>
                </div>
              </div>

              {previewDoc.processingError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700">
                  <div className="font-bold flex items-center gap-1.5 mb-1">
                    <AlertCircle className="w-3.5 h-3.5" />
                    Processing Error
                  </div>
                  <div className="font-mono text-[11px]">{previewDoc.processingError}</div>
                </div>
              )}

              {previewDoc.summary && (
                <div>
                  <div className="font-semibold text-slate-800 mb-1">RAG Summary</div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-600 leading-relaxed">
                    {previewDoc.summary}
                  </div>
                </div>
              )}

              {previewDoc.rawTextPreview && (
                <div>
                  <div className="font-semibold text-slate-800 mb-1">Extracted Text Excerpt</div>
                  <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 font-mono text-[10px] leading-relaxed overflow-x-auto whitespace-pre-wrap max-h-48">
                    {previewDoc.rawTextPreview}
                  </pre>
                </div>
              )}

              <div className="pt-2 flex items-center justify-between border-t border-slate-200">
                <button
                  onClick={() => handleDelete(previewDoc.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Purge from ChromaDB</span>
                </button>
                <button
                  onClick={() => setPreviewDoc(null)}
                  className="px-4 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
