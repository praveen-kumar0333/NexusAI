import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../api/client.ts';
import { ApprovalRequest } from '../types/index.ts';
import {
  ShieldCheck,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Clock,
  FileText,
  BookOpen,
  AlertCircle,
  Loader2,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';

const STATUS_TABS: Array<{ id: 'pending' | 'approved' | 'rejected' | 'all'; label: string }> = [
  { id: 'pending', label: 'Pending Review' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'all', label: 'All Decisions' },
];

export const ApprovalsPage: React.FC = () => {
  const { workspace, refreshWorkspace } = useAuth();
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [statusFilter, setStatusFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [selected, setSelected] = useState<ApprovalRequest | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [comment, setComment] = useState('');
  const [isDeciding, setIsDeciding] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const loadApprovals = async (preserveSelectedId?: string) => {
    if (!workspace) return;
    setIsLoading(true);
    setErrorMsg(null);
    const res = await api.listApprovals(workspace.id, statusFilter);
    setIsLoading(false);

    if (res.success && res.data) {
      setApprovals(res.data);
      if (preserveSelectedId) {
        const match = res.data.find((a) => a.approvalId === preserveSelectedId);
        setSelected(match || res.data[0] || null);
      } else if (res.data.length > 0) {
        setSelected((prev) =>
          prev && res.data!.some((a) => a.approvalId === prev.approvalId)
            ? res.data!.find((a) => a.approvalId === prev.approvalId)!
            : res.data![0]
        );
      } else {
        setSelected(null);
      }
    } else {
      setErrorMsg(res.error?.message || 'Failed to load approval requests.');
    }
  };

  useEffect(() => {
    loadApprovals();
  }, [workspace?.id, statusFilter]);

  const handleDecision = async (decision: 'approved' | 'rejected') => {
    if (!selected || isDeciding) return;
    setIsDeciding(true);
    setErrorMsg(null);
    setFeedbackMsg(null);

    const res = await api.decideApproval(selected.approvalId, {
      decision,
      comment: comment.trim() || undefined,
    });

    setIsDeciding(false);

    if (res.success && res.data) {
      const updated = res.data.approval;
      setSelected(updated);
      setComment('');
      setFeedbackMsg(
        decision === 'approved'
          ? res.data.createdReportId
            ? 'Action approved and executive report published to Reports.'
            : 'Action approved. Workflow execution resumed.'
          : 'Action rejected. Downstream workflow execution halted safely.'
      );
      await loadApprovals(updated.approvalId);
      refreshWorkspace();
    } else {
      setErrorMsg(res.error?.message || 'Failed to submit decision.');
    }
  };

  const pendingCount = approvals.filter((a) => a.status === 'pending').length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Approval Center
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-500">
            Human-in-the-loop governance for workflow actions and executive report publication
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadApprovals(selected?.approvalId)}
          disabled={isLoading}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors self-start whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Refresh Queue</span>
        </button>
      </div>

      {/* Segmented Status Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setFeedbackMsg(null);
                setErrorMsg(null);
                setStatusFilter(tab.id);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="text-xs text-slate-500 font-mono tabular-nums">
          {approvals.length} items shown
          {statusFilter === 'pending' && pendingCount > 0 ? ` · ${pendingCount} awaiting action` : ''}
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {feedbackMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{feedbackMsg}</span>
          </div>
          <Link
            to="/app/reports"
            className="inline-flex items-center gap-1 font-semibold text-emerald-800 hover:underline whitespace-nowrap shrink-0"
          >
            <span>Open Reports</span>
            <ExternalLink className="w-3 h-3" />
          </Link>
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-28 rounded-xl border border-slate-200 bg-white animate-pulse p-4" />
            ))}
          </div>
          <div className="lg:col-span-7 h-80 rounded-xl border border-slate-200 bg-white animate-pulse p-6" />
        </div>
      ) : approvals.length > 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Queue */}
          <div className="lg:col-span-5 space-y-3">
            {approvals.map((item) => {
              const isActive = selected?.approvalId === item.approvalId;
              return (
                <button
                  key={item.approvalId}
                  type="button"
                  onClick={() => {
                    setSelected(item);
                    setErrorMsg(null);
                    setFeedbackMsg(null);
                  }}
                  className={`w-full text-left p-4 rounded-xl border transition-colors ${
                    isActive
                      ? 'border-blue-500 bg-white ring-1 ring-blue-500/15'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">
                        {item.workflowName}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {item.stageName} · {item.requestedByName}
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold capitalize shrink-0 ${
                        item.status === 'pending'
                          ? 'text-amber-700'
                          : item.status === 'approved'
                          ? 'text-emerald-700'
                          : 'text-red-700'
                      }`}
                    >
                      {item.status === 'pending' ? (
                        <Clock className="w-3.5 h-3.5" />
                      ) : item.status === 'approved' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5" />
                      )}
                      <span>{item.status}</span>
                    </span>
                  </div>

                  <p className="mt-2.5 text-xs text-slate-600 line-clamp-2">
                    {item.proposedAction}
                  </p>

                  <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums">
                    <span>{item.approvalId}</span>
                    <span>{new Date(item.createdAt).toLocaleString()}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Detail Inspector */}
          <div className="lg:col-span-7">
            {selected ? (
              <div className="p-6 rounded-xl border border-slate-200 bg-white space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                  <div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums">
                      {selected.approvalId} · Execution {selected.executionId}
                    </div>
                    <h2 className="text-base font-bold text-slate-900 mt-1">
                      {selected.workflowName}
                    </h2>
                    <div className="text-xs text-slate-600 mt-1">
                      Gate: <span className="font-semibold text-slate-800">{selected.stageName}</span>
                      {' · '}Requested by {selected.requestedByName}
                    </div>
                  </div>

                  <div
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold capitalize ${
                      selected.status === 'pending'
                        ? 'text-amber-700'
                        : selected.status === 'approved'
                        ? 'text-emerald-700'
                        : 'text-red-700'
                    }`}
                  >
                    {selected.status === 'pending' ? (
                      <ShieldAlert className="w-4 h-4" />
                    ) : selected.status === 'approved' ? (
                      <ShieldCheck className="w-4 h-4" />
                    ) : (
                      <XCircle className="w-4 h-4" />
                    )}
                    <span>{selected.status}</span>
                  </div>
                </div>

                {/* Proposed Action */}
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Proposed Action ({selected.actionType.replace(/_/g, ' ')})
                  </div>
                  <p className="mt-1.5 text-sm font-semibold text-slate-900">
                    {selected.proposedAction}
                  </p>
                </div>

                {/* Evidence Preview */}
                <div className="space-y-4">
                  <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Supporting Evidence & Report Draft
                  </div>

                  {selected.evidence?.summary && (
                    <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-1.5">
                      <div className="text-xs font-semibold text-slate-800">
                        {selected.evidence.reportTitle || 'Executive Summary'}
                      </div>
                      <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
                        {selected.evidence.summary}
                      </p>
                    </div>
                  )}

                  {selected.evidence?.metrics && selected.evidence.metrics.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {selected.evidence.metrics.map((m, i) => (
                        <div
                          key={i}
                          className="p-3 rounded-lg border border-slate-200 bg-slate-50/60"
                        >
                          <div className="text-[11px] text-slate-500">{m.label}</div>
                          <div className="mt-1 text-sm font-bold text-slate-900 font-mono tabular-nums">
                            {m.value}
                          </div>
                          {m.delta && (
                            <div className="text-[11px] text-teal-700 font-mono tabular-nums mt-0.5">
                              {m.delta}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {selected.evidence?.reviewSummary && (
                    <div className="p-3.5 rounded-lg border border-teal-200 bg-teal-50/50 text-xs space-y-1">
                      <div className="flex items-center justify-between font-semibold text-teal-900">
                        <span>
                          Reviewer Check:{' '}
                          {selected.evidence.reviewSummary.approved ? 'Passed' : 'Revision Flagged'}
                        </span>
                        {selected.evidence.reviewSummary.quality_score !== undefined && (
                          <span className="font-mono tabular-nums">
                            Quality: {selected.evidence.reviewSummary.quality_score}/100
                          </span>
                        )}
                      </div>
                      {selected.evidence.reviewSummary.feedback && (
                        <p className="text-teal-800">{selected.evidence.reviewSummary.feedback}</p>
                      )}
                    </div>
                  )}

                  {selected.evidence?.reportContent && (
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 max-h-60 overflow-y-auto">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 mb-2">
                        <FileText className="w-3.5 h-3.5" />
                        <span>Draft Report Content</span>
                      </div>
                      <pre className="text-xs text-slate-700 whitespace-pre-wrap font-sans leading-relaxed">
                        {selected.evidence.reportContent}
                      </pre>
                    </div>
                  )}

                  {selected.evidence?.sources && selected.evidence.sources.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                        <BookOpen className="w-3.5 h-3.5 text-teal-600" />
                        <span>Grounded Citations ({selected.evidence.sources.length})</span>
                      </div>
                      <div className="space-y-2 max-h-48 overflow-y-auto">
                        {selected.evidence.sources.map((src, idx) => (
                          <div
                            key={idx}
                            className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 text-[11px]"
                          >
                            <div className="flex items-center justify-between font-semibold text-slate-800">
                              <span>
                                {src.filename || src.documentTitle || 'Document'}
                                {src.pageNumber || src.page_number
                                  ? ` · Page ${src.pageNumber || src.page_number}`
                                  : ''}
                              </span>
                              {(src.relevanceScore ?? src.relevance_score) !== undefined && (
                                <span className="font-mono tabular-nums text-teal-700">
                                  {src.relevanceScore ?? src.relevance_score}% match
                                </span>
                              )}
                            </div>
                            {(src.excerpt || src.snippet) && (
                              <p className="mt-1 text-slate-600 line-clamp-2">
                                {src.excerpt || src.snippet}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Decision Form or Audit Trail */}
                {selected.status === 'pending' ? (
                  <div className="pt-4 border-t border-slate-200 space-y-3">
                    <label
                      htmlFor="approval-comment"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Reviewer Comment (optional)
                    </label>
                    <textarea
                      id="approval-comment"
                      rows={2}
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder="Record approval notes, audit verification, or rejection rationale..."
                      className="w-full p-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                    <div className="flex flex-wrap items-center justify-end gap-3">
                      <button
                        type="button"
                        disabled={isDeciding}
                        onClick={() => handleDecision('rejected')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Reject Action</span>
                      </button>
                      <button
                        type="button"
                        disabled={isDeciding}
                        onClick={() => handleDecision('approved')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors shadow-xs disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        {isDeciding ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-3.5 h-3.5" />
                        )}
                        <span>{isDeciding ? 'Submitting...' : 'Approve & Publish'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="pt-4 border-t border-slate-200 space-y-2 text-xs">
                    <div className="font-bold text-slate-700 uppercase tracking-wider text-[11px]">
                      Decision Audit Trail
                    </div>
                    <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 capitalize">
                          {selected.status} by {selected.decisionByName || 'Reviewer'}
                        </span>
                        {selected.decidedAt && (
                          <span className="text-[11px] font-mono tabular-nums text-slate-500">
                            {new Date(selected.decidedAt).toLocaleString()}
                          </span>
                        )}
                      </div>
                      {selected.decisionComment && (
                        <p className="text-slate-600 mt-1">"{selected.decisionComment}"</p>
                      )}
                      {selected.createdReportId && (
                        <div className="pt-2">
                          <Link
                            to="/app/reports"
                            className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline"
                          >
                            <span>View Published Report</span>
                            <ExternalLink className="w-3 h-3" />
                          </Link>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="py-16 text-center bg-white rounded-xl border border-slate-200 px-4">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-bold text-slate-800">
            No {statusFilter === 'all' ? '' : statusFilter} approval requests
          </h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            Workflows containing a Human Approval Gate pause here so authorized reviewers can inspect evidence before publication.
          </p>
          <Link
            to="/app/workflows"
            className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors"
          >
            <span>Go to Workflows</span>
          </Link>
        </div>
      )}
    </div>
  );
};
