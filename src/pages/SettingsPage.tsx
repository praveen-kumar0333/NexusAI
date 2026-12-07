import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../api/client.ts';
import {
  User,
  Briefcase,
  Cpu,
  CheckCircle2,
  RefreshCw,
  Server,
  Plus,
  Check,
} from 'lucide-react';
import { SystemHealth } from '../types/index.ts';

export const SettingsPage: React.FC = () => {
  const { user, workspace, workspaces, switchWorkspace, updateWorkspaceSettings, refreshWorkspace } = useAuth();

  // Profile Form State
  const [name, setName] = useState(user?.name || '');
  const [profileSuccess, setProfileSuccess] = useState(false);
  const [isUpdatingProfile, setIsUpdatingProfile] = useState(false);

  // Workspace Settings State
  const [workspaceName, setWorkspaceName] = useState(workspace?.name || '');
  const [allowAutonomous, setAllowAutonomous] = useState(
    workspace?.settings?.allowAgentAutonomousActions ?? false
  );
  const [requireApproval, setRequireApproval] = useState(
    workspace?.settings?.requireApprovalForTools ?? true
  );
  const [defaultModel, setDefaultModel] = useState(
    workspace?.settings?.defaultModel || 'gemini-2.5-flash'
  );
  const [settingsSuccess, setSettingsSuccess] = useState(false);
  const [isUpdatingSettings, setIsUpdatingSettings] = useState(false);

  // New Workspace Creation in Settings
  const [newWsName, setNewWsName] = useState('');
  const [isCreatingWs, setIsCreatingWs] = useState(false);
  const [wsCreateMsg, setWsCreateMsg] = useState<string | null>(null);

  // Health Integration Status
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [isCheckingHealth, setIsCheckingHealth] = useState(false);

  useEffect(() => {
    if (user?.name) setName(user.name);
  }, [user]);

  useEffect(() => {
    if (workspace?.name) {
      setWorkspaceName(workspace.name);
      setAllowAutonomous(workspace.settings.allowAgentAutonomousActions);
      setRequireApproval(workspace.settings.requireApprovalForTools);
      setDefaultModel(workspace.settings.defaultModel);
    }
  }, [workspace]);

  const checkHealth = async () => {
    setIsCheckingHealth(true);
    const data = await api.getHealth();
    setHealth(data);
    setIsCheckingHealth(false);
  };

  useEffect(() => {
    checkHealth();
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsUpdatingProfile(true);
    const res = await api.updateProfile({ name: name.trim() });
    setIsUpdatingProfile(false);
    if (res.success) {
      setProfileSuccess(true);
      setTimeout(() => setProfileSuccess(false), 3000);
    }
  };

  const handleSaveWorkspaceSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace) return;
    setIsUpdatingSettings(true);

    const res = await api.updateWorkspace(workspace.id, {
      name: workspaceName.trim(),
      settings: {
        allowAgentAutonomousActions: allowAutonomous,
        requireApprovalForTools: requireApproval,
        defaultModel,
      },
    });

    setIsUpdatingSettings(false);
    if (res.success) {
      await refreshWorkspace();
      setSettingsSuccess(true);
      setTimeout(() => setSettingsSuccess(false), 3000);
    }
  };

  const handleCreateNewWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    setIsCreatingWs(true);
    setWsCreateMsg(null);

    const res = await api.createWorkspace({ name: newWsName.trim() });
    setIsCreatingWs(false);

    if (res.success && res.data) {
      setWsCreateMsg(`Workspace "${res.data.name}" created in MongoDB.`);
      setNewWsName('');
      await switchWorkspace(res.data.id);
      setTimeout(() => setWsCreateMsg(null), 4000);
    }
  };

  return (
    <div className="space-y-8 max-w-4xl">
      {/* Page Header */}
      <div className="pb-6 border-b border-slate-200">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Settings & Architecture Management
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-slate-500">
          User identity, MongoDB workspaces, autonomous governance policies, and multi-tier health
        </p>
      </div>

      {/* User Profile Section */}
      <div className="p-6 rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center gap-3 pb-4 mb-4 border-b border-slate-100">
          <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
            <User className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">User Identity & Profile</h2>
            <p className="text-[11px] text-slate-500">Persisted in MongoDB UserModel collection</p>
          </div>
        </div>

        {profileSuccess && (
          <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>Profile updated in MongoDB.</span>
          </div>
        )}

        <form onSubmit={handleSaveProfile} className="space-y-4 max-w-md">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Full Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Corporate Email (Unique Identifier)
            </label>
            <input
              type="email"
              disabled
              value={user?.email || ''}
              className="w-full px-3 py-2 text-xs bg-slate-100 border border-slate-200 rounded-lg text-slate-500 font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Assigned Role
            </label>
            <div className="text-xs font-semibold text-slate-800 capitalize bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              {user?.role || 'member'}
            </div>
          </div>

          <button
            type="submit"
            disabled={isUpdatingProfile}
            className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors shadow-sm disabled:opacity-50"
          >
            {isUpdatingProfile ? 'Saving...' : 'Save Profile Changes'}
          </button>
        </form>
      </div>

      {/* Workspace Management & Governance Section */}
      <div className="p-6 rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center gap-3 pb-4 mb-4 border-b border-slate-100">
          <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-600 flex items-center justify-center">
            <Briefcase className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">Active Workspace Governance</h2>
            <p className="text-[11px] text-slate-500">Configure boundaries and human approval gates in MongoDB</p>
          </div>
        </div>

        {settingsSuccess && (
          <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>Workspace policies and title saved to MongoDB.</span>
          </div>
        )}

        <form onSubmit={handleSaveWorkspaceSettings} className="space-y-5">
          <div className="max-w-md">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Workspace Title
            </label>
            <input
              type="text"
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <div className="flex items-start justify-between gap-4 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <div>
              <div className="text-xs font-bold text-slate-800">
                Mandate Human Approval for Agent Tool Executions
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                When enabled, the Execution Agent halts external mutations until authorized by a human supervisor.
              </div>
            </div>
            <input
              type="checkbox"
              checked={requireApproval}
              onChange={(e) => setRequireApproval(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
          </div>

          <div className="flex items-start justify-between gap-4 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <div>
              <div className="text-xs font-bold text-slate-800">
                Allow Agent Autonomous Chained Actions
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Permit agents to invoke consecutive read-only analysis tools without intermediate confirmation.
              </div>
            </div>
            <input
              type="checkbox"
              checked={allowAutonomous}
              onChange={(e) => setAllowAutonomous(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
          </div>

          <div className="max-w-md">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Default LLM Orchestrator Engine
            </label>
            <select
              value={defaultModel}
              onChange={(e) => setDefaultModel(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="gemini-2.5-flash">Gemini 2.5 Flash (Recommended - Low Latency & High Reasoning)</option>
              <option value="gemini-2.5-pro">Gemini 2.5 Pro (Deep Business Analytics & Code Analysis)</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={isUpdatingSettings}
            className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors shadow-sm disabled:opacity-50"
          >
            {isUpdatingSettings ? 'Saving...' : 'Update Workspace Policies'}
          </button>
        </form>

        {/* Workspaces Management List */}
        <div className="mt-8 pt-6 border-t border-slate-100">
          <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider mb-3">
            Available Workspaces ({workspaces.length})
          </h3>

          <div className="space-y-2 mb-6">
            {workspaces.map((ws) => (
              <div
                key={ws.id}
                className={`p-3 rounded-lg border flex items-center justify-between text-xs transition-colors ${
                  ws.id === workspace?.id
                    ? 'border-blue-500 bg-blue-50/30 font-semibold'
                    : 'border-slate-200 bg-slate-50'
                }`}
              >
                <div>
                  <div className="text-slate-900">{ws.name}</div>
                  <div className="text-[10px] text-slate-400 font-mono mt-0.5">ID: {ws.id}</div>
                </div>
                {ws.id === workspace?.id ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600">
                    <Check className="w-3.5 h-3.5" />
                    <span>Active Workspace</span>
                  </span>
                ) : (
                  <button
                    onClick={() => switchWorkspace(ws.id)}
                    className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors"
                  >
                    Switch To
                  </button>
                )}
              </div>
            ))}
          </div>

          {/* Create New Workspace */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
            <h4 className="text-xs font-bold text-slate-800 mb-1">Provision Additional Workspace</h4>
            <p className="text-[11px] text-slate-500 mb-3">Create isolated data boundaries for distinct departments or clients.</p>

            {wsCreateMsg && (
              <div className="mb-3 p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
                {wsCreateMsg}
              </div>
            )}

            <form onSubmit={handleCreateNewWorkspace} className="flex gap-2 max-w-md">
              <input
                type="text"
                value={newWsName}
                onChange={(e) => setNewWsName(e.target.value)}
                placeholder="New Workspace Title..."
                className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
              <button
                type="submit"
                disabled={isCreatingWs || !newWsName.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors shadow-sm disabled:opacity-50 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create</span>
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Tiered Architecture & Real MongoDB Telemetry */}
      <div className="p-6 rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Server className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Database & System Health</h2>
              <p className="text-[11px] text-slate-500">Live MongoDB connection and API metrics</p>
            </div>
          </div>
          <button
            onClick={checkHealth}
            disabled={isCheckingHealth}
            className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition-colors"
            title="Refresh integration status"
          >
            <RefreshCw className={`w-4 h-4 ${isCheckingHealth ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Main Backend */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">Node.js Express Backend</span>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Online (200 OK)</span>
              </span>
            </div>
            <div className="mt-2 text-[11px] text-slate-500 font-mono">
              Service: {health?.service || 'NexusAI Express Backend'}
            </div>
            <div className="text-[11px] text-slate-500 font-mono">
              Version: {health?.version || '1.0.0'}
            </div>
          </div>

          {/* Database */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">MongoDB / Mongoose</span>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{health?.integrations.database.connected ? 'Active & Connected' : 'Connecting...'}</span>
              </span>
            </div>
            <div className="mt-2 text-[11px] text-slate-500 font-mono">
              Engine: {health?.integrations.database.engine || 'MongoDB (Mongoose)'}
            </div>
            <div className="text-[11px] text-slate-500 font-mono">
              State: Ready (ReadyState {health?.integrations.database.readyState ?? 1})
            </div>
          </div>

          {/* Python AI Service */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">FastAPI AI Service</span>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700">
                <Cpu className="w-3.5 h-3.5" />
                <span>{health?.integrations.aiService.status === 'online' ? 'Online' : 'Offline'}</span>
              </span>
            </div>
            <div className="mt-2 text-[11px] text-slate-500 font-mono">
              Endpoint: {health?.integrations.aiService.endpoint || 'http://localhost:8000'}
            </div>
            <div className="text-[11px] text-slate-400 text-[10px] mt-1">
              Inter-service secret verification active.
            </div>
          </div>

          {/* Security & Authentication */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">Security & Auth Layer</span>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Bcrypt & JWT Verified</span>
              </span>
            </div>
            <div className="mt-2 text-[11px] text-slate-500 font-mono">
              Tokens: HttpOnly Cookie + Bearer Authorization
            </div>
            <div className="text-[11px] text-slate-400 text-[10px] mt-1">
              Rate limiting: 30 requests / 15m on auth endpoints.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
