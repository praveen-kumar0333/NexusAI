# NexusAI – Python AI Service

Autonomous Multi-Agent Orchestration & RAG Engine built with FastAPI, Google GenAI SDK, LangChain, and ChromaDB.

## Features
- **FastAPI Application**: High-performance asynchronous REST API.
- **Inter-Service Security**: Header-based authentication (`X-AI-Service-Secret`) connecting with Express.
- **Multi-Agent Foundation**: Specialized interfaces for Research Agent, Data Analyst Agent, Planning Agent, and Execution Agent.
- **RAG & Vector Database**: ChromaDB vector store integration with automatic document chunking and semantic query pipeline.
- **Tool Calling Registry**: Gemini function calling declarations ready for Stage 2 & 3 agent tool dispatch.

## Prerequisites
- Python 3.10+
- `pip` and `virtualenv`

## Setup & Running

1. **Navigate to the AI Service directory**:
   ```bash
   cd ai-service
   ```

2. **Create and activate a virtual environment**:
   ```bash
   python3 -m venv venv
   source venv/bin/activate  # On Windows: venv\Scripts\activate
   ```

3. **Install dependencies**:
   ```bash
   pip install -r requirements.txt
   ```

4. **Configure environment variables**:
   ```bash
   cp .env.example .env
   # Edit .env and supply GEMINI_API_KEY and AI_SERVICE_SECRET
   ```

5. **Start the FastAPI development server**:
   ```bash
   uvicorn main:app --host 0.0.0.0 --port 8000 --reload
   ```

The interactive OpenAPI / Swagger documentation will be available at:
`http://localhost:8000/docs`
