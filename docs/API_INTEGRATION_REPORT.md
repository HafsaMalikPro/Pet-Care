# PetCare: Frontend ↔ API integration report

_2026-11-26. "Integrated" means a page or component calls the endpoint through the real API client (`src/lib/api.ts`, `src/lib/server-api.ts`, `src/lib/push.ts`). Integration was verified at three levels: static (the call exists), browser (Chrome observed the request and the rendered result), and data (the UI value matches the API and the database)._

## Coverage
| Measure | Value |
|---|---|
| Endpoints | 327 |
| Endpoints with a frontend caller | **306 (94%)**, up from 283 before Phase 8 |
| Intentionally API-only | 5: `GET /health/live`, `GET /health/ready` (probes), `POST /auth/token`, `/auth/token/refresh`, `/auth/token/revoke` (native clients) |
| No caller: covered by another endpoint the UI uses | 11: `PATCH /appointments/:id` (owner notes; the UI shows notes read-only), `POST /appointments/:id/check-in` and `/complete` (aliases of the clinic action route the drawer uses), `GET /clinics/:id/doctors` and `/services` (embedded in `GET /clinics/:id`), `PATCH /clinics/:clinicId` (alias of `PATCH /clinic/profile`), `GET /pets/:petId/medical-passport` (the UI uses the export job), `POST /households` (households are created automatically), `POST /pet-transfers/:id/accept` (the UI uses the emailed token), `GET /lab-results/:id` (embedded in the list), `DELETE /feeding-plans/:id` (the UI deactivates instead, which is the same server behaviour) |
| No caller: not used yet | 5: `GET /geocode`, `GET /conversations/unread`, `GET /medications/catalog`, `GET /foods`, `GET /reference/settings` (the catalogs are also empty in the seed) |
| Mock or hard-coded API responses in the app | **0** (only Vitest uses `mockApi`, for component tests) |

Every one of the 327 endpoints is executed by backend integration tests regardless of UI usage (API_TEST_REPORT.md).

## Verified in Chrome (request sent → API answer → correct UI)
| Feature | Evidence |
|---|---|
| Sign-in, session, sign-out | Login sets cookies; `/auth/me` 200 → 401 after sign-out; protected pages redirect to `/login?next=…` |
| Owner dashboard | Pet, upcoming-visit, vaccination-due and medication counts equal the seeded data (3 pets, 2 upcoming, 1 due + 1 overdue, 2 active medications); overdue banner names Bella’s Leptospirosis |
| Weight & activity | Current weight, “−1.1 kg since 5 Aug”, 380 active minutes / 7 days, goal met 2/7: recomputed by hand from the API data and equal |
| Clinic dashboard | Today 4, awaiting 3, confirmed 0; invoiced this month £157.40 = £80.20 + £77.20 (the two issued invoices in the database); low-stock list = exactly the 6 seeded items below reorder level; Meloxicam “3 left” = 4 received − 1 dispensed |
| Admin dashboard | Users 17, active pets 8, clinics 3, verified 3, open tickets 3: equal to SQL counts on `petcare_qa`; the KPI tiles show the API values (asserted in the browser) |
| Create → list → reload | Pets, vaccinations, weight logs, support tickets, messages, articles: new records appear and survive a reload |
| Update | Pet profile, allergy (reaction), prescription schedule (history entry), appointment confirmation (owner sees “Confirmed”) |
| Delete | Vaccination removed from the table; pet archived, then restored |
| Search, filter, pagination | Inventory page 1 → 2 shows different items; prescription search by medication; admin content by section |
| Authorization in the UI | Other owners’ pets and role-restricted clinic pages show not-found or no-access states, and the API answers 404/403 |
| Realtime | A notification arrives over the WebSocket without reload (`authorization.spec`) |
| Push | The service worker registers under the CSP; Settings explains that push is not enabled on this deployment (no VAPID keys) |

## Integration issues found and fixed
| Issue | Fix |
|---|---|
| Role-restricted clinic pages rendered partial data from whichever requests succeeded; Pharmacy showed a failed request as “No dispensing recorded” | Page-level permission guard + error state (BUG-02) |
| Access tier tab requested an endpoint the member could not use | Tab gated by permission (BUG-03) |
| Dashboard hid appointment details returned by the API | Layout fix (BUG-04) |
| Weight target from the API not drawn | Chart fix (BUG-05) |
| Swagger contract documented wrong bodies for 9 endpoints (client generation risk) | DTO names made unique (BUG-01) |

No incorrect URLs, payload mismatches, CORS problems or token-refresh failures were observed. The browser uses the same origin in development (`/api/v1` rewrite) and was previously tested calling the API directly in the production topology.

## BLOCKED or not verifiable here
Google sign-in, real push delivery (no VAPID keys), SMS, real email delivery (log driver), the AI assistant’s model answers (no API key; the page shows “Assistant not configured”), R2 storage.
