import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../api/client.ts';
import {
  Send,
  Plus,
  Trash2,
  Bot,
  User as UserIcon,
  Cpu,
  AlertCircle,
  MessageSquare,
  Sparkles,
  BookOpen,
  FileText,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  ExternalLink,
  Layers,
  CheckCircle,
  GitBranch,
  Wrench,
} from 'lucide-react';
import { Conversation, Message, Agent } from '../types/index.ts';

const STARTER_PROMPTS = [
  'Summarize my uploaded documents.',
  'What are the most important business insights?',
  'Compare the information in my documents.',
  'Explain the key operational risks.',
  'Find information about a specific business topic.',
];

export const AIAssistantPage: React.FC = () => {
  const { workspace } = useAuth();
  const [searchParams] = useSearchParams();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState<string>('agent_research_01');

  // Mode Selector: 'general' | 'knowledge' | 'orchestrated'
  const [chatMode, setChatMode] = useState<'general' | 'knowledge' | 'orchestrated'>('knowledge');

  const [inputContent, setInputContent] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedMessage, setLastFailedMessage] = useState<string | null>(null);

  // Expanded citations map (messageId -> boolean)
  const [expandedSources, setExpandedSources] = useState<Record<string, boolean>>({});

  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Load conversations and agents
  useEffect(() => {
    async function initAssistant() {
      if (!workspace) return;
      setIsLoading(true);

      const [convRes, agentRes] = await Promise.all([
        api.listConversations(workspace.id),
        api.listAgents(),
      ]);

      if (agentRes.success && agentRes.data) {
        setAgents(agentRes.data);
      }

      if (convRes.success && convRes.data) {
        setConversations(convRes.data);

        const targetId = searchParams.get('id');
        if (targetId) {
          const found = convRes.data.find((c) => c.id === targetId);
          if (found) {
            setSelectedConversation(found);
            setIsLoading(false);
            return;
          }
        }

        if (convRes.data.length > 0) {
          setSelectedConversation(convRes.data[0]);
        }
      }

      setIsLoading(false);
    }

    initAssistant();
  }, [workspace]);

  // Load messages when selectedConversation ID changes
  useEffect(() => {
    let cancelled = false;
    async function loadMessages() {
      if (!selectedConversation?.id) {
        setMessages([]);
        return;
      }

      const res = await api.listMessages(selectedConversation.id);
      if (!cancelled && res.success && res.data) {
        setMessages((prev) => {
          const merged = new Map<string, Message>();
          for (const m of res.data!) merged.set(m.id, m);
          for (const m of prev) {
            if (m.conversationId === selectedConversation.id && !merged.has(m.id)) {
              merged.set(m.id, m);
            }
          }
          return Array.from(merged.values());
        });
      }
    }

    loadMessages();
    return () => {
      cancelled = true;
    };
  }, [selectedConversation?.id]);

  // Scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending]);

  const handleCreateConversation = async () => {
    if (!workspace) return;
    setError(null);

    const activeAgent = agents.find((a) => a.agentId === selectedAgentId);
    const res = await api.createConversation({
      workspaceId: workspace.id,
      title: `Discussion with ${activeAgent?.name || 'Agent'}`,
      agentId: selectedAgentId,
    });

    if (res.success && res.data) {
      setConversations((prev) => [res.data!, ...prev.filter((c) => c.id !== res.data!.id)]);
      setSelectedConversation(res.data);
    } else {
      setError(res.error?.message || 'Failed to create conversation');
    }
  };

  const handleDeleteConversation = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const res = await api.deleteConversation(id);
    if (res.success) {
      const remaining = conversations.filter((c) => c.id !== id);
      setConversations(remaining);
      if (selectedConversation?.id === id) {
        setSelectedConversation(remaining[0] || null);
      }
    }
  };

  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend || inputContent).trim();
    if (!text || isSending) return;

    setError(null);
    setLastFailedMessage(null);

    let activeConv = selectedConversation;
    if (!activeConv && workspace) {
      const createRes = await api.createConversation({
        workspaceId: workspace.id,
        title: text.slice(0, 30),
        agentId: selectedAgentId,
      });
      if (createRes.success && createRes.data) {
        activeConv = createRes.data;
        setConversations((prev) => [
          createRes.data!,
          ...prev.filter((c) => c.id !== createRes.data!.id),
        ]);
        setSelectedConversation(createRes.data);
      } else {
        setError('Failed to initiate conversation session.');
        return;
      }
    }

    if (!activeConv) return;

    setInputContent('');
    setIsSending(true);

    const res = await api.sendMessage(activeConv.id, {
      content: text,
      agentId: selectedAgentId,
      mode: chatMode,
    });

    setIsSending(false);

    if (res.success && res.data) {
      const responseData = res.data;
      setMessages((prev) => {
        const merged = new Map<string, Message>();
        for (const m of prev) merged.set(m.id, m);
        merged.set(responseData.userMessage.id, responseData.userMessage);
        merged.set(responseData.assistantMessage.id, responseData.assistantMessage);
        return Array.from(merged.values());
      });
      setConversations((prev) =>
        prev.map((c) =>
          c.id === activeConv!.id
            ? { ...c, messageCount: c.messageCount + 2, title: responseData.conversation.title }
            : c
        )
      );
    } else {
      setError(res.error?.message || 'Failed to dispatch message to Gemini AI agent.');
      setLastFailedMessage(text);
    }
  };

  const toggleSourceExpansion = (messageId: string) => {
    setExpandedSources((prev) => ({
      ...prev,
      [messageId]: !prev[messageId],
    }));
  };

  // Render markdown text formatting
  const renderFormattedContent = (content: string) => {
    const lines = content.split('\n');
    return lines.map((line, idx) => {
      // Bold rendering
      const parts = line.split(/(\*\*.*?\*\*)/g);
      const formattedLine = parts.map((part, pIdx) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return <strong key={pIdx} className="font-semibold text-slate-900">{part.slice(2, -2)}</strong>;
        }
        return part;
      });

      // Bullet line
      if (line.trim().startsWith('- ') || line.trim().startsWith('* ')) {
        return (
          <div key={idx} className="flex items-start gap-2 ml-2 my-1">
            <span className="text-blue-500 font-bold">•</span>
            <span>{formattedLine}</span>
          </div>
        );
      }

      // Header line
      if (line.startsWith('### ')) {
        return (
          <div key={idx} className="font-bold text-slate-900 text-sm mt-3 mb-1">
            {line.replace('### ', '')}
          </div>
        );
      }

      // Empty line break
      if (!line.trim()) {
        return <div key={idx} className="h-2" />;
      }

      return (
        <div key={idx} className="leading-relaxed">
          {formattedLine}
        </div>
      );
    });
  };

  return (
    <div className="h-[calc(100vh-8.5rem)] flex flex-col rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
      <div className="flex-1 flex overflow-hidden">
        {/* Conversation Sidebar */}
        <div className="w-64 sm:w-72 border-r border-slate-200 bg-[#F8FAFC] flex flex-col shrink-0">
          <div className="p-3 border-b border-slate-200 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-800">Sessions Ledger</span>
            <button
              onClick={handleCreateConversation}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {conversations.length > 0 ? (
              conversations.map((conv) => {
                const isSelected = selectedConversation?.id === conv.id;
                return (
                  <div
                    key={conv.id}
                    onClick={() => setSelectedConversation(conv)}
                    className={`group flex items-center justify-between p-2.5 rounded-lg text-xs cursor-pointer transition-all ${
                      isSelected
                        ? 'bg-white text-slate-900 font-semibold shadow-xs border border-slate-200'
                        : 'text-slate-600 hover:bg-slate-200/50 hover:text-slate-900'
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <div className="truncate">{conv.title}</div>
                      <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                        {conv.messageCount} msg{conv.messageCount === 1 ? '' : 's'} ·{' '}
                        {new Date(conv.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                    <button
                      onClick={(e) => handleDeleteConversation(conv.id, e)}
                      className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-red-600 rounded transition-opacity"
                      title="Delete conversation"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            ) : (
              <div className="py-8 px-4 text-center text-xs text-slate-400">
                No active conversations. Click "New" to start.
              </div>
            )}
          </div>

          {/* Architecture Status Badge */}
          <div className="p-3 border-t border-slate-200 text-[11px] text-slate-500 bg-white">
            <div className="flex items-center gap-1.5 font-semibold text-slate-700">
              <Cpu className="w-3.5 h-3.5 text-blue-600" />
              <span>Multi-Agent RAG Engine</span>
            </div>
            <p className="mt-1 text-[10px] text-slate-400 leading-tight">
              Gemini AI + ChromaDB vector RAG + LangGraph multi-agent orchestration.
            </p>
          </div>
        </div>

        {/* Main Chat Area */}
        <div className="flex-1 flex flex-col bg-white overflow-hidden">
          {/* Header with Mode Selector and Agent Select */}
          <div className="p-3 sm:px-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-white">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-blue-50 text-blue-600">
                <Bot className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-900 truncate">
                  {selectedConversation?.title || 'NexusAI Assistant'}
                </div>
                <div className="text-[10px] text-slate-400">
                  {selectedConversation?.id ? `ID: ${selectedConversation.id}` : 'Select a session or send a prompt'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {/* Mode Selector */}
              <div className="inline-flex p-0.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setChatMode('knowledge')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md transition-all ${
                    chatMode === 'knowledge'
                      ? 'bg-white text-teal-700 shadow-xs font-bold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Retrieves relevant workspace documents with exact citations"
                >
                  <BookOpen className="w-3.5 h-3.5 text-teal-600" />
                  <span>Knowledge Base Mode</span>
                </button>
                <button
                  type="button"
                  onClick={() => setChatMode('general')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md transition-all ${
                    chatMode === 'general'
                      ? 'bg-white text-blue-700 shadow-xs font-bold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Direct reasoning across general business topics"
                >
                  <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                  <span>General AI Mode</span>
                </button>
                <button
                  type="button"
                  onClick={() => setChatMode('orchestrated')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md transition-all ${
                    chatMode === 'orchestrated'
                      ? 'bg-white text-indigo-700 shadow-xs font-bold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Coordinates Planner, Research, Data Analyst, Report, and Reviewer via LangGraph"
                >
                  <GitBranch className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Multi-Agent Mode</span>
                </button>
              </div>

              {/* Agent Selector */}
              <select
                value={selectedAgentId}
                onChange={(e) => setSelectedAgentId(e.target.value)}
                className="px-2.5 py-1 text-xs border border-slate-200 rounded-lg bg-white font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {agents.map((agent) => (
                  <option key={agent.agentId} value={agent.agentId}>
                    {agent.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Messages Stream */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
            {messages.length === 0 ? (
              <div className="max-w-xl mx-auto py-12 text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto shadow-xs border border-blue-100">
                  <Sparkles className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    NexusAI Business Intelligence Assistant
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
                    {chatMode === 'orchestrated'
                      ? 'Run complex multi-step business requests across Planner, Research, Data Analyst, Report, and Reviewer agents via LangGraph.'
                      : chatMode === 'knowledge'
                      ? 'Ask questions grounded directly in your uploaded workspace documents. Responses include verifiable source citations.'
                      : 'Engage in autonomous strategic reasoning, financial analysis, and operational planning.'}
                  </p>
                </div>

                {/* Starter Prompts */}
                <div className="pt-4 text-left">
                  <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2 text-center">
                    Suggested Inquiries
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {STARTER_PROMPTS.map((prompt, i) => (
                      <button
                        key={i}
                        onClick={() => handleSendMessage(prompt)}
                        className="p-3 text-left rounded-xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 text-xs text-slate-700 hover:text-blue-900 font-medium transition-all shadow-2xs group"
                      >
                        <div className="flex items-center justify-between">
                          <span>{prompt}</span>
                          <span className="opacity-0 group-hover:opacity-100 text-blue-600 transition-opacity">→</span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.sender.type === 'user';
                const hasSources = msg.sources && msg.sources.length > 0;
                const isExpanded = expandedSources[msg.id] || false;

                return (
                  <div key={msg.id} className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}>
                    {!isUser && (
                      <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                        <Bot className="w-4 h-4" />
                      </div>
                    )}

                    <div className={`max-w-[85%] sm:max-w-2xl space-y-2`}>
                      <div
                        className={`p-4 rounded-2xl text-xs ${
                          isUser
                            ? 'bg-blue-600 text-white rounded-br-none shadow-xs'
                            : 'bg-slate-50 border border-slate-200 text-slate-800 rounded-bl-none shadow-xs'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5 opacity-80 text-[10px]">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold">{msg.sender.name}</span>
                            {!isUser && msg.mode && (
                              <span
                                className={`px-1.5 py-0.2 rounded text-[9px] font-semibold uppercase tracking-wide ${
                                  msg.mode === 'orchestrated'
                                    ? 'bg-indigo-100 text-indigo-800'
                                    : msg.mode === 'knowledge'
                                    ? 'bg-teal-100 text-teal-800'
                                    : 'bg-blue-100 text-blue-800'
                                }`}
                              >
                                {msg.mode === 'orchestrated'
                                  ? 'Multi-Agent LangGraph'
                                  : msg.mode === 'knowledge'
                                  ? 'Knowledge Base'
                                  : 'General AI'}
                              </span>
                            )}
                          </div>
                          <span className="font-mono">
                            {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>

                        <div className="text-xs leading-relaxed">
                          {renderFormattedContent(msg.content)}
                        </div>
                      </div>

                      {/* LangGraph Orchestration Summary Banner */}
                      {!isUser && msg.toolInvocations && msg.toolInvocations.length > 0 && msg.toolInvocations[0]?.executionId && (
                        <div className="px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50/50 text-[11px] text-indigo-900 flex flex-wrap items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 font-semibold">
                            <GitBranch className="w-3.5 h-3.5 text-indigo-600" />
                            <span>
                              Agents: {(msg.toolInvocations[0].selectedAgents || []).join(' → ')}
                            </span>
                          </span>
                          <span className="font-mono text-[10px] flex items-center gap-1 text-indigo-700">
                            <Wrench className="w-3 h-3" />
                            {(msg.toolInvocations[0].toolCalls || []).length} tools · Run {msg.toolInvocations[0].executionId}
                          </span>
                        </div>
                      )}

                      {/* Source Citations Drawer for Grounded Knowledge Mode */}
                      {!isUser && hasSources && (
                        <div className="rounded-xl border border-teal-200 bg-teal-50/40 overflow-hidden text-xs">
                          <button
                            type="button"
                            onClick={() => toggleSourceExpansion(msg.id)}
                            className="w-full px-3 py-2 flex items-center justify-between text-teal-800 hover:bg-teal-50 transition-colors font-semibold text-[11px]"
                          >
                            <span className="flex items-center gap-1.5">
                              <BookOpen className="w-3.5 h-3.5 text-teal-600" />
                              <span>Grounded Evidence Citations ({msg.sources?.length})</span>
                            </span>
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5 text-teal-600" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-teal-600" />
                            )}
                          </button>

                          {isExpanded && (
                            <div className="p-3 space-y-2 border-t border-teal-200/60 bg-white/70">
                              {msg.sources?.map((src, sIdx) => (
                                <div
                                  key={sIdx}
                                  className="p-2.5 rounded-lg border border-teal-100 bg-white text-[11px] space-y-1 shadow-2xs"
                                >
                                  <div className="flex items-center justify-between font-semibold text-slate-800">
                                    <span className="flex items-center gap-1.5 truncate">
                                      <FileText className="w-3 h-3 text-teal-600 shrink-0" />
                                      {src.filename || src.documentTitle || 'Document Source'}
                                      {src.pageNumber && (
                                        <span className="text-teal-700 font-normal">Page {src.pageNumber}</span>
                                      )}
                                    </span>
                                    {src.relevanceScore !== undefined && (
                                      <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-teal-50 text-teal-700 border border-teal-200">
                                        {src.relevanceScore}% match
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-slate-600 font-mono text-[10px] leading-relaxed line-clamp-3">
                                    {src.excerpt || src.snippet}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {isUser && (
                      <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0 shadow-xs">
                        <UserIcon className="w-4 h-4" />
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {/* Typing / Sending Animated State */}
            {isSending && (
              <div className="flex gap-3 justify-start items-center">
                <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
                  <Bot className="w-4 h-4 animate-pulse" />
                </div>
                <div className="p-3.5 rounded-2xl rounded-bl-none bg-slate-50 border border-slate-200 text-slate-500 text-xs flex items-center gap-2">
                  <div className="flex gap-1">
                    <span className="w-2 h-2 rounded-full bg-blue-600 animate-bounce" style={{ animationDelay: '0ms' }} />
                    <span className="w-2 h-2 rounded-full bg-blue-600 animate-bounce" style={{ animationDelay: '150ms' }} />
                    <span className="w-2 h-2 rounded-full bg-blue-600 animate-bounce" style={{ animationDelay: '300ms' }} />
                  </div>
                  <span className="text-[11px] font-medium text-slate-600">
                    {chatMode === 'orchestrated'
                      ? 'Orchestrating Planner, Research, Data Analyst, Report & Reviewer agents via LangGraph...'
                      : chatMode === 'knowledge'
                      ? 'Querying ChromaDB vector index & formulating grounded answer...'
                      : 'Gemini reasoning in progress...'}
                  </span>
                </div>
              </div>
            )}

            {/* Error Banner with Retry */}
            {error && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start justify-between gap-3 shadow-xs">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">Inference Notice</div>
                    <div className="mt-0.5 leading-relaxed">{error}</div>
                  </div>
                </div>
                {lastFailedMessage && (
                  <button
                    onClick={() => handleSendMessage(lastFailedMessage)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-red-100 hover:bg-red-200 text-red-800 transition-colors shrink-0"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Retry</span>
                  </button>
                )}
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Chat Input Bar */}
          <div className="p-3 sm:p-4 border-t border-slate-200 bg-white">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="flex items-center gap-2"
            >
              <div className="relative flex-1">
                <input
                  type="text"
                  value={inputContent}
                  onChange={(e) => setInputContent(e.target.value)}
                  placeholder={
                    chatMode === 'orchestrated'
                      ? 'Submit a complex analytical or reporting request for multi-agent orchestration...'
                      : chatMode === 'knowledge'
                      ? 'Ask questions about your uploaded documents...'
                      : 'Ask anything about business intelligence, metrics, or workflows...'
                  }
                  disabled={isSending}
                  className="w-full pl-4 pr-12 py-2.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent transition-all disabled:opacity-50"
                />
              </div>

              <button
                type="submit"
                disabled={isSending || !inputContent.trim()}
                className="inline-flex items-center justify-center p-2.5 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:opacity-40 text-white rounded-xl shadow-xs transition-all"
                title="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
