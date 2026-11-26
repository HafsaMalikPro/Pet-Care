# PetCare: Testing & Quality Status

## Latest results (26 November 2026, competitor round)
| Check | Result |
|---|---|
| Backend type check / lint | 0 errors, 0 warnings |
| Backend unit | **69 / 69** (adds the transaction-client guard) |
| Backend integration, owner role | **279 / 279** (32 suites; adds preventive care 9, share links 7, completed-visit reminders 1; the BOLA sweep now has fixtures for plans, doses and share links) |
| Backend integration, `petcare_app` RLS role | **279 / 279** |
| Endpoints in the route sweep and API matrix | 336 / 336 |
| Frontend type check / lint | 0 errors, 0 warnings |
| Frontend Vitest | **113 / 113** |
| Frontend production build | ✅ 81 pages |
| Chrome E2E | Full run: 39 passed, 2 failed, 1 skipped (opt-in live push). Both failures were environmental, not product defects: the realtime test needs `E2E_API_URL` (passes with it), and the dose-time test ran on QA data already consumed by an earlier run (it passes after a QA reset). The new `qa-preventive-share.spec.ts` (2 tests) passes. |


## 0. Current results (26 November 2026, production-readiness pass)
| Check | Result |
|---|---|
| Backend type check / lint / build | 0 errors, 0 warnings / ✅ |
| Backend unit (Jest) | **68 / 68** |
| Backend integration, owner role (full suite, 30 suites, final code) | **262 / 262** (229 s) |
| Backend integration, `petcare_app` NOBYPASSRLS role (full suite, final code) | **262 / 262** (235 s) |
| History of this pass | Before the BUG-17 fix: 261/261 as the owner role and 260/261 as the RLS role (the failure exposed BUG-17). One later attempt was invalid because the Mac slept with the lid closed (36 hook timeouts, suite times of 900–2,100 s); it was re-run with the machine awake (the two rows above) |
| Migrations on an empty database | 14 applied; no drift against `schema.prisma` |
| Frontend type check / lint / build | 0 errors, 0 warnings / ✅ (80 pages) |
| Vercel-style clean build (`VERCEL=1`, clean clone) | ✅ |
| Frontend Vitest | **113 / 113** (3 of 4 runs; one run had a single 5 s timeout while another project's browser tests held the load average at 44) |
| Chrome E2E (production web build, real API, RLS role, freshly seeded QA data) | **39 passed, 0 failed, 1 skipped** (opt-in live push; it passed earlier in this phase) |
| `pnpm audit` (all packages) | No known vulnerabilities |
| Docker images / compose | Not run (Docker daemon not running) |
| Load (large datasets, 40 VUs) | All checks pass, p95 ≤ 125 ms on every endpoint, 0 slow queries (`LOAD_TEST_RESULTS.md`) |

Regression tests added in this pass:
- **Backend:** `deadlock-retry.spec.ts`, `audit-json.spec.ts`, six production-configuration cases in `hardening.spec.ts`, a 12-way booking contention test, the clinic profile audit test, the cursor continuation test and the assistant ranking test.
- **Frontend:** `confirm.test.tsx`, `robots.test.ts` and a stronger `clinic-sharing.test.tsx`.
- **Chrome:** confirmation steps in the vaccination and weight workflows.

---
_Sections 1 onward are the 25 November 2026 snapshot; section 0 above is current._


_Inspection date: 2026-11-25. All commands below were run **read-only with respect to application code** on the uncommitted working tree. Database note: the backend integration tests write throw-away records to the dedicated `petcare_test` database (and Redis DB 1). They did **not** run migrations: `prisma migrate status` confirmed that all 13 migrations were already applied, so `global-setup.ts` skipped `migrate deploy` and the seed. No development, load, E2E or production data was changed._

## 1. Results executed during this inspection (2026-11-25, 17:39–17:46 PKT, this machine)

| Check | Command | Total | Passed | Failed | Skipped | Result |
|---|---|---|---|---|---|---|
| Backend TypeScript | `pnpm --filter backend typecheck` | n/a | n/a | 0 errors | n/a | ✅ |
| Backend lint | `pnpm --filter backend lint` | n/a | n/a | 0 errors | n/a | ✅ (1 warning: unused `eslint-disable` in `src/common/authz/auth-user.ts:26`) |
| Backend unit tests (Jest) | `jest --selectProjects unit` | **51** (7 suites) | **51** | 0 | 0 | ✅ |
| Backend integration + API + security + worker tests (Jest, supertest against the real Nest app, PostgreSQL and Redis) | `jest --selectProjects integration --runInBand` | **170** (19 suites) | **169** | **1** | 0 | ⚠️ see 1.1 |
| Swagger contract test | part of the integration run (`swagger.int-spec`) | 3 | 3 | 0 | 0 | ✅ |
| Backend production build | `nest build` | n/a | n/a | n/a | n/a | ✅ |
| Prisma schema validation | `prisma validate` | n/a | n/a | n/a | n/a | ✅ valid |
| Migration status (read-only) | `prisma migrate status` on `petcare_test` and `petcare_dev` | 13 migrations | up to date | 0 pending | n/a | ✅ |
| Frontend TypeScript (app + E2E) | `pnpm --filter frontend typecheck` | n/a | n/a | 0 errors | n/a | ✅ |
| Frontend lint | `pnpm --filter frontend lint` | n/a | n/a | 0 errors | n/a | ✅ (12 warnings, see 1.2) |
| Frontend unit + component tests (Vitest, jsdom) | `vitest run` | **87** (20 files) | **87** | 0 | 0 | ✅ |
| Frontend coverage | `vitest run --coverage` | n/a | n/a | n/a | n/a | Statements 40.8%, **branches 28.2%**, functions 30.3%, lines 41.2% (scope: `lib`, `hooks`, `components`, `proxy.ts`; pages are excluded) |
| Frontend production build | `NEXT_PUBLIC_API_URL=http://localhost:4000 next build` | 88 routes | built | 0 | n/a | ✅ (all routes dynamic `ƒ`, required by the nonce-based CSP) |
| Dependency audit | `pnpm audit` | n/a | n/a | n/a | n/a | ✅ "No known vulnerabilities found" |

### 1.1 The one failing integration test
- **File:** `backend/test/integration/zz-inventory.int-spec.ts` (untracked; last modified 17:21 today, the newest file in the tree).
- **Error:** `TypeError: The "path" argument must be of type string ... Received undefined` at `writeFileSync(process.env.OUT!, ...)`.
- **Meaning:** this is not a product test. It is an unfinished helper that dumps every route's authorization metadata (public, platform/clinic permissions, verified email, step-up) to a JSON file named by the `OUT` environment variable, as preparation for the Phase 4 API test matrix / BOLA sweep. It sits in the integration folder, so `pnpm test` and CI (`test:int`) now **fail** unless `OUT` is set.
- **Consequence:** the backend integration suite, as it stands in the working tree, is **red**. The 169 product tests all pass.
- **Also observed:** Jest did not exit after the run ("Jest did not exit one second after the test run has completed"): an open handle. I stopped the process myself. In CI this would hang until the job timeout unless `--forceExit` is used.

### 1.2 Frontend lint warnings (12, unchanged from the previous report)
- 7 × `@next/next/no-img-element` (`<img>` instead of `next/image`): clinic and doctor directory pages, clinic patient pages, `pet-avatar.tsx`, `pet-form.tsx`.
- 3 × React Compiler "incompatible library" skips (react-hook-form `watch`).
- 2 × `window.location.href` used for internal navigation (`login`, `register`, clinic patients).

### 1.3 Integration suites (all passed except the helper)
| Suite | Area | Time |
|---|---|---|
| hardening.int-spec | Security & performance findings SEC-01…24, PERF, FUNC-01 (34 tests) | 53.2 s |
| security.int-spec | Security regression suite | 9.0 s |
| owner-health.int-spec | Pets, records, documents, vaccinations, medications, lifestyle | – |
| operations.int-spec | Laboratory, pharmacy, inventory, invoices | 9.9 s |
| native-auth-realtime.int-spec | Native token API, socket tickets, WebSocket delivery | 7.7 s |
| admin.int-spec | Admin console, content, support | 6.0 s |
| clinics.int-spec | Clinic registration, verification, directory, staff | 11.0 s |
| transfers-security.int-spec | Ownership transfer abuse cases | 8.1 s |
| emr.int-spec | Consultations, SOAP, signing, amendments, consent | 6.7 s |
| appointments.int-spec | Holds, booking, lifecycle, conflicts | 14.3 s |
| auth.int-spec | Registration, login, reset, MFA, sessions | 9.5 s |
| workers.int-spec | Outbox relay, reminders, hold expiry, email retries | 5.5 s |
| households.int-spec | Households, invitations, caregiver permissions | 7.1 s |
| assistant.int-spec | AI assistant with a **test double** in place of the model | – |
| database.int-spec | Indexes, no payment tables, schema assertions | – |
| email-outbox.int-spec | Encrypted outbox | – |
| messaging.int-spec | Conversations and messages | – |
| swagger.int-spec | OpenAPI contract | – |
| zz-inventory.int-spec | Route-dump helper | **FAIL** |

All integration tests ran as the database **owner (superuser) role**. `TEST_RUNTIME_DATABASE_URL` is not set in `.env.test`, so the run as the NOBYPASSRLS `petcare_app` role (the RLS proof) was **not repeated today**.

## 2. API test coverage (static analysis, this inspection)
A scan of the 327 HTTP handlers against the test sources:
| Measure | Count |
|---|---|
| Endpoints referenced by at least one backend integration test file | **206 / 327 (63%)** |
| Endpoints referenced by a Playwright spec | 36 / 327 |
| Endpoints with **no** integration or E2E test reference | **120 / 327 (37%)** |

"Referenced" means a test calls the path. It does not prove every status code or permission case was asserted. The per-endpoint list is in [API_STATUS.md](API_STATUS.md). There is no per-endpoint negative-test matrix yet (planned Phase 4, in progress).

## 3. Results from earlier sessions (NOT re-run today)
These come from `IMPLEMENTATION_STATUS.md`, `docs/LOAD_TEST_RESULTS.md` and `CHANGELOG.md`. They were not reproduced during this inspection.
| Check | Previous result | Date | Why not re-run today |
|---|---|---|---|
| Playwright E2E (Google Chrome, production topology) | 9/9 passed (7 journeys + 2 CSP tests) | 2026-11-25 (round 2) | Needs the compiled API, worker and Next.js servers running against `petcare_e2e`, and CI-mode E2E runs `prisma migrate deploy` and the seed. Both conflict with the "no migrations / no database changes" rule. **NOT RUN.** |
| 5-role page smoke test | 90 pages: 87 clean, 3 intended 403s | 2026-11-25 | Same servers needed; not scripted in the repo. **NOT RUN.** |
| Backend integration as `petcare_app` (NOBYPASSRLS) | 169/169 | 2026-11-25 | Needs the runtime-role URL, which is not in `.env.test`. **NOT RUN.** |
| Migration drift (`prisma migrate diff --from-migrations`) | no drift | 2026-11-25 | Applies every migration to the shadow database, i.e. runs migrations. **NOT RUN.** `prisma validate` and `migrate status` were run instead. |
| Backend coverage | statements 77.1%, branches 49.7%, functions 67.7%, lines 82.5% | 2026-11-24 | Would need a second full integration run with coverage. **NOT RUN.** |
| k6 load test (50 → 1,000 VUs) | targets met to 250 VUs; p95 510 ms at 500 VUs; **p95 3.6–3.7 s at 1,000 VUs** (failed target); 0 cross-user leaks | 2026-11-25 | Heavy (saturates this 8 GB laptop), uses and populates `petcare_load`. **NOT RUN.** |
| Cloudflare R2 live test (`pnpm --filter backend test:r2`) | **never run** (5 tests skipped) | – | No R2 credentials. **BLOCKED.** |
| ClamAV against a real `clamd` | **never run** | – | Docker/clamd not running. **BLOCKED.** |
| Backup and restore drill (`deploy/backup/restore-drill.sh`) | passed locally once | 2026-11-24 | Writes databases. **NOT RUN.** |

## 4. Categories requested and their status
| Category | Status today |
|---|---|
| Backend unit tests | ✅ 51/51 executed |
| Backend integration tests | ⚠️ 169/170 executed (1 helper failure) |
| API tests | ✅ covered by the integration suite (supertest against the real app); 37% of endpoints have no test reference |
| Security tests | ✅ executed inside the integration and unit suites (`security`, `hardening`, `transfers-security`, `security.spec`, `hardening.spec`, `data-crypto.spec`); RLS as the runtime role NOT RUN; no BOLA sweep exists yet |
| Frontend unit tests | ✅ 87/87 executed (lib, hooks, proxy) |
| Component tests | ✅ included in the 87 (login, register, slot picker, step-up dialog, invoice editor, article body, file upload, clinic sharing, pet transfer, nav) |
| Playwright E2E | ⏭️ NOT RUN today (previous: 9/9) |
| Production builds | ✅ backend and frontend built |
| TypeScript checks | ✅ backend and frontend (app + E2E config) |
| Lint checks | ✅ 0 errors (backend 1 warning, frontend 12 warnings) |
| Database migration checks | ✅ schema valid; 13/13 applied on test and dev; drift diff NOT RUN |
| Cloudflare R2 integration tests | 🚫 BLOCKED (never run) |
| Load and stress tests | ⏭️ NOT RUN today (previous: fails the target at 1,000 VUs on a laptop) |

## 5. Testing gaps
1. **The integration suite fails** because of `zz-inventory.int-spec.ts`; Jest also leaves an open handle.
2. **CI has never run:** the repository has **no git remote**, so `.github/workflows/ci.yml` has never executed. The CI pipeline also **does not run the frontend Vitest suite** (only type check, lint and build).
3. 120 endpoints have no test reference (lists in API_STATUS.md). Weakest areas: lifestyle (14 of 21 untested), pets sub-records (13), clinic configuration (branches, departments, services, doctors), notifications (8 of 9), reviews (4 of 7).
4. Branch coverage: backend about 50% (previous), frontend 28% (today). No page component is unit-tested; pages rely on E2E.
5. No E2E journeys for: the admin console, laboratory, pharmacy/inventory, lifestyle logs, support, messaging end to end, reviews.
6. No test against any real external service: R2, SMTP, Twilio, web push, Google OAuth, the Anthropic API, the geocoding provider, ClamAV.
7. No staging environment, so no deployed smoke, capacity or failover test.
