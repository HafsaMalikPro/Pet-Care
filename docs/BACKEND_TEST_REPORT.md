# PetCare: Backend test report

_Executed 2026-11-26 on this machine (MacBook Air, Node 22.17, PostgreSQL 15, Redis 7). All suites run against the real Nest application, database and Redis; nothing is mocked except the Anthropic model (assistant suite) and an outbound geocoding provider (local fake HTTP server)._

## Commands
```bash
cd backend
npx tsc --noEmit -p tsconfig.json                       # type check
npx eslint "src/**/*.ts" "test/**/*.ts"                  # lint
npx jest --selectProjects unit                           # unit
npx jest --selectProjects integration --runInBand        # integration / API / security / workers
API_TRACE_FILE=/tmp/api-trace.tsv npx jest --selectProjects integration --runInBand   # with execution trace
TEST_RUNTIME_DATABASE_URL=postgresql://petcare_app:…@localhost:5432/petcare_test npx jest --selectProjects integration --runInBand   # as the NOBYPASSRLS role
npx nest build                                           # production build
```

## Results
| Check | Result |
|---|---|
| TypeScript | ✅ 0 errors |
| ESLint | ✅ 0 errors (1 pre-existing warning: unused `eslint-disable` in `auth-user.ts`) |
| Unit tests | ✅ **58 / 58** (9 files) |
| Integration tests (API, security, workers, database) | ✅ **249 / 249** (27 suites, 352 s, Jest exits by itself) |
| Integration as the NOBYPASSRLS runtime role (`petcare_app`) | ✅ **249 / 249** (27 suites, 220 s). The QA stack also ran as this role throughout browser testing. |
| Production build (`nest build`) | ✅ |
| Swagger document | ✅ 325 operations, 131 schemas, no duplicate schema names (BUG-01 fixed) |
| Endpoints executed by passing tests | ✅ **327 / 327** (3,364 traced requests; see API_TEST_REPORT.md) |

## Integration suites
| Suite | Tests | Covers |
|---|---|---|
| route-authorization | 12 | Every route from the running app: 401 without or with a forged token, 403 non-admin, 403 non-member, 403 other clinic, 400 without a clinic context; pinned public and step-up lists; unique DTO names |
| resource-isolation | 4 | BOLA sweep of 173 routes as another owner and another clinic’s admin; DB fingerprint unchanged; victim reads succeed |
| api-matrix | 1 | Regenerates and checks docs/API_TEST_MATRIX.md |
| hardening | 38 | Security and performance findings SEC-01…24, PERF, FUNC-01 |
| security | 23 | Tokens, MFA/step-up, privilege escalation, RLS, audit log, injection, error leakage, email escaping, storage paths, rate limiting, sockets |
| transfers-security | 7 | Ownership-transfer abuse cases |
| auth | 8 | Registration, verification, login, reset, MFA, sessions |
| native-auth-realtime | 11 | Native token API, socket tickets, WebSocket delivery |
| owner-health | 13 | Pets, records, documents, vaccinations, medications |
| owner-records | 11 | Health sub-records, restore, record deletion rules, due/overdue vaccinations, owner lab results, dose logs, dashboard |
| lifestyle | 6 | Weight, activity, grooming, dental, feeding, nutrition; caregiver permissions |
| appointments | 8 | Holds, conflict-safe booking, lifecycle |
| emr | 3 | Consultations, signing, amendments, consent |
| clinics | 10 | Registration, verification, directory, profiles |
| clinic-setup | 9 | Profile/identity re-review, branches, hours, holidays, departments, services, doctors, leave, tier limits, credentials, verification documents |
| clinic-operations | 12 | Desk booking, reschedule, notes, https-only video links, treatments, clinic prescriptions, vaccination correction, patient documents, stock/ledger, pharmacy cancel, lab list, invoice drafts and PDFs, reviews, dashboard |
| operations | 8 | Lab workflow, pharmacy dispensing, inventory, invoices, reviews |
| households | 6 | Households, invitations, grants |
| messaging | 2 | Conversations |
| account-misc | 17 | Notifications, preferences, push (SSRF allowlist), households, transfers, assistant, sign-in history, sessions, resend verification, OAuth state, support, catalogs, health, admin lists, review moderation |
| positive-paths | 7 | Success paths for 8 endpoints that had only refusal coverage (BUG-07) |
| admin | 9 | Admin console APIs |
| assistant | 5 | AI assistant with a model test double |
| workers | 6 | Outbox relay, reminders, hold expiry, email retries |
| email-outbox | 4 | Encrypted outbox |
| database | 5 | Indexes, no payment tables, schema assertions |
| swagger | 3 | OpenAPI contract |

## Unit suites
`hardening.spec` (14), `time-and-schedules.spec` (9), `security.spec` (8), `storage-r2.spec` (5), `data-crypto.spec` (4), `runtime-role.spec` (4), `billing.spec` (3), `error-filter.spec` (3), `push-endpoint.spec` (3).

## Backend modules tested
All 26 modules with controllers (admin, appointments, assistant, auth, billing, clinic-patients, clinics, consultations, exports, files, health, households, inventory, laboratory, lifestyle, medical-documents, medical-records, messaging, notifications, pets, prescriptions, reports, reviews, species, subscriptions, vaccinations), plus the service-only modules (permissions/AccessService, scheduling, reminders) through those routes, the WebSocket gateway, and the worker processors.

## Not covered / BLOCKED
- Google OAuth success path (no client credentials), the Anthropic model (no API key; a test double is used), Cloudflare R2 and ClamAV (no credentials/daemon), SMTP and Twilio (log driver; SMS not configured).
- Load testing was not repeated in this round (previous run in docs/LOAD_TEST_RESULTS.md).
