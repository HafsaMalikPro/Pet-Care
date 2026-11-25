# Architecture

## Overview
PetCare is a **modular monolith**: one NestJS API process and one worker process share the code base and database. A Next.js web app sits in front of them.

```
Browser ──HTTPS──▶ app.<domain>: Next.js on Vercel (SSR/static; server-side fetches to the API)
   │
   ├──HTTPS (credentialed CORS, parent-domain cookies)──▶ api.<domain>: NestJS API ──▶ PostgreSQL (managed, private)
   ├──WSS Socket.IO (single-use socket ticket)─────────▶        │  │
   └──signed PUT/GET────────────────────────────────▶ R2   ├──▶ Redis (BullMQ queues, pub/sub, rate limits)
                                                              └──▶ Cloudflare R2 (S3 API) · SMTP · Claude
Development: the same layout on localhost, or the Next.js /api/v1 rewrite when NEXT_PUBLIC_API_URL is unset.
NestJS worker ◀── BullMQ ── reminders, notifications, exports, documents, outbox relay, scheduled maintenance
```

## Backend modules (`backend/src/modules`)
| Area | Modules |
|---|---|
| Identity | `auth` (email/password with argon2, Google OAuth PKCE, refresh rotation with reuse detection, MFA, sessions), `permissions` (RBAC catalogue, `AccessService`) |
| Owner | `pets` (profiles, timeline, summary, life stage), `species`, `medical-records`, `medical-documents`, `vaccinations`, `prescriptions` (dose schedules and logs), `lifestyle` (nutrition, weight, activity, grooming, dental), `households` (invitations, per-pet grants, care assignments, shared calendar), `exports` (medical passport, account export), `assistant` (optional AI) |
| Clinic | `clinics` (directory, profile, registration, branches, staff, doctors, verification), `scheduling` (availability engine), `appointments`, `clinic-patients`, `consultations` (SOAP, vitals, diagnoses, treatments, sign, amendments), `laboratory`, `inventory` (+ pharmacy), `billing` (invoices only; no payment processing), `reviews`, `reports`, `messaging` |
| Platform | `subscriptions` (access tiers and entitlements; admin-assigned, no purchasing), `notifications` (in-app, email, SMS, push, realtime gateway), `reminders`, `admin` (users, analytics, catalogs, plans, payments, content, support, audit logs, settings, flags), `files`, `health` |

Each module follows controller → service → Prisma. Controllers only validate input (class-validator DTOs) and declare permissions; every authorization decision goes through `AccessService` or the global `AuthGuard`.

## Cross-cutting design
- **Request pipeline:** request ID → helmet → CSRF (cookie sessions) → `AuthGuard` (JWT + session check; `@Public`, `@RequirePermissions`, `@ClinicPermissions`, `@RequireVerifiedEmail`) → validation → handler → `{ data }` envelope / error filter `{ error: { code, message, details, requestId } }`.
- **Multi-tenancy:** clinic endpoints require `X-Clinic-Id`. The guard resolves the caller's `ClinicMember` roles and branch, and services always filter by `clinicId`. Owner data is reachable only through `AccessService.assertPet`, which returns 404 to strangers. PostgreSQL row-level security on nine clinic-owned tables is a second line of defense, engaged per transaction by `TenantContext` (see `docs/RLS.md`).
- **Transactional outbox:** business transactions write `outbox_events`. The worker relays them every 2 s to the `domain-events` queue, where handlers (appointments, consultations, lab, invoices) send notifications and side effects. Delivery is exactly once per event id.
- **Reminder engine:** one polymorphic `reminders` table. `ReminderService.sync()` runs inside the same transaction as the change (appointment moved, prescription edited, vaccination recorded) and computes the desired reminder set with deterministic dedupe keys (`source:id:vVersion:kind:time`). Stale reminders are cancelled and new ones inserted. The dispatcher enqueues due reminders, and the worker re-validates the source before sending, so a cancelled appointment never triggers a reminder.
- **Booking integrity:** PostgreSQL `EXCLUDE` constraints (doctor and pet `tsrange` overlap over active statuses, including short-lived holds) make double-booking impossible even under concurrency. Booking requires an `Idempotency-Key`. Availability honours branch timezone, opening hours, holidays, schedules, breaks, leave, lead time and horizon.
- **Files:** signed upload URL (local HMAC driver or S3 presign), then server-side size, magic-number MIME and SHA-256 checks, then an optional ClamAV scan, then the file becomes available. Downloads use short-lived signed URLs issued after a permission check.
- **Real time:** API and worker publish on Redis, and the Socket.IO gateway fans out to `user:<id>` and `clinic:<id>` rooms. The web app invalidates React Query caches on events.
- **Entitlements:** plan features and limits (pets, storage, household members, branches, doctors, billing and inventory modules) are checked server-side. Medical records and exports are never gated.

## Frontend (`frontend/src`)
- Route groups: `(marketing)` public pages and SEO content (server-rendered blog, help and library), `(auth)`, `(owner)`, `(clinic)/clinic`, `(admin)/admin`.
- `lib/api.ts` provides a typed fetch client with automatic refresh-token retry, a CSRF header, a tenant header and idempotency keys. TanStack Query handles caching, and every page has loading, empty, error and success states.
- `proxy.ts` redirects unauthenticated visitors away from protected routes (UX only; the API enforces access).

## Worker jobs
Reminder queues (appointment, vaccination, medication, follow-up, care), email, SMS, document processing, medical-report exports, domain events and maintenance (outbox relay, reminder dispatch, hold expiry, rolling care reminders, prescription completion, subscription expiry, AI-conversation retention purge).

## Security architecture (defense in depth)
Edge (CSP, HSTS via proxy, CORS allowlist) → rate limits (Redis-backed, global plus per-endpoint) → authentication (pinned HS256 JWT with issuer and audience, server-side session check) → authorization (RBAC, clinic membership, per-pet grants, step-up and admin MFA) → explicit tenant filters in services → PostgreSQL RLS on tenant transactions → append-only audit log (DB trigger). WebSocket sessions are re-validated every minute.
