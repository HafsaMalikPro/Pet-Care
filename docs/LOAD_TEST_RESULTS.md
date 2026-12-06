# Load test results

> **Local performance only.** These numbers were measured on a single developer laptop that ran the load generator, PostgreSQL,
> Redis and the API at the same time. They are **not** a production capacity figure, and **1,000-concurrent-user capacity has not
> been demonstrated.** A real figure needs the staging environment described at the end.

Date: 2026-11-25, large-dataset section 2026-11-26 · Tool: k6 v2.3.0 · Scripts: `loadtest/` (reproducible; see `loadtest/README.md`).

## Environment
| Item | Value |
|---|---|
| Machine | MacBook Air, 8 cores, 8 GB RAM. Swap 5.2 / 6 GB in use during the 1,000-VU runs, ~0.4 GB RAM free |
| Co-located | k6 (load generator), PostgreSQL 15 (`max_connections` 100), Redis 7, the API under test, plus the idle dev stack (API, worker, Next.js) |
| API | Compiled build (`node dist.nosync/main.js`), `NODE_ENV=development`, `LOG_LEVEL=warn`, one instance on :4100 (and a second on :4101 for one run) |
| Database | Separate `petcare_load` database: migrations + reference seed + demo clinic, plus **1,000 synthetic owners** (each with a household, a pet and a live session; `@test.petcare.local`) |
| Pool | Default `DATABASE_POOL_SIZE=10` per instance; statement timeout 30 s |
| Rate limits | Per-user limit unchanged (300/min). The per-IP ceiling was raised for this instance only (`RATE_LIMIT_IP_PER_MINUTE=1000000`) because every k6 request comes from one IP |
| Worker | Not running against `petcare_load` (the workload is read-mostly) |

## Workload
Each virtual user is one owner with their own token, choosing a "page" at random and then **thinking 2–5 s**:
| Page | Share | Requests |
|---|---|---|
| Dashboard | 40 % | `GET /auth/me`, `GET /pets`, `GET /notifications/unread-count` |
| Pet profile | 20 % | `GET /pets/:id`, `GET /appointments` |
| Clinic browsing | 20 % | `GET /clinics?pageSize=12`, `GET /clinics/:slug` |
| Availability | 10 % | `GET /clinics/:id/availability` (7 days) |
| Catalogs and content | 10 % | `GET /species`, `GET /vaccines`, `GET /content?type=LIBRARY` |

Every `GET /pets` response was checked to contain **exactly the caller's own pet**; any other result counts as a cross-user leak.
Stages per level: 20 s ramp-up, 60 s hold, 10 s ramp-down. Not covered: writes (booking, uploads, messaging), registration and login
(tokens were pre-issued; login is deliberately rate-limited), WebSockets, worker throughput.

## Results
| VUs | Instances | Requests | Req/s | Failed | p50 | p95 | p99 | Max | Cross-user leaks | API CPU (max) | API RSS (max) | PG conns (max) | Redis |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 50 | 1 | 2,624 | 28.5 | 0.00 % | 5 ms | 40 ms | 55 ms | 145 ms | 0 | 77 % | 237 MB | 7 | 12.7 MB |
| 100 | 1 | 5,245 | 56.4 | 0.00 % | 5 ms | 39 ms | 49 ms | 128 ms | 0 | 67 % | 242 MB | 10 | 12.8 MB |
| 250 | 1 | 13,031 | 139.0 | 0.00 % | 5 ms | 48 ms | 85 ms | 184 ms | 0 | 129 % | 261 MB | 10 | 13.0 MB |
| 500 | 1 | 23,873 | 256.1 | 0.00 % | 96 ms | **510 ms** | 929 ms | 1.5 s | 0 | 212 % | 348 MB | 10 | 13.5 MB |
| 1,000 | 1 | 26,477 | 276.8 | **0.87 %** | 1.0 s | **3.7 s** | 11.3 s | 29.9 s | 0 | 253 % | 459 MB | 10 | 14.3 MB |
| 1,000 | 2 | 29,182 | 310.2 | 0.00 % | 0.8 s | **3.6 s** | 6.6 s | 11.0 s | 0 | — | — | 20 | — |

Against the initial targets (read p95 < 500 ms, p99 < 1 s, errors < 1 %, no leaks, no crashes, no unbounded memory, no pool
exhaustion): **met up to 250 VUs; at the edge at 500 VUs** (p95 510 ms, p99 929 ms, 0 errors); **not met at 1,000 VUs.**
- No application errors were logged in any run, no process crashed, and API memory returned to baseline between levels.
- The 0.87 % failures at 1,000 VUs (single instance) were requests that did not complete under saturation; with two instances every
  one of 29,182 requests returned 200.
- Redis memory stayed flat (12.7 → 14.3 MB): the caches did not grow without bound.

### Where the time went (1,000 VUs, two instances)
| Endpoint | p50 | p95 | Share of total time |
|---|---|---|---|
| `GET /auth/me` | 876 ms | 5.35 s | 18.7 % |
| `GET /pets` | 788 ms | 3.17 s | 15.4 % |
| `GET /pets/:id` | 1.05 s | 5.83 s | 11.2 % |
| `GET /notifications/unread-count` | 582 ms | 2.06 s | 11.0 % |
| `GET /clinics` | 909 ms | 5.52 s | 10.5 % |
| `GET /clinics/:slug` | 848 ms | 2.85 s | 8.2 % |
| `GET /appointments` | 803 ms | 3.06 s | 8.0 % |
| `GET /clinics/:id/availability` | 1.09 s | 4.67 s | 5.1 % |
| `GET /species` (cached) | 803 ms | 4.70 s | 4.4 % |
| `GET /vaccines` (cached) | 825 ms | 3.45 s | 4.4 % |
| `GET /content` | 640 ms | 2.19 s | 3.1 % |

### Interpretation
- Throughput flattened at **~280–310 req/s regardless of one or two API instances**, and endpoints answered **from the Redis cache**
  queued as long as database-heavy ones. A single slow query would show up as one slow endpoint; uniform queueing points at a shared
  bottleneck. On this run that is the machine itself (CPU shared with k6 and PostgreSQL, heavy swapping), so these results cannot
  separate application limits from laptop limits.
- The API scaled out without errors (two instances, shared PostgreSQL and Redis, 20 pooled connections, no cross-instance issues),
  which supports the stateless design but does not measure how far it scales.
- `GET /auth/me` is the most expensive frequent request (profile, memberships and households). It runs once per app load in the real
  front end, so this workload over-weights it.

## Large datasets, dashboards, reports and pagination (2026-11-26)
Script `loadtest/heavy.k6.js`, data from `loadtest/setup-heavy.js` (load database only). The data: 200,000 notifications for one owner, 200,000 audit-log rows, 5,000 stock items with batches, and 20,000 issued invoices for one clinic. 40 owner VUs plus one clinic, one admin and one paging VU, 60 s, against one API instance using the NOBYPASSRLS runtime role. Each staff account is paced under the real per-user rate limit (300/min, **not** raised); `rate_limited_429` = 0. All checks passed (2,944 requests, 0 errors).

Latency in ms. The "before" column is the same run before the fixes below.

| Endpoint | p50 | p95 | p99 | p95 before |
|---|---|---|---|---|
| Owner dashboard | 8 | 28 | 174 | 143 |
| Clinic dashboard | 42 | 77 | 152 | 393 |
| Clinic report, 1 year over 20k invoices | 42 | 104 | 117 | 195 |
| Invoice list, page 1 | 25 | 50 | 54 | 338 |
| Invoice list, page 700 | 48 | 78 | 114 | 461 |
| Inventory, low stock (5k items) | 12 | 22 | 27 | 44 |
| Inventory search | 18 | 46 | 48 | 74 |
| Admin analytics | 10 | 35 | 94 | 203 |
| Admin user search | 13 | 20 | 33 | 106 |
| Audit log, first page (200k rows) | 31 | 47 | 88 | 261 |
| Audit log, next page by cursor | 5 | 14 | 31 | n/a (no cursor offered) |
| Audit log, offset page 2,000 | 22 | 31 | 61 | 111 |
| Notifications, first page (200k rows) | 43 | 107 | 278 | 502 |
| Notifications, next page by cursor | 4 | 13 | 16 | n/a (no cursor offered) |
| Notifications, offset page 5,000 | 58 | 125 | 134 | 180 |
| Unread count | 35 | 64 | 72 | 134 |

Fixes between the runs:
- A missing `invoices (clinicId, createdAt DESC)` index: every invoice page sorted all of the clinic's invoices. Migration `20261126090000_invoice_clinic_created_index`.
- Offset pages of notifications and audit logs now also return `meta.nextCursor`. Clients can switch to constant-cost keyset paging after page 1; it was previously only available if a client already had a cursor. Notification offset pages are ordered by `(createdAt, id)`, so the cursor continues exactly (integration test `positive-paths`).
- The API's slow-query log (`SLOW_QUERY_MS=200`) recorded 111 slow queries before the fixes and **0** after.

Part of the "before" difference is noise, because the machine was shared. The invoice and slow-query changes are structural.

### Owner read workload at 100, 250 and 500 VUs: not conclusive
The 26 November reruns of `petcare.k6.js` had 0 errors and 0 cross-user leaks. But this laptop was swapping (about 4 GB of swap, load average 13), while also running the QA web app, API, worker and Chrome. The latency figures (p95 0.8–9 s) therefore measure the laptop, not PetCare, and are not reported as results. A rerun with the QA stack stopped was cancelled. The sign-in load script (`loadtest/auth.k6.js`, real argon2id parameters) is ready but has not been run. Capacity remains to be measured on staging (below).

## 1,000 concurrent users, after this round's changes (2026-11-26)
Owner workload (`petcare.k6.js`): 1,000 VUs, 90 s hold, two API instances (ports 4100 and 4101) as the NOBYPASSRLS runtime role, the PetCare QA stack stopped. **The laptop was shared** with another project's running backend, with 5.2 GB of swap in use and a load average of 8 to 20.

| Measure | Result |
|---|---|
| Requests | 31,739 (255/s) |
| Failed requests | **0.01%** |
| Cross-user data leaks (checked on every response) | **0** |
| Read latency | p50 1,664 ms · p95 3,906 ms · p99 6,782 ms · max 35,963 ms |
| API CPU (both instances) | up to 200% (all available cores) · RSS up to 319 MB · 20 DB connections |
| Slow queries (>200 ms) | 59. Mostly primary-key lookups (users, clinics, profiles), which take a few ms when the machine is idle, so this is contention, not missing indexes. Spot check: the unread count for a user with 66,666 unread notifications runs in 24 ms (EXPLAIN ANALYZE) |

**Reading:** under 1,000 concurrent users PetCare stays correct (no errors to speak of, no data crossing between users), but this machine cannot serve that load at good latency. The p95 is similar to the earlier laptop run (3.6 s). No production capacity claim is made; the staging test below is still required.

## Next steps for a real capacity figure (staging)
1. Separate hosts for the load generator, the API (2+ instances behind Nginx), PostgreSQL (managed, production-sized) and Redis.
2. Size pools against `max_connections` (`docs/INFRASTRUCTURE.md`), consider PgBouncer in transaction mode.
3. Rerun 50 → 1,000 VUs with this script, then add write scenarios (booking hold/confirm with idempotency keys, uploads, messaging)
   and WebSocket connections; collect PostgreSQL CPU, `pg_stat_statements`, Redis latency and queue depth.
4. Only report a capacity figure the staging run actually demonstrates.
