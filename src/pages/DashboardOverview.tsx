import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../api/client.ts';
import {
  MessageSquare,
  FileText,
  Cpu,
  Workflow as WorkflowIcon,
  Plus,
  ArrowRight,
  Database,
  Activity as ActivityIcon,
  Clock,
  ShieldCheck,
} from 'lucide-react';
import { Conversation, Activity, Agent } from '../types/index.ts';

export const DashboardOverview: React.FC = () => {
  const { user, workspace } = useAuth();
  const navigate = useNavigate();

  const [stats, setStats] = useState({
    totalConversations: 0,
    totalDocuments: 0,
    activeAgents: 0,
    completedWorkflows: 0,
  });
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [recentConversations, setRecentConversations] = useState<Conversation[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function loadDashboardData() {
      if (!workspace) return;
      setIsLoading(true);

      const [wsRes, convRes, agentRes, apprRes] = await Promise.all([
        api.getWorkspace(workspace.id),
        api.listConversations(workspace.id),
        api.listAgents(),
        api.listApprovals(workspace.id, 'pending'),
      ]);

      if (wsRes.success && wsRes.data) {
        if (wsRes.data.stats) {
          setStats(wsRes.data.stats);
        }
        if (wsRes.data.recentActivities) {
          setActivities(wsRes.data.recentActivities);
        }
      }

      if (convRes.success && convRes.data) {
        setRecentConversations(convRes.data.slice(0, 5));
      }

      if (agentRes.success && agentRes.data) {
        setAgents(agentRes.data);
      }

      if (apprRes.success && apprRes.data) {
        setPendingApprovalsCount(apprRes.data.length);
      }

      setIsLoading(false);
    }

    loadDashboardData();
  }, [workspace?.id]);

  const activeAgentsCount =
    agents.length > 0
      ? agents.filter((a) => a.enabled !== false && a.status !== 'offline').length
      : stats.activeAgents;

  return (
    <div className="space-y-8">
      {/* Welcome Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Welcome, {user?.name || 'Executive'}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-500">
            Active Workspace: <span className="font-semibold text-slate-700">{workspace?.name}</span>
            {pendingApprovalsCount > 0 ? (
              <>
                {' · '}
                <button
                  type="button"
                  onClick={() => navigate('/app/approvals')}
                  className="font-semibold text-amber-700 hover:underline font-mono tabular-nums"
                >
                  {pendingApprovalsCount} pending approval{pendingApprovalsCount === 1 ? '' : 's'}
                </button>
              </>
            ) : null}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/app/assistant')}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors shadow-xs whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>New Conversation</span>
          </button>
        </div>
      </div>

      {/* Real Metric Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Total Conversations</span>
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <MessageSquare className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 text-2xl font-bold tracking-tight text-slate-900 font-mono tabular-nums">
            {isLoading ? '—' : stats.totalConversations}
          </div>
          <div className="mt-2 text-[11px] text-slate-400">
            {stats.totalConversations === 0 ? 'No conversations created yet' : 'Persisted in workspace'}
          </div>
        </div>

        <div className="p-5 rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Uploaded Documents</span>
            <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-600 flex items-center justify-center">
              <Database className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 text-2xl font-bold tracking-tight text-slate-900 font-mono tabular-nums">
            {isLoading ? '—' : stats.totalDocuments}
          </div>
          <div className="mt-2 text-[11px] text-slate-400">
            {stats.totalDocuments === 0 ? 'Knowledge base empty' : 'Indexed in ChromaDB'}
          </div>
        </div>

        <div className="p-5 rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Enabled AI Agents</span>
            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Cpu className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 text-2xl font-bold tracking-tight text-slate-900 font-mono tabular-nums">
            {isLoading ? '—' : activeAgentsCount}
          </div>
          <div className="mt-2 text-[11px] text-slate-400">
            LangGraph specialists active
          </div>
        </div>

        <div className="p-5 rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Completed Workflows</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <WorkflowIcon className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 text-2xl font-bold tracking-tight text-slate-900 font-mono tabular-nums">
            {isLoading ? '—' : stats.completedWorkflows}
          </div>
          <div className="mt-2 text-[11px] text-slate-400">
            {stats.completedWorkflows === 0 ? 'No executed workflows' : 'Successfully completed'}
          </div>
        </div>
      </div>

      {/* Quick Action Cards */}
      <div>
        <h2 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
          Quick Action Launchpad
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <button
            type="button"
            onClick={() => navigate('/app/assistant')}
            className="p-4 rounded-xl border border-slate-200 bg-white hover:border-blue-400 transition-colors text-left group"
          >
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center mb-3 group-hover:bg-blue-600 group-hover:text-white transition-colors">
              <MessageSquare className="w-4 h-4" />
            </div>
            <div className="text-xs font-bold text-slate-900 group-hover:text-blue-600 transition-colors">
              AI Assistant Chat
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Engage agents with document grounding
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate('/app/knowledge')}
            className="p-4 rounded-xl border border-slate-200 bg-white hover:border-teal-400 transition-colors text-left group"
          >
            <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-600 flex items-center justify-center mb-3 group-hover:bg-teal-600 group-hover:text-white transition-colors">
              <Database className="w-4 h-4" />
            </div>
            <div className="text-xs font-bold text-slate-900 group-hover:text-teal-600 transition-colors">
              Upload Knowledge
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Index PDF & TXT documents for RAG
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate('/app/workflows')}
            className="p-4 rounded-xl border border-slate-200 bg-white hover:border-indigo-400 transition-colors text-left group"
          >
            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center mb-3 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
              <WorkflowIcon className="w-4 h-4" />
            </div>
            <div className="text-xs font-bold text-slate-900 group-hover:text-indigo-600 transition-colors">
              Design Workflow
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Automate multi-stage agent tasks
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate('/app/approvals')}
            className="p-4 rounded-xl border border-slate-200 bg-white hover:border-amber-400 transition-colors text-left group"
          >
            <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center mb-3 group-hover:bg-amber-600 group-hover:text-white transition-colors">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="text-xs font-bold text-slate-900 group-hover:text-amber-600 transition-colors">
              Approval Center
            </div>
            <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
              {pendingApprovalsCount} pending review{pendingApprovalsCount === 1 ? '' : 's'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate('/app/reports')}
            className="p-4 rounded-xl border border-slate-200 bg-white hover:border-emerald-400 transition-colors text-left group"
          >
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center mb-3 group-hover:bg-emerald-600 group-hover:text-white transition-colors">
              <FileText className="w-4 h-4" />
            </div>
            <div className="text-xs font-bold text-slate-900 group-hover:text-emerald-600 transition-colors">
              Generate BI Report
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Synthesize & export PDF/CSV
            </div>
          </button>
        </div>
      </div>

      {/* Real Agent Workload Breakdown (only if any agent has real completed tasks) */}
      {agents.length > 0 && (
        <div className="p-6 rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Specialist Agent Activity</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">Live task counts persisted in MongoDB</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/app/agents')}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 flex items-center gap-1"
            >
              <span>Control Center</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {agents.map((ag) => (
              <div key={ag.agentId} className="p-3 rounded-lg border border-slate-200 bg-slate-50/60">
                <div className="text-xs font-bold text-slate-900 truncate">{ag.name}</div>
                <div className="text-[11px] text-slate-500 truncate">{ag.role}</div>
                <div className="mt-2 flex items-center justify-between text-xs font-mono tabular-nums">
                  <span className="font-semibold text-slate-800">
                    {ag.metrics?.tasksCompleted ?? 0} tasks
                  </span>
                  <span className="text-slate-500">{ag.metrics?.successRate ?? 100}%</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Two Column Section: Recent Conversations & Activity Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-6 rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Recent Conversations</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">Discussions logged in this workspace</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/app/assistant')}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 flex items-center gap-1"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="mt-4">
            {recentConversations.length > 0 ? (
              <div className="divide-y divide-slate-100">
                {recentConversations.map((conv) => (
                  <div
                    key={conv.id}
                    onClick={() => navigate(`/app/assistant?id=${conv.id}`)}
                    className="py-3 flex items-center justify-between hover:bg-slate-50 px-2 rounded-lg cursor-pointer transition-colors"
                  >
                    <div className="min-w-0 pr-4">
                      <div className="text-xs font-semibold text-slate-800 truncate">
                        {conv.title}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                        {conv.messageCount} messages · Updated {new Date(conv.updatedAt).toLocaleDateString()}
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-12 text-center">
                <MessageSquare className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <div className="text-xs font-semibold text-slate-700">No active conversations</div>
                <p className="text-[11px] text-slate-400 mt-1 max-w-xs mx-auto">
                  Start interacting with your autonomous agents to see your discussion ledger here.
                </p>
                <button
                  type="button"
                  onClick={() => navigate('/app/assistant')}
                  className="mt-4 px-3 py-1.5 text-xs font-semibold text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors"
                >
                  Start First Conversation
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Real Activity Ledger */}
        <div className="p-6 rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Workspace Audit Ledger</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">Immutable business activity stream</p>
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              {activities.length} events
            </div>
          </div>

          <div className="mt-4">
            {activities.length > 0 ? (
              <div className="space-y-3">
                {activities.slice(0, 5).map((act) => (
                  <div key={act.id} className="flex items-start gap-3 p-2.5 rounded-lg bg-slate-50">
                    <div className="w-6 h-6 rounded-md bg-blue-100 text-blue-600 flex items-center justify-center shrink-0 mt-0.5">
                      <ActivityIcon className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-slate-800">{act.description}</div>
                      <div className="text-[10px] text-slate-400 font-mono tabular-nums mt-0.5">
                        {act.userName} · {new Date(act.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-12 text-center">
                <Clock className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <div className="text-xs font-semibold text-slate-700">No activity recorded yet</div>
                <p className="text-[11px] text-slate-400 mt-1 max-w-xs mx-auto">
                  Actions taken by users and autonomous agents will appear in this audit feed.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
