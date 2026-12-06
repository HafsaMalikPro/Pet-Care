# Security audit

## Current status (26 November 2026, production-readiness pass)
**No known critical, high or medium vulnerabilities are open.** This pass covered:
| Area | Result |
|---|---|
| Dependencies | `pnpm audit` over all packages: no known vulnerabilities |
| Broken access control / IDOR / tenant isolation | Authorization sweep on every route (no auth, wrong role, other user, other tenant) and the resource-isolation suite pass. The full integration suite also passes as the restricted `petcare_app` role with row-level security enforced. Chrome: another owner's pet by direct URL is refused; staff cannot reach the admin console; owners cannot reach the clinic workspace |
| CSRF, cookies, CORS | Chrome: cookie-authenticated writes without the CSRF header are refused. **New:** production start-up refuses a `COOKIE_DOMAIN` that does not cover the web origins and the API host. Without it, the CSRF token and session indicator would be unreadable to the web app (BUG-11). Origins must be explicit https; secure cookies are mandatory |
| Sessions and WebSockets | Single-use 60 s socket tickets; handshake origin allowlist; cookie auth for sockets off in production; sockets re-checked every 60 s (revoked sessions, suspended users and ended clinic memberships are dropped); per-user socket cap |
| Injection and XSS | Validation pipe with whitelist and `forbidNonWhitelisted` on every DTO; Prisma parameterized queries. The two new raw queries (assistant ranking, advisory locks) bind every value as a parameter. Chrome: stored XSS payloads render as text. Nonce-based script CSP verified on the production build |
| File uploads | Server-side type rejection (Chrome); quarantine keys, checksum and signature checks; ClamAV protocol verified against a local stand-in (no real `clamd`) |
| Sensitive data in logs | Authorization header, cookies, request bodies, tokens and passwords are redacted; signed file paths and one-time codes are stripped from logged URLs; slow-query logs carry SQL shape only |
| Audit trail integrity | **Fixed:** dates in audit snapshots were stored as `{}` and entries containing decimals were dropped (BUG-16) |
| Availability | **Fixed:** concurrent bookings could exhaust the connection pool and fail with 500s (BUG-08, BUG-09) |
| Information disclosure | Swagger is off in production unless explicitly enabled (with a warning); 500 responses are generic with a request ID |
| Rate limiting | Per-user 300/min, sensitive routes 20/min, sign-in 10/min, per-IP ceiling. Load tests stay under the real per-user limits |

**Not done:** an external penetration test; owner-side RLS in the database (owner isolation is application-enforced and swept); `'unsafe-inline'` remains for styles only (scripts are nonce-based).

---
_The rest of this document is the 25 November 2026 snapshot. Where it differs from the section above, the section above is current._


_Audit: 2026-11-25 (Phase 1). Remediation and verification: 2026-11-25 (Phases 2–3). Scope: NestJS API, worker, Next.js web app,
Prisma schema, Redis/BullMQ, storage, WebSockets. Complements `docs/SECURITY.md` (controls in place)._

**Evidence labels:** **Reproduced** = demonstrated against the running stack before the fix · **Code** = established by reading
the code · **Fails on baseline** = the regression test was run against the pre-fix commit (`034ea38`) and failed there, then
passes on the fixed code · **Guard** = test passes on both (proves a change did not break an existing guarantee).

## Summary
| Severity | Found | Fixed and tested | Open |
|---|---|---|---|
| Critical | 0 | — | 0 |
| High | 3 | 3 | 0 |
| Medium | 10 (incl. SEC-20 found during remediation) | 10 | 0 |
| Low | 8 (incl. SEC-21 found during remediation) | 8 | 0 (SEC-18 product decision to confirm) |

"No critical finding" and "all fixed" describe this review only. Items listed under **Still open** at the end remain.

Regression tests: `backend/test/integration/hardening.int-spec.ts` (34 tests; **25 fail on the baseline code**, 9 are guards),
`backend/test/unit/hardening.spec.ts` (19 tests), `frontend/src/lib/refresh-lock.test.ts`, `frontend/src/lib/clinical-drafts.test.ts`.

## High
| ID | Finding | Fix | Test | Evidence |
|---|---|---|---|---|
| SEC-01 | **Verified uploads could be overwritten** through the still-valid signed upload URL (5 min; multipart parts 1 h), bypassing MIME, checksum and malware checks. Same flaw in pet photos and clinic verification documents. | Upload URLs are issued only for `quarantine/…` keys. Processing first **copies the object server-side to a fresh `final-…` key** no URL was ever issued for, records it, deletes the quarantine copy, then verifies the snapshot (size, magic bytes, SHA-256, malware scan). Pet photos: same snapshot-then-verify, plus an enforced 8 MB limit. Multipart part URLs now live ≤ 15 min. Orphans: maintenance job (local) or R2 lifecycle rule (`docs/R2_SETUP.md`). | `SEC-01 …` (3 tests) | Fails on baseline |
| SEC-02 | **Two tabs refreshing at once ended the session** (shared refresh cookie, per-tab single-flight). | Frontend serializes refreshes **across tabs** with the Web Locks API; a tab that waited while another refreshed reuses the fresh cookies instead of presenting the spent token. **Server-side reuse detection is unchanged and stays strict** (an earlier draft added a 15 s server grace window; it was removed because it weakened reuse detection). | `refresh-lock.test.ts` (4), `keeps reuse detection strict…` (guard) | Reproduced (`200` then `401 REFRESH_REUSED`) |
| SEC-03 | **Account pre-hijacking:** Google sign-in linked to a pre-registered **unverified** account and kept its password and sessions. | When Google is linked to an unverified account: password, MFA and all sessions are cleared, the email is marked verified, and the event is audited. Verified accounts are linked as before. | `SEC-03 …` (2) | Fails on baseline |

## Medium
| ID | Finding | Fix | Evidence |
|---|---|---|---|
| SEC-04 | Targeted lockout: 8 failures from any IP locked the account for everyone. | Failures counted per (account, IP): 8 in 15 min block that IP; an account-wide threshold of 50 still stops distributed guessing. | Fails on baseline |
| SEC-05 | MFA disable needed only a code; no strict throttle on MFA endpoints; TOTP codes replayable within 90 s; non-constant-time comparison. | `mfa/setup` and `mfa/disable` require step-up; strict throttle on setup, enable, disable and change-password; each accepted TOTP time step is recorded per user (Redis, atomic Lua) and never accepted again for sign-in, step-up or enable; constant-time comparison. | Fails on baseline |
| SEC-06 | OAuth-only users could delete their account without re-authenticating; wrong current passwords on change-password did not count toward lockout. | Account deletion without a password requires a recent re-authentication (a fresh Google sign-in marks the session; or step-up with TOTP). Failed current-password checks are recorded and counted. | Fails on baseline |
| SEC-07 | Anonymous geocoding proxy: no cache, no length limit, no Google timeout; abuse could ban the server at Nominatim or run up Google billing. | DTO (max 120 chars); 20/min per-IP limit; results cached by query hash (6 h); provider calls paced through one Redis slot shared by all instances (~1/s for Nominatim); 5 s timeout; busy answers are not cached. | Fails on baseline |
| SEC-08 | Unsigned SOAP drafts persisted in `localStorage` and survived logout. | Drafts in `sessionStorage` (per tab); every draft (including legacy `localStorage` copies) cleared on logout and when the session definitively ends (refresh 401), but not when merely offline. | Frontend tests |
| SEC-09 | Bodies over 1 MB returned **500** (logged as unhandled errors). | Body-parser errors mapped to 413/400 with stable codes; deliberate 5xx responses logged as warnings, real faults as errors. | Reproduced; fails on baseline |
| SEC-10 | Failed jobs kept forever in a `noeviction` Redis. | Bounded dead-letter retention (30 days / 10,000 per queue); `GET /admin/queues` shows depth and recent failures; the durable failure record stays in PostgreSQL. | Fails on baseline |
| SEC-11 | No Origin check on the WebSocket handshake; no per-user socket cap; cookie fallback always on. | `allowRequest` checks Origin against the CORS allowlist (native clients send none and still need a ticket or token); ≤ 20 sockets per user per instance; cookie auth for sockets off in production (`REALTIME_COOKIE_AUTH`). | Fails on baseline |
| SEC-12 | Rate limits per IP only. | Authenticated traffic is limited per user (300/min), anonymous per IP; a separate per-IP ceiling (1,200/min) bounds many accounts behind one IP. The auth guard now runs before the throttler so the user is known. | Unit test |
| SEC-20 | **(Found during remediation.)** ClamAV error replies (e.g. "INSTREAM size limit exceeded. ERROR") were treated as **clean**. | Only an explicit `OK` is clean; anything else is a failed scan and is retried, never published. Scanning now streams with backpressure. | Unit test |

## Low
| ID | Finding | Fix | Evidence |
|---|---|---|---|
| SEC-13 | Reset tokens consumed non-atomically; other outstanding reset links stayed valid. | Atomic consume inside a transaction; all other unused links for the account invalidated. | Fails on baseline |
| SEC-14 | forgot-password response time differed for existing accounts. | Constant minimum response time (400 ms + jitter); work errors are logged, never surfaced. | Fails on baseline |
| SEC-15 | Keys derived with plain SHA-256; JWT secret fallback; no rotation. | HKDF-SHA256 per purpose (`v2.` format; `v1.` and legacy MFA blobs still readable and re-encrypted on use); `DATA_ENCRYPTION_KEY_PREVIOUS` for rotation; no JWT-secret fallback in production; production refuses a short `DATA_ENCRYPTION_KEY`. | Fails on baseline (MFA), unit tests |
| SEC-16 | Malformed-JSON errors had no request ID and echoed the parser message. | Request IDs assigned before body parsing; generic `MALFORMED_BODY` message. | Fails on baseline |
| SEC-17 | AI assistant on when its flag row was missing; data sharing not disclosed. | Fails closed (missing flag = off); the assistant page states exactly what is sent to the AI provider when a pet is selected. | Fails on baseline |
| SEC-18 | A cancelled booking gave a clinic indefinite access to the pet's safety profile. | Relationship now requires a non-cancelled appointment, an authored record or active consent. **Product decision to confirm:** a clinic can no longer start a clinic-side booking for a pet whose only appointment was cancelled. | Fails on baseline |
| SEC-19 | `TRUST_PROXY` defaulted to 1 (spoofable IP when the API is reached directly). | Default 0; production refuses to start without an explicit `TRUST_PROXY`. | Fails on baseline, unit test |
| SEC-21 | **(Found during remediation.)** With no key configured, legacy MFA encryption silently used a constant key (`sha256("mfa:undefined")`). Not reachable in deployed configurations (a JWT secret is always required), but unsafe. | Encryption refuses to run without key material. | Unit test |

## Verified dynamically after the changes (2026-11-25)
- Backend integration: **162/162** (128 existing + 34 new). Backend unit: **51/51**. Frontend unit/component: **83/83**.
- Real Chrome: E2E **7/7** (production topology); 90 pages across 5 roles: **87 clean, 3 intended 403s** on pages hidden from that role.
- Load test: **0 cross-user leaks** in ~100,000 authenticated requests at up to 1,000 concurrent users (`docs/LOAD_TEST_RESULTS.md`).
- Existing tests changed **only** where they encoded behaviour that was deliberately tightened, never to loosen an assertion:
  three MFA tests now step up before `mfa/setup` and use the next TOTP step (replay protection); the email-outbox test expects the
  `v2.` ciphertext prefix. All other assertions in those tests are unchanged.

## Still open (not fixed in this round)
- **R2 not verified against a real bucket** (`docs/R2_SETUP.md`; the live test now also covers server-side copy and streaming).
- **No dynamic BOLA sweep of every `:id` route** across roles and tenants yet (planned with the API test matrix, Phase 4). Existing
  suites cover the high-risk routes (`security`, `transfers-security`, `households`, `emr`, E2E authorization).
- Previously known and **now fixed (round 2, below)**: RLS stage 1 → stage 2a–2c; registration enumeration (SEC-22); web CSP
  `'unsafe-inline'` → nonce + `'strict-dynamic'` (SEC-23); dependency advisories (SEC-24); payment leftovers removed (SEC-25).
- Still open: invoice voids without step-up; no WAF/DAST; ClamAV optional (enable in production); no monitoring/alerting.
- Socket cap and origin checks are per instance; cross-instance socket counting would need the Redis adapter.


## Round 2 (2026-11-25): remaining items

| ID | Severity | Finding | Fix | Regression tests |
|---|---|---|---|---|
| SEC-22 | Medium | `POST /auth/register` returned 409 `EMAIL_IN_USE` for registered addresses (account enumeration). A squatter who pre-registered someone's address kept their password after the real owner verified. | Register always answers `202 { sent: true }` after a constant ≥700 ms floor and creates no session. New address → verification email. Unverified address → new verification link bound to *this* sign-up's password (`email_verifications.pendingPasswordHash`); earlier links die; verifying replaces all credentials, clears MFA and revokes every session. Verified address → "you already have an account" notice (max one per 10 min). Verification links are single-use under concurrency. Web: "Check your email" screen, then sign in. | `hardening.int-spec` SEC-22 (identical responses and timing floor, notice without password change, squatter eviction, concurrent sign-ups, single-use links); `auth.int-spec`; frontend `register.test.tsx` |
| SEC-23 | Medium | Web CSP allowed `'unsafe-inline'` scripts. | Per-request nonce plus `'strict-dynamic'` (`frontend/src/lib/csp.ts`, set in `src/proxy.ts`); every page renders dynamically so Next.js stamps the nonce. No script-producing DOM sinks in app code (enforced by a test). | `proxy.test.ts`; `dom-sinks.test.ts`; Playwright `csp.spec.ts` (nonce on every script, hydration works, 0 violations on public and signed-in pages, injected `<script>`, inline handlers, `javascript:` URLs do not run) |
| SEC-24 | High (transitive, build tooling) | 3 high and 2 moderate advisories (`zod`, `effect`, `deepmerge-ts`, `glob`, `minimatch`). | zod 4.6.7 in the frontend; pnpm `overrides` for the transitive ones. `pnpm audit`: 0. | Prisma CLI, Nest build, all test suites rerun |
| SEC-25 | Low | Dormant payment tables, columns and enum values (`payments`, `refunds`, `payment_transactions`, `webhook_events`, `subscription_invoices`, invoice `amountPaid`/`amountRefunded`, plan prices and provider IDs, `PAID`/`REFUNDED`/`TRIALING`/`PAST_DUE`/`PAYMENT`). | Dropped by `20261125120000_remove_payment_leftovers` and `20261125120100_remove_subscription_billing`, with data converted (paid/refunded invoices → `ISSUED`, trial/past-due tiers → `ACTIVE`, payment notifications → `SYSTEM`). Labels and permission descriptions updated. | `database.int-spec`: no payment tables, columns or enum values; existing `/payments` 404 contract tests |
| RLS-2 | (hardening) | RLS covered 9 tables, set only on a few read paths. | Stage 2a–2c: `TenantScopeInterceptor` + `PrismaService.withTenantScope` set the tenant on every query of every clinic-scoped request; 31 tables with policies, cross-clinic clinical reads only under an active FULL owner grant. See `docs/RLS.md`. | `security.int-spec` (automatic propagation, FULL-grant gating, revocation/expiry, own-clinic writes, child tables); **full integration suite passes as the NOBYPASSRLS role (169/169)** |
