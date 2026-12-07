import mongoose from 'mongoose';
import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.ts';
import { verifyWorkspaceAccess } from '../middleware/workspaceAccess.ts';
import { redactSensitive } from '../middleware/errorHandler.ts';
import { ConversationModel } from '../models/Conversation.ts';
import { MessageModel } from '../models/Message.ts';
import { AgentModel } from '../models/Agent.ts';
import { ActivityModel } from '../models/Activity.ts';
import { aiServiceProxy } from '../services/aiServiceProxy.ts';

export async function listConversations(req: AuthenticatedRequest, res: Response) {
  try {
    const workspaceId = (req.query.workspaceId as string) || req.user?.activeWorkspaceId || '';
    const userId = req.user?.id;

    const access = await verifyWorkspaceAccess(workspaceId, userId);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    // Isolate by workspace and user
    const conversations = await ConversationModel.find({
      workspaceId,
      userId,
    }).sort({ updatedAt: -1 });

    const formatted = conversations.map((c) => ({
      id: c._id.toString(),
      workspaceId: c.workspaceId,
      userId: c.userId,
      title: c.title,
      agentId: c.agentId,
      isPinned: c.isPinned,
      messageCount: c.messageCount,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    }));

    return res.json({
      success: true,
      data: formatted,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function createConversation(req: AuthenticatedRequest, res: Response) {
  try {
    const { workspaceId, title, agentId } = req.body;
    const targetWorkspaceId = workspaceId || req.user?.activeWorkspaceId || '';
    const userId = req.user?.id;
    const userName = req.user?.name || 'User';

    const access = await verifyWorkspaceAccess(targetWorkspaceId, userId);
    if (!access.allowed || !userId) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const conversation = await ConversationModel.create({
      workspaceId: targetWorkspaceId,
      userId,
      title: title?.trim() || 'New Discussion',
      agentId: agentId || 'agent_research_01',
      isPinned: false,
      messageCount: 0,
      metadata: {},
    });

    const convId = conversation._id.toString();

    // Log activity in MongoDB
    await ActivityModel.create({
      workspaceId: targetWorkspaceId,
      userId,
      userName,
      actionType: 'conversation_created',
      entityType: 'conversation',
      entityId: convId,
      entityTitle: conversation.title,
      description: `Started new conversation "${conversation.title}"`,
    });

    return res.status(201).json({
      success: true,
      data: {
        id: convId,
        workspaceId: conversation.workspaceId,
        userId: conversation.userId,
        title: conversation.title,
        agentId: conversation.agentId,
        isPinned: conversation.isPinned,
        messageCount: conversation.messageCount,
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function getConversation(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    const userId = req.user?.id;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, error: { message: 'Conversation not found.' } });
    }

    const conversation = await ConversationModel.findById(id);
    if (!conversation) {
      return res.status(404).json({ success: false, error: { message: 'Conversation not found.' } });
    }

    // Ownership check
    if (conversation.userId !== userId) {
      return res.status(403).json({ success: false, error: { message: 'Access denied.' } });
    }

    return res.json({
      success: true,
      data: {
        id: conversation._id.toString(),
        workspaceId: conversation.workspaceId,
        userId: conversation.userId,
        title: conversation.title,
        agentId: conversation.agentId,
        isPinned: conversation.isPinned,
        messageCount: conversation.messageCount,
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function deleteConversation(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    const userId = req.user?.id;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, error: { message: 'Conversation not found.' } });
    }

    const conversation = await ConversationModel.findById(id);
    if (!conversation) {
      return res.status(404).json({ success: false, error: { message: 'Conversation not found.' } });
    }

    if (conversation.userId !== userId) {
      return res.status(403).json({ success: false, error: { message: 'Access denied.' } });
    }

    await ConversationModel.findByIdAndDelete(id);
    // Delete all associated messages in MongoDB
    await MessageModel.deleteMany({ conversationId: id });

    return res.json({
      success: true,
      data: { id, title: conversation.title },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function listMessages(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    const userId = req.user?.id;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, error: { message: 'Conversation not found.' } });
    }

    // Verify conversation access
    const conversation = await ConversationModel.findById(id);
    if (!conversation) {
      return res.status(404).json({ success: false, error: { message: 'Conversation not found.' } });
    }
    if (conversation.userId !== userId) {
      return res.status(403).json({ success: false, error: { message: 'Access denied.' } });
    }

    const messages = await MessageModel.find({ conversationId: id }).sort({ createdAt: 1 });

    const formatted = messages.map((m) => ({
      id: m._id.toString(),
      conversationId: m.conversationId,
      sender: m.sender,
      content: m.content,
      mode: m.mode || 'general',
      sources: m.sources || [],
      toolInvocations: m.toolInvocations,
      tokensEstimated: m.tokensEstimated,
      createdAt: m.createdAt,
    }));

    return res.json({
      success: true,
      data: formatted,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function sendMessage(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    const { content, agentId, mode } = req.body;
    const userId = req.user?.id;
    const userName = req.user?.name || 'User';

    if (!userId) {
      return res.status(401).json({ success: false, error: { message: 'Unauthorized.' } });
    }
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, error: { message: 'Conversation not found.' } });
    }

    const conversation = await ConversationModel.findById(id);
    if (!conversation) {
      return res.status(404).json({ success: false, error: { message: 'Conversation not found.' } });
    }

    if (conversation.userId !== userId) {
      return res.status(403).json({ success: false, error: { message: 'Access denied.' } });
    }

    if (typeof content !== 'string' || !content.trim()) {
      return res.status(400).json({ success: false, error: { message: 'Content cannot be empty.' } });
    }

    const trimmedContent = content.trim();
    const effectiveMode: 'general' | 'knowledge' | 'orchestrated' =
      mode === 'orchestrated' ? 'orchestrated' : mode === 'knowledge' ? 'knowledge' : 'general';

    // 1. Save user message to MongoDB
    const userMessage = await MessageModel.create({
      conversationId: id,
      sender: {
        type: 'user',
        id: userId,
        name: userName,
      },
      content: trimmedContent,
      mode: effectiveMode,
      sources: [],
      toolInvocations: [],
      tokensEstimated: Math.ceil(trimmedContent.length / 4),
    });

    // Update conversation title and count in MongoDB
    if (conversation.title === 'New Discussion' || conversation.title === 'New Conversation') {
      conversation.title = trimmedContent.slice(0, 40) + (trimmedContent.length > 40 ? '...' : '');
    }
    conversation.messageCount += 1;
    conversation.updatedAt = new Date();
    await conversation.save();

    // Log in activity ledger
    await ActivityModel.create({
      workspaceId: conversation.workspaceId,
      userId,
      userName,
      actionType: 'message_sent',
      entityType: 'conversation',
      entityId: id,
      entityTitle: conversation.title,
      description: `Sent message in "${conversation.title}" [${effectiveMode} mode]`,
    });

    // 2. Fetch conversation message history from MongoDB for AI service proxy
    const history = await MessageModel.find({ conversationId: id }).sort({ createdAt: 1 });
    const messagesForAI = history.map((m) => ({
      role: m.sender.type === 'user' ? 'user' : 'model',
      content: m.content,
    }));

    // Find assigned agent
    const targetAgentId = agentId || conversation.agentId || 'agent_research_01';
    let targetAgent = await AgentModel.findOne({ agentId: targetAgentId });
    if (!targetAgent) {
      targetAgent = await AgentModel.findOne();
    }

    let replyText = '';
    let sources: any[] = [];
    let toolInvocations: any[] = [];
    let responderId = targetAgent?.agentId || 'agent_research_01';
    let responderName = targetAgent?.name || 'Research Agent';

    if (effectiveMode === 'orchestrated') {
      const { AgentExecutionModel } = await import('../models/AgentExecution.ts');
      const crypto = await import('crypto');
      const allSpecialists = await AgentModel.find({
        agentId: {
          $in: [
            'agent_planning_01',
            'agent_research_01',
            'agent_analyst_01',
            'agent_report_01',
            'agent_reviewer_01',
          ],
        },
      });
      const enabledAgents = allSpecialists
        .filter((a) => a.enabled !== false && a.status !== 'offline')
        .map((a) => a.agentId);

      const executionId = `exec_${crypto.randomBytes(6).toString('hex')}`;
      const orchResult = await aiServiceProxy.startOrchestration({
        executionId,
        workspaceId: conversation.workspaceId,
        userId,
        request: trimmedContent,
        enabledAgents: enabledAgents.length > 0 ? enabledAgents : undefined,
        asyncMode: false,
      });

      if (!orchResult.success || !orchResult.execution || orchResult.execution.status === 'failed') {
        await MessageModel.findByIdAndDelete(userMessage._id);
        conversation.messageCount = Math.max(0, conversation.messageCount - 1);
        await conversation.save();

        return res.status(503).json({
          success: false,
          error: {
            code: 'ORCHESTRATION_ERROR',
            message:
              orchResult.execution?.error ||
              orchResult.error ||
              'Multi-agent LangGraph orchestration failed.',
          },
        });
      }

      const execSnap = orchResult.execution;
      await AgentExecutionModel.create({
        executionId,
        userId,
        workspaceId: conversation.workspaceId,
        request: trimmedContent,
        plan: execSnap.plan || null,
        selectedAgents: execSnap.selected_agents || [],
        enabledAgents,
        activities: execSnap.activities || [],
        toolCalls: execSnap.tool_calls || [],
        sources: execSnap.sources || [],
        analyticalComputations: execSnap.analytical_computations || {},
        reviewSummary: execSnap.review_summary || null,
        status: execSnap.status || 'completed',
        currentAgent: '',
        stepCount: execSnap.step_count || 0,
        revisionCount: execSnap.revision_count || 0,
        finalResponse: execSnap.final_response || '',
        completedAt: new Date(),
      });

      replyText = execSnap.final_response || 'Multi-agent orchestration completed.';
      sources = execSnap.sources || [];
      toolInvocations = [
        {
          executionId,
          selectedAgents: execSnap.selected_agents || [],
          toolCalls: execSnap.tool_calls || [],
          activities: execSnap.activities || [],
          reviewSummary: execSnap.review_summary || null,
        },
      ];
      responderId = 'langgraph_orchestrator';
      responderName = 'Multi-Agent Orchestrator';
    } else {
      // 3. Dispatch to Python AI Service (real Gemini inference + ChromaDB RAG)
      const aiResult = await aiServiceProxy.sendChatCompletion({
        workspaceId: conversation.workspaceId,
        conversationId: id,
        messages: messagesForAI,
        mode: effectiveMode,
        agentId: targetAgent?.agentId,
      });

      if (!aiResult.success) {
        await MessageModel.findByIdAndDelete(userMessage._id);
        conversation.messageCount = Math.max(0, conversation.messageCount - 1);
        await conversation.save();

        return res.status(503).json({
          success: false,
          error: {
            code: 'AI_SERVICE_ERROR',
            message: aiResult.error || 'Gemini inference failed.',
          },
        });
      }

      replyText = aiResult.text || 'No response generated.';
      sources = aiResult.sources || [];
    }

    // 4. Save assistant message to MongoDB with persistent sources & orchestration metadata
    const assistantMessage = await MessageModel.create({
      conversationId: id,
      sender: {
        type: 'agent',
        id: responderId,
        name: responderName,
      },
      content: replyText,
      mode: effectiveMode,
      sources,
      toolInvocations,
      tokensEstimated: Math.ceil(replyText.length / 4),
    });

    conversation.messageCount += 1;
    conversation.updatedAt = new Date();
    await conversation.save();

    return res.status(201).json({
      success: true,
      data: {
        userMessage: {
          id: userMessage._id.toString(),
          conversationId: userMessage.conversationId,
          sender: userMessage.sender,
          content: userMessage.content,
          mode: userMessage.mode,
          sources: userMessage.sources,
          toolInvocations: userMessage.toolInvocations,
          tokensEstimated: userMessage.tokensEstimated,
          createdAt: userMessage.createdAt,
        },
        assistantMessage: {
          id: assistantMessage._id.toString(),
          conversationId: assistantMessage.conversationId,
          sender: assistantMessage.sender,
          content: assistantMessage.content,
          mode: assistantMessage.mode,
          sources: assistantMessage.sources,
          toolInvocations: assistantMessage.toolInvocations,
          tokensEstimated: assistantMessage.tokensEstimated,
          createdAt: assistantMessage.createdAt,
        },
        conversation: {
          id: conversation._id.toString(),
          workspaceId: conversation.workspaceId,
          userId: conversation.userId,
          title: conversation.title,
          agentId: conversation.agentId,
          isPinned: conversation.isPinned,
          messageCount: conversation.messageCount,
          createdAt: conversation.createdAt,
          updatedAt: conversation.updatedAt,
        },
      },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}
