# Security

References: OWASP API Security Top 10 (2023) and OWASP ASVS 4.0 (Level 2 as the target). No system is "unhackable". This document lists what is enforced, how it is tested, and what remains open.

## Changes on 2026-11-25 (details and tests: `docs/SECURITY_AUDIT.md`)
- **Uploads:** URLs are issued only for `quarantine/` keys; bytes are snapshotted server-side to an immutable key *before*
  verification, so a verified file cannot be swapped (pet photos and clinic documents too). ClamAV errors fail closed.
- **Sessions:** refreshes are serialized across browser tabs; server-side refresh-token reuse detection is unchanged (strict).
- **Sign-in:** lockout per (account, IP) plus an account-wide threshold; TOTP codes are single-use; MFA setup/disable, and account
  deletion without a password, need recent re-authentication; Google linking clears credentials of unverified accounts.
- **Abuse:** per-user rate limits for signed-in traffic plus a per-IP ceiling; geocoding validated, cached and provider-paced;
  WebSocket Origin check, per-user socket cap, no socket cookie auth in production; `TRUST_PROXY` explicit in production.
- **Data:** HKDF-derived, versioned encryption with key rotation (`DATA_ENCRYPTION_KEY_PREVIOUS`); unsigned clinical drafts never
  persist in the browser after sign-out; AI assistant fails closed and discloses what it sends.

## Implemented controls
| Area | Implementation |
|---|---|
| Passwords | argon2id; 10+ characters with mixed case and digits; rejects common stems, low-variety passwords and passwords containing the user's name or email; optional Have I Been Pwned k-anonymity check (`PASSWORD_BREACH_CHECK=hibp`, fails open). Applied at registration, password change and password reset. |
| Brute force / credential stuffing | Per-client rate limits on auth (10/min); per-account lockout after 8 failures in 15 min; every attempt in `login_events`; generic login errors. |
| Tokens & sessions | Access JWT: 15 min, **HS256 pinned, issuer and audience checked**, tied to a server-side session (revocable). Refresh tokens are random, stored only as SHA-256 hashes, single-use, and rotate with reuse detection (reuse revokes the session family). **Channel binding:** browser sessions refresh only through the `pc_rt` cookie (`POST /auth/refresh`, body ignored); native sessions only through `POST /auth/token/refresh`. A token presented on the wrong channel revokes its session and is audited (`auth.refresh_channel_mismatch`). Logout everywhere. Password change or reset revokes other sessions. Suspension revokes all sessions. |
| Native clients (future) | `POST /auth/token` returns tokens in the body (no cookies) with the same password, MFA, lockout and rate-limit rules as web login; sessions are labelled `NATIVE` with a device name and listed and revocable in `/auth/sessions`; `POST /auth/token/revoke` never reveals whether a token existed. Contract: `docs/MOBILE_API.md`. |
| MFA | TOTP, secrets encrypted at rest. **Required for all platform-admin endpoints** (`ADMIN_MFA_REQUIRED`, default on in production). |
| Step-up | Sensitive admin actions (suspension, admin roles, tier assignment/edit, settings, feature flags, clinic verification, credential review) need password (+TOTP) re-confirmation within 10 minutes for that session. Audited. |
| Authorization | Global guard; RBAC catalogue; clinic membership and permissions per request (header IDs are never trusted without a membership lookup); per-pet household grants; 404 for resources the caller has no relationship with; clinic staff can only receive clinic roles. |
| Tenant isolation | Explicit `clinicId` filters, **plus PostgreSQL RLS** on 9 clinic tables, engaged per transaction via `TenantContext` (pool-safe, transaction-local). See `docs/RLS.md`. |
| Cookies & CSRF | Double-submit token for cookie-authenticated mutations; `SameSite=Lax` access cookie, `Strict` refresh cookie scoped to `/api/v1/auth`. In production all cookies are `Secure` and scoped to the parent domain (`COOKIE_DOMAIN=.<domain>`) so `app.` and `api.` share them; only the CSRF token and the non-secret `pc_session` indicator are readable by JavaScript. Bearer clients are exempt. |
| CORS & headers | Explicit origin allowlist (production requires https, no wildcard); helmet on the API; web CSP (self scripts, explicit socket and storage origins, `frame-ancestors 'none'`, `object-src 'none'`); served files get `CSP: sandbox` and `nosniff`. |
| Input validation | Global DTO whitelist with `forbidNonWhitelisted` (mass-assignment protection); `ParseUUIDPipe` on IDs; Prisma parameterised queries (raw SQL uses tagged templates only). |
| Output encoding | React escaping (no `dangerouslySetInnerHTML`); a Markdown-subset renderer with http(s)-only links; **all user values in outgoing emails are HTML-escaped**, and email links must be http(s). |
| Open redirects | Shared `safeNext()` validator for login, registration, the route proxy and Google OAuth (rejects `//host`, `/\host`, encoded variants and absolute URLs). |
| Queued email (S-1) | Job payloads in Redis contain only an email ID. The message (including verification and reset links) is stored in `outbound_emails` **encrypted with AES-256-GCM** (`DATA_ENCRYPTION_KEY`, purpose-bound), wiped after delivery or when retries are exhausted, and rows are purged after 30 days. |
| Files | Private storage (Cloudflare R2 in production, S3 API with checksum mode `WHEN_REQUIRED` for presigned-URL compatibility); short-lived HMAC/S3 signed URLs; size limits; magic-number MIME allowlist (PDF and raster images; no SVG or HTML); SHA-256 checksums; optional ClamAV; path containment (`root + sep` check). |
| SSRF | No server-side fetch of user-supplied URLs. Outbound calls go only to configured hosts (geocoder, SMTP, Anthropic, HIBP). Video links are stored, never fetched, and must be https. |
| Rate limiting / DoS | **Redis-backed** shared limits (atomic Lua script, with blocking); global 300/min; 20/min on invitation, transfer, staff-invite, review, report and upload endpoints; per-user quotas on exports, messaging, support and the AI assistant; JSON body limit 1 MB; upload size limits. |
| WebSockets | Browsers connect directly to `api.<domain>` (never through Vercel) with a **socket ticket**: `POST /auth/socket-ticket` returns a random ticket, stored in Redis only as its SHA-256 hash, valid 60 s, **single-use** (`GETDEL`) and bound to the session; a new ticket is fetched for each (re)connect. Bearer token or `pc_at` cookie are accepted as fallbacks (pinned JWT). On connect the session must be live and the user active; server-to-client only (no inbound handlers); **sessions and clinic memberships re-validated every 60 s** (revoked sockets dropped, stale clinic rooms left). |
| Error handling & logging | Uniform error envelope; no stack traces, SQL, constraint names or framework exception class names in responses; logs redact bodies, cookies, auth headers and **URL tokens** (signed file paths, `token`, `code`, `state`). |
| Audit | `audit_logs` for auth, step-up, access grants, transfers, clinical signing and amendments, admin and tier actions. **Append-only enforced by a DB trigger.** |
| Clinical integrity | Signed records immutable (amendments only); versioned lab results; status history; optimistic locking; DB exclusion constraints against double booking. |
| Privacy | Consent-based clinic access; ownership transfer revokes all prior grants; exports on every plan; AI conversations stored only with consent and purged on schedule. |
| Infrastructure | Production refuses unsafe config; runtime DB role without superuser or BYPASSRLS (compose); Redis requires a password (compose); Postgres and Redis not published; `TRUST_PROXY` configurable. |
| Payments | **None.** Payment processing is out of scope and its code, endpoints, webhooks and configuration were removed. |

## Security testing
- `test/integration/security.int-spec.ts`:
  - Unauthenticated access matrix.
  - JWT forgery (`alg: none`, wrong key, wrong audience, HS512, sub/session swap).
  - Admin MFA enforcement and step-up with TOTP.
  - Privilege escalation by clinic staff.
  - Cross-tenant access via header spoofing and foreign IDs.
  - **RLS under a non-bypass role** (unfiltered reads, cross-tenant updates and inserts).
  - Tenant-setting leakage across pooled connections and concurrent tenants.
  - RLS performance guard.
  - Audit log immutability.
  - Mass assignment.
  - SQL/NoSQL injection payloads.
  - Error leakage.
  - Email HTML injection.
  - Storage path traversal.
  - Tampered signed links.
  - OAuth open redirect.
  - Log redaction.
  - Atomic Redis rate limiting.
  - WebSocket auth, revocation and room removal.
  - Audited admin operations.
- `test/integration/native-auth-realtime.int-spec.ts`: native token issue, rotation, reuse detection, channel-mismatch revocation, revoke without oracle, MFA and lockout parity; socket tickets (auth required, hashed at rest, 60 s TTL, single use, expiry, forgery, revoked session); parent-domain cookie scoping.
- `test/integration/email-outbox.int-spec.ts` and `test/unit/data-crypto.spec.ts`: no tokens, URLs or addresses in Redis job data; encryption at rest, tamper rejection, wipe after delivery and after final failure.
- Playwright `e2e/authorization.spec.ts` (real browser, real stack): caregiver scoped access via emailed invitation and immediate revocation; invitation acceptance by another account refused; ownership transfer (verification required, history moves, previous owner loses access); clinic consent grant/revoke; forged clinic tenant; owner blocked from clinic and admin APIs; off-site return path ignored.
- Existing suites cover CSRF, refresh-token reuse, enumeration-safe login, MFA login, 404-not-403 object access, upload MIME/checksum abuse, household permission enforcement and revocation, transfer authorization, booking race conditions and idempotency replay.
- **Dependency scanning:** `pnpm audit` is run on every review. Static analysis: TypeScript strict mode and ESLint. No DAST tool was run. The API was exercised end-to-end with Playwright against local servers.

## Dependency status (last `pnpm audit`: 2026-11-24)
Upgraded: `next` 16.1.7 → 16.4.6 (fixed critical RCE, middleware-bypass, SSRF and XSS advisories), `nodemailer` 7 → 10.6.1, `vitest` → 4.1.12, `@nestjs/cli` → 11.0.24. The Anthropic SDK's optional zod peer is pinned to ≥ 4.6.6 via a pnpm override.

**Resolved 2026-11-25:** `pnpm audit` reports **0 vulnerabilities**. The frontend moved to zod 4.6.7; `effect`, `deepmerge-ts` (Prisma CLI), `glob` and `minimatch` (`@nestjs/cli`) are pinned to patched releases through `overrides` in `pnpm-workspace.yaml` (Prisma validate/generate/migrate, Nest build and all tests verified after the change).

## Known gaps and risks
- **R2 compatibility is not yet proven against a real bucket.** The checksum configuration is unit-tested offline, and `pnpm --filter backend test:r2` performs a live round trip, but no R2 credentials were available, so it has not been run.
- **RLS is stage 2 (2a–2c), not deny-by-default.** Every clinic-scoped request sets the tenant on every query; 31 tables carry policies. Without a tenant (owner, platform, worker paths) policies still allow all rows; those paths rely on application authorization. Stage 2d/2e are in `docs/RLS.md`. RLS is inert for superuser connections, so production must use the restricted role.
- **CSP uses `'strict-dynamic'`:** scripts created by already-trusted code run; injected markup cannot. Application code is kept free of script-producing DOM sinks by `frontend/src/lib/dom-sinks.test.ts`. Styles keep `'unsafe-inline'` (cannot execute code).
- Clinic invoice voids don't require step-up (audited and permission-gated).
- No WAF, bot detection or DAST in CI. No metrics or alerting yet (see `docs/OPERATIONS.md`).
- A step-up marker lives in Redis: if Redis is flushed, users simply re-confirm.
- Malware scanning is optional (ClamAV); enable it in production.

## Production checklist
1. **Topology** (`docs/INFRASTRUCTURE.md`): web on Vercel at `app.<domain>`; API at `api.<domain>` behind Nginx with TLS 1.2+, HSTS and WebSocket upgrade; the worker has no inbound port; PostgreSQL and Redis are private. Set `TRUST_PROXY=1` (Nginx only), `COOKIE_DOMAIN=.<domain>`, `COOKIE_SECURE=true`, `CORS_ORIGINS=https://app.<domain>`, `APP_URL=https://app.<domain>`, `GOOGLE_CALLBACK_URL=https://api.<domain>/api/v1/auth/google/callback`, and on Vercel `NEXT_PUBLIC_API_URL=https://api.<domain>`.
2. Connect the API and worker as a non-superuser, NOBYPASSRLS role; run migrations as the owner.
3. Generate strong `JWT_ACCESS_SECRET`, `STORAGE_SIGNING_SECRET`, `MFA_ENCRYPTION_KEY`, `DATA_ENCRYPTION_KEY` and DB/Redis passwords and keep them in a secret manager. Never set them on Vercel: the web app needs only public `NEXT_PUBLIC_*` values.
4. Enable admin MFA (the default) and enroll every admin before go-live.
5. R2: private bucket, bucket-scoped API token, CORS allowing `PUT`/`GET` only from `https://app.<domain>`. Run `test:r2` against the staging bucket and record the result. Enable ClamAV; set `PASSWORD_BREACH_CHECK=hibp` if outbound access is allowed.
6. Scheduled backups plus PITR and monthly restore drills (`deploy/backup`, `docs/OPERATIONS.md`).
7. Run `pnpm audit` in CI and patch criticals within 7 days.

## Reporting
Report vulnerabilities privately to the operator of the deployment (see `/contact`). Do not open public issues for security reports.
