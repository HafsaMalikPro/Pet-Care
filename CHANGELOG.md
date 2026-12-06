# Changelog

## 0.4.1 (unreleased): round 2 (2026-11-25)
- **Payments fully removed from the schema:** payment, refund, payment-transaction, webhook-event and subscription-invoice tables; invoice `amountPaid`/`amountRefunded`; plan prices, currency and provider IDs; subscription provider/interval/cancel-at-period-end; enum values `PARTIALLY_PAID`, `PAID`, `REFUNDED`, `TRIALING`, `PAST_DUE`, `PAYMENT`. Data converted, not dropped silently. Access tiers (admin-assigned limits) are kept.
- **SEC-22 (behaviour and API change):** `POST /auth/register` always returns `202 { sent: true }` and creates no session; users verify their email and then sign in. Re-registering an unverified address lets the inbox owner take it over on verification.
- **SEC-23:** nonce-based CSP with `'strict-dynamic'`; every page renders per request.
- **SEC-24:** `pnpm audit` clean (zod 4 in the frontend; overrides for Prisma CLI and Nest CLI transitive deps).
- **RLS stage 2a–2c:** tenant set automatically on every query of clinic requests; policies on 31 tables; cross-clinic clinical reads only under an active FULL owner grant.
- Tests: SEC-22 and RLS stage-2 regressions, schema no-payment assertion, CSP unit and Playwright tests, DOM-sink guard; E2E helpers sign in after registration and honour sign-in rate limits.

## 0.4.0 (unreleased): security and scalability hardening (2026-11-25)
Full findings, fixes and evidence: `docs/SECURITY_AUDIT.md`, `docs/PERFORMANCE_AUDIT.md`, `docs/LOAD_TEST_RESULTS.md`.

### Security
- **SEC-01** Uploads: URLs only for `quarantine/` keys; bytes copied server-side to an immutable `final-…` key before verification (documents, clinic documents, pet photos); pet photos capped at 8 MB; multipart part URLs ≤ 15 min; quarantine purge job.
- **SEC-02** Browser refreshes serialized across tabs (Web Locks); server reuse detection unchanged.
- **SEC-03** Google linking clears password, MFA and sessions of unverified accounts (pre-hijacking).
- **SEC-04/05/06** Lockout per (account, IP) + account-wide threshold; single-use TOTP codes, constant-time compare; step-up for MFA setup/disable and password-less account deletion; strict throttles on MFA and password change; failed current-password checks count toward lockout.
- **SEC-07** Geocoding: validated, cached, provider-paced, 20/min per IP, timeouts.
- **SEC-08** Clinical drafts in `sessionStorage`, cleared at sign-out and session end.
- **SEC-09/16** Body-parser errors → 413/400 with request IDs, no parser text.
- **SEC-10** Bounded failed-job retention; `GET /admin/queues`.
- **SEC-11** WebSocket Origin check, per-user socket cap, no socket cookie auth in production.
- **SEC-12** Per-user rate limits for authenticated traffic plus a per-IP ceiling.
- **SEC-13/14** Atomic, single-use reset tokens; constant-time forgot-password responses.
- **SEC-15/21** HKDF-derived `v2` ciphertexts with key rotation (`DATA_ENCRYPTION_KEY_PREVIOUS`); legacy data readable and re-encrypted; no key-less or JWT-secret encryption in production.
- **SEC-17** AI assistant fails closed; data-sharing disclosure on the assistant page.
- **SEC-18** Cancelled bookings no longer grant clinic access to a pet (**behaviour change**).
- **SEC-19** `TRUST_PROXY` defaults to 0 and is required in production (**deployment change**).
- **SEC-20** ClamAV error replies fail closed; streaming scans.

### Scalability
- **PERF-01** Redis authorization cache with per-user versioned invalidation.
- **PERF-02** Pool size/timeouts, 30 s statement timeout, 60 s idle-in-transaction timeout, slow-query log, HTTP server timeouts.
- **PERF-03** Two-phase public clinic directory; SQL low-stock paging; keyset cursors for notifications and audit logs (new index `20261125090000_audit_log_created_index`).
- **PERF-04/05** Batched outbox relay; paged maintenance jobs.
- **PERF-07/08/09/10/12** Streaming document processing; public catalog/content cache with invalidation; per-queue worker concurrency, worker heartbeat and `GET /health/workers`; no duplicate pushes on retry; batched socket revalidation.
- **FUNC-01** Clinic directory text search no longer dropped when combined with the emergency filter.

### Tests and tooling
- New: `test/integration/hardening.int-spec.ts` (34), `test/unit/hardening.spec.ts` (19), frontend `refresh-lock.test.ts` and `clinical-drafts.test.ts`; R2 live test covers server-side copy and streaming. `loadtest/` (k6) for reproducible local load tests.
- Repository moved to `~/Projects/PetCare` (out of iCloud); git baseline `034ea38`.

## 0.3.0 (unreleased): Phase 2, architecture decisions and audit fixes
### Decisions (see `docs/INFRASTRUCTURE.md`)
- Web-only product (PRD §1); API contracts documented for future React Native clients (`docs/MOBILE_API.md`).
- `app.<domain>` on Vercel, `api.<domain>` on a Hostinger VPS; the browser calls the API and WebSocket directly (no Vercel proxying).
- API, worker, PostgreSQL and Redis kept separate; **managed PostgreSQL recommended for production** (PITR, HA, encryption), self-hosted acceptable for staging.

### Fixed (Phase 1 audit findings)
- **R-1** S3 client uses checksum mode `WHEN_REQUIRED` (configurable via `S3_CHECKSUM_MODE`) so presigned URLs work with Cloudflare R2; explicit `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY`. A live R2 test (`pnpm test:r2`) is included; **it has not been run because no R2 credentials were available.**
- **S-1** Email jobs carry only an ID. Messages live in an AES-256-GCM-encrypted `outbound_emails` outbox (`DATA_ENCRYPTION_KEY`), wiped after delivery or final failure and purged after 30 days.
- **P-1** 60 foreign-key indexes added (`20261124121000_foreign_key_indexes`), including the hot authorization lookups; 13 low-traffic FKs intentionally left unindexed (asserted in tests).
- **M-1** Native token flow: `POST /auth/token`, `/auth/token/refresh`, `/auth/token/revoke`. Sessions record `clientType` and `deviceName`. Refresh tokens are bound to their channel, and cross-channel use revokes the session. **Breaking:** `POST /auth/refresh` now ignores a body token (cookie only).
- **V-1** Socket tickets (`POST /auth/socket-ticket`, 60 s, single use, hashed in Redis). Cookies support a parent domain (`COOKIE_DOMAIN`), including the CSRF cookie. The frontend calls `NEXT_PUBLIC_API_URL` directly and the CSP allows that origin.

### Added
- OpenAPI summaries for all 323 operations, plus a contract test (summaries present, no stale entries, every documented route exists, no payment paths).
- Frontend test infrastructure (Vitest, jsdom, Testing Library, V8 coverage). 72 tests cover the API client (CSRF, refresh, step-up), login (MFA, safe redirects), registration, clinic sharing, ownership transfer, the booking slot picker, the invoice editor totals, document upload, role-based navigation, the route proxy, formatting and the step-up dialog.
- Playwright `e2e/authorization.spec.ts`: caregiver invitation and revocation, ownership transfer, clinic consent and tenant isolation, role boundaries, off-site redirect.
- Background worker integration tests (outbox relay, reminders, hold expiry, email retries).
- Backend coverage now measures all source files (`collectCoverageFrom`).

### Fixed during verification
- Local-storage signed file URLs pointed at the web origin; with split `app.`/`api.` domains uploads and downloads failed. They now use `API_URL`.
- Rate-limit responses leaked "ThrottlerException: …" to users; framework exception names are now replaced with plain messages.
- The API client could lose an error body after a refresh or step-up round trip (Node fetch with GC); the body is now read once and replayed.

### Changed
- `visibleNav()` extracted from the app shell (testable permission filter).
- Swagger document built by `buildOpenApiDocument()` (shared by the server and tests).

## 0.2.0 (unreleased): security hardening and payment removal
### Removed (payments out of scope)
- Stripe provider, online checkout, recorded payments, refunds, provider webhooks, payment reconciliation job, subscription checkout/cancel/resume, the `/subscription-plans` pricing API, the pricing page, plan and payment panels, the admin payments page, payment demo data and Stripe configuration. `stripe` dependency removed. Payment tables remain dormant (no destructive migration).
- Invoices are documents (draft → issued → void) and are settled outside PetCare. Clinic reports show invoiced amounts instead of revenue.
- Subscriptions became **access tiers**: a standard tier for everyone (`DEFAULT_OWNER_TIER`, `DEFAULT_CLINIC_TIER`) with admin-assigned overrides (step-up required).

### Security
- JWT verification pins HS256, issuer and audience (API and WebSocket).
- Platform administration requires MFA (`ADMIN_MFA_REQUIRED`, default on in production).
- PostgreSQL row-level security (stage 1) on 9 clinic tables, with the pool-safe `TenantContext` adopted on invoice, lab and inbox reads. Runtime DB role without BYPASSRLS in docker-compose.
- Audit log is append-only (DB trigger).
- Redis-backed, atomic rate limiting shared across instances; stricter limits on invitation, transfer, staff, review and upload endpoints.
- WebSocket sessions and clinic memberships are re-validated every 60 s.
- Fixed open redirects in login, registration, the route proxy and OAuth (`//host`, `/\host`).
- Fixed HTML injection in outgoing emails (all user values escaped; link URLs validated).
- Error responses no longer include constraint/column names. Logs redact signed file tokens and URL tokens.
- Storage path containment hardened; served files get `CSP: sandbox`.
- `TRUST_PROXY` is configurable; production startup refuses insecure cookies, wildcard or non-https CORS, weak storage secrets and a missing MFA key.
- Redis password and private DB and Redis in docker-compose.
- Dependencies: next 16.4.6 (fixes critical RCE and middleware-bypass advisories), nodemailer 10.6.1, vitest 4.1.12, @nestjs/cli 11.0.24, zod override for the Anthropic SDK.
- New security regression suite (`test/integration/security.int-spec.ts`).

### Fixed
- Medication doses were missing from "Today" for owners in timezones ahead of UTC (Prisma date-column comparison).
- Health endpoints referenced as `/api/v1/health` in the Dockerfile, Playwright config and docs (real routes are `/health/live` and `/health/ready`).
- Seed prunes permissions removed from the catalog.

### Operations
- `deploy/backup/pg-backup.sh` and `restore-drill.sh` (drill verified locally); `docs/OPERATIONS.md`, `docs/RLS.md`.

## 0.1.1 (unreleased)
- **Pet ownership transfer** for rehoming, adoption and breeder handovers: email invitation, recipient acceptance with plan-limit check, history moves with the pet, previous access revoked.
- **Security:** step-up re-authentication for sensitive admin actions; password policy (common stems, low variety, personal info, optional HIBP breach check); Content-Security-Policy on the web app.
- **AI assistant** answers are grounded in published, source-cited pet-care library articles and show their sources.
- Seeded starter help and library content (with cited sources).

## 0.1.0
First complete implementation of the specification in `PROJECT_DOCUMENTATION.md`.

- **Foundation:** monorepo, NestJS API and worker, Prisma schema and migrations, auth (email/password, Google, MFA, sessions), RBAC, audit logging, file storage pipeline, notifications, transactional outbox, reminder engine.
- **Owner platform:** pet profiles, life stages, medical timeline, documents, vaccinations and certificates, prescriptions and dose logging, nutrition, weight, activity, grooming and dental.
- **Clinic discovery:** directory with geo search, clinic and doctor profiles, availability engine, clinic registration and verification.
- **Appointments:** holds, idempotent conflict-safe booking (database exclusion constraints), lifecycle and status history, owner and clinic flows, calendar, reminders.
- **EMR:** patients, SOAP consultations, vitals, diagnoses, treatments, signing, amendments, follow-ups, consent-based record access.
- **Operations:** laboratory workflow and results, pharmacy dispensing with refill limits, inventory with batches, earliest-expiry-first consumption and a ledger.
- **Commerce:** invoices, payments, refunds, Stripe checkout and webhooks, subscriptions with entitlements, verified reviews and moderation, clinic reports.
- **Collaboration:** households and caregivers with per-pet, time-limited, revocable access; care assignments; shared calendar; owner–clinic messaging; medical passport (PDF/JSON) and account export; optional Claude-powered care assistant with safety layer.
- **Platform:** admin console (users, verification, credentials, catalogs, plans, payments, reviews, content, support, analytics, audit logs, settings and flags); marketing, content and legal pages.
- **Delivery:** Dockerfiles, docker-compose stack, GitHub Actions CI, Playwright critical-journey E2E.
