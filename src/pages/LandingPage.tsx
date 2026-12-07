import React from 'react';
import { Link } from 'react-router-dom';
import { Header } from '../components/common/Header.tsx';
import {
  ArrowRight,
  ShieldCheck,
  Bot,
  Database,
  GitBranch,
  Workflow,
  Cpu,
  Layers,
  ChevronRight,
} from 'lucide-react';

export const LandingPage: React.FC = () => {
  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#1E293B] flex flex-col selection:bg-blue-600 selection:text-white">
      <Header />

      {/* Hero Section */}
      <section className="relative pt-16 pb-20 md:pt-24 md:pb-32 overflow-hidden border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6">
          <div className="max-w-3xl">
            {/* Unboxed Metadata Kicker */}
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 tracking-wide uppercase mb-4">
              <span>Enterprise Autonomous Intelligence</span>
              <span aria-hidden="true">·</span>
              <span>LangGraph Multi-Agent Orchestration</span>
              <span aria-hidden="true">·</span>
              <span>ChromaDB RAG & Governance</span>
            </div>

            <h1 className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight text-slate-900 leading-[1.1] text-balance">
              Autonomous business intelligence with multi-agent orchestration.
            </h1>

            <p className="mt-6 text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">
              NexusAI connects your enterprise data silos, extracts vector intelligence from corporate documents, and delegates mission-critical operations to autonomous AI agents with mandatory human-in-the-loop oversight.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link
                to="/register"
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors shadow-sm"
              >
                <span>Get Started Now</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/login"
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors"
              >
                <span>Sign In with Demo Account</span>
              </Link>
            </div>

            {/* Quiet Trust Bar */}
            <div className="mt-12 pt-8 border-t border-slate-200 flex flex-wrap items-center gap-6 text-xs text-slate-500 font-medium">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-teal-600" />
                <span>Zero Hallucinated Metrics</span>
              </div>
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-blue-600" />
                <span>LangGraph & FastAPI AI Service</span>
              </div>
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-indigo-600" />
                <span>ChromaDB Vector Retrieval</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Feature Highlights Section */}
      <section id="capabilities" className="py-20 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6">
          <div className="max-w-2xl mb-14">
            <h2 className="text-xs font-semibold text-blue-600 tracking-wider uppercase">
              Core Capabilities
            </h2>
            <h3 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Built for production workloads, not static prototypes.
            </h3>
            <p className="mt-3 text-sm text-slate-600 leading-relaxed">
              Every workflow, conversation ledger, and document index is persisted via authentic Express routes and modular data models ready for large-scale enterprise execution.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {/* Card 1 */}
            <div className="p-6 rounded-xl border border-slate-200 bg-[#F8FAFC] flex flex-col justify-between">
              <div>
                <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center mb-5">
                  <Database className="w-5 h-5" />
                </div>
                <h4 className="text-lg font-bold text-slate-900">Knowledge Base & RAG</h4>
                <p className="mt-2 text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Upload corporate PDFs and TXT files. Documents are parsed, chunked, and queued for semantic vector retrieval with ChromaDB integration hooks.
                </p>
              </div>
              <div className="mt-6 pt-4 border-t border-slate-200/80 text-xs text-slate-500 font-mono">
                Formats: PDF · TXT · Markdown
              </div>
            </div>

            {/* Card 2 */}
            <div className="p-6 rounded-xl border border-slate-200 bg-[#F8FAFC] flex flex-col justify-between">
              <div>
                <div className="w-10 h-10 rounded-lg bg-teal-50 text-teal-600 flex items-center justify-center mb-5">
                  <Cpu className="w-5 h-5" />
                </div>
                <h4 className="text-lg font-bold text-slate-900">Specialized AI Agents</h4>
                <p className="mt-2 text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Delegated execution across Planner, Research, Data Analyst, Report, and Reviewer Agents. Inspect tool calls, checkpoints, and outputs live.
                </p>
              </div>
              <div className="mt-6 pt-4 border-t border-slate-200/80 text-xs text-slate-500 font-mono">
                Orchestration: LangGraph Stateful Collective
              </div>
            </div>

            {/* Card 3 */}
            <div className="p-6 rounded-xl border border-slate-200 bg-[#F8FAFC] flex flex-col justify-between">
              <div>
                <div className="w-10 h-10 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center mb-5">
                  <Workflow className="w-5 h-5" />
                </div>
                <h4 className="text-lg font-bold text-slate-900">Workflow Automation & Approvals</h4>
                <p className="mt-2 text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Orchestrate sequential multi-stage pipelines. Sensitive agent actions pause and mandate human approval before tool dispatch and data mutation.
                </p>
              </div>
              <div className="mt-6 pt-4 border-t border-slate-200/80 text-xs text-slate-500 font-mono">
                Governance: Human-In-The-Loop Guard
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Agents Spotlight */}
      <section id="agents" className="py-20 bg-[#F8FAFC] border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6">
          <div className="max-w-2xl mb-12">
            <h2 className="text-xs font-semibold text-blue-600 tracking-wider uppercase">
              Autonomous Agent Collective
            </h2>
            <h3 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Four specialized agents engineered for autonomous delegation.
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              {
                name: 'Research Agent',
                role: 'Knowledge Extraction',
                desc: 'Searches knowledge base collections, analyzes document excerpts, and prepares synthesized briefing summaries.',
                icon: Bot,
              },
              {
                name: 'Data Analyst Agent',
                role: 'Quantitative Modeling',
                desc: 'Parses tabular numbers, computes operational KPIs, surfaces statistical variances, and identifies anomalies.',
                icon: Layers,
              },
              {
                name: 'Planning Agent',
                role: 'Strategic Decomposition',
                desc: 'Decomposes complex company objectives into structured stages, resolves prerequisites, and formulates execution DAGs.',
                icon: GitBranch,
              },
              {
                name: 'Execution Agent',
                role: 'Automated Operations',
                desc: 'Dispatches verified tool webhooks and performs external updates under strict human verification controls.',
                icon: ShieldCheck,
              },
            ].map((agent, i) => {
              const Icon = agent.icon;
              return (
                <div key={i} className="p-5 rounded-xl border border-slate-200 bg-white flex flex-col justify-between">
                  <div>
                    <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-800 flex items-center justify-center mb-4">
                      <Icon className="w-4 h-4" />
                    </div>
                    <h4 className="text-sm font-bold text-slate-900">{agent.name}</h4>
                    <div className="text-[11px] text-teal-700 font-medium mt-0.5">{agent.role}</div>
                    <p className="mt-2.5 text-xs text-slate-600 leading-relaxed">{agent.desc}</p>
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400 font-mono">
                    <span>Workspace Scoped</span>
                    <span>Active</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Enterprise Architecture Blueprint */}
      <section id="architecture" className="py-20 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6">
          <div className="max-w-2xl mb-12">
            <h2 className="text-xs font-semibold text-blue-600 tracking-wider uppercase">
              Technical Architecture
            </h2>
            <h3 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Clean separation of concerns across three specialized tiers.
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="p-6 rounded-xl border border-slate-200 bg-slate-50">
              <div className="text-xs font-mono font-semibold text-blue-600 mb-2">TIER 1 · REACT CLIENT</div>
              <h4 className="text-base font-bold text-slate-900">React 19 & Tailwind CSS</h4>
              <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                Responsive single-page application with modular routing, tabular numeral data grids, zero decorative pills, and reactive state management.
              </p>
            </div>
            <div className="p-6 rounded-xl border border-slate-200 bg-slate-50">
              <div className="text-xs font-mono font-semibold text-teal-600 mb-2">TIER 2 · MAIN BACKEND</div>
              <h4 className="text-base font-bold text-slate-900">Node.js Express & MongoDB</h4>
              <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                Modular Express server with JWT authentication, Mongoose relational schemas, centralized error handling, and activity audit logging.
              </p>
            </div>
            <div className="p-6 rounded-xl border border-slate-200 bg-slate-50">
              <div className="text-xs font-mono font-semibold text-indigo-600 mb-2">TIER 3 · AI SERVICE</div>
              <h4 className="text-base font-bold text-slate-900">FastAPI & ChromaDB</h4>
              <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                Asynchronous Python service with Google GenAI SDK integration, LangChain agent abstractions, and vector store retrieval.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-12 bg-white text-slate-500 text-xs">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="font-bold text-slate-900">NexusAI Platform</span>
            <span>·</span>
            <span>Autonomous Business Intelligence & Workflow Automation</span>
          </div>
          <div className="flex items-center gap-6">
            <Link to="/login" className="hover:text-slate-900 transition-colors">Sign In</Link>
            <Link to="/register" className="hover:text-slate-900 transition-colors">Register</Link>
            <a href="#capabilities" className="hover:text-slate-900 transition-colors">Capabilities</a>
          </div>
        </div>
      </footer>
    </div>
  );
};
