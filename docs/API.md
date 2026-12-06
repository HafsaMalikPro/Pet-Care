# API

Base URL `https://api.<domain>/api/v1` in production (the browser calls it directly; credentialed CORS from `https://app.<domain>`), `/api/v1` through the Next.js dev rewrite locally. Interactive reference: **Swagger UI at `/api/docs`** (OpenAPI JSON at `/api/docs-json`); it is disabled in production unless `SWAGGER_IN_PRODUCTION=true`.

**OpenAPI accuracy (verified 2026-11-24):** 323 operations, every one with a summary (`src/swagger/operation-summaries.ts`, or `@ApiOperation` on the handler). `test/integration/swagger.int-spec.ts` fails if an operation lacks a summary, if the summary map has entries matching no route, if a documented operation is not routed, or if any payment-like path appears. The only routes excluded from the document are the local-disk signed-file endpoints (`/files/:token`, development storage driver).

## Conventions
- **Envelope:** `{ "data": … }`; lists `{ "data": [...], "meta": { page, pageSize, total, totalPages, …facets } }`; errors `{ "error": { code, message, details?, requestId } }` with standard status codes (400 bad request, 401, 402 plan limit or feature, 403, 404 hidden or missing, 409 conflict or state, 422 validation, 429 rate limit).
- **Auth (browser):** httpOnly cookies (`pc_at` access token for 15 min, `pc_rt` rotating refresh token scoped to `/api/v1/auth`, both `Domain=.<domain>` in production) plus a double-submit CSRF token (`pc_csrf` cookie → `X-CSRF-Token` header). `POST /auth/refresh` reads only the cookie.
- **Auth (native / API clients):** `POST /auth/token`, `/auth/token/refresh`, `/auth/token/revoke` with tokens in the body, then `Authorization: Bearer <access token>` (no CSRF). Refresh tokens are channel-bound. See `docs/MOBILE_API.md`.
- **Realtime:** `POST /auth/socket-ticket` → `{ ticket, expiresIn: 60 }`; connect Socket.IO to the API origin with `auth: { ticket }` (single use, fetch one per connect).
- **Tenancy:** clinic endpoints (`/clinic/*`, clinical writes) need `X-Clinic-Id`.
- **Idempotency:** `Idempotency-Key` is required on booking endpoints. Replays return the original response, and a key reused with a different body returns 409.
- **Pagination:** `page` and `pageSize` (max 100); `q` for free-text search.

## Resource map (abridged)
| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register` (always `202 { sent: true }`, no session: verify the email, then sign in) · `/login · /refresh · /logout · /logout-all · /verify-email · /forgot-password · /reset-password`, `GET /auth/me`, native `POST /auth/token · /token/refresh · /token/revoke`, `POST /auth/socket-ticket`, Google OAuth, MFA, sessions (with `clientType` and `deviceName`), `POST/GET /auth/step-up` (re-authentication; sensitive endpoints answer `403 STEP_UP_REQUIRED` until done) |
| Pets | `GET/POST /pets`, `GET/PATCH /pets/:id`, archive/restore, `/pets/:id/timeline`, identifiers, allergies, conditions, insurance, contacts, `GET /dashboard/owner` |
| Records | `/pets/:id/medical-records`, `/pets/:id/documents` (+ upload URL, complete, download URL), `/pets/:id/clinic-access` (consent grants) |
| Care | `/pets/:id/vaccinations` (+ certificate PDF), `/prescriptions` (+ owner medication logs, today’s doses), nutrition, weight, activity, grooming, dental |
| Households | `/households`, `/households/:id/invitations`, `/invitations/preview · /accept`, `/pets/:id/access/:userId`, `/pets/:id/care-assignments`, `/households/:id/care-calendar · /activity` |
| Ownership transfer | `POST/GET /pets/:id/transfers`, `GET /pet-transfers/incoming`, `GET /pet-transfers/preview?token=`, `POST /pet-transfers/accept · /decline` (token) or `/pet-transfers/:id/accept · /decline`, `DELETE /pet-transfers/:id` |
| Passport & export | `GET /pets/:id/medical-passport`, `POST /pets/:id/medical-passport/export`, `POST /account/export`, `GET /exports`, `GET /exports/:id/download` |
| Directory | `GET /clinics` (geo, service, species, open-now filters), `/clinics/:slug`, `/doctors`, `/clinics/:id/availability` |
| Appointments | `POST /appointments/hold`, `POST /appointments` (idempotent), owner cancel, reschedule and accept-proposal; clinic confirm, request-reschedule, check-in, complete, no-show, notes; `/clinic/calendar` |
| Clinical | `/clinic/consultations` (SOAP, observations, diagnoses, treatments, sign, amendments), `/clinic/patients`, `/lab-orders` and `/clinic/lab-*`, `/pets/:id/lab-results` |
| Operations | `/clinic/inventory` (receive, adjust, movements), `/clinic/pharmacy/orders`, `/clinic/prescriptions` |
| Invoices | `/clinic/invoices` (draft, issue, void, PDF), `/invoices` (owner, read-only, PDF). No payment, refund, checkout or webhook endpoints (payments are out of scope). |
| Access tiers | `GET /subscriptions/me`, `GET /clinic/subscription` (limits and usage); admin `GET/POST /admin/subscriptions`, `POST /admin/subscriptions/:id/revoke`, `GET/PATCH /admin/plans`. No purchasing. |
| Communication | `/notifications` (+ preferences, push subscriptions), `/conversations` (owner), `/clinic/conversations`, Socket.IO `/socket.io` events `notification`, `message`, `appointment.*` |
| Reviews | `POST /appointments/:id/review`, `/clinics/:id/reviews`, `/clinic/reviews/:id/respond · /flag`, `/admin/reviews` |
| Assistant | `GET /assistant/status`, `POST /assistant/chat` (returns `sources` from the pet-care library), `/assistant/conversations` |
| Content & support | `GET /content?type=BLOG\|HELP\|LIBRARY`, `GET /content/:slug`, `/support/tickets` |
| Admin | `/admin/analytics`, `/admin/users` (+ status, roles), `/admin/clinics` (+ verification), `/admin/doctor-credentials`, `/admin/catalogs/:kind`, `/admin/plans`, `/admin/subscriptions`, `/admin/content`, `/admin/support`, `/admin/audit-logs`, `/admin/settings`, `/admin/feature-flags` |
| Security | Sensitive endpoints return `403 STEP_UP_REQUIRED` (confirm via `POST /auth/step-up`) and, where enforced, `403 ADMIN_MFA_REQUIRED`. Rate limits return `429`. |
| Ops | `GET /health/live` (process up), `GET /health/ready` (database and Redis reachable) |
