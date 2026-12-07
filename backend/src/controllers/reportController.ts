import mongoose from 'mongoose';
import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.ts';
import { verifyWorkspaceAccess } from '../middleware/workspaceAccess.ts';
import { redactSensitive } from '../middleware/errorHandler.ts';
import { ReportModel, IReport } from '../models/Report.ts';
import { WorkspaceModel } from '../models/Workspace.ts';
import { ActivityModel } from '../models/Activity.ts';
import { aiServiceProxy } from '../services/aiServiceProxy.ts';

function formatReport(r: IReport) {
  return {
    id: r._id.toString(),
    workspaceId: r.workspaceId,
    title: r.title,
    category: r.category,
    format: r.format,
    status: r.status,
    summary: r.summary,
    executiveSummary: r.executiveSummary || r.summary || '',
    keyFindings: r.keyFindings || [],
    metrics: r.metrics || [],
    revenueComparisons: r.revenueComparisons || [],
    growthCalculations: r.growthCalculations || [],
    trendsAndAnomalies: r.trendsAndAnomalies || [],
    recommendations: r.recommendations || [],
    unavailableInformation: r.unavailableInformation || [],
    sources: r.sources || [],
    dateRange: r.dateRange || '',
    workflowId: r.workflowId || '',
    workflowExecutionId: r.workflowExecutionId || '',
    approvalId: r.approvalId || '',
    createdBy: r.createdBy || '',
    authorAgentId: r.authorAgentId || 'agent_report_01',
    content: r.content,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function escapeCsvCell(val: any): string {
  const s = String(val ?? '');
  if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function buildReportCsv(r: IReport): string {
  const rows: string[][] = [
    ['Section', 'Field / Metric', 'Value', 'Comparison / Delta / Notes'],
    ['Metadata', 'Title', r.title, r.category],
    ['Metadata', 'Generated At', new Date(r.createdAt).toISOString(), r.dateRange || ''],
    ['Metadata', 'Workflow Execution ID', r.workflowExecutionId || 'Manual', r.approvalId ? `Approval: ${r.approvalId}` : ''],
    ['Executive Summary', 'Summary', r.executiveSummary || r.summary || '', ''],
  ];

  for (const m of r.metrics || []) {
    rows.push(['Business Metric', m.label || '', m.value || '', m.delta || '']);
  }
  for (const rev of r.revenueComparisons || []) {
    rows.push([
      'Revenue Comparison',
      rev.period || '',
      `Current: ${rev.current || ''} | Previous: ${rev.previous || ''}`,
      rev.variance || '',
    ]);
  }
  for (const g of r.growthCalculations || []) {
    rows.push(['Growth Calculation', g.metric || '', g.rate || '', g.basis || '']);
  }
  for (const f of r.keyFindings || []) {
    rows.push(['Key Finding', 'Finding', f, '']);
  }
  for (const t of r.trendsAndAnomalies || []) {
    rows.push(['Trend / Anomaly', 'Observation', t, '']);
  }
  for (const rec of r.recommendations || []) {
    rows.push(['Recommendation', 'Action', rec, '']);
  }
  for (const u of r.unavailableInformation || []) {
    rows.push(['Unavailable Information', 'Data Gap', u, '']);
  }
  for (const src of r.sources || []) {
    rows.push([
      'Citation',
      src.filename || 'Document',
      src.page_number ? `Page ${src.page_number}` : '',
      src.snippet || '',
    ]);
  }

  return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

export async function listReports(req: AuthenticatedRequest, res: Response) {
  try {
    const workspaceId = (req.query.workspaceId as string) || req.user?.activeWorkspaceId || '';
    const access = await verifyWorkspaceAccess(workspaceId, req.user?.id);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const category = req.query.category as string;
    const search = (req.query.search as string)?.trim();
    const dateFrom = req.query.dateFrom as string;
    const dateTo = req.query.dateTo as string;

    const query: Record<string, any> = { workspaceId };
    if (category && category !== 'all') {
      query.category = category;
    }
    if (dateFrom || dateTo) {
      query.createdAt = {};
      if (dateFrom) {
        const d = new Date(dateFrom);
        if (!Number.isNaN(d.getTime())) query.createdAt.$gte = d;
      }
      if (dateTo) {
        const d = new Date(dateTo);
        if (!Number.isNaN(d.getTime())) {
          d.setUTCHours(23, 59, 59, 999);
          query.createdAt.$lte = d;
        }
      }
      if (Object.keys(query.createdAt).length === 0) delete query.createdAt;
    }
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [
        { title: { $regex: escaped, $options: 'i' } },
        { summary: { $regex: escaped, $options: 'i' } },
        { executiveSummary: { $regex: escaped, $options: 'i' } },
      ];
    }

    const reports = await ReportModel.find(query).sort({ createdAt: -1 }).limit(100);
    return res.json({
      success: true,
      data: reports.map(formatReport),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function generateReport(req: AuthenticatedRequest, res: Response) {
  try {
    const {
      workspaceId,
      title,
      category,
      summary,
      content,
      prompt,
      dateRange,
      useAI,
    } = req.body;
    const targetWorkspaceId = workspaceId || req.user?.activeWorkspaceId || '';
    const userId = req.user?.id;
    const userName = req.user?.name || 'User';

    const access = await verifyWorkspaceAccess(targetWorkspaceId, userId);
    if (!access.allowed || !userId) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    if (!title || typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({
        success: false,
        error: { message: 'title is required.' },
      });
    }

    const effectiveCategory = category || 'executive_summary';
    let reportPayload: Record<string, any> = {
      workspaceId: targetWorkspaceId,
      title: title.trim(),
      category: effectiveCategory,
      format: 'markdown',
      status: 'ready',
      summary: summary || '',
      dateRange: dateRange || '',
      createdBy: userId,
      authorAgentId: 'agent_report_01',
      content: content || '',
    };

    // Use real FastAPI RAG + DataAnalyst + Gemini BI report synthesis unless caller supplied explicit content with useAI === false
    const shouldSynthesize = useAI === true || (!content && useAI !== false);
    if (shouldSynthesize) {
      const synth = await aiServiceProxy.synthesizeReport({
        workspaceId: targetWorkspaceId,
        title: title.trim(),
        category: effectiveCategory,
        prompt: prompt || summary || title.trim(),
        dateRange: dateRange || '',
      });
      if (!synth.success || !synth.report) {
        return res.status(503).json({
          success: false,
          error: { message: synth.error || 'BI report synthesis failed.' },
        });
      }
      const s = synth.report;
      reportPayload = {
        ...reportPayload,
        summary: s.executiveSummary || summary || `Grounded BI report synthesized for ${title.trim()}.`,
        executiveSummary: s.executiveSummary || '',
        keyFindings: s.keyFindings || [],
        metrics: s.metrics || [],
        revenueComparisons: s.revenueComparisons || [],
        growthCalculations: s.growthCalculations || [],
        trendsAndAnomalies: s.trendsAndAnomalies || [],
        recommendations: s.recommendations || [],
        unavailableInformation: s.unavailableInformation || [],
        sources: s.sources || [],
        content: s.content || `# ${title.trim()}\n\n${s.executiveSummary || ''}`,
      };
    } else if (!reportPayload.content) {
      reportPayload.content = `# ${title.trim()}\n\n## Executive Summary\n${summary || 'No summary provided.'}`;
    }

    const newReport = await ReportModel.create(reportPayload);
    const reportId = newReport._id.toString();

    await ActivityModel.create({
      workspaceId: targetWorkspaceId,
      userId,
      userName,
      actionType: 'report_generated',
      entityType: 'report',
      entityId: reportId,
      entityTitle: newReport.title,
      description: `Generated business intelligence report "${newReport.title}"`,
    });

    return res.status(201).json({
      success: true,
      data: formatReport(newReport),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function getReport(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, error: { message: 'Report not found.' } });
    }
    const report = await ReportModel.findById(id);
    if (!report) {
      return res.status(404).json({ success: false, error: { message: 'Report not found in MongoDB.' } });
    }

    const access = await verifyWorkspaceAccess(report.workspaceId, req.user?.id);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    return res.json({
      success: true,
      data: formatReport(report),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function deleteReport(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, error: { message: 'Report not found.' } });
    }
    const report = await ReportModel.findById(id);
    if (!report) {
      return res.status(404).json({ success: false, error: { message: 'Report not found.' } });
    }

    const access = await verifyWorkspaceAccess(report.workspaceId, req.user?.id);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    await ReportModel.findByIdAndDelete(id);
    return res.json({ success: true, data: { id, title: report.title } });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function exportReport(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    const format = String(req.query.format || 'pdf').toLowerCase();

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, error: { message: 'Report not found.' } });
    }
    const report = await ReportModel.findById(id);
    if (!report) {
      return res.status(404).json({ success: false, error: { message: 'Report not found.' } });
    }

    const access = await verifyWorkspaceAccess(report.workspaceId, req.user?.id);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const safeSlug = report.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'nexusai-report';

    if (format === 'csv') {
      const csvText = buildReportCsv(report);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}.csv"`);
      return res.send(csvText);
    }

    if (format === 'pdf') {
      const ws = await WorkspaceModel.findById(report.workspaceId).catch(() => null);
      const pdfRes = await aiServiceProxy.exportReportPdf({
        title: report.title,
        category: report.category,
        workspace_name: ws?.name || 'Workspace',
        created_at: new Date(report.createdAt).toISOString().slice(0, 10),
        created_by: report.authorAgentId || 'NexusAI',
        date_range: report.dateRange || '',
        executive_summary: report.executiveSummary || report.summary || '',
        key_findings: report.keyFindings || [],
        metrics: report.metrics || [],
        revenue_comparisons: report.revenueComparisons || [],
        growth_calculations: report.growthCalculations || [],
        trends_and_anomalies: report.trendsAndAnomalies || [],
        recommendations: report.recommendations || [],
        unavailable_information: report.unavailableInformation || [],
        sources: report.sources || [],
        content: report.content || '',
      });

      if (!pdfRes.success || !pdfRes.pdfBuffer) {
        return res.status(503).json({
          success: false,
          error: { message: pdfRes.error || 'PDF export service unavailable.' },
        });
      }

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}.pdf"`);
      return res.send(pdfRes.pdfBuffer);
    }

    return res.status(400).json({
      success: false,
      error: { message: "Unsupported export format. Supported: 'pdf', 'csv'." },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}
