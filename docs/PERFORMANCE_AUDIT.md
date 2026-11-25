# Performance and scalability audit

_Phase 1 audit, 2026-11-25. Code review plus observations on the local stack. **No load test has been run yet** (Phase 8); nothing here
claims a capacity figure._

## Summary
| Severity | Count | IDs |
|---|---|---|
| Critical | 0 | |
| High | 3 | PERF-01, PERF-02, PERF-03 |
| Medium | 6 | PERF-04 … PERF-09 |
| Low | 3 | PERF-10 … PERF-12 |

## Architecture baseline (what already supports scaling)
- API is largely stateless: sessions in PostgreSQL, rate limits, socket tickets and step-up markers in Redis (shared across instances).
- Real-time fan-out goes through Redis pub/sub, and every API instance subscribes, so multiple instances work without sticky sessions for
  event delivery (Socket.IO polling transport still needs sticky sessions or WebSocket-only transport).
- API and worker are separate processes; jobs are deduplicated by deterministic `jobId`; outbox pattern for domain events; graceful
  shutdown hooks on API and worker; health `live`/`ready` endpoints (DB + Redis) on the API.
- 60 foreign-key indexes added previously (`database.int-spec` asserts them); exclusion constraint prevents double booking.

## High
### PERF-01 · Every authenticated request costs 2–3 database round trips before the handler runs
`AuthGuard.authenticate` loads the session joined with the user, then `AccessService.platformRoles` (second query); clinic routes add a
membership query. At 1,000 active users each making a few requests per second, this is the dominant DB load, and it scales linearly with
traffic. **Fix:** cache the resolved principal (session validity, status, roles) in Redis for ~30 s, keyed by session ID, and invalidate on
revoke, role change, suspension and membership change. Revocation latency stays bounded and documented.

### PERF-02 · Database pool and query limits are unconfigured
`PrismaService` uses defaults: pool size `2 × CPU + 1` per process, no `statement_timeout`, no `pool_timeout` tuning, and no slow-query
logging. With several API instances plus workers, the total can exceed `max_connections`; one slow query holds a connection indefinitely.
**Fix:** explicit `connection_limit`/`pool_timeout` per process documented against `max_connections`; `statement_timeout` and
`idle_in_transaction_session_timeout` on the runtime role; slow-query logging (Prisma query events over a threshold, plus
`log_min_duration_statement` on the server); PgBouncer (transaction mode) evaluated for multi-instance deployments.

### PERF-03 · Unbounded reads
134 of 199 `findMany` calls have no `take`. Many are naturally bounded (per pet), but admin, household, export, prescription and
clinic-admin queries grow with data. Pagination is offset-based (`skip/take` plus `COUNT(*)`), which degrades on deep pages of large tables.
**Fix:** audit each unbounded call; add hard caps; cursor pagination for large, append-heavy lists (audit logs, notifications, login
events, messages, admin user lists).

## Medium
| ID | Finding | Fix |
|---|---|---|
| PERF-04 | **Outbox relay is serial:** 200 events every 2 s, one `queue.add` plus one `UPDATE` per event (about 100 events/s at most). Under booking bursts the backlog grows. | Batch with `addBulk` and one `updateMany`; loop while a full batch was returned; `FOR UPDATE SKIP LOCKED` if several relays run. |
| PERF-05 | **Care-reminder roll-forward is O(all schedules):** every 30 min, one transaction per active medication schedule and feeding plan. | Process in pages; only schedules whose horizon is running out; bounded concurrency. |
| PERF-06 | **Failed jobs are never removed** (`removeOnFail: false`), and Redis runs `noeviction` (see SEC-10). | Age/count limits; metrics. |
| PERF-07 | **Document processing buffers whole files in memory** (`getObject` → `Buffer`; the local driver reads the file twice). At 25 MB per file and several concurrent jobs, worker memory spikes. | Stream: hash and magic-byte check from a stream, ClamAV INSTREAM from the same stream; bounded worker concurrency. |
| PERF-08 | **No caching** of public, read-heavy data: species and breed catalogs, clinic discovery, doctor profiles, published content, reference settings. | Redis cache with explicit invalidation on admin edits; `Cache-Control` for public endpoints. Never cache user-scoped or clinical data. |
| PERF-09 | **Workers:** concurrency 1 per queue (defaults); no worker health or readiness endpoint; no queue-depth metrics. | Per-queue concurrency settings; health endpoint or heartbeat key; queue metrics (waiting, active, failed, delayed). |

## Low
| ID | Finding |
|---|---|
| PERF-10 | Push delivery retries resend to subscriptions that already succeeded in the failed attempt (duplicate notifications). |
| PERF-11 | `/auth/me` loads profile, memberships and households on every app boot; fine now, worth caching with PERF-01. |
| PERF-12 | Socket revalidation fetches all local sockets every 60 s with `IN` lists; fine to a few thousand sockets per instance, then needs batching. |

## Environment limits observed on this machine (affect Phase 8)
- MacBook Air, 8 GB RAM, swap about 80–95 % used, about 4–5 GB free disk; the repository is in iCloud-synced `~/Desktop`, which evicts
  files (the API hung twice on evicted compiled files).
- `next dev` needed **4+ minutes per route** on first compile, so the production build is used for browser testing.
- A 1,000-virtual-user load test generated **on the same laptop** that hosts PostgreSQL, Redis, the API, the worker and the web app would
  measure the laptop, not the system. Phase 8 needs a staging environment that matches production (or at minimum a separate load generator).
