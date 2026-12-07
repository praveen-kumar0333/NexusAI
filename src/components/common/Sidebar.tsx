import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  LayoutDashboard,
  Bot,
  Database,
  Cpu,
  Workflow as WorkflowIcon,
  FileText,
  Settings,
  LogOut,
  Layers,
  ChevronRight,
  Briefcase,
  ShieldCheck,
} from 'lucide-react';

const NAV_ITEMS = [
  { name: 'Overview', path: '/app/overview', icon: LayoutDashboard },
  { name: 'AI Assistant', path: '/app/assistant', icon: Bot },
  { name: 'Knowledge Base', path: '/app/knowledge', icon: Database },
  { name: 'AI Agents', path: '/app/agents', icon: Cpu },
  { name: 'Workflows', path: '/app/workflows', icon: WorkflowIcon },
  { name: 'Approvals', path: '/app/approvals', icon: ShieldCheck },
  { name: 'Reports', path: '/app/reports', icon: FileText },
  { name: 'Settings', path: '/app/settings', icon: Settings },
];

export const Sidebar: React.FC<{ isMobileOpen?: boolean; onCloseMobile?: () => void }> = ({
  isMobileOpen = false,
  onCloseMobile,
}) => {
  const { user, workspace, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 bg-slate-900/60 z-40 md:hidden backdrop-blur-sm"
          onClick={onCloseMobile}
        />
      )}

      <aside
        className={`fixed top-0 bottom-0 left-0 z-50 w-64 bg-[#101828] text-slate-300 flex flex-col border-r border-slate-800 transition-transform duration-200 ease-in-out md:translate-x-0 ${
          isMobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand & Workspace Zone */}
        <div className="p-5 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold shadow-sm">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <div className="text-white font-bold text-base tracking-tight leading-none">NexusAI</div>
              <div className="text-[11px] text-slate-400 font-mono tracking-wider mt-1 uppercase">Autonomous BI</div>
            </div>
          </div>

          {/* Active Workspace Label */}
          <div className="mt-4 p-2.5 rounded-lg bg-slate-900/80 border border-slate-800/80 flex items-center gap-2 min-w-0">
            <Briefcase className="w-3.5 h-3.5 text-teal-400 shrink-0" />
            <span className="text-xs text-white font-medium truncate">
              {workspace?.name || 'Default Workspace'}
            </span>
          </div>
        </div>

        {/* Navigation Menu */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                onClick={onCloseMobile}
                className={({ isActive }) =>
                  `flex items-center justify-between px-3 py-2.5 text-xs font-medium rounded-lg transition-colors group ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <div className="flex items-center gap-3">
                      <Icon
                        className={`w-4 h-4 transition-colors ${
                          isActive ? 'text-white' : 'text-slate-400 group-hover:text-slate-200'
                        }`}
                      />
                      <span>{item.name}</span>
                    </div>
                    {isActive && <ChevronRight className="w-3.5 h-3.5 text-blue-200" />}
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* User Footer & Logout */}
        <div className="p-3 border-t border-slate-800">
          <div className="p-2.5 rounded-lg bg-slate-900/50 flex items-center justify-between">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-xs font-semibold text-white shrink-0">
                {user?.name ? user.name.slice(0, 1).toUpperCase() : 'U'}
              </div>
              <div className="min-w-0">
                <div className="text-xs text-white font-medium truncate">{user?.name || 'User'}</div>
                <div className="text-[10px] text-slate-400 truncate">{user?.email || 'user@nexusai.io'}</div>
              </div>
            </div>
            <button
              onClick={handleLogout}
              title="Sign Out"
              className="p-1.5 rounded-md text-slate-400 hover:text-red-400 hover:bg-slate-800 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
