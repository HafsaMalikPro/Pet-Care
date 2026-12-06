# PetCare: Final application test report

_2026-11-26. Complete backend, API, frontend and integration testing, with the application **running** and exercised in **Google Chrome**. Everything below was executed on this machine. Anything not executed is marked BLOCKED or NOT RUN._

## Verdict
**The application works end to end on realistic data, with no open critical or high-severity issue.** All 327 API endpoints were executed by passing tests. Every one of the 88 pages was opened in Chrome by every relevant role, and the main create, update and delete workflows were completed through the UI with the results checked against the API and the database. Six application defects were found and fixed with regression tests (all Medium or Low), plus one test-coverage gap. Two items remain open (Medium UX, Low framework warning). External services that need credentials remain BLOCKED.

## Numbers
| Area | Result |
|---|---|
| API endpoints discovered / executed | **327 / 327** (3,364 traced requests). Success paths executed for 325; the 2 Google sign-in routes ran their refusal paths only (success BLOCKED) |
| Backend unit tests | ✅ 58 / 58 |
| Backend integration (API, security, workers, DB) | ✅ **249 / 249** as superuser and **249 / 249** as the NOBYPASSRLS runtime role |
| BOLA sweep | ✅ 173 routes refused to another owner and another clinic’s admin; database unchanged; mutation-tested |
| Frontend unit/component | ✅ 105 / 105 |
| Type check / lint (backend, frontend) | ✅ 0 errors (1 and 12 pre-existing warnings) |
| Production builds | ✅ backend (`nest build`), frontend (`next build`) |
| Chrome E2E, dev configuration | ✅ 37 / 38 (the one failure is a production-only CSP check) |
| Chrome E2E, production build | ✅ CSP/XSS/CSRF/push/dashboard/chart 7 / 7; page tour + responsive 9 / 9 |
| Pages visited in Chrome per tour run | 194 (88 routes × 7 kinds of user) |
| Frontend ↔ API integration | 306 / 327 endpoints have a UI caller (94%); the rest are API-only by design or aliases (API_INTEGRATION_REPORT.md) |
| Mock frontend responses | 0 |

## Bugs found and fixed (BUGS_FOUND_AND_FIXED.md)
| ID | Severity | Summary |
|---|---|---|
| BUG-02 | Medium | Role-restricted clinic pages rendered misleading data on direct URL access → page-level permission guard |
| BUG-04 | Medium | Owner dashboard hid appointment details → layout fix |
| BUG-01 | Low | Swagger documented the wrong request body for 9 endpoints (duplicate DTO names) → renamed, regression test |
| BUG-03 | Low | Access tier tab shown to members who cannot load it |
| BUG-05 | Low | Weight goal line not drawn when below all measurements |
| BUG-06 | Low | KPI labels truncated |
| BUG-07 | Test gap | 8 endpoints had only refusal-path coverage → success-path tests |

## Open issues
| ID | Severity | Issue |
|---|---|---|
| OPEN-01 | Medium (UX) | Dose times follow the browser’s time zone, not the pet’s or the profile’s (product decision needed) |
| OPEN-02 | Low | Nest framework warning (`LegacyRouteConverter`) for global middleware with the API prefix |

## BLOCKED (missing credentials or infrastructure)
| Item | Needed |
|---|---|
| Google sign-in success path | Google OAuth client ID and secret |
| Push notification delivery | VAPID keys (the subscription flow and SSRF allowlist are tested) |
| AI assistant model answers | Anthropic API key (safety layer and fail-closed tested with a test double) |
| Email (SMTP) and SMS (Twilio) delivery | Provider credentials (log driver used; the content and outbox are tested) |
| Cloudflare R2 storage | Bucket credentials (`pnpm --filter backend test:r2`) |
| ClamAV scanning | A running `clamd` |
| Load/stress testing | Not repeated in this round; see LOAD_TEST_RESULTS.md (laptop run, 1,000-VU target not met) |
| Deployment-level checks (TLS, CDN, WAF, monitoring) | A staging environment |

## Test environment and data
An isolated database `petcare_qa` (API as the NOBYPASSRLS role `petcare_app`), Redis DB 3, development configuration. Realistic data was created only through the public API by `backend/scripts/qa-seed.ts`: 13 QA accounts across all roles, 2 verified clinics, 10 pets, completed visits with signed consultations, prescriptions dispensed through the pharmacy, released lab results, issued invoices, 30 inventory items, reviews, messages, 14 published articles and large lifestyle histories. Details: MOCK_TEST_DATA_REPORT.md. No development, test, E2E or production data was touched.

## Commands
```bash
# Backend
cd backend
npx tsc --noEmit -p tsconfig.json && npx eslint "src/**/*.ts" "test/**/*.ts"
npx jest --selectProjects unit
API_TRACE_FILE=/tmp/api-trace.tsv npx jest --selectProjects integration --runInBand
TEST_RUNTIME_DATABASE_URL=postgresql://petcare_app:…@localhost:5432/petcare_test npx jest --selectProjects integration --runInBand
npx nest build
# QA data
QA_API=http://localhost:4000 QA_OUT=/path/qa-accounts.json npx tsx scripts/qa-seed.ts
# Frontend
cd frontend
npx tsc --noEmit && npx tsc -p tsconfig.e2e.json && npx eslint src && npx vitest run && npx next build
QA_ACCOUNTS=/path/qa-accounts.json QA_TOUR_OUT=/path/out E2E_CHANNEL=chrome npx playwright test
```

## Reports
API_TEST_REPORT.md (every endpoint: module, access, calls, observed statuses, status) · BACKEND_TEST_REPORT.md · FRONTEND_TEST_REPORT.md · API_INTEGRATION_REPORT.md · CHROME_E2E_TEST_REPORT.md · SECURITY_TEST_REPORT.md · MOCK_TEST_DATA_REPORT.md · BUGS_FOUND_AND_FIXED.md · screenshots in `docs/qa-screenshots/`.
