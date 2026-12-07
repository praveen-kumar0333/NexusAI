import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../api/client.ts';
import {
  FileText,
  Plus,
  Eye,
  X,
  AlertCircle,
  Download,
  Search,
  Trash2,
  BookOpen,
  TrendingUp,
  Loader2,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { Report } from '../types/index.ts';

const CATEGORIES = [
  { id: 'all', label: 'All Reports' },
  { id: 'executive_summary', label: 'Executive Summary' },
  { id: 'workflow_output', label: 'Workflow Reports' },
  { id: 'financial_review', label: 'Financial Review' },
  { id: 'operations', label: 'Operations' },
  { id: 'market_intel', label: 'Market Intelligence' },
];

function parseNumericAmount(val: string | undefined): number {
  if (!val) return 0;
  const cleaned = String(val).replace(/[^0-9.-]/g, '');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

export const ReportsPage: React.FC = () => {
  const { workspace } = useAuth();
  const [reports, setReports] = useState<Report[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Generate modal
  const [isGenerateOpen, setIsGenerateOpen] = useState(false);
  const [reportTitle, setReportTitle] = useState('');
  const [reportCategory, setReportCategory] = useState('executive_summary');
  const [reportDateRange, setReportDateRange] = useState('');
  const [reportPrompt, setReportPrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);

  // View modal
  const [activeReport, setActiveReport] = useState<Report | null>(null);
  const [showMarkdownRaw, setShowMarkdownRaw] = useState(false);

  const loadReports = async () => {
    if (!workspace) return;
    setIsLoading(true);
    const res = await api.listReports(workspace.id, selectedCategory, {
      search: searchQuery,
      dateFrom,
      dateTo,
    });
    if (res.success && res.data) {
      setReports(res.data);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    loadReports();
  }, [workspace?.id, selectedCategory, searchQuery, dateFrom, dateTo]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace) return;

    if (!reportTitle.trim()) {
      setGenError('Report title is required.');
      return;
    }

    setGenError(null);
    setIsGenerating(true);

    const res = await api.generateReport({
      workspaceId: workspace.id,
      title: reportTitle.trim(),
      category: reportCategory,
      dateRange: reportDateRange.trim() || undefined,
      prompt: reportPrompt.trim() || undefined,
      summary: reportPrompt.trim() || undefined,
      useAI: true,
    });

    setIsGenerating(false);

    if (res.success && res.data) {
      setReports([res.data, ...reports]);
      setActiveReport(res.data);
      setIsGenerateOpen(false);
      setReportTitle('');
      setReportDateRange('');
      setReportPrompt('');
    } else {
      setGenError(res.error?.message || 'Failed to synthesize BI report.');
    }
  };

  const handleExport = async (rep: Report, format: 'pdf' | 'csv') => {
    setExportStatus(`Exporting ${format.toUpperCase()}...`);
    const res = await api.exportReportBlob(rep.id, format);
    if (!res.success || !res.blob) {
      setExportStatus(res.error || `Failed to export ${format.toUpperCase()}.`);
      return;
    }
    const url = URL.createObjectURL(res.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = res.filename || `report.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setExportStatus(null);
  };

  const handleDelete = async (id: string) => {
    const res = await api.deleteReport(id);
    setConfirmDeleteId(null);
    if (res.success) {
      setReports((prev) => prev.filter((r) => r.id !== id));
      if (activeReport?.id === id) setActiveReport(null);
    }
  };

  const chartData =
    activeReport?.revenueComparisons?.map((rc) => ({
      period: rc.period,
      Current: parseNumericAmount(rc.current),
      Previous: parseNumericAmount(rc.previous),
    })) || [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Intelligence Reports & Exports
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-500">
            Grounded executive summaries, quantitative comparisons, source citations, and PDF/CSV exports
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsGenerateOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors shadow-xs self-start whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Generate BI Report</span>
        </button>
      </div>

      {/* Category Filter Tabs + Search & Date Range */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                selectedCategory === cat.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search report titles or summaries..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <div className="flex items-center gap-2 text-xs">
            <label className="text-slate-500">From</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 font-mono"
            />
            <label className="text-slate-500">To</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 font-mono"
            />
            {(searchQuery || dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setDateFrom('');
                  setDateTo('');
                }}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      {exportStatus && (
        <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 text-xs">
          {exportStatus}
        </div>
      )}

      {/* Reports Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-48 rounded-xl border border-slate-200 bg-white animate-pulse" />
          ))}
        </div>
      ) : reports.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {reports.map((rep) => (
            <div
              key={rep.id}
              className="p-5 rounded-xl border border-slate-200 bg-white flex flex-col justify-between"
            >
              <div>
                <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                  {rep.category.replace(/_/g, ' ')} · {new Date(rep.createdAt).toLocaleDateString()}
                  {rep.dateRange ? ` · ${rep.dateRange}` : ''}
                </div>

                <h3 className="mt-2 text-sm font-bold text-slate-900 line-clamp-1">
                  {rep.title}
                </h3>
                <p className="mt-1.5 text-xs text-slate-600 line-clamp-3 leading-relaxed">
                  {rep.executiveSummary || rep.summary}
                </p>

                <div className="mt-3 text-[11px] text-slate-500 font-mono tabular-nums">
                  {rep.metrics?.length || 0} metrics · {rep.sources?.length || 0} citations
                  {rep.approvalId ? ' · Human Approved' : ''}
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setActiveReport(rep);
                    setShowMarkdownRaw(false);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Open Report</span>
                </button>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleExport(rep, 'pdf')}
                    className="px-2 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                  >
                    PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport(rep, 'csv')}
                    className="px-2 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                  >
                    CSV
                  </button>
                  {confirmDeleteId === rep.id ? (
                    <button
                      type="button"
                      onClick={() => handleDelete(rep.id)}
                      className="px-2 py-1 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md"
                    >
                      Confirm
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(rep.id)}
                      className="p-1 text-slate-400 hover:text-red-600"
                      title="Delete report"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="py-16 text-center bg-white rounded-xl border border-slate-200 px-4">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
            <FileText className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-bold text-slate-800">No reports found</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            Synthesize a grounded business intelligence report from your indexed documents or approve a workflow report.
          </p>
          <button
            type="button"
            onClick={() => setIsGenerateOpen(true)}
            className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Generate First Report</span>
          </button>
        </div>
      )}

      {/* Generate Report Modal */}
      {isGenerateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Synthesize Grounded BI Report
                </h3>
                <p className="text-xs text-slate-500">
                  Queries ChromaDB knowledge base, computes analytics, and preserves citations
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsGenerateOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {genError && (
              <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{genError}</span>
              </div>
            )}

            <form onSubmit={handleGenerate} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Report Title
                </label>
                <input
                  type="text"
                  required
                  value={reportTitle}
                  onChange={(e) => setReportTitle(e.target.value)}
                  placeholder="e.g. Monthly Revenue & Product Growth Review"
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Category
                  </label>
                  <select
                    value={reportCategory}
                    onChange={(e) => setReportCategory(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                  >
                    <option value="executive_summary">Executive Summary</option>
                    <option value="financial_review">Financial Review</option>
                    <option value="operations">Operations & BI</option>
                    <option value="market_intel">Market Intelligence</option>
                    <option value="knowledge_gap">Knowledge Gap Analysis</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Period / Date Range
                  </label>
                  <input
                    type="text"
                    value={reportDateRange}
                    onChange={(e) => setReportDateRange(e.target.value)}
                    placeholder="e.g. Q4 2025 or Mar 2026"
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Analysis Focus & Questions
                </label>
                <textarea
                  rows={3}
                  value={reportPrompt}
                  onChange={(e) => setReportPrompt(e.target.value)}
                  placeholder="Analyze revenue growth, top-performing products, margins, anomalies, and recommendations..."
                  className="w-full p-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsGenerateOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isGenerating}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs disabled:opacity-50"
                >
                  {isGenerating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isGenerating ? 'Synthesizing...' : 'Synthesize Report'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Structured Report Detail Modal */}
      {activeReport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-4xl bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 max-h-[90vh] flex flex-col">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold text-slate-900">{activeReport.title}</h3>
                <div className="text-xs text-slate-500 font-mono tabular-nums mt-1">
                  {activeReport.category.replace(/_/g, ' ')} · Compiled{' '}
                  {new Date(activeReport.createdAt).toLocaleString()}
                  {activeReport.dateRange ? ` · ${activeReport.dateRange}` : ''}
                  {activeReport.workflowExecutionId
                    ? ` · Execution ${activeReport.workflowExecutionId}`
                    : ''}
                  {activeReport.approvalId ? ` · Approval ${activeReport.approvalId}` : ''}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleExport(activeReport, 'pdf')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExport(activeReport, 'csv')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowMarkdownRaw((v) => !v)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg whitespace-nowrap shrink-0"
                >
                  {showMarkdownRaw ? 'Structured View' : 'Narrative View'}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveReport(null)}
                  className="text-slate-400 hover:text-slate-600 p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto py-5 space-y-6">
              {showMarkdownRaw ? (
                <div className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed p-4 bg-slate-50 border border-slate-200 rounded-xl font-mono">
                  {activeReport.content}
                </div>
              ) : (
                <>
                  {/* Executive Summary */}
                  <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5">
                    <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Executive Summary
                    </div>
                    <p className="text-sm text-slate-800 leading-relaxed">
                      {activeReport.executiveSummary || activeReport.summary}
                    </p>
                  </div>

                  {/* Business Metrics */}
                  {activeReport.metrics && activeReport.metrics.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                        Key Business Metrics
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {activeReport.metrics.map((m, i) => (
                          <div
                            key={i}
                            className="p-3.5 rounded-xl border border-slate-200 bg-white"
                          >
                            <div className="text-xs text-slate-500">{m.label}</div>
                            <div className="mt-1 text-lg font-bold text-slate-900 font-mono tabular-nums">
                              {m.value}
                            </div>
                            {m.delta && (
                              <div className="mt-0.5 text-xs text-teal-700 font-mono tabular-nums">
                                {m.delta}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Revenue Comparisons Table + Chart */}
                  {activeReport.revenueComparisons &&
                    activeReport.revenueComparisons.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 uppercase tracking-wider">
                          <TrendingUp className="w-3.5 h-3.5 text-blue-600" />
                          <span>Revenue Comparisons</span>
                        </div>
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                          <div className="overflow-x-auto border border-slate-200 rounded-xl">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead>
                                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                                  <th className="py-2.5 px-3">Period</th>
                                  <th className="py-2.5 px-3 text-right">Current</th>
                                  <th className="py-2.5 px-3 text-right">Previous</th>
                                  <th className="py-2.5 px-3 text-right">Variance</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                                {activeReport.revenueComparisons.map((rc, i) => (
                                  <tr key={i}>
                                    <td className="py-2.5 px-3 font-sans font-medium text-slate-900">
                                      {rc.period}
                                    </td>
                                    <td className="py-2.5 px-3 text-right text-slate-800">
                                      {rc.current}
                                    </td>
                                    <td className="py-2.5 px-3 text-right text-slate-500">
                                      {rc.previous}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-semibold text-teal-700">
                                      {rc.variance}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>

                          {chartData.some((d) => d.Current > 0 || d.Previous > 0) && (
                            <div className="h-52 p-3 border border-slate-200 rounded-xl bg-white">
                              <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={chartData}>
                                  <XAxis dataKey="period" tick={{ fontSize: 11 }} />
                                  <YAxis tick={{ fontSize: 11 }} />
                                  <Tooltip />
                                  <Bar dataKey="Previous" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                                  <Bar dataKey="Current" fill="#2563EB" radius={[4, 4, 0, 0]} />
                                </BarChart>
                              </ResponsiveContainer>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                  {/* Growth Calculations */}
                  {activeReport.growthCalculations &&
                    activeReport.growthCalculations.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                          Growth Calculations
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {activeReport.growthCalculations.map((g, i) => (
                            <div
                              key={i}
                              className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs"
                            >
                              <div className="flex items-center justify-between font-semibold text-slate-900">
                                <span>{g.metric}</span>
                                <span className="font-mono tabular-nums text-blue-700">
                                  {g.rate}
                                </span>
                              </div>
                              {g.basis && (
                                <div className="text-[11px] text-slate-500 mt-1">{g.basis}</div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                  {/* Key Findings / Trends / Recommendations */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {activeReport.keyFindings && activeReport.keyFindings.length > 0 && (
                      <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
                        <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                          Key Findings
                        </div>
                        <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                          {activeReport.keyFindings.map((f, i) => (
                            <li key={i}>{f}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {activeReport.recommendations &&
                      activeReport.recommendations.length > 0 && (
                        <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
                          <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                            Actionable Recommendations
                          </div>
                          <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                            {activeReport.recommendations.map((rec, i) => (
                              <li key={i}>{rec}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                  </div>

                  {activeReport.trendsAndAnomalies &&
                    activeReport.trendsAndAnomalies.length > 0 && (
                      <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
                        <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                          Trends & Anomalies
                        </div>
                        <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                          {activeReport.trendsAndAnomalies.map((t, i) => (
                            <li key={i}>{t}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                  {activeReport.unavailableInformation &&
                    activeReport.unavailableInformation.length > 0 && (
                      <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/50 space-y-1.5">
                        <div className="text-xs font-bold text-amber-900">
                          Unavailable Information & Data Gaps
                        </div>
                        <ul className="space-y-1 text-xs text-amber-800 list-disc pl-4">
                          {activeReport.unavailableInformation.map((u, i) => (
                            <li key={i}>{u}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                  {/* Source Citations */}
                  {activeReport.sources && activeReport.sources.length > 0 && (
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                        <BookOpen className="w-3.5 h-3.5 text-teal-600" />
                        <span>
                          Knowledge-Base Citations ({activeReport.sources.length})
                        </span>
                      </div>
                      <div className="space-y-2">
                        {activeReport.sources.map((src, idx) => (
                          <div
                            key={idx}
                            className="p-2.5 rounded-lg border border-slate-200 bg-white text-[11px]"
                          >
                            <div className="flex items-center justify-between font-semibold text-slate-800">
                              <span>
                                {src.filename || src.documentTitle || 'Document'}
                                {src.page_number || src.pageNumber
                                  ? ` · Page ${src.page_number || src.pageNumber}`
                                  : ''}
                              </span>
                              {(src.relevance_score ?? src.relevanceScore) !== undefined && (
                                <span className="font-mono tabular-nums text-teal-700">
                                  {src.relevance_score ?? src.relevanceScore}% match
                                </span>
                              )}
                            </div>
                            {(src.snippet || src.excerpt) && (
                              <p className="mt-1 text-slate-600">
                                {src.snippet || src.excerpt}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {(!activeReport.metrics || activeReport.metrics.length === 0) &&
                    (!activeReport.keyFindings || activeReport.keyFindings.length === 0) &&
                    activeReport.content && (
                      <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                        {activeReport.content}
                      </div>
                    )}
                </>
              )}
            </div>

            <div className="pt-4 border-t border-slate-200 flex items-center justify-between">
              <button
                type="button"
                onClick={() => handleDelete(activeReport.id)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 rounded-lg"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Report</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveReport(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
