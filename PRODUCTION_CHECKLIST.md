# Production Checklist

## Covered by this codebase already

- [x] Passwords hashed (bcrypt, 12 rounds), never logged or returned by any endpoint
- [x] GitHub tokens encrypted at rest (AES-256-GCM), `select: false` on the schema field
- [x] JWT access + rotating refresh tokens, refresh token in an httpOnly cookie
- [x] Rate limiting on every mutating/expensive endpoint, keyed per-user (not just IP) where authenticated - see `middleware/rateLimiters.js`
- [x] Webhook signature verification (HMAC-SHA256, constant-time comparison)
- [x] Input validation (`express-validator`) on all write endpoints
- [x] Helmet security headers, scoped CORS (single origin via `CLIENT_URL`)
- [x] Structured JSON logging with a request ID on every log line (`utils/logger.js`, `middleware/requestContext.js`)
- [x] Fail-fast startup validation of secrets' *shape*, not just presence (`config/validateEnv.js`)
- [x] Liveness (`/api/health`) and readiness (`/api/health/ready`, checks Mongo + Redis) endpoints
- [x] Graceful shutdown (`SIGTERM`/`SIGINT` drain in-flight requests before exiting)
- [x] Redis-backed caching on hot GET paths with explicit invalidation on writes (`utils/cache.js`) - never a hard dependency; falls through to the DB on any cache failure
- [x] Every list endpoint paginated with a server-enforced max page size

## Deliberately deferred - do this before scaling past early users

- [ ] **Chroma hosting**: no managed Render add-on exists for it; you must self-host or use Chroma Cloud (see `DEPLOYMENT.md`). Back it up - a lost Chroma volume means every project needs its commits re-analyzed to regenerate memories.
- [ ] **MongoDB backups**: Atlas free/shared tiers have limited backup options. Move to a dedicated tier with continuous backups before this holds real user data.
- [ ] **Rotate `GITHUB_WEBHOOK_SECRET`/`ENCRYPTION_KEY` on a schedule.** Rotating `ENCRYPTION_KEY` specifically requires decrypting every stored GitHub token with the old key and re-encrypting with the new one in one migration - there's no rotation script in this codebase yet.
- [ ] **Log retention/alerting**: logs currently just go to stdout (Render captures them). Wire to a real sink (Datadog, Better Stack, etc.) and set an alert on the 5xx rate before this matters to anyone but you.
- [ ] **GitHub OAuth App verification**: unverified OAuth Apps show a generic "unverified" warning to installing users; get it verified once you have real traffic.
- [ ] **Multi-instance readiness**: `vector/chromaClient.js`'s in-memory collection-id cache and the in-memory `Map`-based dedupe used nowhere critical today would need a shared cache (Redis) if the API is ever scaled beyond one instance. Currently fine at Render's default single-instance Starter plan.
- [ ] **Dependency graph / commit backfill cost caps** are per-request rate limits, not a per-project or per-org monthly cost cap - add one before opening this up beyond trusted users, since every backfill and doc generation call spends real OpenAI credits.

## Known limitations (by design, not oversights - see each phase's README notes)

- Dependency graph parsing is regex-based, not a real AST parse (dynamic imports, path aliases won't resolve)
- Global search is regex/text-index based, not semantic (that's what the Ask AI tab is for)
- One memory per commit; no learned importance scoring yet
- Architecture/folder memories regenerate on import only, not on every refresh
