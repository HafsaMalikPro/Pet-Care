# PetCare: Bugs found and fixed (QA round, 2026-11-26)

Each item: root cause → fix → regression test → verification (API and Chrome where it applies). All fixes are committed (`401037e`, `525dba0`). No test, permission or validation was weakened.

## Application defects

### BUG-01: Swagger documented the wrong request schema for 9 endpoints (Low)
- **Found:** API startup warning `Duplicate DTO detected: "StatusDto"`, then a broader check.
- **Root cause:** module-local DTO classes shared names with different classes (`StatusDto` ×3, `ReasonDto`, `ReviewDto`, `TokenDto`, `StartDto`, `NameDto`, `ItemDto`). Swagger keys schemas by class name, so one schema per name was kept and the other endpoints were documented with someone else’s body.
- **Fix:** renamed the module-local classes (`LabStatusDto`, `UserStatusDto`, `ConversationStatusDto`, `VoidReasonDto`, `LabReviewDto`, `InvitationTokenDto`, `HouseholdNameDto`, `StartConversationDto`, `InventoryItemDto`, `PrescriptionItemDto`). There is no behaviour change: validation rules are identical.
- **Regression test:** `route-authorization.int-spec`, “uses a unique class name for every request body DTO”. It walks nested DTOs too. It failed before the fix (listed the 9 names) and passes after.
- **Verified:** API restarted, 0 duplicate warnings; `/api/docs-json` has 325 operations and 131 uniquely named schemas.

### BUG-02: Clinic pages hidden from a role rendered misleading data on direct URL access (Medium)
- **Found:** Chrome tour as the Riverside clinic admin. `/clinic/pharmacy` showed “Recent dispensing: No dispensing recorded” (false: an order had been dispensed) and a **Refill** button, while `GET /clinic/pharmacy/orders` returned 403. The same pattern appeared on other pages for the vet, receptionist, lab technician and pharmacist.
- **Root cause:** the sidebar hid pages by permission, but direct URLs had no page-level gate. Pages then rendered with whatever queries succeeded, and some (Pharmacy orders) treated a failed request as an empty list.
- **Fix:** `pageAllowed()` in `components/layout/nav.ts` applies the sidebar’s permissions to the URL (longest matching entry, same any-of rule). The clinic layout renders “You don’t have access to this page” instead of the page. Pharmacy now shows an error state when its orders request fails. The API was already refusing; this is UX and clarity, not a data leak.
- **Regression tests:** `nav.test.ts` “pageAllowed”; `qa-tour.spec.ts` checks every clinic page for every clinic role (no failed API calls, no error state rendered as data).
- **Verified in Chrome:** pages outside a role show the no-access state and make **no** API request (194-page tour).

### BUG-03: Access tier tab shown to members who cannot load it (Low)
- **Root cause:** the new Clinic settings → Access tier tab calls `GET /clinic/subscription` (requires `clinic:settings.manage`). Members with only `clinic:services.manage` could open Settings and see a 403 error in that tab.
- **Fix:** the tab is rendered only for members with `clinic:settings.manage`.
- **Verified:** Chrome tour (settings pages per role).

### BUG-04: Owner dashboard hid appointment details (Medium)
- **Found:** Chrome screenshot of Amelia’s dashboard. Upcoming appointments showed only a date and “Awaiting clinic confirmation”. Pet, service, time, vet and clinic were invisible.
- **Root cause:** the long status badge sat beside a `min-w-0 flex-1` text block in a narrow column. The badge did not shrink, so the text block was squeezed to zero width.
- **Fix:** the status badge sits under the text.
- **Regression test:** `qa-workflows.spec.ts` “the dashboard shows pet, service, time and clinic for each upcoming appointment”: asserts the text is present **and wider than 60 px**.
- **Verified in Chrome:** passes.

### BUG-05: Weight goal line not drawn (Low)
- **Found:** Chrome screenshot of Bella’s weight trend. The 23.0 kg target was never shown.
- **Root cause:** Recharts hides a `ReferenceLine` outside the auto-computed Y domain. A weight-loss target is normally below every measurement.
- **Fix:** `ifOverflow="extendDomain"`; the Y axis is also widened so “kg” no longer wraps under the numbers or clips at the top.
- **Regression test:** `qa-workflows.spec.ts` “the weight chart draws the full trend and the target line…” (asserts one reference line, the Goal label and every data point).
- **Verified in Chrome:** chart screenshot (`docs/qa-screenshots/weight-chart.jpeg`).

### BUG-06: KPI labels truncated to unreadable fragments (Low)
- **Found:** Chrome screenshot of the clinic dashboard (“Toda…”, “Await…”, “Confi…”).
- **Fix:** the shared `Stat` label wraps to two lines (full text in `title`); clinic KPIs use 3 columns below the `2xl` breakpoint.
- **Verified in Chrome:** dashboard screenshot.

## Test-coverage defects (the application behaved correctly)
### BUG-07: 10 endpoints only ever exercised through refusal paths
- **Found:** the execution trace (`API_TRACE_FILE`) showed no 2xx for `GET /admin/catalogs/:kind`, `PATCH /auth/me`, `POST /auth/change-password`, `GET /clinic/consultations`, `PATCH /clinic/invoices/:id`, `DELETE /documents/:id`, `POST /pet-transfers/:id/accept`, `POST /support/tickets/:id/messages` and the two Google sign-in routes. The static matrix had counted them as covered because the path appeared in a test.
- **Fix:** `positive-paths.int-spec.ts` (7 tests) covers the eight success paths with side-effect assertions (sessions revoked after a password change, pet ownership moved, invoice total recomputed, unknown profile fields rejected…). Google stays **BLOCKED** (no OAuth client).

## QA-tooling defects (fixed in the tooling, not the app)
- **Seeder created a second “Dr Priya Nair”.** Adding a VETERINARIAN to the staff already creates a linked doctor profile. The seeder looked up the member under the wrong field and created an unlinked duplicate. The API itself correctly refuses a second profile for a linked member (409 `ALREADY_EXISTS`, verified). Seeder fixed; QA data corrected through the API (duplicate deactivated, linked profile scheduled).
- **Seeder read a stale email.** Invitation and verification lookups now ignore mail written before the request and match the subject.
- **Several browser-test selectors** were ambiguous (labels with a required marker, duplicate text in thread previews, archived pets from earlier runs). Fixed in the tests; no application change.

## Investigated, not a defect
| Observation | Conclusion |
|---|---|
| Admin dashboard shows 0 appointments in the last 30 days while 4 were completed today | The visits are scheduled later today (16:30–18:00 UTC); the window ends now. A UTC-correct SQL count gives 0 too. A naïve SQL check was wrong because `startAt` is stored without a time zone. |
| Weight trend line looked cut off in the first screenshot | Recharts’ 1.5 s draw-in animation; the screenshot was taken at 0.4 s. A 2 s capture shows the full line. |
| 503 answers in the API trace | Deliberate fail-closed behaviour (Google not configured, assistant disabled, no worker during tests). |
| `/invitations/accept` with an invalid token shows “We couldn’t load this” | It also shows the specific reason (“This invitation is no longer valid”). Acceptable. |
| `ERR_SSL_PROTOCOL_ERROR` console entries on 3 public pages (production build over plain http only) | Prefetches of protected links redirect to `/login`, and the production CSP’s `upgrade-insecure-requests` upgrades them to https, which `localhost` does not serve. Production is https end to end; navigation is unaffected. |
| CSP nonce test fails under `next dev` | `next dev` injects tooling scripts without the request nonce; the same test passes on the production build. |

## Open (documented, not fixed)
| ID | Issue | Severity | Why not fixed |
|---|---|---|---|
| OPEN-01 | “Today’s medications” shows dose times in the **browser’s** time zone (13:00 in a PKT browser for a pet whose schedule is 08:00 Europe/London), while appointments use the branch time zone. | Medium (UX) | It needs a product decision on which time zone a travelling owner should see. The dose schedule itself is correct. |
| OPEN-02 | Nest logs `LegacyRouteConverter` warnings for the global middleware route with the `/api/v1` prefix. | Low | Framework-internal; the middleware runs (CSRF and request-ID tests pass). Revisit on the next Nest major upgrade. |
