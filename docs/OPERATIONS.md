# Operations and production readiness

Status legend: ✅ verified in this repository · ⚠️ implemented but not verified end-to-end here · ❌ not done (operator or future work)

## Deployment
| Item | Status | Notes |
|---|---|---|
| Container images (`backend/Dockerfile`, `frontend/Dockerfile`) | ⚠️ | Multi-stage, non-root user, healthcheck on `/api/v1/health/live`. Not built locally (disk space); CI does not build images yet. |
| `docker-compose.yml` stack | ✅ config validates (`docker compose config`) · ⚠️ not started | Postgres, Redis (password), MinIO, Mailpit, migrate job (owner role), API and worker (runtime role `petcare_app`, NOBYPASSRLS), web. |
| Production config guard | ✅ | Startup fails on development secrets, weak storage secret, `EMAIL_DRIVER≠smtp`, `STORAGE_DRIVER≠s3`, insecure cookies, missing `MFA_ENCRYPTION_KEY`, or non-https/wildcard CORS. |
| TLS / HSTS | ❌ operator | Terminate TLS at the load balancer or reverse proxy and add HSTS there. Cookies are `Secure` in production. |
| Network exposure | ❌ operator | Public: `app.<domain>` (Vercel) and `api.<domain>` (Nginx on the VPS only; HTTP and WebSocket). The API process listens on 127.0.0.1; Postgres and Redis are never public. With `TRUST_PROXY=1`, Nginx must overwrite `X-Forwarded-For` (see `docs/INFRASTRUCTURE.md`), or clients could spoof it and evade per-IP rate limits. |
| CI (`.github/workflows/ci.yml`) | ⚠️ written, not run here | Lint, typecheck, unit, integration (with migration drift check), build, Playwright E2E. Recommended addition: an integration job that runs as a non-bypass DB role (see `docs/RLS.md`). |

## Monitoring
| Item | Status | Notes |
|---|---|---|
| Liveness/readiness | ✅ | `GET /api/v1/health/live`, `GET /api/v1/health/ready` (database and Redis). |
| Structured logs | ✅ | pino JSON with request IDs. Request bodies, cookies, authorization headers and URL tokens are redacted. |
| Audit trail | ✅ | `audit_logs`, append-only at the DB level (trigger). Admin UI with filters. |
| Business health | ✅ | Admin analytics include failed notification deliveries, the verification queue, open tickets and reported reviews. |
| Metrics, tracing, error tracking | ❌ | No Prometheus/OpenTelemetry/Sentry yet. Recommended: OpenTelemetry for HTTP, Prisma and BullMQ; alerts on 5xx rate, p95 latency, queue depth, failed jobs and outbox lag. |
| Queue monitoring | ❌ | BullMQ failed jobs are retried with backoff and stay in Redis. Add a dashboard (e.g. Bull Board behind admin auth) or metrics. |

## Backups and recovery
| Item | Status | Notes |
|---|---|---|
| Logical backup script | ✅ | `deploy/backup/pg-backup.sh` (custom format, compressed, SHA-256 sidecar). |
| Restore drill | ✅ ran successfully against the local E2E database | `deploy/backup/restore-drill.sh` restores into a throwaway database and checks row counts of the critical tables, migration history, the 9 RLS policies and the audit trigger. |
| Schedule, off-site copies, encryption | ❌ operator | Run daily; keep 30+ days on separate, versioned, encrypted storage. |
| Point-in-time recovery | ❌ operator | Enable WAL archiving or managed PITR. RPO and RTO targets are still undefined (spec GAP-31). |
| Object storage | ❌ operator | Enable bucket versioning and encryption at rest. Files are private and only reachable via short-lived signed URLs. |
| Redis | ⚠️ | AOF persistence in compose. Redis holds queues, rate limits and step-up markers; losing it loses in-flight jobs (the outbox re-relays unprocessed events). |

## Integrations
| Integration | Status |
|---|---|
| Payments | **Removed: out of scope.** No provider, checkout, webhooks or refunds. Invoices are documents only. |
| Email (SMTP) | ⚠️ required in production; the log driver is used in dev and tests. |
| AI assistant | ⚠️ optional (`ANTHROPIC_API_KEY` plus the `ai_assistant` flag); disabled when unset. |
| Malware scanning | ⚠️ optional ClamAV (`--profile scan`, `MALWARE_SCANNER=clamav`). Recommended for production. |
| SMS / push / Google sign-in / geocoding | ⚠️ optional; each disables itself when not configured. |

## Runbook snippets
- **Rotate the JWT secret:** set a new `JWT_ACCESS_SECRET` and restart. Access tokens become invalid and clients refresh. To force everyone to sign in again, revoke all `user_sessions`.
- **Suspend a compromised account:** Admin → Users → Suspend (requires step-up). Sessions are revoked immediately and sockets drop within 60 s.
- **Restore:** `pg_restore` into a new database, run `restore-drill.sh` checks, then point the app at it. Run migrations as the owner role.
