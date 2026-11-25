# PetCare: Implementation Status

_Last updated: 2026-11-25 · Hardening programme, Phase 1 (full system audit) complete. **Not deployed. Not production-ready** (see "Remaining risks and blockers" and section 0)._

Legend: **Verified** = automated tests executed and passing on this machine · **Implemented** = code exists, not proven against the real external service · **Pending** = not done.

## How to run (local)
- PostgreSQL 15 (`petcare_dev`, `petcare_test`, `petcare_e2e`) and Redis via Homebrew; `pnpm install` (the pnpm store is outside iCloud, see `pnpm-workspace.yaml`).
- API: `cd backend && node_modules/.bin/tsc -p tsconfig.build.json --outDir dist.nosync && node dist.nosync/main.js` (:4000, Swagger `/api/docs`). Worker: `node dist.nosync/worker.js`. Web: `cd frontend && pnpm dev` (:3000). Build into `dist.nosync`, not `dist`: iCloud evicts `dist`, and the API then hangs silently at start-up (seen twice on 2026-11-25).
- Production topology locally: build the web app with `NEXT_PUBLIC_API_URL=http://localhost:4000`; the browser then calls the API directly.
- Demo logins: `admin@ / vet@ / reception@ / owner@demo.petcare.local`, password `DemoPassword123`.

---

## 0. Hardening programme, Phase 1 audit (2026-11-25)
Full audit documents: [`docs/SECURITY_AUDIT.md`](docs/SECURITY_AUDIT.md), [`docs/PERFORMANCE_AUDIT.md`](docs/PERFORMANCE_AUDIT.md), [`docs/API_AUDIT.md`](docs/API_AUDIT.md).

| | Critical | High | Medium | Low |
|---|---|---|---|---|
| Security | 0 | 3 | 9 | 7 |
| Performance / scalability | 0 | 3 | 6 | 3 |

**High findings (to fix first):**
- **SEC-01** Verified uploads can be overwritten through the still-valid signed upload URL, bypassing MIME, checksum and malware checks (code).
- **SEC-02** Two tabs refreshing at once end the session (**reproduced**: `200` then `401 REFRESH_REUSED`).
- **SEC-03** Google sign-in links to a pre-registered unverified account and keeps its password (account pre-hijacking, code).
- **PERF-01** 2–3 DB queries per authenticated request in the guard · **PERF-02** pool, statement timeout and slow-query logging unconfigured · **PERF-03** 134 of 199 list queries without a row cap.

Not done in Phase 1: dynamic IDOR sweep of every `:id` route, real R2 test (no credentials), any load test. **No capacity figure is claimed.**

## 1. Architecture decisions (2026-11-24)
| # | Decision | Where it is implemented / documented |
|---|---|---|
| 1 | **Web-only product** (PRD §1). No native apps. The backend API contracts support a future React Native client without major changes. | `docs/MOBILE_API.md`; native token endpoints and socket tickets (M-1, V-1) |
| 2 | **`app.<domain>` on Vercel, `api.<domain>` on a Hostinger VPS.** The browser calls the API and WebSocket directly; Vercel never proxies API or WebSocket traffic. Cookies are scoped to the parent domain, CORS uses an explicit credentialed allowlist, and sockets use single-use tickets. | `docs/INFRASTRUCTURE.md`, `docs/SECURITY.md` (production checklist) |
| 3 | **API, worker, PostgreSQL and Redis kept separate.** Recommendation: **managed PostgreSQL in production** (same region as the VPS, TLS, IP allowlist, PITR ≥ 7 days, non-superuser NOBYPASSRLS runtime role) plus daily logical backups to a separate R2 bucket; self-hosted PostgreSQL acceptable for staging. Redis private, password, AOF, `noeviction`. | `docs/INFRASTRUCTURE.md` (evaluation table: reliability, security, backups, recovery, cost) |
| — | Payments remain **out of scope** (no payment code, routes or providers). | Contract test asserts no payment paths in the API |

## 2. Audit findings: status
| ID | Finding | Fix | Status |
|---|---|---|---|
| R-1 | AWS SDK default checksums break presigned URLs on Cloudflare R2 | `requestChecksumCalculation/responseChecksumValidation = WHEN_REQUIRED` (configurable), explicit R2 credentials | **Implemented; offline-verified only.** Unit tests prove presigned URLs carry no checksum parameters. `pnpm --filter backend test:r2` performs a real R2 round trip (presigned PUT/GET, multipart, tamper rejection, delete), but **it has not been run: no R2 credentials were available.** No mocked result is claimed as R2 proof. |
| S-1 | Verification and reset links stored in Redis job payloads | Jobs carry only an email ID; message encrypted (AES-256-GCM) in `outbound_emails`, wiped after delivery or final failure, purged after 30 days | **Verified** (`email-outbox.int-spec`, `data-crypto.spec`, `workers.int-spec`) |
| P-1 | 73 foreign keys without indexes | 60 indexes; 13 low-traffic catalogue FKs deliberately left (list asserted) | **Verified** (`database.int-spec`: indexes exist, planner uses them; `prisma migrate diff` shows no drift) |
| M-1 | No refresh flow for non-browser clients | `POST /auth/token`, `/auth/token/refresh`, `/auth/token/revoke`; channel-bound refresh tokens; sessions record client type and device | **Verified** (`native-auth-realtime.int-spec`) |
| V-1 | WebSocket authentication depended on cookies reaching the API host | Single-use 60 s socket tickets (hashed in Redis); parent-domain cookies; frontend calls `NEXT_PUBLIC_API_URL` directly | **Verified** in integration tests **and in a real browser** (E2E realtime test in production topology) |

## 3. Defects found and fixed during this verification
| Defect | Impact | Fix and test |
|---|---|---|
| Local-driver signed file URLs used the **web** origin | With split `app.`/`api.` origins, document uploads and downloads (incl. medical passport) returned 404. Found by E2E in production topology. | URLs now use `API_URL`; unit test pins the origin |
| 429 responses showed **"ThrottlerException: Too Many Requests"** to users | Leaked a framework class name; poor UX | Error filter replaces framework exception text; `test/unit/error-filter.spec.ts` |
| API client could lose the error body after a refresh or step-up round trip | Reproduced 200/200 on Node 22 when GC runs between reading `res.clone()` and the original; surfaced as a generic "Request failed (403)" instead of `STEP_UP_REQUIRED`. Not observed in browsers, but the client no longer depends on it. | Body read once and replayed; regression tests in `api.test.ts` |
| Native-token audit/test expectations, E2E email matchers, unverified-recipient transfer | Test bugs (the app behaved correctly: unverified accounts cannot accept a pet) | Tests corrected; the unverified case is now asserted as a negative check |

## 4. Test results (executed 2026-11-24 on this machine)c
| Suite | Result | Notes |
|---|---|---|
| Backend `tsc` / ESLint | ✅ 0 errors / ✅ 0 errors (1 warning) | |
| Backend unit + integration + security + worker (Jest, 23 suites) | ✅ **153/157 in the final full run; the 4 failures were all in `transfers-security`, which then passed 7/7 when rerun alone** | Root cause of the 4: the machine stalled (swap 7.3/8 GB, ~4 GB disk free). The file took 902 s, longer than the 15-min access-token lifetime, so later requests got a correct 401. Previous full run: 153/153. |
| Swagger contract test | ✅ 3/3 | All 323 operations have summaries; no stale entries; every documented route exists; no payment paths |
| Compiled API smoke test (`node dist/main.js`) | ✅ | health ready (DB + Redis), native-token errors, socket-ticket 401, `/payments` 404, security headers, CORS allows `app` origin and refuses others |
| Backend production build (`nest build`) | ✅ 161/161 files | |
| Frontend `tsc` (app + E2E) / ESLint | ✅ 0 errors / ✅ 0 errors (12 warnings) | |
| Frontend unit/component (Vitest) | ⏭️ Result not recorded (placeholder left by the previous session); not rerun on 2026-11-25 | |
| Frontend production build (`next build`, production topology) | ✅ Built 2026-11-25 with `NEXT_PUBLIC_API_URL=http://localhost:4000` | 77 routes; API origin compiled in; no rewrites |
| **Playwright E2E, production topology** (browser → API directly; compiled API, worker, Next.js production server, PostgreSQL, Redis) | ✅ **7/7 passed** on 2026-11-25 in Google Chrome (headed) | Plus an 88-page, 5-role smoke run in Chrome: 85 clean, 3 expected 403s on pages hidden from that role. | 7 journeys: full care journey (14 steps), stranger isolation, caregiver invitation and revocation, ownership transfer, clinic consent and tenant isolation, safe redirects, realtime WebSocket delivery |
| E2E history | One earlier run failed after a 22-minute machine stall (expired access token, then a refresh delayed by the stall); immediate rerun passed 7/7 | Recorded, not hidden |
| Live R2 test | ⏭️ **Skipped (5 tests)**, no credentials | Must run before production |
| `pnpm audit` | 5 known advisories (3 high, 2 moderate), all previously assessed: frontend `zod` (client-side form validation), `deepmerge-ts`/`effect` (Prisma config tooling), `glob`/`minimatch` (Nest CLI) | No new advisories from the test tooling |

### Coverage
| | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| Backend (all source files, incl. workers; last complete run) | 77.1% | 49.7% | 67.7% | 82.5% |
| Frontend (`lib`, `hooks`, `components`, proxy) | Not recorded (placeholder left by the previous session); rerun in Phase 10 | | | |

Reviewed gaps (backend, lowest line coverage): `pet-summary.service` 21%, `appointment-events` 24%, `geocoding.service` 25%, `reminder-content` 27%, `malware-scanner` 29%, `lifestyle.service` 36%, `google-oauth.service` 43%, `notification.worker` 44%, `pets.service` 49%. Branch coverage (~50%) is the weakest dimension; error paths in services are under-tested. Frontend: library, auth pages and key workflow components are covered; most page components (`app/**/page.tsx`) are not unit-tested and rely on E2E.

## 5. Remaining risks and blockers (before any deployment)
**Critical / must resolve:**
1. **R2 not verified against a real bucket.** Run `test:r2` with a staging bucket and token.
2. **No infrastructure provisioned:** Vercel project, VPS (Nginx, TLS, firewall, systemd), managed PostgreSQL with PITR, private Redis, DNS. The Nginx config in `docs/INFRASTRUCTURE.md` is unvalidated.
3. **Backups/PITR on the chosen database not tested**; RPO/RTO need business sign-off (proposed RPO ≤ 15 min, RTO ≤ 4 h).
4. **No monitoring or alerting** (errors, latency, queue backlog, failed jobs, uptime).

**High:**
5. RLS is stage 1 (9 tables, permissive without a tenant); see `docs/RLS.md`.
6. Malware scanning (ClamAV) optional and not exercised in tests against a real clamd.
7. Branch coverage about 50% backend, 26% frontend.
8. Registration reveals existing emails (409, rate-limited).

**Medium / accepted for now:**
9. CSP requires `'unsafe-inline'` scripts (Next.js bootstrap).
10. Accepted dependency advisories (above).
11. Socket.IO scaling beyond one API instance needs the Redis adapter and sticky sessions.
12. Google sign-in for native apps (PKCE plus token exchange) not implemented (web OAuth works).

**Environment:** this machine is ~97% full on disk with swap nearly exhausted, and the repo sits in iCloud (files evicted to cloud, re-read slowly). Expect slow and occasionally stalled test runs; the two flaky failures above were traced to this, not to the application.

## 6. Next steps (proposed order)
1. Provision a **staging** environment (VPS + Vercel preview + staging R2 + DB) and run `test:r2` plus the E2E suite against it.
2. Monitoring and alerting; backup/PITR restore drill on the chosen database.
3. RLS stage 2; branch-coverage improvements in the low-coverage services above.
4. Production cut-over only after the critical items are verified.

---
Earlier history: Phases 1–9 of the original roadmap (2026-11-20 to 11-23); security hardening and payment removal (11-24); Phase 1 audit (11-24). See `CHANGELOG.md`.
