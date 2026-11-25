# Performance and scalability audit

_Audit: 2026-11-25 (Phase 1). Remediation: 2026-11-25 (Phase 2). Measured results: `docs/LOAD_TEST_RESULTS.md` (**local machine
only; no capacity figure for production is claimed**)._

## Summary
| Severity | Found | Fixed and tested | Not changed (with reason) |
|---|---|---|---|
| High | 3 | 3 | — |
| Medium | 6 | 6 | — |
| Low | 3 | 2 | PERF-11 |
| Functional bug found while optimizing | 1 | 1 | — |

## Architecture baseline (already in place)
Stateless API (sessions in PostgreSQL; rate limits, socket tickets, step-up markers in Redis); real-time fan-out through Redis
pub/sub to every instance; API and worker as separate processes; deterministic job IDs; transactional outbox; graceful shutdown
hooks; `live`/`ready` probes; foreign-key indexes; exclusion constraint against double booking.

## High
| ID | Finding | Fix | Verification |
|---|---|---|---|
| PERF-01 | 2–3 DB round trips per authenticated request in the global guard. | `AuthCacheService`: session validity, status and roles (and clinic membership) cached in Redis for ≤ 30 s, each entry stamped with a **per-user authorization version**. Every access-reducing change (session revoke, logout, password reset, suspension, role change, staff add/update/disable, MFA or email-verification change, account deletion, clinic registration) bumps the version, so cached entries are ignored at once. One Redis `MGET` per lookup; falls back to the DB if Redis fails. | Guards: revoked session, suspension, role removal and clinic removal take effect on the very next request; 0 cross-user leaks under load. |
| PERF-02 | Pool, statement timeout and slow-query logging unconfigured. | `runtimeDatabaseUrl`: `connection_limit` (default 10), `pool_timeout` (10 s), `statement_timeout` (30 s) and `idle_in_transaction_session_timeout` (60 s), added unless already in the URL (verified that Prisma applies `options=-c …`: a 2 s `pg_sleep` was cancelled at 1.2 s). Slow-query log (≥ `SLOW_QUERY_MS`, default 500) with SQL shape and duration only, never parameters. HTTP server request/header/keep-alive timeouts. | Integration (`SHOW statement_timeout` = 30 s), unit tests. |
| PERF-03 | Unbounded reads and offset-only pagination. | Re-scan showed the earlier "134 unbounded" count was inflated (most use `skipTake`, page-ID `IN` lists or are per-pet). Fixed the real ones: **public clinic directory** (loaded every matching clinic with branches, hours, services and doctors, then paged in memory) is now two-phase: ordered IDs first, full rows for the page only, capped at 2,000 candidates; **inventory** low-stock filter compares columns in SQL and pages in the DB; maintenance jobs page or cap (`expire-reservations` 1,000, `complete-prescriptions` 500, care-reminder roll-forward keyset-paged). **Keyset cursors** for notifications and audit logs (opaque, validated; new `audit_logs(createdAt DESC, id DESC)` index, migration `20261125090000`). `q` search capped at 200 characters. | Integration: cursor paging without gaps/duplicates, forged cursor → 400; low-stock total; directory filters. |

## Medium
| ID | Finding | Fix |
|---|---|---|
| PERF-04 | Serial outbox relay (≈ 100 events/s). | Batches of 500 with one `addBulk` and one `UPDATE`, looping while batches are full (≤ 10 rounds per run). Duplicates impossible (job ID = event ID). Existing outbox tests pass. |
| PERF-05 | Care-reminder roll-forward loaded every schedule. | Keyset-paged (200 per page), one transaction per item as before. |
| PERF-06 | Failed jobs never removed (Redis `noeviction`). | Bounded retention (see SEC-10). |
| PERF-07 | Document processing buffered whole files (local driver twice). | One streaming pass computes size, SHA-256 and the magic-byte header; ClamAV is streamed with backpressure; pet-photo check reads only the first bytes. |
| PERF-08 | No caching of public read-heavy data. | `PublicCacheService` (public data only): species, breeds, vaccines, reference settings (10 min, `catalog` namespace) and published articles (5 min, `content` namespace), invalidated on every admin edit; the clinic listing's "next available" hint (60 s). Stampede protection (in-process single flight + short Redis lock); free-text searches are never cached (no attacker-chosen keys in a `noeviction` Redis). | 
| PERF-09 | Concurrency 1 per queue; no worker health; no queue metrics. | Per-queue concurrency (`WORKER_CONCURRENCY_<QUEUE>`; documents 2, exports 1, notifications/reminders/events 5); worker heartbeat every 15 s with `GET /health/workers` (503 when none); `GET /admin/queues`. Verified live: `{"workers":1,"lastHeartbeatSecondsAgo":2}`. |

## Low
| ID | Finding | Status |
|---|---|---|
| PERF-10 | Push retries re-sent to devices already reached. | Fixed: per-delivery set of reached subscriptions in Redis (24 h). |
| PERF-11 | `/auth/me` loads profile, memberships and households on each app boot. | **Not changed.** It runs once per page load, not per request, and caching it would need invalidation on every profile, household and membership change; the risk of serving stale access data outweighs the saving. Revisit if profiling on staging shows it matters. |
| PERF-12 | Socket revalidation used unbounded `IN` lists. | Fixed: batched in chunks of 1,000. |

## Functional bug found while optimizing
**FUNC-01:** in the clinic directory, the text search and the emergency filter both set `OR` on the same object, so with both applied
the emergency filter silently replaced the text search. Now combined with `AND`. Regression test fails on the baseline code.

## What the load test showed (local machine)
p95 < 50 ms up to 250 virtual users; p95 510 ms at 500; saturation at 1,000 (p95 ≈ 3.6 s), with **throughput flat at ~280–310
requests/s whether one or two API instances served it** and cached endpoints queuing as long as database-backed ones. That pattern
points at the shared, memory-starved laptop (load generator, PostgreSQL, Redis and the APIs on 8 cores, swap 5.2/6 GB in use), not at
a single endpoint. Details and the next steps for a real capacity figure: `docs/LOAD_TEST_RESULTS.md`.
