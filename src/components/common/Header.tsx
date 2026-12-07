import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.tsx';
import { ArrowRight, Layers } from 'lucide-react';

export const Header: React.FC = () => {
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-8 px-6 py-4">
        {/* Zone 1: Brand title */}
        <Link to="/" className="flex items-center gap-2.5 text-slate-900 font-bold text-lg tracking-tight whitespace-nowrap shrink-0">
          <div className="w-8 h-8 rounded-lg bg-[#101828] text-white flex items-center justify-center font-bold shadow-sm">
            <Layers className="w-4 h-4 text-blue-400" />
          </div>
          <span>NexusAI</span>
        </Link>

        {/* Zone 2: Navigation links */}
        <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-600">
          <a href="#capabilities" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">Capabilities</a>
          <a href="#agents" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">Autonomous Agents</a>
          <a href="#architecture" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">Enterprise Architecture</a>
          <a href="#security" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">Security & Governance</a>
        </nav>

        {/* Zone 3: Primary action */}
        <div className="flex items-center gap-4 shrink-0">
          {isAuthenticated ? (
            <button
              onClick={() => navigate('/app/overview')}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#101828] hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 shadow-sm"
            >
              <span>Go to Workspace</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <div className="flex items-center gap-3">
              <Link
                to="/login"
                className="px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                Sign In
              </Link>
              <Link
                to="/register"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 shadow-sm"
              >
                <span>Get Started</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
