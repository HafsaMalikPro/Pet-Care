# PetCare: Project Status Report

_Inspection date: 2026-11-25. Read-only inspection: no application code, packages, migrations or data were changed. Detailed evidence: [Feature inventory](COMPLETE_FEATURE_INVENTORY.md) · [Backend](BACKEND_STATUS.md) · [Frontend](FRONTEND_STATUS.md) · [API](API_STATUS.md) · [Testing](TESTING_STATUS.md) · [Remaining work](REMAINING_WORK.md)._

## Update 2026-11-26: full application testing in Chrome
Since this report was written, Phases 1, 4, 5, 7 and 8 were implemented, and the application was then tested end to end in Google Chrome on realistic data:
- All 327 endpoints executed by passing tests (249 integration + 58 unit, also 249/249 as the NOBYPASSRLS role).
- 194 page visits per tour across 7 kinds of user, with 18 UI workflows.
- 6 application defects fixed. None critical or high remain.

See **FINAL_APPLICATION_TEST_REPORT.md** and the reports it links. Items below that are now done: the stable test suite, the CI fix, the BOLA sweep, functional tests for every route, frontend tests in CI, the browser push client, missing clinic actions, error states, and blog/QA content (in the QA environment). Still open: staging, R2, monitoring, deworming, and the credential-dependent integrations (BLOCKED).

## 1. The short version
PetCare is a **feature-rich, working web application that has never been deployed.** Pet owners, clinics and platform admins each have a full set of screens, and every screen talks to the real backend; no mock data was found. The backend compiles, and **169 of 170 integration tests and all 51 backend and 87 frontend unit tests passed during this inspection.** The one failure is an unfinished test helper, not an app bug.

The gaps are not in core features. They are in **delivery and verification**:
- Nothing has been committed since the baseline, and the repository has no remote, so a lot of work exists only on this laptop.
- No real external service has ever been connected (Cloudflare R2, email, push, SMS, Google sign-in, the AI model).
- No staging or production environment exists, and there is no monitoring.
- About a third of the API endpoints have no automated test, and the per-route authorization sweep has only just started.
- Content is thin: 0 blog posts, an empty medication catalog, an empty food catalog, and 6 help/library articles.

## 2. What exists
| | Count | Source |
|---|---|---|
| Backend feature modules | 26 (30 controllers) | `backend/src/modules` |
| HTTP API operations | 327 (+1 WebSocket gateway) | static scan |
| Database models / migrations | 109 / 13 (5 uncommitted) | `schema.prisma`, `prisma/migrations` |
| Background queues | 12 (11 with workers) + 9 scheduled maintenance jobs | `queue-names.ts`, `scheduler.service.ts` |
| Frontend pages | 87 (21 public, 5 auth, 27 owner, 20 clinic, 14 admin) | `frontend/src/app` |
| Roles / permissions | 13 / 35 | `permissions.ts`, database |
| Automated tests | 51 backend unit, 170 backend integration, 87 frontend unit/component, 9 Playwright E2E, 5 live R2 (never run) | test folders |

## 3. Completed (working, with test evidence from today)
- **Authentication:** registration with email verification, login, sessions, password reset, MFA, step-up re-authentication, account deletion. All verified by tests today.
- **Pets:** profiles, life stage, photos, archive and restore, privacy (strangers get 404). Verified.
- **Appointments:** availability, holds, conflict-safe booking, owner and clinic lifecycle, calendar, reminders. Core verified.
- **Clinical records (EMR):** SOAP consultations, vitals, diagnoses, signing, amendments, consent-based clinic access. Core verified.
- **Households and caregivers:** invitations, per-pet time-limited permissions, care assignments, ownership transfer. Verified.
- **Roles, permissions and security hardening:** 24 security findings fixed with regression tests (passing today); 0 known dependency vulnerabilities.
- **Real-time updates** over WebSocket for notifications, messages and the clinic calendar (single server).
- **Production builds** of the backend and frontend succeed.

"Verified" here means automated tests against the real application, database and Redis on this machine. It does **not** mean verified in a deployed environment.

## 4. Implemented but not fully tested
Vaccinations and certificates · prescriptions and dose tracking · laboratory orders and results · pharmacy and inventory · invoices (no payments, by decision) · messaging · AI assistant (tested only with a stand-in for the model) · documents and uploads (local storage only) · admin console (14 pages) · analytics and reports · support tickets · reviews · nutrition, weight, activity, grooming and dental logs · medical passport and data export · clinic setup (branches, services, staff, doctors, schedules) · notifications and reminders.

## 5. Incomplete, missing or blocked
| Item | Status |
|---|---|
| Web push notifications | **Backend only.** No browser subscription code exists. |
| SMS, real email delivery | Code exists; **never connected** to a provider (email uses a log file locally) |
| Cloudflare R2 storage | **Blocked:** no credentials, live test never run |
| Virus scanning (ClamAV) | **Blocked:** never run against a real scanner |
| AI assistant with the real model | **Blocked:** no API key; tested with a stand-in only |
| Google sign-in | Never tested against Google |
| Blog | Works, but **0 posts** |
| Medication and food catalogs | **Empty** |
| Deworming / parasite prevention | **Not implemented** (the home page mentions it) |
| Teleconsultation | Video link field only |
| ~15 backend actions with no button in the UI | e.g. clinic prescription edit/discontinue, vaccination correction, report a review, see your access tier |
| Error messages on 7 pages | A failed load shows as empty instead of an error |
| Multi-server WebSocket | Not implemented (single server only) |
| Native mobile app | Not planned (web-only); API is ready |
| Payments | Removed on purpose |

## 6. Current development activity
| Question | Answer (from git, file timestamps and source) |
|---|---|
| **Last completed task** | **"Round 2"** of the hardening programme (2026-11-25, files up to about 15:32): payment tables removed (2 migrations), registration enumeration fix (SEC-22), nonce-based CSP (SEC-23), dependency audit clean (SEC-24), RLS stage 2a–2c with an automatic tenant scope. Documented in `CHANGELOG.md` 0.4.1 and `IMPLEMENTATION_STATUS.md` §0b. Its tests pass today. |
| **Currently in progress** | **Phase 4: the API test matrix / per-route authorization (BOLA) sweep.** The only artifact is `backend/test/integration/zz-inventory.int-spec.ts` (created 17:21, the newest file), a script that dumps every route's guard settings. It has no assertions yet and **fails the test suite** when run normally. The matrix and results documents do not exist. |
| **Most recently modified** | `zz-inventory.int-spec.ts` (17:21); then docs (`API.md`, `RLS.md`, `SECURITY_AUDIT.md`, `SECURITY.md`, 15:32); RLS work (`security.int-spec.ts`, `tenant_rls_stage2` migration, `tenant-scope.ts`, `tenant-scope.interceptor.ts`, `prisma.service.ts`, `app.module.ts`, 15:17–15:24); CSP work (`proxy.ts`, `csp.ts`, `layout.tsx`, E2E helpers, 15:01–15:11). |
| **Uncommitted work** | 93 modified tracked files and 27 untracked files (5 migrations, 7 backend source files, 3 backend test files, 6 frontend files, 4 load-test files, 2 docs). **Nothing has been committed since the baseline `034ea38`, and there is no git remote.** Inspection shows a coherent, tested set of changes (security, performance, payment removal, RLS), not half-finished code. The one exception is the in-progress helper above. |
| **Next planned task** | Per `IMPLEMENTATION_STATUS.md` and `docs/API_AUDIT.md`: finish Phase 4 (API test matrix and BOLA sweep), then Phases 5–11 of the master plan (UI action coverage, seed/content, failure tests, disaster-recovery docs), staging, the R2 live test, monitoring and the backup drill. |
| **Pending tasks** | See [REMAINING_WORK.md](REMAINING_WORK.md): 6 critical, 9 high, 11 medium, 7 low. |
| **Processes running** | None. No API, worker, Next.js, Jest, Playwright or k6 process was running when the inspection started. The integration run started during this inspection hung after finishing (a Jest open handle) and was stopped by the inspector. PostgreSQL and Redis (Homebrew services) are running. |
| **Blocked tasks** | R2 live test (credentials); ClamAV test (no Docker/clamd); staging and capacity tests (no infrastructure); real email/SMS/push/AI/Google checks (no provider keys). |

## 7. Test results at a glance
| Check | Today | Previous |
|---|---|---|
| Backend type check / lint | ✅ / ✅ (0 errors) | same |
| Backend unit | ✅ 51/51 | 51/51 |
| Backend integration (API, security, workers) | ⚠️ **169/170**: only the new helper fails | 169/169 |
| Frontend type check / lint | ✅ / ✅ (0 errors, 12 warnings) | same |
| Frontend unit + component | ✅ 87/87 | 83/83 |
| Frontend coverage | statements 41%, branches 28% | not recorded |
| Production builds | ✅ both | ✅ |
| Dependency audit | ✅ 0 vulnerabilities | 0 |
| Migrations | ✅ schema valid; 13/13 applied (test, dev) | no drift |
| Playwright E2E | ⏭️ not run (needs servers and DB seeding) | 9/9 |
| Load test | ⏭️ not run | fails the target at 1,000 users on a laptop |
| Cloudflare R2 live | 🚫 blocked | never run |

## 8. Overall progress (qualitative; no invented percentages)
| Area | Assessment | Evidence |
|---|---|---|
| **Backend development** | **Advanced.** All planned modules exist and compile; core flows are tested. Remaining: test depth, RLS stage 2d, push/SMS/email providers. | 327 operations; 169/170 integration tests pass |
| **Frontend development** | **Advanced.** All 87 pages are built on the real API. Remaining: about 15 missing UI actions, push client, error states on 7 pages, mobile and accessibility testing. | build ✅, 87/87 tests |
| **API integration** | **Mostly complete.** Measured: 283 of 327 endpoints (87%) have a frontend caller; about 10 of the other 44 are intentionally API-only. | static scan |
| **Feature completeness** | **High for the core product, partial at the edges.** Missing: deworming, push, teleconsultation beyond a link, content. | inventory |
| **Security** | **Strong in code, unproven in deployment.** 24 audit findings fixed and regression-tested today; the BOLA sweep and RLS stage 2d are not done; no penetration test. | security suites pass today |
| **Scalability** | **Designed for scale, measured only on a laptop.** Good to about 250 concurrent users locally; WebSocket is limited to one server. | previous k6 run |
| **Testing & QA** | **Moderate.** Good integration suite; 37% of endpoints untested; branch coverage about 50% backend and 28% frontend; CI never run; the suite is currently red because of the helper file. | TESTING_STATUS |
| **Content & seed data** | **Weak.** Reference data is good (species, breeds, vaccines). 0 blog posts, 6 articles, empty medication and food catalogs. | database counts |
| **Infrastructure & deployment readiness** | **Not ready.** Dockerfiles, docker-compose, a CI workflow and backup scripts exist, but no environment is provisioned and there is no monitoring, remote repo or verified R2. | REMAINING_WORK C1–C6 |

## 9. What to do next (in order)
1. **Commit the current work and push it to a private remote.** The hardening programme, 5 migrations and new tests exist only on this disk.
2. **Fix the red test suite:** move or finish `zz-inventory.int-spec.ts`, fix the Jest open handle, and add frontend Vitest to CI. Then let CI run.
3. **Finish the in-progress Phase 4 work:** the API test matrix and the per-route authorization (BOLA) sweep, covering the 120 untested endpoints, starting with lifestyle, pet sub-records and clinic configuration.
4. **Stand up staging** (VPS, Vercel, managed PostgreSQL, Redis, a staging R2 bucket), run the R2 live test, connect real email, and re-run Playwright E2E there.
5. **Add monitoring and run a backup/restore drill** on the real database.
6. **Seed real content:** medication and food catalogs, blog posts, more library and help articles.
7. **Close the UI gaps:** web push client, missing clinic actions (prescriptions, vaccinations, treatments, inventory edit), error states, access-tier visibility.
8. **Finish security hardening** with RLS stage 2d and a run as the NOBYPASSRLS role, then do a staging capacity test before production.
