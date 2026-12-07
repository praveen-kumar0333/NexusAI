import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { config } from './env.ts';
import { UserModel } from '../models/User.ts';
import { WorkspaceModel } from '../models/Workspace.ts';
import { AgentModel } from '../models/Agent.ts';

let isConnected = false;
let memoryServerInstance: any = null;

export async function connectDatabase(): Promise<boolean> {
  if (isConnected && mongoose.connection.readyState === 1) {
    return true;
  }

  try {
    mongoose.set('strictQuery', true);

    let mongoUri = config.MONGODB_URI;

    // Spin up local embedded MongoDB when no external MONGODB_URI is provided (or local dev default)
    if (!mongoUri || mongoUri.includes('localhost:27017/nexusai')) {
      if (config.NODE_ENV === 'production' && mongoUri.includes('localhost:27017/nexusai')) {
        console.warn('⚠️ [NexusAI DB] Production mode detected with localhost URI; attempting connection.');
      } else {
        try {
          console.log('🔄 [NexusAI DB] Starting local embedded MongoDB server instance...');
          const { MongoMemoryServer } = await import('mongodb-memory-server');
          if (!memoryServerInstance) {
            const path = await import('path');
            const fs = await import('fs');
            const dbPath = path.resolve(process.cwd(), '.mongo-data');
            if (!fs.existsSync(dbPath)) {
              fs.mkdirSync(dbPath, { recursive: true });
            }
            try {
              memoryServerInstance = await MongoMemoryServer.create({
                instance: {
                  dbName: 'nexusai',
                  dbPath,
                  storageEngine: 'wiredTiger',
                },
              });
            } catch (firstErr: any) {
              if (config.NODE_ENV === 'production') {
                throw firstErr;
              }
              console.warn('⚠️ [NexusAI DB] Primary embedded MongoDB boot failed, resetting lock/journal state:', firstErr.message);
              fs.rmSync(dbPath, { recursive: true, force: true });
              fs.mkdirSync(dbPath, { recursive: true });
              memoryServerInstance = await MongoMemoryServer.create({
                instance: {
                  dbName: 'nexusai',
                  dbPath,
                  storageEngine: 'wiredTiger',
                },
              });
            }
          }
          mongoUri = memoryServerInstance.getUri();
          console.log('⚡ [NexusAI DB] Embedded MongoDB online at:', mongoUri, '(Storage: .mongo-data WiredTiger)');
        } catch (memErr: any) {
          console.warn('⚠️ [NexusAI DB] Could not start embedded MongoDB, attempting URI fallback:', memErr.message);
        }
      }
    }

    if (!mongoUri) {
      console.warn('⚠️ [NexusAI DB] No MongoDB URI available.');
      return false;
    }

    console.log('🔄 [NexusAI DB] Connecting Mongoose to MongoDB...');
    await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 5000,
    });

    isConnected = true;
    console.log('✅ [NexusAI DB] Mongoose connected successfully to real MongoDB engine.');

    // Seed required system defaults in MongoDB
    await seedMongoDefaults();

    return true;
  } catch (error: any) {
    console.error('❌ [NexusAI DB] MongoDB connection failure:', error.message);
    isConnected = false;
    return false;
  }
}

async function seedMongoDefaults() {
  try {
    // 1. Seed Specialized LangGraph Agents if not present
    const defaultAgents = [
      {
        agentId: 'agent_planning_01',
        name: 'Planner Agent',
        role: 'Strategic Workflow & Goal Decomposition',
        description: 'Understands complex user requests, decomposes objectives into smaller tasks, selects appropriate specialist agents and tools, and builds an execution plan.',
        avatarIcon: 'GitBranch',
        status: 'idle',
        enabled: true,
        capabilities: [
          'goal_decomposition',
          'agent_selection',
          'tool_routing',
          'execution_plan_generation',
        ],
        metrics: {
          tasksCompleted: 0,
          successRate: 100,
          lastActiveAt: new Date(),
        },
      },
      {
        agentId: 'agent_research_01',
        name: 'Research Agent',
        role: 'Information Retrieval & Evidence Synthesis',
        description: 'Searches internal workspace knowledge bases using ChromaDB RAG, extracts verifiable facts and metrics, and returns grounded evidence with document references.',
        avatarIcon: 'Search',
        status: 'idle',
        enabled: true,
        capabilities: [
          'vector_semantic_search',
          'document_fact_extraction',
          'cross_source_synthesis',
          'citation_generation',
        ],
        metrics: {
          tasksCompleted: 0,
          successRate: 100,
          lastActiveAt: new Date(),
        },
      },
      {
        agentId: 'agent_analyst_01',
        name: 'Data Analyst Agent',
        role: 'Quantitative Analysis & Trend Detection',
        description: 'Analyzes structured business data, executes deterministic calculations, comparisons, percentage growth rates, and tabular summaries.',
        avatarIcon: 'BarChart3',
        status: 'idle',
        enabled: true,
        capabilities: [
          'metric_extraction',
          'comparison_ranking',
          'percentage_growth_calculation',
          'tabular_data_analysis',
        ],
        metrics: {
          tasksCompleted: 0,
          successRate: 100,
          lastActiveAt: new Date(),
        },
      },
      {
        agentId: 'agent_report_01',
        name: 'Report Agent',
        role: 'Executive Report Synthesis & Recommendations',
        description: 'Converts retrieved research evidence and quantitative analysis into executive summaries, key findings, strategic recommendations, and grounded citations.',
        avatarIcon: 'FileText',
        status: 'idle',
        enabled: true,
        capabilities: [
          'executive_summary_generation',
          'findings_synthesis',
          'recommendation_drafting',
          'citation_formatting',
        ],
        metrics: {
          tasksCompleted: 0,
          successRate: 100,
          lastActiveAt: new Date(),
        },
      },
      {
        agentId: 'agent_reviewer_01',
        name: 'Reviewer Agent',
        role: 'Accuracy, Completeness & Grounding Audit',
        description: 'Checks candidate reports for mathematical accuracy, completeness, and unsupported claims, requesting targeted re-analysis when evidence is missing.',
        avatarIcon: 'ShieldCheck',
        status: 'idle',
        enabled: true,
        capabilities: [
          'claim_verification',
          'math_consistency_audit',
          'completeness_check',
          'remediation_routing',
        ],
        metrics: {
          tasksCompleted: 0,
          successRate: 100,
          lastActiveAt: new Date(),
        },
      },
      {
        agentId: 'agent_execution_01',
        name: 'Execution Agent',
        role: 'Autonomous Action & Tool Invocation Guard',
        description: 'Executes verified workflow tasks, calls external API webhooks, updates systems of record, and gates sensitive actions behind human approvals.',
        avatarIcon: 'Zap',
        status: 'idle',
        enabled: true,
        capabilities: [
          'api_tool_invocation',
          'human_approval_gatekeeper',
          'rollback_transaction_handler',
          'audit_trail_logger',
        ],
        metrics: {
          tasksCompleted: 0,
          successRate: 100,
          lastActiveAt: new Date(),
        },
      },
    ];

    for (const agent of defaultAgents) {
      const exists = await AgentModel.findOne({ agentId: agent.agentId });
      if (!exists) {
        await AgentModel.create(agent);
      } else if (exists.enabled === undefined) {
        exists.enabled = exists.status !== 'offline';
        await exists.save();
      }
    }

    // 2. Seed Default Demo User & Workspace in MongoDB if not present
    const demoEmail = 'analyst@nexusai.enterprise';
    const existingDemoUser = await UserModel.findOne({ email: demoEmail });

    if (!existingDemoUser) {
      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash('nexus123456', salt);

      const demoUser = await UserModel.create({
        name: 'Executive Analyst',
        email: demoEmail,
        passwordHash,
        role: 'admin',
        avatarUrl: '',
        activeWorkspaceId: '',
      });

      const demoWorkspace = await WorkspaceModel.create({
        name: 'Acme Global Operations',
        slug: 'acme-global-operations',
        ownerId: demoUser._id.toString(),
        members: [
          {
            userId: demoUser._id.toString(),
            role: 'owner',
            joinedAt: new Date(),
          },
        ],
        settings: {
          allowAgentAutonomousActions: false,
          requireApprovalForTools: true,
          defaultModel: 'gemini-2.5-flash',
          maxContextTokens: 8192,
        },
      });

      demoUser.activeWorkspaceId = demoWorkspace._id.toString();
      await demoUser.save();
      console.log('✅ [NexusAI DB] Demo analyst profile and workspace seeded into MongoDB.');
    }
  } catch (seedErr: any) {
    console.error('⚠️ [NexusAI DB] Error seeding system defaults:', seedErr.message);
  }
}

export function getDatabaseStatus() {
  return {
    connected: isConnected && mongoose.connection.readyState === 1,
    readyState: mongoose.connection.readyState, // 0 = disconnected, 1 = connected, 2 = connecting, 3 = disconnecting
    host: mongoose.connection.host || null,
    name: mongoose.connection.name || null,
    isEmbedded: Boolean(memoryServerInstance),
  };
}
