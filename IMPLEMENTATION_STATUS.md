# PetCare: Implementation Status

## Approved features (26 November 2026, latest)
Design and as-built notes: `docs/APPROVED_FEATURES_DESIGN.md` · tests: `docs/TESTING_REPORT.md` · security: `docs/SECURITY_REVIEW.md` · open items: `docs/REMAINING_ISSUES.md`. Nothing was deployed or pushed.

| Feature | Status |
|---|---|
| **Accurate push delivery**: provider acceptance is `ACCEPTED`; only a device acknowledgement from the service worker (HMAC-signed, per delivery) is `DELIVERED`; per-channel labels on the notifications page; a message counts as Delivered only on a device ack | **Verified**: integration (both DB roles), unit, and live through Google FCM in Chrome (ack → DELIVERED) |
| **Message attachments**: photos and PDFs from owners and clinic staff; quarantine → verified final copy (size, type signature, SHA-256, ClamAV when enabled); private storage, 5-minute signed links, audited downloads; RLS; idempotent send; automatic upload retry; unsent uploads expire after 24 h | **Verified**: integration, BOLA sweep, component, Chrome (interrupted upload, byte-identical download). Malware scanning needs ClamAV in production |
| **Drug-interaction checks**: licensed-source framework (sources, rows, veterinary review by a `CLINICAL_REVIEWER` other than the importer); clinic prescribing blocks contraindicated or major warnings until a reason is given (stored and audited); warnings show source, citation and reviewer; no AI; **ships with no data** | **Verified** with synthetic substances: integration, component, Chrome. Needs a licensed dataset and a veterinarian reviewer |
| **AI-assisted record import**: owners pick a PDF or photo; Claude extracts only written facts, each with a verbatim excerpt; everything stays **pending** until the owner edits and confirms each item; confirmed items are owner-entered, unverified records with provenance | **Verified** with a test double of the model: integration, unit, component, Chrome (review flow; "not configured" without a key). Needs `ANTHROPIC_API_KEY`; real-document quality not evaluated |
| Farm animals | **Deferred** (companion pets only) |
| Database | 4 additive migrations (24 total); no drift |
| Endpoints | 356 (19 new), all in the route sweep and API matrix |


## Complaint-resolution round (26 November 2026)
Details: `docs/USER_ISSUES_AND_SOLUTIONS.md` · tests: `docs/TESTING_REPORT.md` · security: `docs/SECURITY_REVIEW.md`.

| Item | Status |
|---|---|
| Messages: idempotent sends (no duplicates on retry), Sent/Delivered/Read status, offline queue, Not sent + Retry/Edit, in-app notification for every clinic reply | **Verified**: integration (both DB roles), component tests, Chrome |
| Uploads: **fixed 403 on every browser upload with local storage** (CSRF on signed URLs); automatic retry; resume at the failed step; abandoned uploads no longer show as blank documents and expire after 24 h | **Verified**: integration, component tests, Chrome |
| Lab results: compare across visits (aligned tests, highlighted out-of-range values, trend) | **Verified**: unit tests (no Chrome test: one result per seeded pet) |
| Notifications: nothing created when every channel is off; in-app hidden when off but restored if another channel fails; dead push subscriptions recorded as SKIPPED | **Verified**: integration |
| Share links: "Vaccination proof only" scope for boarding, groomers and daycare | **Verified**: integration, Chrome |
| Migrations | 19, all additive (3 new this round), fresh-database apply with no drift |
| Pending tasks (26 Nov, latest) | **Verified:** lab trend chart; opt-in document access on share links; multipart uploads over 16 MB on S3/R2 (fixes production uploads, BUG-23); error boundaries and a not-found page (BUG-24); live FCM test of the dead-device path; 16 Google Play reviews added as evidence |
| 1,000 concurrent users | Measured on the shared laptop: 0.01% errors, 0 cross-user leaks, p95 3.9 s (`docs/LOAD_TEST_RESULTS.md`). Production capacity needs staging hardware |


## Competitor and complaint round (26 November 2026)
Research: `docs/COMPETITOR_RESEARCH.md`, `docs/USER_COMPLAINT_ANALYSIS.md`, `docs/REVIEW_EVIDENCE_DATABASE.md` (17 verified review quotes from App Store pages; clinic-software findings are secondary, because Capterra blocks automated access).

| Item | Status |
|---|---|
| Preventive care (deworming, flea & tick, heartworm): plans, dose history, derived due dates, reminders, double-dose guard, course end, dashboard card | **Verified**: 9 integration tests and a Chrome workflow |
| Share with any vet: expiring, revocable, logged read-only links; public summary page | **Verified**: 7 integration tests and a Chrome workflow |
| Reminder regression: a completed visit leaves no reminders, and stale ones are refused at send time | **Verified** |
| Three more out-of-transaction queries fixed (grooming/dental, feeding and vaccination reminder sync), plus a static guard test | **Verified** (the guard fails if the vaccination fix is reverted) |
| Share tokens redacted from request logs | **Verified** |
| Endpoints | 336, all in the route sweep and API matrix |
| Proposals not implemented | Consultation templates, clinical task queue, custom trackers, structured import, admin security view (`docs/FEATURE_ROADMAP.md`) |
| Decisions needed | Livestock species, a drug-interaction data source, AI import, client merge (`docs/FEATURE_ROADMAP.md`) |
| Not re-measured | Capacity at 1,000+ users: only the earlier laptop figure exists (p95 3.6 s at 1,000 VUs, `docs/LOAD_TEST_RESULTS.md`); it needs staging hardware |

---
_Sections below are earlier snapshots._


_Last updated: 2026-11-25 · Hardening programme Phases 1–3 (audit, scalability, security) complete. **Not deployed. Ready for a staging deployment; not production-ready** (see section 0 and "Remaining risks and blockers")._

Legend: **Verified** = automated tests executed and passing on this machine · **Implemented** = code exists, not proven against the real external service · **Pending** = not done.

## How to run (local)
- Repository: `~/Projects/PetCare` (moved out of the iCloud-synced Desktop on 2026-11-25; git baseline commit `034ea38`).
- PostgreSQL 15 (`petcare_dev`, `petcare_test`, `petcare_e2e`, `petcare_load`) and Redis via Homebrew; `pnpm install`.
- API: `cd backend && pnpm build && node dist/main.js` (:4000, Swagger `/api/docs`; `dist.nosync` also works). Worker: `node dist/worker.js`. Health: `/api/v1/health/ready`, `/api/v1/health/workers`. Web: `cd frontend && pnpm dev` (:3000).
- Production topology locally: build the web app with `NEXT_PUBLIC_API_URL=http://localhost:4000`; the browser then calls the API directly.
- Demo logins: `admin@ / vet@ / reception@ / owner@demo.petcare.local`, password `DemoPassword123`.

---

## 0. Hardening programme (2026-11-25): audit, scalability and security
Documents: [`docs/SECURITY_AUDIT.md`](docs/SECURITY_AUDIT.md), [`docs/PERFORMANCE_AUDIT.md`](docs/PERFORMANCE_AUDIT.md), [`docs/API_AUDIT.md`](docs/API_AUDIT.md), [`docs/LOAD_TEST_RESULTS.md`](docs/LOAD_TEST_RESULTS.md), [`docs/R2_SETUP.md`](docs/R2_SETUP.md).

| | Critical | High | Medium | Low | Status |
|---|---|---|---|---|---|
| Security | 0 | 3 | 10 | 8 | All fixed and covered by tests (2 extra findings, SEC-20 and SEC-21, surfaced during remediation) |
| Performance / scalability | 0 | 3 | 6 | 3 | All fixed except PERF-11 (deliberately unchanged, reason documented) |
| Functional bug | | | | | FUNC-01 directory filters (fixed, tested) |

**Evidence:** the 34 new integration tests were also run against the baseline commit: **25 fail there** (they detect the findings) and 9 are guards that pass on both. Existing tests were changed only where they encoded deliberately tightened behaviour (MFA step-up/replay, ciphertext prefix); no assertion was loosened. One fix was withdrawn to respect "never weaken security": a server-side refresh grace window (SEC-02 is fixed in the browser instead).

**Verified 2026-11-25 (all on this machine):**
| Gate | Result |
|---|---|
| Backend `tsc` / ESLint | ✅ 0 errors / ✅ 0 errors (1 warning) |
| Backend unit (Jest) | ✅ 51/51 (7 suites) |
| Backend integration + security + worker (Jest, 18 suites) | ✅ **162/162** (128 existing + 34 new) |
| Swagger contract | ✅ (325 operations, all summarized) |
| Migration drift | ✅ `prisma migrate diff` produced only the new audit-log index |
| Backend build | ✅ |
| Frontend `tsc` (app + E2E) / ESLint | ✅ 0 / ✅ 0 errors (12 warnings, unchanged) |
| Frontend unit/component (Vitest) | ✅ 83/83 (19 files) |
| Frontend production build | ✅ 88 routes |
| Playwright E2E in Google Chrome, production topology | ✅ 7/7 |
| 5-role page smoke test in Google Chrome | ✅ 90 pages: 87 clean, 3 intended 403s (pages hidden from that role) |
| Local load test (k6, 50 → 1,000 VUs) | ⚠️ Targets met to 250 VUs, at the edge at 500, **not met at 1,000** on this laptop; 0 cross-user leaks; see `docs/LOAD_TEST_RESULTS.md` |
| Live R2 test | ⏭️ Not run: no test-bucket credentials (by decision). Setup guide: `docs/R2_SETUP.md` |

**Not done yet:** dynamic BOLA sweep of every `:id` route (Phase 4 matrix); staging environment and a real capacity test; R2 live test; Phases 4–11 of the master prompt (API test matrix, seed/content, failure tests, DR docs).

## 0b. Round 2 (2026-11-25): payment leftovers and remaining items
| Item | Result | Evidence |
|---|---|---|
| Payment leftovers | **Removed**: payment/refund/transaction/webhook/subscription-invoice tables, invoice paid/refunded columns, plan prices and provider IDs, payment-only enum values; data converted | 2 migrations; `database.int-spec` asserts none remain; no drift |
| SEC-22 registration enumeration | **Fixed**: always `202 { sent: true }`, constant floor, no session; squatter eviction on verification | `hardening.int-spec` SEC-22 (4 tests), `auth.int-spec`, `register.test.tsx` |
| SEC-23 CSP | **Fixed**: per-request nonce + `'strict-dynamic'`, no `'unsafe-inline'` scripts | `proxy.test.ts`, `dom-sinks.test.ts`, Playwright `csp.spec.ts` (Chrome) |
| SEC-24 dependencies | **Fixed**: `pnpm audit` → 0 vulnerabilities | zod 4, overrides; builds and tests rerun |
| RLS stage 2a–2c | **Implemented** | 169/169 integration tests as the NOBYPASSRLS role; +0.3 ms/query |

Verified after round 2 (this machine): backend tsc ✅, ESLint 0 errors (1 warning); backend unit 51/51; backend integration **169/169 as superuser and 169/169 as `petcare_app` (NOBYPASSRLS)**; frontend tsc ✅, ESLint 0 errors (12 warnings, unchanged); frontend production build ✅ (all routes dynamic); Playwright E2E in Chrome **9/9** (production topology); `pnpm audit` 0.
Still not done: BOLA sweep of every `:id` route; R2 live test (no credentials); ClamAV against a real clamd (Docker not running); staging, monitoring, backup drill.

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
5. RLS is stage 2a–2c (tenant on every clinic query, 31 tables) but not deny-by-default: owner, platform and worker paths rely on application authorization (stage 2d); see `docs/RLS.md`.
6. Malware scanning (ClamAV) optional and not exercised in tests against a real clamd.
7. Branch coverage about 50% backend, 26% frontend.

**Medium / accepted for now:**
9. CSP `'strict-dynamic'` trusts scripts created by trusted code (guarded by a no-DOM-sink test); styles keep `'unsafe-inline'`.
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
