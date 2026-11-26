# PetCare: Backend Status

## Current status (26 November 2026)
- **Builds and checks:** `tsc` 0 errors; ESLint 0 errors and **0 warnings**; `nest build` OK; 14 migrations apply to an empty database with no schema drift; `pnpm audit` clean.
- **Tests:** 68/68 unit. Integration: 261/261 as the owner role and 260/261 as the `petcare_app` RLS role; the one failure exposed BUG-17. After that fix the affected suites pass as both roles. Details and the incomplete final re-run: `TESTING_STATUS.md` §0.
- **Fixed in this pass:**
  - booking deadlocks and pool starvation (BUG-08/09);
  - audit snapshots (BUG-16);
  - assistant retrieval ranking (BUG-17);
  - production configuration checks (BUG-11);
  - invoice index and pagination cursors;
  - dead `pdf-generation` queue removed (11 queues now).
- **Realtime scaling:** every API instance subscribes to the Redis channels and delivers to its own sockets, so several instances work without a Socket.IO adapter. Only the long-polling fallback needs sticky sessions at the proxy.
- **Production start-up refuses:**
  - development secrets;
  - non-SMTP email or a missing `SMTP_URL`;
  - non-S3 storage or a missing `S3_BUCKET`;
  - insecure cookies;
  - wildcard or non-https origins;
  - non-https `APP_URL`/`API_URL`;
  - a `COOKIE_DOMAIN` that does not cover the web origins and the API;
  - a missing `MFA_ENCRYPTION_KEY`;
  - a short `DATA_ENCRYPTION_KEY`;
  - an unset `TRUST_PROXY`;
  - a superuser or BYPASSRLS database role.
- **Not deployed;** the procedure is in `DEPLOYMENT_GUIDE.md`.

---
_The rest of this document is the 25 November 2026 snapshot. Where it differs from the section above, the section above is current._


_Inspection date: 2026-11-25. NestJS 11 API + separate BullMQ worker, Prisma 6.19 on PostgreSQL 15, Redis 7, Node 22. Evidence: the source code, plus tests and builds executed today (see [TESTING_STATUS.md](TESTING_STATUS.md))._

## 1. Headline
- **Builds and compiles:** `tsc` 0 errors, ESLint 0 errors (1 warning), `nest build` succeeds.
- **Tests today:** 51/51 unit tests; 169/170 integration tests. The single failure is an unfinished helper file (`zz-inventory.int-spec.ts`), not a product defect.
- **Size:** 26 feature modules, 30 controllers, **327 HTTP operations**, 1 WebSocket gateway, 109 Prisma models, 13 migrations, 12 BullMQ queues (11 with processors).
- **Not deployed anywhere.** All external integrations (R2, SMTP, Twilio, web push, Google OAuth, Anthropic, geocoding, ClamAV) are unverified against the real services.
- **Uncommitted:** 50 backend source/schema files changed (+1,067 / −467 lines) and 15 backend paths untracked (5 migration files, 7 source files, 3 test files) relative to the only commit `034ea38`. These changes are the 2026-11-25 hardening programme and round 2. Inspection shows them to be coherent and tested; see section 9.

## 2. Module status
"Tested today" = referenced by integration tests that passed on 2026-11-25. Endpoint counts come from the static scan.

| Module | Endpoints | Referenced by integration tests | Status | Main gaps |
|---|---|---|---|---|
| auth | 28 | 24 | Complete for web; verified | Google OAuth never run against Google; native PKCE not implemented |
| admin (+ content, support) | 34 | 33 | Implemented, well tested | `GET /admin/queues` has no UI |
| clinics (+ verification) | 42 | 21 | Implemented, half tested | Branches, departments, services, doctors and opening hours untested |
| pets | 26 | 11 | Core verified | 13 sub-record endpoints untested; service coverage 49% (previous) |
| appointments + scheduling | 18 | 11 | Core verified | 7 clinic and owner actions untested |
| households (+ transfers) | 23 | 18 | Verified | Rename untested |
| lifestyle | 21 | 7 | Implemented, weakly tested | 14 endpoints untested; service coverage 36% (previous) |
| prescriptions | 12 | 7 | Implemented | Clinic-side detail, edit and discontinue untested |
| consultations | 11 | 8 | Core verified | Treatment endpoints untested |
| billing (invoices) | 11 | 9 | Implemented | Clinic PDF and draft-from-appointment untested |
| inventory + pharmacy | 11 | 6 | Implemented | Edit, adjust, movements and cancel untested |
| medical-documents | 11 | 6 | Implemented (local driver) | R2 and ClamAV never exercised |
| messaging | 10 | 10 | Implemented, tested | No attachments |
| laboratory | 9 | 6 | Implemented | 3 endpoints untested |
| notifications | 9 | 1 | Partially implemented | Push has no client; SMS not configured; 8 endpoints untested |
| vaccinations | 8 | 4 | Implemented | Clinic edit untested and has no UI |
| reviews | 7 | 3 | Implemented | 4 endpoints untested |
| species (catalogs) | 6 | 1 | Implemented | Medication and food catalogs empty |
| assistant | 6 | 5 | Implemented (model mocked in tests) | Never run against the real Anthropic API |
| exports | 5 | 5 | Implemented, tested | — |
| clinic-patients | 5 | 3 | Implemented | Allergy and condition create untested |
| medical-records | 5 | 4 | Implemented | Delete untested |
| health | 3 | 1 | Implemented | — |
| reports | 2 | 1 | Implemented | `GET /clinic/reports` untested |
| subscriptions (access tiers) | 2 | 1 | Implemented | No self-service UI |
| files (local signed URLs) | 2 | 0 direct | Implemented | Exercised indirectly through uploads |

Modules **without their own controller** but with services: `permissions` (AccessService, auth cache), `scheduling` (availability engine), `reminders` (dispatcher).

## 3. Database schema & migrations
- **109 models** (see the inventory doc). `prisma validate` passes today.
- **13 migrations.** 8 are in the baseline commit. **5 are untracked** (not committed):
  | Migration | Purpose |
  |---|---|
  | `20261125090000_audit_log_created_index` | Keyset paging index for audit logs (PERF-03) |
  | `20261125120000_remove_payment_leftovers` | Drops payment, refund, transaction and webhook tables; converts invoice states |
  | `20261125120100_remove_subscription_billing` | Drops subscription invoices, prices and provider IDs |
  | `20261125130000_email_verification_pending_password` | Supports SEC-22 (re-registration of unverified addresses) |
  | `20261125140000_tenant_rls_stage2` | RLS stage 2 (11 `CREATE POLICY` statements) |
- `prisma migrate status`: **`petcare_test` and `petcare_dev` are up to date (13/13)**. The two payment migrations are **destructive** (they drop tables). They have been applied locally but never to a shared or production database.
- Migration drift diff: **not run today** (it applies migrations to the shadow database). The previous run reported no drift.
- 60 foreign-key indexes added earlier (P-1); 13 low-traffic catalogue FKs intentionally left unindexed and asserted in `database.int-spec`.
- **Seed data:** reference data (8 species, 87 breeds, 13 vaccines, life stages, roles, 35 permissions, access tiers, feature flags) plus 6 articles (3 library, 3 help) and an optional demo set (1 clinic, 2 doctors, demo owner/vet/reception/admin). **No medication catalog, no food catalog, no blog posts.**

## 4. Authentication & authorization
- **Implemented and verified today:** argon2 password hashing; a password policy (common stems, variety, personal information, optional HIBP); email verification; registration that never reveals whether an account exists (SEC-22); cookie sessions with CSRF; JWT pinned to HS256 with issuer and audience; refresh rotation with reuse detection; channel-bound refresh tokens for native clients; lockout per account+IP plus account-wide; single-use TOTP with constant-time compare; step-up for sensitive actions; admin MFA required in production; session revocation; login history; Google account linking protections (SEC-03).
- **RBAC:** 13 roles and 35 permissions in code, synchronised by the seed; a Redis-cached authorization context with versioned invalidation.
- **Not verified:** Google OAuth end to end; email delivery through a real SMTP provider.

## 5. Security hardening
From `docs/SECURITY_AUDIT.md`, checked against today's test run: 24 findings (SEC-01…24; 0 critical, 3 high) are recorded as fixed, and the regression tests for them (`hardening.int-spec` 34 tests, `hardening.spec` 19 tests, `security.int-spec`) **passed today**. `pnpm audit` today: **0 known vulnerabilities**.

Still open:
- **BOLA sweep across every `:id` route:** not done (in progress; see section 8).
- **RLS stage 2d** (deny-by-default for owner, platform and worker paths): not implemented. These paths rely on application checks.
- RLS proof as the NOBYPASSRLS role: not re-run today (`TEST_RUNTIME_DATABASE_URL` is not in `.env.test`).
- ClamAV: optional and never run against a real `clamd`.
- CSP keeps `'unsafe-inline'` for styles; `'strict-dynamic'` trusts script-inserted scripts (guarded by a DOM-sink test).
- No external penetration test.

## 6. Redis & BullMQ
- **Redis is used for:** BullMQ, rate limiting (atomic, shared across instances), the authorization cache, the public catalog/content cache (`public-cache.service.ts`, untracked), socket tickets, realtime pub/sub, geocoding cache and pacing, worker heartbeat. Redis responded `PONG` locally today.
- **Queues (12):** `domain-events`, `appointment-reminders`, `vaccination-reminders`, `medication-reminders`, `follow-up-reminders`, `care-reminders`, `email`, `sms`, `pdf-generation`, `medical-report-exports`, `document-processing`, `maintenance`. There are 6 retries with exponential backoff, and completed and failed job retention is bounded (SEC-10). Per-queue concurrency is configurable.
- **Defect / debt:** `pdf-generation` has **no processor and no producer**: dead configuration.
- Production requirements are documented but unverified: a private Redis with a password, AOF and `noeviction`.

## 7. Cloudflare R2 / storage
- Drivers: `local` (used locally, HMAC-signed `/files/:token` URLs pointing at `API_URL`) and `s3` (AWS SDK v3, R2-compatible checksum mode `WHEN_REQUIRED`, explicit credentials, multipart).
- Upload pipeline: quarantine prefix → server-side copy to an immutable `final-…` key → SHA-256 check → optional ClamAV → document version.
- **Status: BLOCKED for R2.** `pnpm --filter backend test:r2` (presigned PUT/GET, multipart, tamper rejection, server-side copy, delete) has **never been run**, because there are no credentials. Only unit tests (`storage-r2.spec`) prove the presigned URL shape. The S3/R2 quarantine relies on a bucket lifecycle rule that is not provisioned.

## 8. WebSockets, background workers & in-progress work
- **WebSocket:** a Socket.IO gateway with ticket auth, an origin check, a per-user cap, 60 s revalidation and Redis pub/sub fan-out. Verified today in `native-auth-realtime.int-spec`. **Single instance only:** the Socket.IO Redis adapter is not installed, so horizontal scaling needs the adapter plus sticky sessions.
- **Worker** (`src/worker.ts`, `worker.module.ts`): reminder processors (5 types), email and SMS channel workers, document processing (streaming), report exports, a domain-event handler, and a maintenance scheduler with 9 repeatable jobs. The heartbeat is exposed at `GET /health/workers`. `workers.int-spec` and `email-outbox.int-spec` passed today.
- **In progress:** the API test matrix / BOLA sweep. The newest file in the tree is `test/integration/zz-inventory.int-spec.ts` (17:21), which dumps route guard metadata to `$OUT`. It is unfinished: it has no assertions and **fails the integration suite** when `OUT` is unset. `docs/API_TEST_MATRIX.md` and `docs/API_TEST_RESULTS.md` do not exist yet.

## 9. Performance & scalability work (uncommitted, inspected)
Implemented, with tests passing today: Prisma pool sizing and timeouts, a 30 s statement timeout, a 60 s idle-in-transaction timeout and a slow-query log (`prisma.service.ts`, +86 lines); HTTP server timeouts; a two-phase directory query; SQL low-stock paging; keyset cursors for notifications and audit logs; a batched outbox relay; paged maintenance jobs; streaming document processing; a public cache with invalidation; per-queue worker concurrency; no duplicate pushes on retry; batched socket revalidation.

**Measured capacity (previous run, not re-run):** on one 8 GB laptop with everything co-located, p95 stays under 100 ms up to 250 virtual users. p95 reaches 510 ms at 500 VUs and 3.6–3.7 s at 1,000 VUs, which fails the target. No staging capacity test exists.

## 10. Known backend bugs & technical debt
| # | Item | Severity |
|---|---|---|
| 1 | `zz-inventory.int-spec.ts` fails the integration suite (needs `OUT`) | High (CI red) |
| 2 | Jest leaves an open handle after the integration run ("did not exit") | Medium |
| 3 | 5 migrations and 10 new source/test files untracked; all hardening work uncommitted (one commit total, no remote) | High (risk of loss) |
| 4 | `pdf-generation` queue declared without a processor or producer | Low |
| 5 | Web push backend has no client; SMS and email providers unverified | Medium |
| 6 | 44 endpoints have no frontend caller; about 20 of them are dead or unreachable capability | Medium |
| 7 | 120 endpoints have no test reference; backend branch coverage about 50% (previous) | High |
| 8 | Medication and food catalogs empty; no blog content | High (content) |
| 9 | Socket.IO single-instance only | Medium |
| 10 | RLS stage 2d not implemented | High |
| 11 | Unused `eslint-disable` in `src/common/authz/auth-user.ts:26` | Low |
| 12 | `backend/dist.nosync/` (a build copy left from the iCloud period) and `coverage/` directories in the working tree (ignored by git) | Low |
