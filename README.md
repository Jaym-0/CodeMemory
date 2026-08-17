# CodeMemory

> Every Commit Has a Story.

CodeMemory analyzes your codebase's git history, builds a searchable memory of why changes were made, and lets you ask questions about your own project in natural language.

---

## Table of Contents

- [Overview](#overview)
- [Prerequisites](#prerequisites)
- [Local Development Setup](#local-development-setup)
- [Running the Application](#running-the-application)
- [Running Tests](#running-tests)
- [Feature Summary by Phase](#feature-summary-by-phase)
- [Production Considerations](#production-considerations)
- [Roadmap](#roadmap)

---

## Overview

CodeMemory connects to a GitHub repository, ingests its commit history and file structure, and uses an LLM pipeline to generate structured analysis, architecture documentation, a dependency graph, and a retrieval-augmented chat interface scoped to that project's history.

---

## Prerequisites

Before running CodeMemory locally, make sure the following are installed:

- Node.js (LTS recommended) and npm
- MongoDB (local instance or connection string)
- Docker (used to run Redis and Chroma as background services)
- An OpenAI or Gemini API key

---

## Local Development Setup

### 1. Backend configuration

```bash
cd backend
cp .env.example .env
# Fill in MONGODB_URI, JWT secrets, ENCRYPTION_KEY, GitHub OAuth credentials,
# and your chosen AI/embedding provider credentials
npm install
```

### 2. Frontend configuration

```bash
cd frontend
npm install
echo "NEXT_PUBLIC_API_URL=http://localhost:5000/api" > .env.local
```

### 3. Background services (Redis and Chroma)

Redis and Chroma run as long-lived Docker containers rather than in a dedicated terminal. Create them once, then start and stop them as needed.

**Create the containers (first time only):**

```bash
docker run -d --name codememory-redis -p 6379:6379 redis
docker run -d --name codememory-chroma -p 8000:8000 -v codememory-chroma-data:/chroma/chroma chromadb/chroma
```

**Manage the containers on subsequent runs:**

```bash
# Check status
docker ps
docker ps -a

# Start
docker start codememory-redis
docker start codememory-chroma

# Stop
docker stop codememory-redis
docker stop codememory-chroma

# Restart
docker restart codememory-redis
docker restart codememory-chroma
```

---

## Running the Application

Once Redis and Chroma are running as Docker containers, the application itself needs four terminal windows:

**Terminal 1 — Backend API**
```bash
cd backend
npm run dev
# http://localhost:5000
```

**Terminal 2 — Frontend**
```bash
cd frontend
npm run dev
# http://localhost:3000
```

**Terminal 3 — Commit analysis worker**
```bash
cd backend
npm run worker:dev
```

**Terminal 4 — Dependency graph worker**
```bash
cd backend
npm run worker:deps:dev
```

With Redis and Chroma already running in the background via Docker, these four terminals are all that is required for full local development, including AI-powered commit analysis, RAG chat, and dependency graph generation.

---

## Running Tests

```bash
cd backend
npm install --save-dev mongodb-memory-server
npm test
```

Tests are self-contained: GitHub, the AI service, the vector store, and the job queue are all mocked, so the full suite runs without live Redis, Chroma, or third-party API credentials.

---

## Feature Summary by Phase

### Phase 1 — Foundation and Authentication
- Clean architecture (`controllers/ -> services/ -> models/`)
- JWT access and rotating refresh token authentication, with the refresh token stored in an httpOnly cookie
- bcrypt password hashing (12 salt rounds)
- Rate limiting, Helmet, CORS, and input validation
- Next.js App Router frontend with AuthContext, protected routes, and silent token refresh

### Phase 2 — Project and Repository Management
- GitHub OAuth App connect flow using a signed, short-lived state parameter
- GitHub access tokens encrypted at rest (AES-256-GCM), excluded from default queries
- Separate `Project` and `Repository` models to support multiple repositories per project in the future
- Repository metadata, language breakdown, and file tree ingestion, capped to stay under MongoDB's document size limit
- Dashboard for connecting GitHub, importing repositories, and managing projects

### Phase 3 — Commit Analyzer
- Structured AI analysis per commit: explanation, reason, impact, related modules, and risks
- Dual ingestion: scheduled/manual backfill via the GitHub REST API, and real-time ingestion via a signature-verified GitHub webhook
- Provider-agnostic AI service (OpenAI or Gemini) with diff truncation to bound prompt size and cost
- Commit analysis runs on a dedicated BullMQ worker so the API and webhook handler are never blocked

### Phase 4 — Memory Engine and RAG
- One memory generated per analyzed commit, with embeddings stored in Chroma and referenced by pointer in MongoDB
- Provider-agnostic embedding generation, independently configurable from the chat model
- Retrieval-augmented chat pipeline: embed the question, retrieve relevant memories, answer strictly from retrieved context, and attach verified citations
- Persistent per-project chat history

### Phase 5 — Timeline, Dependency Graph, Documentation, and Global Search
- Repository-level memories: an architecture overview plus one memory per top-level folder
- Chronological project timeline, filterable by importance
- Dependency graph built from parsed import and require statements, rendered as a custom layered SVG graph
- Automated documentation generation at the README, folder, and file level
- Global search across commits, memories, documentation, and chat history

### Phase 6 — Hardening
- Fail-fast environment validation on startup, checking secret shape and required production configuration
- Structured JSON logging with request-ID tracing
- Redis-backed caching on expensive read endpoints, with cache keys scoped to the authorization boundary to prevent cross-user data leakage
- User-keyed rate limiting on all AI- and GitHub-API-calling endpoints
- Liveness and readiness health check endpoints
- Graceful shutdown handling
- Deployment configuration for Render and Vercel, with a documented production checklist

---

## Production Considerations

The following limitations are known and deliberately deferred, rather than silently unhandled:

- Dependency parsing is regex-based rather than a full AST parse; dynamic imports and path aliases are not resolved
- Global search is regex-based, suitable for a single project's corpus size; a dedicated search index is recommended if corpus size or query volume grows
- Embedding provider is fixed per project once the first memory is created; switching providers mid-project requires re-embedding
- No managed Chroma hosting on Render; a self-hosted instance or Chroma Cloud is required
- No secret-rotation tooling for the encryption key used on stored GitHub tokens
- No per-project or per-organization AI spend cap beyond per-user rate limits
- Logging is stdout-only; no alerting is currently wired up

Full details are documented in `PRODUCTION_CHECKLIST.md`.

---

## Roadmap

Every module from the original specification has been delivered, with the exception of:

- Multi-repository-per-project support, deliberately deferred at the Phase 2 schema design stage
- Integrations with external tools such as Slack, Jira, or Notion, which the service-layer architecture was designed to accommodate without a rewrite
---
 
## Closing Note
 
CodeMemory was designed and built end-to-end across six phases — from authentication and repository ingestion, through commit analysis and retrieval-augmented memory, to timeline, dependency graphing, documentation generation, and production hardening.
 
Every piece, from the data models to the worker processes to the frontend, was built with the same intent: to give a codebase a memory of its own, and a voice to explain itself.
 
Thank you for following the project through to this point.
 
**Built by Jaym-0**
 
---
 
*CodeMemory — Every Commit Has a Story.*
 
