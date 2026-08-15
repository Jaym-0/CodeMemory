# CodeMemory AI

> Your software remembers everything.

## Phase 1 — Foundation & Authentication (this delivery)

**What's implemented:**
- Backend clean architecture (`controllers/ → services/ → models/`)
- MongoDB `User` model with fields projects/settings modules will need later
- JWT access + rotating refresh token auth (httpOnly cookie for refresh)
- bcrypt password hashing (12 salt rounds)
- Rate limiting (global + stricter on `/auth`), Helmet, CORS, input validation
- Auth integration tests (register/login/me flow) using an in-memory Mongo instance
- Next.js App Router frontend: login/register pages, AuthContext, protected route wrapper, axios client with silent token refresh
- Dark, minimal, developer-focused UI (Tailwind tokens set up for the whole app going forward)

## Running it locally

**Backend**
```bash
cd backend
cp .env.example .env   # fill in MONGODB_URI, JWT secrets
npm install
npm run dev             # http://localhost:5000
```

**Frontend**
```bash
cd frontend
npm install
echo "NEXT_PUBLIC_API_URL=http://localhost:5000/api" > .env.local
npm run dev              # http://localhost:3000
```

**Tests**
```bash
cd backend
npm install --save-dev mongodb-memory-server
npm test
```

## Phase 2 — Project & Repository Management (this delivery)

**What's implemented:**
- GitHub OAuth App connect flow (`GET /api/github/oauth/url` → browser redirect → `GET /api/github/oauth/callback`), using a signed short-lived `state` param instead of session/cookie auth, since a full-page browser redirect can't carry an `Authorization: Bearer` header
- GitHub access tokens encrypted at rest (AES-256-GCM) via `utils/encryption.js`, never returned by default queries (`select: false` on the schema)
- `Project` and `Repository` Mongoose models (kept separate so a project can support multiple repos later without a migration)
- `repositories/projectRepository.js` — the data-access layer, isolating raw Mongoose queries from `services/projectService.js`'s business logic
- `services/githubService.js` — wraps GitHub's REST API (repo metadata, languages, recursive file tree, README), with the file tree capped at 5,000 entries to stay under Mongo's 16MB document limit
- Import / list / get / refresh / delete endpoints under `/api/projects`, gated by a `requireGithubConnected` middleware
- Integration tests mocking the GitHub API layer (`tests/project.test.js`) so tests never hit the real network
- Frontend: Sidebar, ProjectCard, ImportRepoModal, a `lib/projects.js` API layer, and a dashboard wired end-to-end to connect GitHub, import a repo, and refresh/delete projects

**Production considerations flagged, not yet built:**
- File tree ingestion runs synchronously on import — fine for now, but should move to a BullMQ job once repos get large or ingestion gets paired with AI analysis (Phase 3)
- File tree is capped/truncated per repo; very large monorepos should get their own collection or object storage instead of an embedded array

## Phase 3 — Commit Analyzer (this delivery)

**What's implemented:**
- `Commit` model storing raw git data (files changed, author, stats) plus a structured `aiAnalysis` block (explanation, reason, impact, related modules, risks)
- Dual ingestion path:
  - **Backfill** — runs automatically on project import/refresh and on-demand via `POST /api/projects/:id/commits/backfill`; pulls recent commit history via the GitHub REST API
  - **Webhook** — `POST /api/webhooks/github` receives `push` events in real time (HMAC-SHA256 signature verified against the raw request body), for repos where `SERVER_URL` is publicly reachable and a webhook was registered on import
- `services/aiService.js` — provider-agnostic (OpenAI or Gemini, one config flag), asks for strict JSON output, diffs truncated via `utils/diffTruncation.js` before hitting the model to bound prompt size/cost
- `jobs/queues.js` + `workers/commitAnalysisWorker.js` — BullMQ queue and a standalone worker process (`npm run worker`) so LLM calls never block the API or the webhook handler
- Commit list/detail endpoints under `/api/projects/:id/commits`
- Tests mock GitHub *and* the AI service, and mock the queue to run jobs inline, so the whole pipeline is exercised without needing real Redis/OpenAI credentials in CI
- Frontend: a project detail page (`/dashboard/projects/[id]`) with a commit timeline, each commit showing the AI's explanation/reason/impact/risks, related-module tags, and a status badge that polls until analysis completes

**Running the worker locally:**
```bash
# in a second terminal, alongside `npm run dev`
cd backend
npm run worker:dev
```
Requires Redis running locally (`redis-server`, or `docker run -p 6379:6379 redis`).

**Production considerations flagged, not yet built:**
- Webhook registration is best-effort and silently skipped for `localhost` — document this clearly for anyone testing locally without a tunnel (ngrok, etc.)
- Backfill is capped at the 30 most recent commits per repo; a "full history" mode would need its own paginated job with rate-limit-aware backoff (GitHub's REST API has a 5,000 req/hr authenticated limit)

## Phase 4 — Memory Engine + RAG (this delivery)

**What's implemented:**
- `Memory` model — one memory per analyzed commit, storing summary/explanation/related files/related commits/tags/importance score, with the actual embedding vector living in Chroma and only a pointer (`embeddingId`) kept in Mongo
- `services/embeddingService.js` — provider-agnostic embedding generation (OpenAI `text-embedding-3-small` or Gemini `text-embedding-004`), independently configurable from the chat model
- `vector/chromaClient.js` — wraps the official `chromadb` client; a single shared collection filtered by `projectId` metadata at query time (simpler ops than a collection per project, and Chroma's `where` filter makes per-project isolation cheap)
- The commit-analysis worker (Phase 3) now automatically turns every analyzed commit into a Memory as its final step — non-fatal if embedding fails, so a slow/down vector store never breaks commit analysis itself
- `services/chatService.js` — the RAG pipeline: embed the question → nearest-neighbor search in Chroma → build a numbered context block from the resulting memories → ask the LLM to answer *using only that context* → parse out which `[n]` markers the model actually used and re-attach real citation objects (memory + commit), silently dropping any `[n]` the model invents that doesn't correspond to retrieved context
- `Chat` model persists full conversation history per project per user, so users can return to past Q&A threads
- Endpoints: `POST /projects/:id/chats/ask`, `GET /projects/:id/chats`, `GET /projects/:id/chats/:chatId`, plus `GET /projects/:id/memories` and `GET /projects/:id/memories/search` for browsing/searching memories directly
- Project deletion now also cleans up that project's memories and vectors
- Tests mock embeddings, the vector store (an in-memory cosine-similarity stand-in), and the AI layer — including a test asserting a fabricated `[9]` citation with no matching context gets dropped, not fabricated into a fake citation
- Frontend: a Commits/Ask AI tab on the project detail page; the chat window shows cited answers as clickable pills linking to the source commit

**Running it locally, you now need four things alongside the app:** MongoDB, Redis, a running Chroma server, and an OpenAI (or Gemini) API key.
```bash
# Chroma - separate terminal
pip install chromadb --break-system-packages
chroma run --path ./chroma-data
```

**Production considerations flagged, not yet built:**
- Embedding provider is locked in per-project the moment the first memory is created — switching `EMBEDDING_PROVIDER` mid-project would make old and new vectors incomparable; a real migration would need to re-embed everything
- Importance scoring is a hand-tuned heuristic (diff size + risk count), not learned from usage — a good Phase 6+ candidate once there's data on which memories actually get cited
- One memory per commit only; repo-level memories (architecture summaries, folder explanations) are Phase 5's job once the doc generator exists

## Phase 5 — Timeline, Dependency Graph, Documentation Generator, Global Search (this delivery)

**What's implemented:**
- **Repo-level memories** (closing the Phase 4 gap): `services/architectureService.js` generates one architecture-overview memory plus one memory per top-level folder, run automatically (best-effort) after project import. These now feed the RAG chat, the timeline, and search alongside commit memories.
- **Timeline** — `services/timelineService.js` returns `Memory` records ordered chronologically; architecture/folder memories (no fixed date) anchor to the project's earliest commit date so they open the timeline instead of being excluded. Filterable by `minImportance`.
- **Dependency graph** — `services/dependencyService.js` scans up to 150 source files (JS/TS, `node_modules` excluded), regex-parses `import`/`require` statements, resolves relative specifiers against the repo's known file paths, and stores the result as a `DependencyGraph`. Runs as a queued BullMQ job (`workers/dependencyGraphWorker.js`) since it's many sequential GitHub API calls. Frontend renders it as a self-built layered SVG graph (Kahn's-algorithm layering, click-to-inspect a node's dependencies/dependents) — no new graph library added.
- **Documentation generator** — `services/documentationService.js` generates README, per-folder, and per-file docs via `aiService.generateText()`, stored as `Documentation` and rendered as Markdown in the frontend (`react-markdown` + Tailwind Typography).
- **Global search** — `services/searchService.js` runs a regex scan across commits, memories, documentation, and chat messages, plus an in-memory filter over the repo's (already-capped) file tree — covers every category the spec calls out (files, commits, memories, docs, chats) without adding a dedicated search index for a single-project corpus size.
- New routes, all nested under `/api/projects/:id/`: `timeline`, `dependency-graph` (+ `/build`), `documentation` (+ `/readme`, `/folder`, `/file`), `search`
- Tests cover: dependency graph edge resolution (and confirming an npm package import like `axios` does *not* leak in as a graph edge), doc generation + the 404 case for a folder with no files, timeline including zero-commit projects, and both a populated and an empty global search
- Frontend: a full tab set on the project detail page (Commits / Ask AI / Timeline / Dependencies / Docs), plus a project-scoped search overlay

**Production considerations flagged, not yet built:**
- Dependency parsing is regex-based, not a real AST parse — dynamic imports and tsconfig path aliases (`@/lib/x`) won't resolve. Stated as a known limitation, not silently wrong.
- Global search is regex-based, fine for a single project's corpus; flagged in code comments to swap for MongoDB Atlas Search (or a dedicated index) if corpus size or query volume grows.
- Architecture/folder memory regeneration only runs on initial import, not on refresh — regenerating on every sync would mean re-running several AI calls on every "Sync commits" click, which is a cost/freshness trade-off worth exposing as an explicit user action rather than doing silently.

## Phase 6 — Hardening (this delivery)

**What's implemented:**
- **Fixed a real, previously-latent bug**: `npm test` would fail immediately on a clean checkout with no `.env` file, because `config/env.js` throws on required vars at *module load time* — any test file requiring `app.js` hit this before a single test ran. Added `tests/setupEnv.js` + `jest.config.js` so tests are self-contained and never touch real secrets/infra.
- **Fail-fast startup validation** (`config/validateEnv.js`) — checks secret *shape*, not just presence (JWT secrets long enough and distinct, `ENCRYPTION_KEY` actually decodes to 32 bytes, production-only checks for `CLIENT_URL`/GitHub/AI credentials). Runs from `server.js` and both workers, never from `app.js`, so it doesn't fire during tests.
- **Structured logging** — swapped `morgan` and scattered `console.*` for `pino` (JSON in production, pretty-printed in dev) plus a request-ID middleware (`middleware/requestContext.js`) that logs one line per completed request and tags every log with a traceable `X-Request-Id`.
- **Redis-backed caching** (`utils/cache.js`) on project detail, timeline, and dependency graph GETs, with explicit invalidation on every write that changes them. Cache failures always fall through to the real fetch — caching is never a hard dependency.
  - **Caught and fixed a real security bug while building this**: caching *before* an ownership check would let a non-owner's request return a cache hit containing another user's private project data, entirely bypassing the ownership check the uncached path enforces. Fixed by scoping cache keys to include the authorization boundary (or applying the cache only strictly after ownership is confirmed, depending on where each controller's check lives).
- **Rate-limiting audit found real gaps**: commit backfill, dependency graph build, and documentation generation — the three most expensive, AI/GitHub-API-calling endpoints in the app — had *no* rate limit at all. Added a shared per-user-keyed limiter (`middleware/rateLimiters.js`, keys by `req.user.id` not IP, since IP-keying is wrong for authenticated endpoints) and applied it to all three, and switched the existing chat limiter from IP- to user-keyed too.
- Fixed a side effect of adding the readiness check: it requires `config/redis.js` directly, which — combined with every test file mocking `jobs/queues.js` — would have made tests open a real, failing Redis connection with an infinite retry loop, hanging Jest on an open handle. Fixed with `lazyConnect` + a no-retry strategy scoped to `NODE_ENV=test`.
- `GET /api/health` (liveness) and `GET /api/health/ready` (readiness — checks Mongo + Redis, returns 503 if either is down) for use as deploy-orchestrator health checks.
- Graceful shutdown on `SIGTERM`/`SIGINT` (drains in-flight requests before exiting).
- Index audit: added two missing compound indexes (`Memory` sorted-by-importance queries, `Commit.analysisStatus` for operational lookups) that earlier phases' query patterns needed but never got.
- Frontend: found and fixed a gap where "Sync commits" and "Build graph" had no error handling at all — a 429 from the rate limits added this phase would have failed silently. Both now surface the actual error message.
- `tests/hardening.test.js` — verifies the cache/delete-boundary fix (a project GET after DELETE returns 404, not stale cached data) and that the newly rate-limited endpoints actually return 429 after their thresholds.
- Deployment: `render.yaml` (Blueprint — API + 2 workers + managed Redis), `vercel.json`, `DEPLOYMENT.md` (full walkthrough), `PRODUCTION_CHECKLIST.md` (what's covered, what's deliberately deferred, known limitations).

**Deliberately deferred, documented in `PRODUCTION_CHECKLIST.md`:**
- Chroma has no managed Render add-on — self-host or use Chroma Cloud
- No secret-rotation script (rotating `ENCRYPTION_KEY` requires re-encrypting every stored GitHub token)
- No per-project/org cost cap on AI spend beyond per-user rate limits
- Log sink is stdout only (Render captures it) — no alerting wired up

## Roadmap

That's every module from the original spec except multi-repo-per-project (deliberately deferred at the Phase 2 schema design) and the Slack/Jira/Notion-style future integrations, which the architecture was built to accommodate without a rewrite (see each phase's service-layer separation).

Each phase shipped with its own models, endpoints, services, and frontend UI — same depth throughout, including two real bugs (a test-suite bootstrap failure, a cache/authorization ordering bug) and a rate-limiting gap caught and fixed during this final hardening pass rather than glossed over.
