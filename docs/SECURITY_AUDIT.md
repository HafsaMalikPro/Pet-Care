# Security audit

_Phase 1 audit, 2026-11-25. Scope: NestJS API, worker, Next.js web app, Prisma schema, Redis/BullMQ, storage, WebSockets.
Method: code review of every security-relevant module plus live probes against a local stack (API `node dist.nosync/main.js`,
worker, Next.js production build, PostgreSQL 15, Redis 7). This document complements `docs/SECURITY.md` (controls in place)._

**Evidence labels:** **Reproduced** = demonstrated against the running stack · **Code** = established by reading the code, not yet
exploited in a test · **Known** = already listed in `docs/SECURITY.md`.

## Summary
| Severity | Count | IDs |
|---|---|---|
| Critical | 0 | No finding allows unauthenticated access to medical data, cross-tenant reads, or authentication bypass. |
| High | 3 | SEC-01, SEC-02, SEC-03 |
| Medium | 9 | SEC-04 … SEC-12 |
| Low | 7 | SEC-13 … SEC-19 |

"No critical finding" is the result of this review, not a guarantee. IDOR/BOLA was reviewed through the central `AccessService`
and the highest-risk modules; a dynamic cross-tenant test of **every** `:id` route is planned in Phase 3/4 and has not been run yet.

## What is already strong (verified)
- Global `AuthGuard`: every route is authenticated unless marked `@Public()` (34 of 323 operations; all reviewed below). Platform RBAC,
  clinic membership per request (header clinic IDs are never trusted without a DB lookup), step-up for sensitive admin actions.
- Central authorization (`modules/permissions/access.service.ts`): pet access via owner, co-owner or explicit per-pet grants; strangers get
  404, not 403; clinic access needs an appointment relationship or owner consent.
- Argon2id (19 MiB, t=2), timing-equalized unknown-email login, refresh rotation with reuse detection and channel binding, HttpOnly cookies,
  no tokens in `localStorage` (verified by search of `frontend/src`).
- DTO whitelist with `forbidNonWhitelisted`: an extra `isAdmin` property returns **422** (reproduced).
- Security headers on the API (CSP, HSTS, nosniff, frame options, CORP/COOP, `no-referrer`) (reproduced).
- Production config refuses dev secrets, `EMAIL_DRIVER=log`, local storage, insecure cookies and wildcard CORS.
- Socket.IO: single-use 60 s tickets stored hashed, session revalidation every 60 s, clinic rooms left when membership ends; clinic-room
  events carry only IDs.
- Upload pipeline: random keys, path containment, magic-number MIME allowlist (no SVG/HTML), SHA-256 checksum, optional ClamAV, files served
  with `CSP: sandbox` and `nosniff`.

## High
### SEC-01 · Verified uploads can be overwritten after verification (TOCTOU) — Code
`DocumentsService.createDocument/newVersion` returns a presigned PUT URL (local driver: HMAC token; S3/R2: `PutObjectCommand` presign) for
key `K`. `DocumentProcessingService.process` later verifies size, magic bytes, checksum and malware scan **on `K`** and marks the version
`AVAILABLE`. The upload URL stays valid for `STORAGE_SIGNED_URL_TTL` (default 300 s), and multipart part URLs for **3600 s**. Within that window
the uploader can PUT different bytes to `K`; downloads then serve the replacement, bypassing MIME, checksum and malware checks.
Impact: content substitution in medical documents shared with clinics, malware delivery to clinic staff, broken integrity guarantee
("checksum verified"). Requires an authenticated uploader (owner or clinic staff).
**Fix (Phase 3):** upload to a quarantine key; after verification copy to a fresh immutable key (S3 `CopyObject`; local rename) that no
URL was ever issued for, store that key, delete the quarantine object. Shorten multipart URL lifetime. Add an integration test that
re-PUTs after `complete` and asserts the served bytes are unchanged.

### SEC-02 · Concurrent refresh from two tabs ends the session — Reproduced
The web client single-flights refreshes **per tab** (`frontend/src/lib/api.ts`), but all tabs share one refresh cookie. When the shared access
cookie expires, two active tabs refresh at once; the second presents an already-used token, `TokenService.rotate` treats it as theft and
revokes the whole session. Reproduced with two concurrent `POST /auth/refresh` calls carrying the same cookie: `200` then
`401 REFRESH_REUSED`. Impact: users with several tabs are signed out about every 15 minutes; genuine reuse alerts drown in false positives.
**Fix (Phase 3):** backend grace window (e.g. 15 s) in which a just-rotated token returns the already-issued successor for the same
session and client, without weakening reuse detection outside that window; frontend cross-tab lock (`navigator.locks`, BroadcastChannel
fallback). Regression test for both.

### SEC-03 · Google sign-in can link to a pre-registered, unverified account (account pre-hijacking) — Code
`AuthService.loginWithGoogle` links a Google identity to an existing account **by email** and marks the email verified, but keeps that
account's password and live sessions. An attacker who registered the victim's email first (unverified) keeps password access after the
victim signs in with Google and starts using the account.
**Fix (Phase 3):** when linking to an account whose email was **not** verified, clear the password hash, revoke all sessions and audit
it; if the account was verified, keep linking (verified email ownership proven twice). Test both paths.

## Medium
| ID | Finding | Evidence | Planned fix |
|---|---|---|---|
| SEC-04 | **Targeted account lockout:** 8 failed logins in 15 min from *any* IP lock the account (`MAX_FAILED_LOGINS`), so anyone can lock out a known user. | Code | Count failures per (account, IP) and per account with a higher threshold; progressive delay instead of a hard lock for the account-wide counter. Keep the audit trail. |
| SEC-05 | **MFA management is weaker than login:** `POST /auth/mfa/disable` needs only a TOTP code (no password or step-up); MFA setup/enable/disable have no strict throttle; TOTP codes can be replayed within their 90 s window; the code comparison is not constant-time. | Code | Require step-up for disable; strict throttle; remember the last accepted time step per user (Redis) to block replay; constant-time compare. |
| SEC-06 | **Re-authentication gaps:** OAuth-only users can delete their account without re-authenticating; failed `change-password` attempts are not counted toward lockout (current-password guessing is limited only by the global 300/min). | Code | Step-up for account deletion when no password exists; record failed current-password checks as login failures. |
| SEC-07 | **Public geocoding proxy:** `GET /clinics/geocode` is anonymous and forwards to Nominatim or Google with no cache, no query-length limit and no timeout on the Google call. Abuse can get the server's IP banned by Nominatim (1 req/s policy) or incur Google billing (OWASP API4/API10). | Code | DTO with max length; Redis cache; tight per-IP throttle; global token bucket for the provider; `AbortSignal.timeout`. |
| SEC-08 | **Clinical drafts persist in the browser:** unsigned SOAP notes are autosaved to `localStorage` (`clinic/consultations/[id]`), unencrypted, and logout clears only `pc_clinic`. On a shared clinic workstation the next user can read them. | Code | Store drafts server-side (the API already supports optimistic-locked updates) or `sessionStorage`; clear all `pc_draft:*` keys on logout and session end. |
| SEC-09 | **Oversized request bodies return 500:** a 2 MB JSON body returns `500 INTERNAL_ERROR` instead of 413 and is logged at error level (log flooding, misleading alerts). | Reproduced | Map body-parser errors (`entity.too.large`, `entity.parse.failed`) to 413/400 in the exception filter; add the request ID. |
| SEC-10 | **Redis memory exhaustion through failed jobs:** `removeOnFail: false` keeps every failed job forever, while Redis must run `noeviction` for BullMQ. A burst of failures (e.g. SMTP outage) grows memory until Redis rejects writes, which also breaks rate limiting, socket tickets and step-up. | Code | Bounded retention (`removeOnFail: { age: 30d, count: 10k }`), failed-job metric and alert, documented dead-letter review. |
| SEC-11 | **WebSocket handshake does not validate Origin** (Socket.IO `cors` does not stop non-browser or same-site cross-subdomain clients when the cookie fallback is used) and has no per-user connection cap. | Code | `allowRequest` origin check against `CORS_ORIGINS`; cap concurrent sockets per user; drop the cookie fallback in production (tickets only). |
| SEC-12 | **Rate limits are per IP only** for authenticated traffic: a clinic behind one NAT shares 300/min, while one token spread over many IPs is not limited per identity. | Code | Throttler tracker = user ID when authenticated, IP otherwise; separate, higher per-clinic budget. |

## Low
| ID | Finding | Evidence |
|---|---|---|
| SEC-13 | Password-reset tokens are consumed with an unconditional update (two concurrent uses both succeed); other outstanding reset tokens stay valid after a reset. | Code |
| SEC-14 | `forgot-password` sends mail synchronously only for existing accounts, so response time can reveal whether an email is registered. | Code |
| SEC-15 | Data and MFA encryption keys are derived with plain SHA-256 and fall back to `JWT_ACCESS_SECRET` (key reuse); no key-version field for rotation. | Code |
| SEC-16 | Malformed-JSON 400 responses lack `requestId` (body parsing runs before the request-ID middleware). | Reproduced |
| SEC-17 | AI assistant: when the `ai_assistant` flag row is missing the feature defaults to **on**; pet medical context is sent to the LLM provider and needs explicit privacy disclosure. Access to the pet is checked (`assertPet … VIEW_MEDICAL_RECORDS`). | Code |
| SEC-18 | A clinic keeps a "relationship" with a pet after **any** non-draft appointment, including a cancelled one, so it can keep reading the basic safety profile indefinitely. Product decision to confirm. | Code |
| SEC-19 | `TRUST_PROXY` defaults to 1: if the API is ever reachable without the proxy, `X-Forwarded-For` can be spoofed to evade IP rate limits. Documented for production; risky for ad-hoc deployments. | Code |

## Previously known (still open, see `docs/SECURITY.md`)
R2 not verified against a real bucket · RLS stage 1 · registration reveals existing emails · web CSP needs `'unsafe-inline'` · invoice
voids without step-up · no WAF/DAST · ClamAV optional · no monitoring/alerting.

## Not yet audited dynamically (planned)
- Automated BOLA/IDOR sweep over every `:id` route as a stranger, a caregiver without the permission, and another clinic (Phase 3/4).
- Real R2 bucket test (needs staging credentials).
- WebSocket abuse (connection floods) and load behaviour (Phase 8).
