# Infrastructure architecture and decisions

_Decided 2026-11-24. Supersedes the single-host assumptions in docker-compose (which remains for local and staging use)._

## Decisions
1. **Web-only product** (PRD §1). No native apps now. The API is designed for future React Native clients without backend changes: body-based token flow, socket tickets, stable `/api/v1` contracts (see `docs/MOBILE_API.md`).
2. **Domains:** frontend `app.<domain>` on **Vercel**; API `api.<domain>` on a **Hostinger VPS** behind Nginx with TLS.
3. **Separation:** API, background worker, PostgreSQL and Redis run as separate processes/services. PostgreSQL and Redis are never publicly reachable.

## Request topology
```
Browser ──https──▶ app.<domain> (Vercel: Next.js SSR/static)
   │                    └─ server-side fetches ──▶ https://api.<domain>/api/v1 (API_INTERNAL_URL)
   ├──https (fetch, credentials)──▶ api.<domain>/api/v1   (CORS allowlist: https://app.<domain>)
   └──wss (Socket.IO)───────────▶ api.<domain>/socket.io (auth: short-lived single-use socket ticket)
api.<domain>: Nginx (TLS, HSTS, websocket upgrade, body limits) ──▶ NestJS API (127.0.0.1:4000)
                                                                 ──▶ worker (no inbound port)
NestJS ──private──▶ PostgreSQL (TLS) · Redis (password, private interface) · Cloudflare R2 (S3 API) · SMTP
```
- The browser calls the API **directly** (`NEXT_PUBLIC_API_URL=https://api.<domain>`). Vercel does not proxy API or WebSocket traffic. As a result, client IPs reach the API through exactly one proxy (Nginx, `TRUST_PROXY=1`), and Vercel function limits never apply to API calls.
- **Cookies** are set by the API with `Domain=.<domain>` (`COOKIE_DOMAIN`), `Secure`, `HttpOnly` (except the CSRF token and the non-secret session indicator), and `SameSite=Lax`. `app.` and `api.` are same-site, so cookies flow on credentialed requests. The Next.js route proxy on `app.` can read the `pc_session` indicator, and frontend JavaScript can read the CSRF token for the double-submit header.
- **WebSockets** authenticate with a **socket ticket**: `POST /api/v1/auth/socket-ticket` returns a random, single-use ticket valid for 60 s, bound to the session. The client passes it in the Socket.IO `auth` payload on every (re)connect. This does not depend on cookies reaching the socket host, and works for future mobile clients. Cookie or Bearer authentication on the socket remains as a fallback.

## Database hosting evaluation
| Criterion | Managed PostgreSQL (e.g. a provider with HA, PITR and private networking/IP allowlists; same region as the VPS) | Self-hosted PostgreSQL on Hostinger VPS |
|---|---|---|
| Reliability | Automated failover/standby (on HA tiers), patched minor versions, monitored storage | Single VM: VM, disk or OS failure means downtime until manual recovery; HA needs a second VPS plus replication tooling |
| Security | TLS enforced, encryption at rest, network allowlists, audit features, no SSH surface on the DB host | Must be hardened manually (pg_hba, TLS certs, firewall, OS patching); shares the blast radius with other services if co-located |
| Backups | Automated daily snapshots plus **point-in-time recovery** (WAL) with retention policy | Must build and operate: `pg_dump`/`pgBackRest`, WAL archiving to off-site storage (e.g. R2), encryption, retention, monitoring |
| Recovery | Restore to a new instance or point in time from a console/CLI; predictable RTO | Manual; RTO depends on operator availability and practice |
| Cost | Higher monthly cost (typically a few times a small VPS for an HA tier); no ops labour for the DB | Lowest infrastructure cost; significant hidden ops cost and risk |
| Latency | Must be in the **same region/provider network** as the API VPS (cross-provider adds ~1–5 ms in-region, more across regions) | Lowest (local/private network) |
| Compliance (medical data) | Easier to evidence (encryption, backups, access logs) | Must be documented and evidenced manually |

**Recommendation: managed PostgreSQL for production**, in the same region as the API VPS, with TLS required, IP allowlisting to the VPS only, PITR enabled (≥ 7 days), and daily logical backups (`deploy/backup/pg-backup.sh`) to a separate R2 bucket as a second, provider-independent copy. It must support a non-superuser runtime role without `BYPASSRLS` (required for tenant RLS, see `docs/RLS.md`). PetCare stores medical records, so durability and recoverability matter more than the cost difference. Self-hosting is acceptable for **staging**.
- **Redis:** a separate small VPS or a dedicated container on a private interface, `requirepass`, AOF persistence, `maxmemory-policy noeviction` (BullMQ requirement), not internet-reachable. Managed Redis is optional: Redis holds queues and short-lived state, and the transactional outbox and DB-backed email outbox make job loss recoverable.
- **Targets to confirm with the business:** RPO ≤ 15 min (PITR), RTO ≤ 4 h, restore drills monthly.

Exact prices change and must be checked with providers before purchase. This document intentionally does not quote figures.

## Environments
| | Development | Staging | Production |
|---|---|---|---|
| Web | `next dev` | Vercel preview/staging project | Vercel production (`app.<domain>`) |
| API/worker | local | VPS (staging) | VPS (`api.<domain>`) |
| PostgreSQL | local | self-hosted on staging VPS | managed (recommended) |
| Redis | local | staging VPS | private Redis |
| R2 | local driver | `petcare-staging` bucket | `petcare-prod` bucket (separate keys) |

## Configuration by host
| Variable | Vercel (web) | VPS (API + worker) |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `https://api.<domain>` (public, baked into the build) | — |
| `NEXT_PUBLIC_SOCKET_URL` | optional; defaults to `NEXT_PUBLIC_API_URL` | — |
| `API_INTERNAL_URL` | `https://api.<domain>` (server-side rendering fetches) | — |
| `APP_URL` / `CORS_ORIGINS` | — | `https://app.<domain>` |
| `COOKIE_DOMAIN` / `COOKIE_SECURE` | — | `.<domain>` / `true` |
| `TRUST_PROXY` | — | `1` (Nginx) |
| `GOOGLE_CALLBACK_URL` | — | `https://api.<domain>/api/v1/auth/google/callback` |
| `DATABASE_URL` | — | managed PostgreSQL, runtime role, `sslmode=require` |
| `REDIS_URL` | — | private Redis with password |
| `STORAGE_DRIVER=s3`, `S3_*` | — | R2 endpoint, bucket, `S3_REGION=auto`, `S3_FORCE_PATH_STYLE=true`, bucket-scoped token |
| Secrets (`JWT_ACCESS_SECRET`, `STORAGE_SIGNING_SECRET`, `MFA_ENCRYPTION_KEY`, `DATA_ENCRYPTION_KEY`) | **never** | secret store / root-only env file |

The web app holds no secrets. Everything on Vercel is public by design (`NEXT_PUBLIC_*`) or a URL.

## Sizing and operations (added 2026-11-25)
- **Connection budget:** every API and worker process opens up to `DATABASE_POOL_SIZE` connections (default 10). Keep
  `(API instances + worker instances) × DATABASE_POOL_SIZE` below PostgreSQL `max_connections` minus ~20 for migrations, backups and
  admin sessions. Example: 3 API + 1 worker at 10 each = 40 of a 100-connection server. Beyond a few instances, put PgBouncer
  (transaction mode) in front. `statement_timeout` 30 s and `idle_in_transaction_session_timeout` 60 s are applied per connection;
  also set them on the runtime role as a backstop (`ALTER ROLE petcare_app SET statement_timeout = '30s'`).
- **Slow queries:** the API logs queries slower than `SLOW_QUERY_MS` (500 ms) with SQL shape only; also enable
  `log_min_duration_statement` and `pg_stat_statements` on the server.
- **HTTP timeouts:** request 60 s, headers 20 s, keep-alive 65 s; set Nginx `proxy_read_timeout` ≥ 60 s and `keepalive_timeout` < 65 s.
- **Scaling out:** the API is stateless (sessions in PostgreSQL; rate limits, auth cache, socket tickets and public cache in Redis).
  Run 2+ instances behind Nginx. Socket.IO needs sticky sessions for the polling transport, or WebSocket-only transport; the per-user
  socket cap is per instance.
- **Workers:** scale independently of the API. Per-queue concurrency via `WORKER_CONCURRENCY_<QUEUE>`. Monitor `GET /health/workers`
  (503 when no worker has beaten in 45 s) and `GET /admin/queues` (depth and recent failures; failed jobs kept 30 days / 10,000).
- **Redis:** `maxmemory-policy noeviction` (BullMQ), AOF on. Only bounded data lives there: queues (bounded retention), rate-limit
  counters, 30 s auth-cache entries, the public cache (catalogs and articles only; free-text searches are never cached).
- **TRUST_PROXY** must be set explicitly in production (1 behind Nginx); the API refuses to start without it.
- **Measured capacity:** none for production yet. See `docs/LOAD_TEST_RESULTS.md` (local laptop only).

## Nginx on `api.<domain>` (essentials; not yet validated on the VPS)
```nginx
server {
  listen 443 ssl http2;
  server_name api.<domain>;
  ssl_protocols TLSv1.2 TLSv1.3;
  add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
  client_max_body_size 2m;                 # JSON only; files go straight to R2 via signed URLs
  location /socket.io/ {
    proxy_pass http://127.0.0.1:4000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header X-Forwarded-For $remote_addr;   # overwrite, never append client-supplied values
    proxy_read_timeout 75s;
  }
  location / {
    proxy_pass http://127.0.0.1:4000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto https;
  }
}
```
With one API instance, Socket.IO needs no sticky sessions. With several instances, enable sticky sessions (or WebSocket-only transport) and the Socket.IO Redis adapter **before** scaling out.

## Cloudflare R2
- One private bucket per environment (`petcare-staging`, `petcare-prod`); no public bucket URL or custom public domain.
- API token: *Object Read & Write*, restricted to that bucket.
- Lifecycle rule (required): delete objects under `quarantine/` after 1 day, and abort incomplete multipart uploads after 1 day.
  Uploads land in `quarantine/` and are copied to immutable `final-…` keys after verification (SEC-01). Step-by-step test-bucket
  setup: `docs/R2_SETUP.md`.
- Bucket CORS: `AllowedOrigins: ["https://app.<domain>"]`, `AllowedMethods: ["PUT", "GET"]`, `AllowedHeaders: ["content-type"]`, `ExposeHeaders: ["etag"]`, `MaxAgeSeconds: 3600`.
- Verification before go-live: `R2_TEST_ENDPOINT=… R2_TEST_BUCKET=petcare-staging R2_TEST_ACCESS_KEY_ID=… R2_TEST_SECRET_ACCESS_KEY=… pnpm --filter backend test:r2` (presigned PUT and GET, multipart, tamper rejection, delete). **Status: not run; no credentials available yet.**

## VPS baseline
- Ubuntu LTS with unattended security updates; SSH keys only, no root login; firewall allows 22 (restricted source), 80 and 443 only.
- API and worker as separate systemd services (or containers) under a non-root user, `Restart=always`, with graceful shutdown (BullMQ jobs finish or return to the queue). Log rotation via journald limits.
- Health checks: `GET /api/v1/health/ready` from the uptime monitor. Alert on queue backlog and failed jobs (Phase 3 monitoring).

## Deployment status
**Nothing is deployed.** No Vercel project, VPS, managed database, R2 bucket or DNS has been provisioned from this repository. Deployment starts only after the open items in `IMPLEMENTATION_STATUS.md` are resolved and verified.
