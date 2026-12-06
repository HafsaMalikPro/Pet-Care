# PetCare: API Status

## Current status (26 November 2026)
- **327 endpoints**, all executed by the backend test suite: every route goes through the authorization sweep, plus functional tests. The two Google OAuth routes are exercised through their refusal paths and a local redirect test only, because real Google credentials are unavailable.
- **Contracts:** the Swagger contract test passes (unique DTO names, a summary on every operation). This pass did not add or remove endpoints.
- **List endpoints:** offset pages of `GET /notifications` and `GET /admin/audit-logs` now also return `meta.nextCursor`, so clients can continue with constant-cost keyset paging. The notification offset order is `(createdAt, id)`, so the cursor continues exactly.
- **Behaviour changes for clients:**
  - concurrent bookings that lose a race now always get `409 SLOT_UNAVAILABLE` (previously sometimes 500);
  - the assistant's `sources` are now ranked across the whole library.

---
_The rest of this document is the 25 November 2026 snapshot. Where it differs from the section above, the section above is current._


_Inspection date: 2026-11-25. Source: every `@Get/@Post/@Put/@Patch/@Delete` handler in `backend/src`, read statically and cross-referenced against test and frontend sources; integration tests executed today._

## Summary
| Measure | Value | Evidence |
|---|---|---|
| HTTP operations in code | **327** (325 documented in Swagger + `GET/PUT /files/:token`, which are excluded from Swagger by design) | static scan; `swagger.int-spec` passed today |
| WebSocket gateway | 1 (`/socket.io`, events `notification`, `appointment.changed`, `message`) | `realtime.gateway.ts` |
| Global prefix / format | `/api/v1`; `{ data }` or `{ data, meta }`; errors `{ error: { code, message, details?, requestId } }` | `setup-app.ts`, `all-exceptions.filter.ts` |
| Referenced by ≥ 1 backend integration test | **206 (63%)**; **all integration suites passed today** except the route-dump helper | `jest --selectProjects integration` |
| Referenced by a Playwright spec | 36 (11%); previous run 9/9, **not re-run today** | `frontend/e2e/*.spec.ts` |
| **No** integration or E2E test reference | **120 (37%)** | table below |
| **No frontend caller** (backend only) | **44**, of which about 10 are intentionally API-only (health probes, native-token API, Google callback) | table below; dynamic paths corrected by hand |
| Payment endpoints | 0 (removed; contract test asserts none) | `swagger.int-spec` |

### What "functional" means in this report
- **Verified today:** the endpoint is exercised by a backend integration test that passed on 2026-11-25 against the real Nest application, PostgreSQL 15 and Redis. This is evidence the handler works for the tested cases. It is **not** a per-endpoint negative-test matrix (wrong role, other tenant, invalid body, missing ID). That matrix (Phase 4) has not been built.
- **Not verified:** no test references the path. The handler may work (the frontend may call it, and the previous smoke test loaded every page), but no automated assertion proves it.
- No endpoint has been verified in a deployed environment.

## Authorization model (verified by tests today)
- Authentication is global (`auth.guard.ts`); `@Public()` opts out (34 public routes, reviewed in `docs/API_AUDIT.md`).
- `@RequirePermissions` (platform, all-of), `@ClinicPermissions` (tenant, any-of, `X-Clinic-Id` header), `@RequireStepUp`, `@RequireVerifiedEmail`, then resource checks in services via `AccessService`. Unrelated users get **404, not 403**, on pets (asserted).
- Rate limiting: Redis-backed per user (300/min) and per IP, with stricter limits on credential, MFA, invitation, transfer and upload routes.
- PostgreSQL RLS for clinic tables (stage 2a–2c).
- **Gap:** there is no systematic test that every `:id` route rejects other users and tenants (BOLA sweep). It is in progress: `test/integration/zz-inventory.int-spec.ts` dumps each route's guard metadata as the first step. The file is unfinished and currently fails the suite.

## Endpoints with no frontend caller (44)
| Group | Endpoints | Assessment |
|---|---|---|
| Intentionally API-only | `GET /health/live`, `GET /health/ready`, `GET /health/workers`, `POST /auth/token`, `POST /auth/token/refresh`, `POST /auth/token/revoke` | Probes and the native-client API (web-only product). Expected. |
| Web push (feature unreachable) | `GET /push/public-key`, `POST /push-subscriptions`, `DELETE /push-subscriptions` | **No service worker or subscription UI.** Push can never be enabled. |
| Missing UI actions | `PATCH /pets/:petId/allergies/:id`, `PATCH /pets/:petId/conditions/:id`, `PATCH /pets/:petId/insurance/:id` (edit; the UI only adds and deletes), `DELETE /medical-records/:recordId`, `DELETE /feeding-plans/:id`, `POST /documents/:documentId/versions` (upload a new version), `PATCH /clinic/inventory/:id` (edit an item), `PATCH /clinic/vaccinations/:id`, `GET/PATCH /clinic/prescriptions/:id` and `POST …/discontinue` (clinic-side prescription management), `PATCH /clinic/consultations/treatments/:treatmentId` (update a treatment's status), `POST /reviews/:id/report`, `PATCH /clinics/:clinicId`, `PATCH /households/:id`, `GET /clinic/verification/documents/:id/download`, `DELETE /assistant/conversations` (clear all) | Backend capability exists; users cannot reach it. |
| Self-service visibility | `GET /subscriptions/me`, `GET /clinic/subscription` | Owners and clinics cannot see their access tier or limits. |
| Admin visibility | `GET /admin/queues` | No queue-health page. |
| Unused alternatives | `PATCH /appointments/:id`, `POST /appointments/:id/check-in`, `POST /appointments/:id/complete` (owner side), `POST /households`, `POST /pet-transfers/:id/accept|decline`, `GET /lab-results/:resultId`, `GET /pets/:petId/medical-passport`, `GET /conversations/unread`, `GET /clinics/:clinicId/doctors`, `GET /clinics/:clinicId/services` | The UI uses a different endpoint for the same purpose, or the data comes embedded in another response. Candidates for removal or tests. |
| Catalog reads | `GET /medications/catalog`, `GET /foods`, `GET /reference/settings`, `GET /geocode` | Not used by the UI. The medication and food catalogs are also **empty**. |

## Per-endpoint table
Columns: **Integration test ref** = the path appears in a backend integration test (all passed today except the helper). **E2E ref** = the path appears in a Playwright spec (previous run). **Frontend caller** = the path is called from `frontend/src` (static scan, dynamic paths corrected by hand). A dash means no reference was found.

### admin (34)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/admin/analytics` | ✅ | — | ✅ |
| GET | `/api/v1/admin/queues` | ✅ | — | **none** |
| GET | `/api/v1/admin/users` | ✅ | ✅ | ✅ |
| GET | `/api/v1/admin/users/:id` | — | — | ✅ |
| POST | `/api/v1/admin/users/:id/status` | ✅ | — | ✅ |
| POST | `/api/v1/admin/users/:id/roles` | ✅ | — | ✅ |
| GET | `/api/v1/admin/catalogs/:kind` | ✅ | — | ✅ |
| POST | `/api/v1/admin/catalogs/:kind` | ✅ | — | ✅ |
| PATCH | `/api/v1/admin/catalogs/:kind/:id` | ✅ | — | ✅ |
| GET | `/api/v1/admin/plans` | ✅ | — | ✅ |
| PATCH | `/api/v1/admin/plans/:id` | ✅ | — | ✅ |
| GET | `/api/v1/admin/subscriptions` | ✅ | — | ✅ |
| POST | `/api/v1/admin/subscriptions` | ✅ | — | ✅ |
| POST | `/api/v1/admin/subscriptions/:id/revoke` | ✅ | — | ✅ |
| GET | `/api/v1/admin/audit-logs` | ✅ | — | ✅ |
| GET | `/api/v1/admin/settings` | ✅ | — | ✅ |
| PUT | `/api/v1/admin/settings/:key` | ✅ | — | ✅ |
| GET | `/api/v1/admin/feature-flags` | ✅ | — | ✅ |
| PUT | `/api/v1/admin/feature-flags/:key` | ✅ | — | ✅ |
| GET | `/api/v1/admin/content` | ✅ | — | ✅ |
| GET | `/api/v1/admin/content/:id` | ✅ | — | ✅ |
| POST | `/api/v1/admin/content` | ✅ | — | ✅ |
| PUT | `/api/v1/admin/content/:id` | ✅ | — | ✅ |
| POST | `/api/v1/admin/content/:id/status` | ✅ | — | ✅ |
| GET | `/api/v1/admin/support` | ✅ | — | ✅ |
| GET | `/api/v1/admin/support/:id` | ✅ | — | ✅ |
| POST | `/api/v1/admin/support/:id/messages` | ✅ | — | ✅ |
| PATCH | `/api/v1/admin/support/:id` | ✅ | — | ✅ |
| GET | `/api/v1/content` | ✅ | — | ✅ |
| GET | `/api/v1/content/:slug` | ✅ | — | ✅ |
| GET | `/api/v1/support/tickets` | ✅ | — | ✅ |
| POST | `/api/v1/support/tickets` | ✅ | — | ✅ |
| GET | `/api/v1/support/tickets/:id` | ✅ | — | ✅ |
| POST | `/api/v1/support/tickets/:id/messages` | ✅ | — | ✅ |

### appointments (18)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| POST | `/api/v1/appointments/hold` | ✅ | — | ✅ |
| POST | `/api/v1/appointments` | ✅ | — | ✅ |
| GET | `/api/v1/appointments` | ✅ | — | ✅ |
| GET | `/api/v1/appointments/:appointmentId` | ✅ | — | ✅ |
| PATCH | `/api/v1/appointments/:appointmentId` | — | — | **none** |
| POST | `/api/v1/appointments/:appointmentId/cancel` | ✅ | — | ✅ |
| POST | `/api/v1/appointments/:appointmentId/reschedule` | ✅ | — | ✅ |
| POST | `/api/v1/appointments/:appointmentId/accept-proposal` | ✅ | — | ✅ |
| POST | `/api/v1/appointments/:appointmentId/check-in` | ✅ | — | **none** |
| POST | `/api/v1/appointments/:appointmentId/complete` | — | — | **none** |
| GET | `/api/v1/clinic/appointments` | ✅ | — | ✅ |
| GET | `/api/v1/clinic/calendar` | ✅ | — | ✅ |
| POST | `/api/v1/clinic/appointments` | — | — | ✅ |
| GET | `/api/v1/clinic/appointments/:appointmentId` | — | — | ✅ |
| POST | `/api/v1/clinic/appointments/:appointmentId/reschedule` | — | — | ✅ |
| POST | `/api/v1/clinic/appointments/:appointmentId/notes` | — | — | ✅ |
| PATCH | `/api/v1/clinic/appointments/:appointmentId/video` | — | — | ✅ |
| POST | `/api/v1/clinic/appointments/:appointmentId/:action` | ✅ | ✅ | ✅ |

### assistant (6)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/assistant/status` | ✅ | — | ✅ |
| POST | `/api/v1/assistant/chat` | ✅ | — | ✅ |
| GET | `/api/v1/assistant/conversations` | ✅ | — | ✅ |
| GET | `/api/v1/assistant/conversations/:id` | ✅ | — | ✅ |
| DELETE | `/api/v1/assistant/conversations/:id` | ✅ | — | ✅ |
| DELETE | `/api/v1/assistant/conversations` | — | — | **none** |

### auth (28)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| POST | `/api/v1/auth/register` | ✅ | — | ✅ |
| POST | `/api/v1/auth/login` | ✅ | — | ✅ |
| POST | `/api/v1/auth/refresh` | ✅ | — | ✅ |
| POST | `/api/v1/auth/token` | ✅ | — | **none** |
| POST | `/api/v1/auth/token/refresh` | ✅ | — | **none** |
| POST | `/api/v1/auth/token/revoke` | ✅ | — | **none** |
| POST | `/api/v1/auth/logout` | ✅ | — | ✅ |
| POST | `/api/v1/auth/logout-all` | ✅ | — | ✅ |
| POST | `/api/v1/auth/forgot-password` | ✅ | — | ✅ |
| POST | `/api/v1/auth/reset-password` | ✅ | — | ✅ |
| POST | `/api/v1/auth/verify-email` | ✅ | — | ✅ |
| POST | `/api/v1/auth/resend-verification` | — | — | ✅ |
| GET | `/api/v1/auth/me` | ✅ | ✅ | ✅ |
| PATCH | `/api/v1/auth/me` | ✅ | — | ✅ |
| POST | `/api/v1/auth/change-password` | ✅ | — | ✅ |
| POST | `/api/v1/auth/step-up` | ✅ | — | ✅ |
| POST | `/api/v1/auth/socket-ticket` | ✅ | — | ✅ |
| GET | `/api/v1/auth/step-up` | ✅ | — | ✅ |
| GET | `/api/v1/auth/sessions` | ✅ | — | ✅ |
| DELETE | `/api/v1/auth/sessions/:sessionId` | — | — | ✅ |
| GET | `/api/v1/auth/login-history` | — | — | ✅ |
| POST | `/api/v1/auth/mfa/setup` | ✅ | — | ✅ |
| POST | `/api/v1/auth/mfa/enable` | ✅ | — | ✅ |
| POST | `/api/v1/auth/mfa/disable` | ✅ | — | ✅ |
| POST | `/api/v1/auth/delete-account` | ✅ | — | ✅ |
| GET | `/api/v1/auth/providers` | — | — | ✅ |
| GET | `/api/v1/auth/google` | ✅ | — | ✅ |
| GET | `/api/v1/auth/google/callback` | ✅ | — | ✅ |

### billing (11)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/clinic/invoices` | ✅ | ✅ | ✅ |
| POST | `/api/v1/clinic/invoices` | ✅ | ✅ | ✅ |
| GET | `/api/v1/clinic/invoices/draft-from-appointment/:appointmentId` | — | — | ✅ |
| GET | `/api/v1/clinic/invoices/:invoiceId` | ✅ | — | ✅ |
| PATCH | `/api/v1/clinic/invoices/:invoiceId` | ✅ | — | ✅ |
| POST | `/api/v1/clinic/invoices/:invoiceId/issue` | ✅ | ✅ | ✅ |
| POST | `/api/v1/clinic/invoices/:invoiceId/void` | ✅ | — | ✅ |
| GET | `/api/v1/clinic/invoices/:invoiceId/pdf` | — | — | ✅ |
| GET | `/api/v1/invoices` | ✅ | — | ✅ |
| GET | `/api/v1/invoices/:invoiceId` | ✅ | — | ✅ |
| GET | `/api/v1/invoices/:invoiceId/pdf` | ✅ | — | ✅ |

### clinic-patients (5)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/clinic/patients` | ✅ | — | ✅ |
| POST | `/api/v1/clinic/patients` | ✅ | — | ✅ |
| GET | `/api/v1/clinic/patients/:petId` | ✅ | ✅ | ✅ |
| POST | `/api/v1/clinic/patients/:petId/allergies` | — | — | ✅ |
| POST | `/api/v1/clinic/patients/:petId/conditions` | — | — | ✅ |

### clinics (42)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/admin/clinics` | — | — | ✅ |
| GET | `/api/v1/admin/clinics/:id` | ✅ | — | ✅ |
| POST | `/api/v1/admin/clinics/:id/verification` | ✅ | — | ✅ |
| GET | `/api/v1/admin/doctor-credentials` | — | — | ✅ |
| POST | `/api/v1/admin/doctor-credentials/:id` | — | — | ✅ |
| GET | `/api/v1/clinics` | ✅ | ✅ | ✅ |
| GET | `/api/v1/clinics/:clinicId` | ✅ | — | ✅ |
| GET | `/api/v1/clinics/:clinicId/doctors` | — | — | **none** |
| GET | `/api/v1/clinics/:clinicId/services` | — | — | **none** |
| GET | `/api/v1/clinics/:clinicId/availability` | ✅ | — | ✅ |
| GET | `/api/v1/doctors` | — | — | ✅ |
| GET | `/api/v1/doctors/:doctorId` | ✅ | — | ✅ |
| GET | `/api/v1/geocode` | ✅ | — | **none** |
| POST | `/api/v1/clinics` | — | — | ✅ |
| PATCH | `/api/v1/clinics/:clinicId` | — | — | **none** |
| GET | `/api/v1/clinic/profile` | ✅ | — | ✅ |
| PATCH | `/api/v1/clinic/profile` | ✅ | — | ✅ |
| PUT | `/api/v1/clinic/settings` | ✅ | — | ✅ |
| POST | `/api/v1/clinic/verification/documents` | ✅ | — | ✅ |
| POST | `/api/v1/clinic/verification/documents/:documentId/versions/:version/complete` | ✅ | — | ✅ |
| GET | `/api/v1/clinic/verification/documents/:documentId/download` | — | — | **none** |
| POST | `/api/v1/clinic/verification/submit` | ✅ | — | ✅ |
| POST | `/api/v1/clinic/branches` | — | — | ✅ |
| PATCH | `/api/v1/clinic/branches/:id` | — | — | ✅ |
| PUT | `/api/v1/clinic/branches/:id/opening-hours` | — | — | ✅ |
| POST | `/api/v1/clinic/holidays` | ✅ | — | ✅ |
| DELETE | `/api/v1/clinic/holidays/:id` | — | — | ✅ |
| POST | `/api/v1/clinic/departments` | — | — | ✅ |
| DELETE | `/api/v1/clinic/departments/:id` | — | — | ✅ |
| GET | `/api/v1/clinic/services` | — | — | ✅ |
| POST | `/api/v1/clinic/services` | — | — | ✅ |
| PATCH | `/api/v1/clinic/services/:id` | ✅ | — | ✅ |
| GET | `/api/v1/clinic/staff` | ✅ | — | ✅ |
| POST | `/api/v1/clinic/staff` | ✅ | — | ✅ |
| PATCH | `/api/v1/clinic/staff/:id` | ✅ | — | ✅ |
| GET | `/api/v1/clinic/doctors` | — | — | ✅ |
| POST | `/api/v1/clinic/doctors` | — | — | ✅ |
| PATCH | `/api/v1/clinic/doctors/:id` | — | — | ✅ |
| PUT | `/api/v1/clinic/doctors/:id/schedule` | ✅ | — | ✅ |
| POST | `/api/v1/clinic/doctors/:id/leave` | ✅ | — | ✅ |
| DELETE | `/api/v1/clinic/doctors/:id/leave/:leaveId` | — | — | ✅ |
| POST | `/api/v1/clinic/doctors/:id/credentials` | ✅ | — | ✅ |

### consultations (11)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/clinic/consultations` | ✅ | ✅ | ✅ |
| POST | `/api/v1/clinic/consultations` | ✅ | ✅ | ✅ |
| GET | `/api/v1/clinic/consultations/:id` | ✅ | ✅ | ✅ |
| PATCH | `/api/v1/clinic/consultations/:id` | ✅ | ✅ | ✅ |
| POST | `/api/v1/clinic/consultations/:id/observations` | ✅ | ✅ | ✅ |
| POST | `/api/v1/clinic/consultations/:id/diagnoses` | ✅ | ✅ | ✅ |
| DELETE | `/api/v1/clinic/consultations/:id/diagnoses/:diagnosisId` | — | — | ✅ |
| POST | `/api/v1/clinic/consultations/:id/treatments` | — | — | ✅ |
| PATCH | `/api/v1/clinic/consultations/treatments/:treatmentId` | — | — | **none** |
| POST | `/api/v1/clinic/consultations/:id/sign` | ✅ | ✅ | ✅ |
| POST | `/api/v1/clinic/consultations/:id/amendments` | ✅ | — | ✅ |

### exports (5)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/pets/:petId/medical-passport` | ✅ | ✅ | **none** |
| POST | `/api/v1/pets/:petId/medical-passport/export` | ✅ | — | ✅ |
| POST | `/api/v1/account/export` | ✅ | — | ✅ |
| GET | `/api/v1/exports` | ✅ | — | ✅ |
| GET | `/api/v1/exports/:id/download` | ✅ | — | ✅ |

### files (2)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/files/:token` | — | — | ✅ |
| PUT | `/api/v1/files/:token` | — | — | ✅ |

### health (3)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/health/live` | — | — | **none** |
| GET | `/api/v1/health/ready` | — | — | **none** |
| GET | `/api/v1/health/workers` | ✅ | — | **none** |

### households (23)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/households` | ✅ | ✅ | ✅ |
| POST | `/api/v1/households` | ✅ | ✅ | **none** |
| PATCH | `/api/v1/households/:id` | — | — | **none** |
| POST | `/api/v1/households/:id/invitations` | ✅ | ✅ | ✅ |
| DELETE | `/api/v1/household-invitations/:id` | — | — | ✅ |
| GET | `/api/v1/invitations/preview` | ✅ | — | ✅ |
| POST | `/api/v1/invitations/accept` | ✅ | ✅ | ✅ |
| DELETE | `/api/v1/households/:id/members/:userId` | ✅ | ✅ | ✅ |
| PUT | `/api/v1/pets/:petId/access/:userId` | ✅ | ✅ | ✅ |
| GET | `/api/v1/pets/:petId/care-assignments` | ✅ | — | ✅ |
| POST | `/api/v1/pets/:petId/care-assignments` | ✅ | — | ✅ |
| DELETE | `/api/v1/care-assignments/:id` | — | — | ✅ |
| GET | `/api/v1/households/:id/care-calendar` | ✅ | — | ✅ |
| GET | `/api/v1/households/:id/activity` | — | — | ✅ |
| POST | `/api/v1/pets/:petId/transfers` | ✅ | ✅ | ✅ |
| GET | `/api/v1/pets/:petId/transfers` | ✅ | ✅ | ✅ |
| GET | `/api/v1/pet-transfers/incoming` | ✅ | — | ✅ |
| GET | `/api/v1/pet-transfers/preview` | ✅ | — | ✅ |
| POST | `/api/v1/pet-transfers/accept` | ✅ | — | ✅ |
| POST | `/api/v1/pet-transfers/decline` | — | — | ✅ |
| POST | `/api/v1/pet-transfers/:id/accept` | ✅ | — | **none** |
| POST | `/api/v1/pet-transfers/:id/decline` | ✅ | — | **none** |
| DELETE | `/api/v1/pet-transfers/:id` | ✅ | — | ✅ |

### inventory (11)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/clinic/inventory` | ✅ | — | ✅ |
| POST | `/api/v1/clinic/inventory` | ✅ | — | ✅ |
| PATCH | `/api/v1/clinic/inventory/:id` | — | — | **none** |
| POST | `/api/v1/clinic/inventory/:id/receive` | ✅ | — | ✅ |
| POST | `/api/v1/clinic/inventory/:id/adjust` | — | — | ✅ |
| GET | `/api/v1/clinic/inventory/:id/movements` | — | — | ✅ |
| GET | `/api/v1/clinic/prescriptions` | — | — | ✅ |
| GET | `/api/v1/clinic/pharmacy/orders` | ✅ | — | ✅ |
| POST | `/api/v1/clinic/pharmacy/orders` | ✅ | — | ✅ |
| POST | `/api/v1/clinic/pharmacy/orders/:id/dispense` | ✅ | — | ✅ |
| POST | `/api/v1/clinic/pharmacy/orders/:id/cancel` | — | — | ✅ |

### laboratory (9)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| POST | `/api/v1/lab-orders` | ✅ | — | ✅ |
| POST | `/api/v1/lab-orders/:orderId/results` | ✅ | — | ✅ |
| GET | `/api/v1/clinic/lab-orders` | — | — | ✅ |
| GET | `/api/v1/clinic/lab-orders/:orderId` | ✅ | — | ✅ |
| POST | `/api/v1/clinic/lab-orders/:orderId/status` | ✅ | — | ✅ |
| POST | `/api/v1/clinic/lab-results/:resultId/review` | ✅ | — | ✅ |
| GET | `/api/v1/pets/:petId/lab-results` | ✅ | — | ✅ |
| POST | `/api/v1/pets/:petId/lab-results` | — | — | ✅ |
| GET | `/api/v1/lab-results/:resultId` | — | — | **none** |

### lifestyle (21)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/pets/:petId/weight` | ✅ | — | ✅ |
| POST | `/api/v1/pets/:petId/weight` | ✅ | — | ✅ |
| DELETE | `/api/v1/weight-logs/:id` | — | — | ✅ |
| GET | `/api/v1/pets/:petId/activity` | ✅ | — | ✅ |
| GET | `/api/v1/pets/:petId/activity/summary` | ✅ | — | ✅ |
| POST | `/api/v1/pets/:petId/activity` | ✅ | — | ✅ |
| DELETE | `/api/v1/activity-logs/:id` | — | — | ✅ |
| GET | `/api/v1/pets/:petId/grooming` | ✅ | — | ✅ |
| POST | `/api/v1/pets/:petId/grooming` | ✅ | — | ✅ |
| DELETE | `/api/v1/grooming-logs/:id` | — | — | ✅ |
| GET | `/api/v1/pets/:petId/dental` | — | — | ✅ |
| POST | `/api/v1/pets/:petId/dental` | — | — | ✅ |
| DELETE | `/api/v1/dental-logs/:id` | — | — | ✅ |
| GET | `/api/v1/pets/:petId/feeding-plans` | — | — | ✅ |
| POST | `/api/v1/pets/:petId/feeding-plans` | — | — | ✅ |
| PATCH | `/api/v1/feeding-plans/:id` | — | — | ✅ |
| DELETE | `/api/v1/feeding-plans/:id` | — | — | **none** |
| GET | `/api/v1/pets/:petId/feeding-logs` | — | — | ✅ |
| POST | `/api/v1/pets/:petId/feeding-logs` | — | — | ✅ |
| GET | `/api/v1/pets/:petId/nutrition-logs` | — | — | ✅ |
| POST | `/api/v1/pets/:petId/nutrition-logs` | — | — | ✅ |

### medical-documents (11)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/pets/:petId/documents` | ✅ | — | ✅ |
| POST | `/api/v1/pets/:petId/documents` | ✅ | — | ✅ |
| POST | `/api/v1/documents/:documentId/versions` | ✅ | — | **none** |
| POST | `/api/v1/documents/:documentId/versions/:version/complete` | ✅ | — | ✅ |
| GET | `/api/v1/documents/:documentId` | ✅ | — | ✅ |
| GET | `/api/v1/documents/:documentId/download` | ✅ | — | ✅ |
| DELETE | `/api/v1/documents/:documentId` | — | — | ✅ |
| GET | `/api/v1/clinic/patients/:petId/documents` | — | — | ✅ |
| POST | `/api/v1/clinic/patients/:petId/documents` | — | — | ✅ |
| POST | `/api/v1/clinic/documents/:documentId/versions/:version/complete` | — | — | ✅ |
| GET | `/api/v1/clinic/documents/:documentId/download` | — | — | ✅ |

### medical-records (5)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/pets/:petId/medical-records` | ✅ | — | ✅ |
| POST | `/api/v1/pets/:petId/medical-records` | ✅ | — | ✅ |
| GET | `/api/v1/medical-records/:recordId` | ✅ | — | ✅ |
| PATCH | `/api/v1/medical-records/:recordId` | ✅ | — | ✅ |
| DELETE | `/api/v1/medical-records/:recordId` | — | — | **none** |

### messaging (10)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/conversations` | ✅ | — | ✅ |
| GET | `/api/v1/conversations/unread` | ✅ | — | **none** |
| GET | `/api/v1/conversations/clinics` | ✅ | — | ✅ |
| POST | `/api/v1/conversations` | ✅ | — | ✅ |
| GET | `/api/v1/conversations/:id` | ✅ | — | ✅ |
| POST | `/api/v1/conversations/:id/messages` | ✅ | — | ✅ |
| GET | `/api/v1/clinic/conversations` | ✅ | — | ✅ |
| GET | `/api/v1/clinic/conversations/:id` | ✅ | — | ✅ |
| POST | `/api/v1/clinic/conversations/:id/messages` | ✅ | — | ✅ |
| POST | `/api/v1/clinic/conversations/:id/status` | ✅ | — | ✅ |

### notifications (9)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/notifications` | ✅ | ✅ | ✅ |
| GET | `/api/v1/notifications/unread-count` | — | — | ✅ |
| POST | `/api/v1/notifications/:id/read` | — | — | ✅ |
| POST | `/api/v1/notifications/read-all` | — | — | ✅ |
| GET | `/api/v1/notification-preferences` | — | — | ✅ |
| PUT | `/api/v1/notification-preferences` | — | — | ✅ |
| GET | `/api/v1/push/public-key` | — | — | **none** |
| POST | `/api/v1/push-subscriptions` | — | — | **none** |
| DELETE | `/api/v1/push-subscriptions` | — | — | **none** |

### pets (26)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/pets` | ✅ | ✅ | ✅ |
| POST | `/api/v1/pets` | ✅ | ✅ | ✅ |
| GET | `/api/v1/dashboard/owner` | — | — | ✅ |
| GET | `/api/v1/pets/:petId` | ✅ | ✅ | ✅ |
| PATCH | `/api/v1/pets/:petId` | ✅ | — | ✅ |
| DELETE | `/api/v1/pets/:petId` | ✅ | ✅ | ✅ |
| POST | `/api/v1/pets/:petId/restore` | — | — | ✅ |
| GET | `/api/v1/pets/:petId/timeline` | ✅ | — | ✅ |
| POST | `/api/v1/pets/:petId/photo/upload-url` | ✅ | — | ✅ |
| POST | `/api/v1/pets/:petId/photo/complete` | ✅ | — | ✅ |
| POST | `/api/v1/pets/:petId/allergies` | — | — | ✅ |
| PATCH | `/api/v1/pets/:petId/allergies/:id` | — | — | **none** |
| DELETE | `/api/v1/pets/:petId/allergies/:id` | — | — | ✅ |
| POST | `/api/v1/pets/:petId/conditions` | — | — | ✅ |
| PATCH | `/api/v1/pets/:petId/conditions/:id` | — | — | **none** |
| DELETE | `/api/v1/pets/:petId/conditions/:id` | — | — | ✅ |
| POST | `/api/v1/pets/:petId/identifiers` | — | — | ✅ |
| DELETE | `/api/v1/pets/:petId/identifiers/:id` | — | — | ✅ |
| POST | `/api/v1/pets/:petId/insurance` | — | — | ✅ |
| PATCH | `/api/v1/pets/:petId/insurance/:id` | — | — | **none** |
| DELETE | `/api/v1/pets/:petId/insurance/:id` | — | — | ✅ |
| POST | `/api/v1/pets/:petId/emergency-contacts` | — | — | ✅ |
| DELETE | `/api/v1/pets/:petId/emergency-contacts/:id` | — | — | ✅ |
| GET | `/api/v1/pets/:petId/clinic-access` | ✅ | ✅ | ✅ |
| POST | `/api/v1/pets/:petId/clinic-access` | ✅ | ✅ | ✅ |
| DELETE | `/api/v1/pets/:petId/clinic-access/:clinicId` | ✅ | ✅ | ✅ |

### prescriptions (12)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/pets/:petId/prescriptions` | — | — | ✅ |
| POST | `/api/v1/pets/:petId/medications` | ✅ | — | ✅ |
| GET | `/api/v1/prescriptions/:prescriptionId` | ✅ | — | ✅ |
| PATCH | `/api/v1/prescriptions/:prescriptionId` | ✅ | — | ✅ |
| POST | `/api/v1/prescriptions/:prescriptionId/discontinue` | ✅ | — | ✅ |
| GET | `/api/v1/medications/doses` | ✅ | — | ✅ |
| POST | `/api/v1/medication-schedules/:scheduleId/logs` | ✅ | — | ✅ |
| GET | `/api/v1/pets/:petId/medication-logs` | — | — | ✅ |
| POST | `/api/v1/prescriptions` | ✅ | ✅ | ✅ |
| GET | `/api/v1/clinic/prescriptions/:prescriptionId` | — | — | **none** |
| PATCH | `/api/v1/clinic/prescriptions/:prescriptionId` | — | — | **none** |
| POST | `/api/v1/clinic/prescriptions/:prescriptionId/discontinue` | — | — | **none** |

### reports (2)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/clinic/dashboard` | — | ✅ | ✅ |
| GET | `/api/v1/clinic/reports` | ✅ | — | ✅ |

### reviews (7)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| POST | `/api/v1/appointments/:appointmentId/review` | ✅ | — | ✅ |
| POST | `/api/v1/reviews/:id/report` | ✅ | — | **none** |
| GET | `/api/v1/clinic/reviews` | — | — | ✅ |
| POST | `/api/v1/clinic/reviews/:id/respond` | ✅ | — | ✅ |
| POST | `/api/v1/clinic/reviews/:id/flag` | — | — | ✅ |
| GET | `/api/v1/admin/reviews` | — | — | ✅ |
| POST | `/api/v1/admin/reviews/:id/moderate` | — | — | ✅ |

### species (6)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/species` | — | — | ✅ |
| GET | `/api/v1/species/:code/breeds` | — | — | ✅ |
| GET | `/api/v1/vaccines` | ✅ | — | ✅ |
| GET | `/api/v1/medications/catalog` | — | — | **none** |
| GET | `/api/v1/foods` | — | — | **none** |
| GET | `/api/v1/reference/settings` | — | — | **none** |

### subscriptions (2)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/subscriptions/me` | ✅ | — | **none** |
| GET | `/api/v1/clinic/subscription` | — | — | **none** |

### vaccinations (8)
| Method | Path | Integration test ref | E2E ref | Frontend caller |
|---|---|---|---|---|
| GET | `/api/v1/vaccinations/upcoming` | — | — | ✅ |
| GET | `/api/v1/pets/:petId/vaccinations` | ✅ | ✅ | ✅ |
| POST | `/api/v1/pets/:petId/vaccinations` | ✅ | ✅ | ✅ |
| PATCH | `/api/v1/vaccinations/:id` | ✅ | — | ✅ |
| DELETE | `/api/v1/vaccinations/:id` | — | — | ✅ |
| GET | `/api/v1/pets/:petId/vaccinations/certificate` | ✅ | — | ✅ |
| POST | `/api/v1/clinic/patients/:petId/vaccinations` | — | — | ✅ |
| PATCH | `/api/v1/clinic/vaccinations/:id` | — | — | **none** |