# Load test results

> **Local performance only.** These numbers were measured on a single developer laptop that ran the load generator, PostgreSQL,
> Redis and the API at the same time. They are **not** a production capacity figure, and **1,000-concurrent-user capacity has not
> been demonstrated.** A real figure needs the staging environment described at the end.

Date: 2026-11-25 · Tool: k6 v2.3.0 · Scripts: `loadtest/` (reproducible; see `loadtest/README.md`).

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

## Next steps for a real capacity figure (staging)
1. Separate hosts for the load generator, the API (2+ instances behind Nginx), PostgreSQL (managed, production-sized) and Redis.
2. Size pools against `max_connections` (`docs/INFRASTRUCTURE.md`), consider PgBouncer in transaction mode.
3. Rerun 50 → 1,000 VUs with this script, then add write scenarios (booking hold/confirm with idempotency keys, uploads, messaging)
   and WebSocket connections; collect PostgreSQL CPU, `pg_stat_statements`, Redis latency and queue depth.
4. Only report a capacity figure the staging run actually demonstrates.
