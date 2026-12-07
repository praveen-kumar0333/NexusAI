# NexusAI – Express Backend Service

Modular Node.js / Express backend with MongoDB (Mongoose), JWT authentication, multi-agent dispatch, document management, and workflow orchestration.

## Features
- **Authentication**: Secure bcrypt password hashing + JWT token issuance and verification middleware.
- **Data Persistence**: Mongoose schemas for User, Workspace, Conversation, Message, Document, Agent, Workflow, and Activity, with resilient fallback store.
- **RESTful Endpoints**: Versioned endpoints under `/api/v1/*`.
- **Inter-Service Security**: Secure header communication with the Python FastAPI AI Service.
- **Audit Logging**: Real business activity ledger for all user actions.

## Prerequisites
- Node.js 18+
- npm or yarn
- MongoDB (local or Atlas URI)

## Setup & Running

1. **Navigate to the Backend directory**:
   ```bash
   cd backend
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Configure environment variables**:
   ```bash
   cp .env.example .env
   # Edit .env with your MONGODB_URI and JWT_SECRET
   ```

4. **Start the Express server**:
   ```bash
   npm run dev
   ```

The backend API will be available at:
`http://localhost:5000/api/v1/health`
