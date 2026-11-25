# Changelog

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
