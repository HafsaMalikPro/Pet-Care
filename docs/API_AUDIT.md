# API audit

_Phase 1 audit, 2026-11-25. Inventory built from the live OpenAPI document (`GET /api/docs-json`) and the controllers. Per-endpoint
execution results belong in `docs/API_TEST_RESULTS.md` (Phase 4); **this audit does not claim any endpoint passed a test.**_

## Inventory
**323 operations at audit time** (325 after the 2026-11-25 changes, see the end): 131 POST, 130 GET, 27 PATCH, 27 DELETE, 8 PUT. The Swagger contract test (`swagger.int-spec.ts`) already asserts that
every route is documented with a summary and that no payment paths exist.

| Area (OpenAPI tag) | Ops | Area | Ops |
|---|---|---|---|
| Authentication | 28 | Clinic management | 29 |
| Platform administration | 27 | Pets | 26 |
| Nutrition & lifestyle | 21 | Appointments | 18 |
| Households & caregivers | 14 | Prescriptions & medications | 12 |
| Medical documents | 11 | Consultations & EMR | 11 |
| Inventory & pharmacy | 11 | Invoices | 11 |
| Messaging | 10 | Notifications | 9 |
| Laboratory | 9 | Pet ownership transfer | 9 |
| Vaccinations | 8 | Clinics (public discovery) | 8 |
| Reviews | 7 | Catalogs | 6 |
| AI care assistant | 6 | Content & support | 6 |
| Medical records | 5 | Admin · verification | 5 |
| Clinic patients | 5 | Medical passport & exports | 5 |
| Health | 2 | Reports & dashboards | 2 |
| Access tiers | 2 | | |

Plus two undocumented local-storage routes (`GET/PUT /files/:token`, excluded from Swagger; HMAC-signed, local driver only).

## Conventions (verified in code)
- Prefix `/api/v1`; responses `{ data }` or `{ data, meta }`; errors `{ error: { code, message, details?, requestId } }`.
- Authentication is global; `@Public()` opts out. Authorization layers: `@RequirePermissions` (platform, **all** listed),
  `@ClinicPermissions` (tenant, **any** listed, `X-Clinic-Id` required), `@RequireStepUp`, `@RequireVerifiedEmail`, then resource checks in
  services through `AccessService`.
- Validation: global `ValidationPipe` with `whitelist` and `forbidNonWhitelisted`; UUID route params use `ParseUUIDPipe`.
- Idempotency keys supported (`Idempotency-Key` header, `IdempotencyService`) on booking flows.

## Public surface (34 routes, all reviewed)
| Group | Routes | Notes |
|---|---|---|
| Auth | `register`, `login`, `refresh`, `token`, `token/refresh`, `token/revoke`, `forgot-password`, `reset-password`, `verify-email`, `providers`, `google`, `google/callback` | Strict throttle (10/min) on credential routes; 60/min on refresh. See SEC-02, SEC-03, SEC-04, SEC-13, SEC-14. |
| Health | `health/live`, `health/ready` | Ready checks DB and Redis. Exposes no versions or secrets. |
| Catalogs | `species`, `species/:code/breeds`, `vaccines`, `medications/catalog`, `foods`, `reference/settings` | Read-only reference data; good caching candidates (PERF-08). |
| Discovery | `clinics`, `clinics/:clinicId`, `…/services`, `…/doctors`, `…/availability`, `doctors`, `doctors/:doctorId` | Availability is computed per request; heaviest public endpoint for load tests. |
| Geocoding | `clinics/geocode` | **SEC-07**: anonymous proxy to an external provider. |
| Content | `content`, `content/:slug` | Published content only. |
| Token previews | `invitations/preview`, `pet-transfers/preview` | Look up by an unguessable token; return minimal data. |
| Files | `GET/PUT files/:token` | HMAC-signed, expiring; **SEC-01** (overwrite after verification). |

## Findings
| ID | Severity | Finding | Evidence |
|---|---|---|---|
| API-01 | Medium | Body-parser errors: payloads over 1 MB return **500** instead of 413 (SEC-09); malformed JSON returns 400 without `requestId` (SEC-16). | Reproduced |
| API-02 | Medium | `clinics/geocode` takes `q` as an unvalidated query string (no DTO, no max length) (SEC-07). | Code |
| API-03 | Medium | 134 list queries without a row cap; offset pagination only (PERF-03). Page size is capped at 100 where `PaginationQueryDto` is used, and `q` has no max length. | Code |
| API-04 | Low | Clinic permissions use "any of", platform permissions use "all of". Consistent and documented in the decorators, but easy to misuse; keep it covered by tests. | Code |
| API-05 | Low | A request with an invalid UUID returns 401 before validation when unauthenticated (expected: auth runs first). Authenticated callers get 400. Documented behaviour, not a bug. | Reproduced |

## Frontend integration (executed 2026-11-24, real Chrome)
- 88 pages across public, owner, vet, reception and admin, built for production: **85 clean** (no console errors, no failed API calls,
  no error screens). The other 3 are direct-URL visits to pages hidden from that role in the navigation (vet → Pharmacy; reception →
  Consultations, Inventory); the API correctly answers 403 and the page shows "You don't have access to this".
- Playwright E2E suite (7 journeys, production topology): **7/7 passed**.
- Not yet covered: every button, form, upload/download, pagination and filter (Phase 5).

## Next (Phase 4)
Generate `docs/API_TEST_MATRIX.md` from the OpenAPI document (one row per operation: auth, permission, resource check, DTO), then execute
negative tests per operation (no auth, wrong role, other tenant, invalid body, non-existent ID) and record only executed results in
`docs/API_TEST_RESULTS.md`.

## Remediation status (2026-11-25)
| ID | Status | Evidence |
|---|---|---|
| API-01 | **Fixed.** Oversized bodies → `413 PAYLOAD_TOO_LARGE`; malformed JSON → `400 MALFORMED_BODY`; both carry a request ID; parser text is never echoed. | `hardening.int-spec.ts` (fails on baseline) |
| API-02 | **Fixed.** `GET /geocode` validates `q` (≤ 120), is limited to 20/min per IP, cached and provider-paced. (The route is `/api/v1/geocode`; the earlier table listed it under `clinics/`.) | `hardening.int-spec.ts` with a local fake provider |
| API-03 | **Fixed where it mattered** (directory, inventory, maintenance jobs) plus keyset cursors for notifications and audit logs; `q` ≤ 200 characters on every paginated list. | Integration tests |
| API-04 | Unchanged (documented semantics). | — |
| API-05 | Unchanged (expected order: authentication before validation). | — |

**New operations (325 in total):** `GET /health/workers` (public: worker count and last heartbeat age only) and
`GET /admin/queues` (`platform:analytics.view`). The Swagger contract test passes with both documented.

**Behaviour changes callers must know:**
- `POST /auth/mfa/setup` and `POST /auth/mfa/disable` now require step-up (`403 STEP_UP_REQUIRED` otherwise; the web app's step-up
  dialog handles it). A TOTP code is accepted only once.
- `POST /auth/delete-account` for accounts without a password requires a recent re-authentication.
- `GET /notifications` and `GET /admin/audit-logs` accept `cursor` (from `meta.nextCursor`); in cursor mode `meta.total` is -1.
- A clinic no longer has access to a pet whose only appointments with it were cancelled (SEC-18).
