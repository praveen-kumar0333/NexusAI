# NexusAI – Autonomous Business Intelligence & Workflow Automation Platform

NexusAI is a full-stack enterprise business intelligence and workflow automation platform built with React, Node.js/Express, MongoDB, Python FastAPI, Google Gemini SDK, ChromaDB, and LangGraph (`AsyncSqliteSaver`).

---

## Architecture Overview

```
                      ┌─────────────────────────────────────────┐
                      │     React 19 SPA (Vite + Tailwind v4)   │
                      │   Chat, Knowledge Base, Agents, BI Ops  │
                      └───────────────────┬─────────────────────┘
                                          │ REST + HttpOnly JWT / Bearer
                                          ▼
                      ┌─────────────────────────────────────────┐
                      │         Node.js Express Backend         │
                      │  Auth, Workspaces, Workflow Engine,     │
                      │  MongoDB Scheduler, Approvals & Reports │
                      └───────────────────┬─────────────────────┘
                                          │ HTTP RPC (X-AI-Service-Secret)
                                          ▼
                      ┌─────────────────────────────────────────┐
                      │        Python FastAPI AI Service        │
                      │  Google GenAI SDK, ChromaDB RAG,        │
                      │  LangGraph 5-Agent Graph + PDF Export   │
                      └─────────────────────────────────────────┘
```

### Core Capabilities
- **Authentication & Multi-Tenant Workspaces:** Bcrypt password hashing, HttpOnly cookie + in-memory JWT sessions, CSRF origin verification, role-based workspace membership isolation, and persistent MongoDB state.
- **Knowledge Base & Grounded RAG:** PDF (`.pdf`) and text (`.txt`, `.md`, `.csv`) upload, deterministic chunking, `gemini-embedding-2` vector generation, persistent ChromaDB indexing (`./chroma_data`), source citations, and prompt-injection defense.
- **LangGraph Multi-Agent Orchestration:** 5 coordinated specialists (`Planner`, `Research`, `Data Analyst`, `Report`, `Reviewer`) backed by `AsyncSqliteSaver` SQLite checkpoints (`./.langgraph_data/checkpoints.sqlite`), cancellation, and startup interruption reconciliation.
- **Autonomous Workflow Engine & Persistent Scheduler:** Visual and API workflow builder supporting `manual`, `scheduled` (IANA timezones), `document_uploaded`, and `user_request` triggers, conditional branching, retry policies, pause/resume/cancel, and duplicate execution prevention.
- **Human-in-the-Loop Approvals & BI Reports:** Workflow execution gates pending human review in the Approval Center, structured executive reports with unavailable-data transparency, and downloadable ReportLab **PDF** and RFC-4180 **CSV** exports.

---

## Quick Start (Development)

```bash
# 1. Install Node dependencies
npm install

# 2. Set up Python AI service virtual environment
python3 -m venv .venv
.venv/bin/pip install -r ai-service/requirements.txt

# 3. Configure environment variables
cp .env.example .env

# 4. Run unified platform (Express + Vite + auto-managed FastAPI AI service)
npm run dev
```

Visit `http://localhost:3000`.
Health & Readiness:
- `GET /api/v1/health` — Backend, MongoDB, and AI Service diagnostics
- `GET /api/v1/ready` — Strict dependency readiness check (`200` healthy / `503` degraded)
- FastAPI AI Service: `http://127.0.0.1:8001/health` and `http://127.0.0.1:8001/ready`

---

## Production Build & Deployment

```bash
# Build frontend static bundle to dist/
npm run build

# Start Python AI Service (or let unified server.ts spawn it with .venv present)
.venv/bin/python3 -m uvicorn main:app --app-dir ai-service --host 0.0.0.0 --port 8001

# Start unified Node/Express server serving dist/ and /api/v1/* on port 3000
NODE_ENV=production npm start
```

### Persistent Volumes (Mount Across Restarts)
- `MONGODB_URI` — External MongoDB / Atlas database (or `.mongo-data/` when running embedded)
- `./chroma_data` — Persistent ChromaDB vector store (`CHROMA_PERSIST_DIR`)
- `./.uploads` — Uploaded original PDF/text document storage
- `./.langgraph_data` — Persistent SQLite LangGraph checkpoints & execution snapshots (`LANGGRAPH_CHECKPOINT_DB`)

---

## Required Environment Variables

See `.env.example`, `backend/.env.example`, and `ai-service/.env.example`:

- `GEMINI_API_KEY`: Google Gemini API key (server-side only; never expose with `VITE_`)
- `GEMINI_MODEL`: Primary Gemini reasoning model (default `gemini-2.5-flash`)
- `GEMINI_EMBEDDING_MODEL`: Gemini embedding model (default `gemini-embedding-2`)
- `MONGODB_URI`: MongoDB / Atlas connection string
- `JWT_SECRET`: High-entropy signing secret (`>= 32` chars; required when `NODE_ENV=production`)
- `AI_SERVICE_SECRET`: Shared inter-service authentication secret between Express and FastAPI (required when `NODE_ENV=production`)
- `AI_SERVICE_URL`: FastAPI base URL (default `http://127.0.0.1:8001`)
- `CLIENT_URL` / `APP_URL` / `ALLOWED_ORIGINS`: Authorized frontend origin(s) for CORS & CSRF protection
- `VITE_API_URL`: Optional external API origin for frontend (leave empty for same-origin `/api/v1`)
- `CHROMA_PERSIST_DIR`: ChromaDB persistence directory (default `./chroma_data`)
- `LANGGRAPH_CHECKPOINT_DB`: LangGraph SQLite checkpoint database path (default `./.langgraph_data/checkpoints.sqlite`)

---

## Verification Suites

```bash
# Type check & build
npm run lint
npm run build
.venv/bin/python3 -m compileall ai-service/main.py ai-service/app

# Integration, E2E & Browser UI test suites
npx tsx tests/audit_suite.ts
.venv/bin/python3 tests/stage2_python_tests.py
npx tsx tests/stage2_e2e_tests.ts
.venv/bin/python3 tests/stage3_python_tests.py
npx tsx tests/stage3_e2e_tests.ts
.venv/bin/python3 tests/stage3_ui_test.py
npx tsx tests/stage4_e2e_tests.ts
npx tsx tests/stage4_restart_recovery_test.ts
.venv/bin/python3 tests/stage4_ui_test.py
```
