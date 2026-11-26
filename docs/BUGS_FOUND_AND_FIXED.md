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
None from the QA round. Both earlier open items are resolved:
| ID | Issue | Resolution |
|---|---|---|
| OPEN-01 | “Today’s medications” showed dose times in the browser’s time zone | **Fixed** (commit `ec3f221`): doses are anchored to the schedule’s time zone and show the local time when the viewer is elsewhere. Decision and tests: `docs/MEDICATION_TIME_ZONES.md` |
| OPEN-02 | Nest `LegacyRouteConverter` start-up warning | **Fixed** (commit `ec3f221`): the logger middleware uses the named wildcard route; `startup.int-spec.ts` fails if the warning returns |

## Production-readiness round (2026-11-26)
Each fix has a regression test that fails without it.

| ID | Defect | Severity | Fix | Regression test |
|---|---|---|---|---|
| BUG-08 | **Concurrent bookings for one slot could all fail with HTTP 500.** Bookings each inserted a row, then waited on each other inside the no-overlap exclusion constraint. PostgreSQL killed one with a deadlock (40P01); the waits stacked past Prisma’s 5 s transaction limit (P2028). Found by the full integration run (0 of 6 bookings succeeded). | High (availability, booking integrity) | Appointment writes take ordered transaction-scoped advisory locks on the doctor and the pet before writing, and deadlock victims are retried. The exclusion constraints remain the guarantee. | `appointments.int-spec.ts`: 12 simultaneous bookings, every answer 201 or 409, exactly one 201 (6/6 repeated runs); `deadlock-retry.spec.ts` |
| BUG-09 | **Connection-pool starvation inside booking transactions.** `leadTimes()` ran inside the transaction but on the shared client, so each transaction needed a second pooled connection; under contention every connection was held by a waiting transaction. | High (latent outage under load) | `leadTimes()` reads through the transaction client. A scan of all 23 transactional services found no other case. | Same contention test (failed with P2028 timeouts before the fix) |
| BUG-10 | **Nine destructive actions deleted on a single click:** vaccination records, allergies/conditions/insurance/contacts, weight and activity logs, grooming and dental logs, clinic closures, departments, doctor leave, and revoking a clinic’s access to a pet’s history. Other deletes in the app asked first. | Medium (data loss on mis-click) | A shared `useConfirm` dialog; the action runs only on confirm, and the dialog stays open if the server refuses. | `confirm.test.tsx`; `clinic-sharing.test.tsx` (cancel sends nothing, confirm revokes); Chrome: vaccination and weight deletes |
| BUG-11 | **A production deployment would sign nobody in** if `COOKIE_DOMAIN` was unset, or if the web app ran on a domain the API cannot share (e.g. `*.vercel.app`). The web app’s route guard cannot see `pc_session`, and its JavaScript cannot read `pc_csrf`. Nothing checked this; nor that `APP_URL` (email links) is https, or that `SMTP_URL`/`S3_BUCKET` are set. | High (deployment) | Production start-up now refuses these configurations with a specific message. | `hardening.spec.ts` (6 new cases) |
| BUG-12 | **`docker compose up` could never start the API**: it ran `NODE_ENV=production` with http origins and insecure cookies, which start-up validation rejects. The web image also baked the rewrite target `http://localhost:4000` into the build, because `API_INTERNAL_URL` was only a runtime variable. | Medium (tooling) | Compose runs the stack in development mode with production services; the web Dockerfile takes the API URLs as build arguments. | Not run: Docker was not running on this machine |
| BUG-13 | **The web build was tied to this Mac**: the pnpm virtual store (`virtualStoreDir`) and the Next.js module root pointed at `/Users/macbookair/...` (an iCloud workaround), and the web app had no Vercel settings. A Vercel build had never been attempted. | Medium (deployment) | `frontend/vercel.json` (install command drops the store pin, installs only the web app's dependencies) and Vercel-aware `next.config.ts` defaults (`.next` output, checkout root); the local setup is unchanged. | A clean clone built the Vercel way (`VERCEL=1`, store pin removed): install 10.6 s, build OK, 80 pages, output in `.next` |
| BUG-14 | **No robots.txt or sitemap** (both 404); clinic and vet profile pages had generic titles. `NEXT_PUBLIC_SITE_URL` was undocumented, so canonical and Open Graph URLs would point at localhost. | Low (SEO) | `robots.ts` (private areas excluded), `sitemap.ts` (public pages and verified clinics), metadata layouts for directories and profiles; variable documented. | `robots.test.ts` |
| BUG-16 | **Audit snapshots lost or corrupted.** The audit service redacted secrets by walking objects with `Object.entries`, so every `Date` in a before/after snapshot was stored as `{}`. Any Prisma `Decimal` (clinic rating, prices, stock values) made the insert fail. Outside a transaction the audit entry was then dropped with only an error log line (seen for `clinic.update` in the QA API log); inside a transaction the user's whole request would fail. | High (audit-trail integrity) | Snapshots are converted to JSON the way API responses are (dates as ISO strings, decimals as strings), then secrets are redacted. | `audit-json.spec.ts`; `clinic-setup.int-spec.ts` audit test (fails without the fix) |
| BUG-17 | **The AI assistant could miss the relevant library article.** Retrieval fetched any 25 loosely matching articles (no ordering) before scoring them, and every word counted equally. Once enough articles shared common words ("groom", "coats"), the article about the owner's actual topic could be dropped or outranked. Found when the grounding test failed on a test database that had accumulated articles. | Medium (answer quality; grounding is part of the assistant's safety design) | Ranking happens in the database over the whole published library, with words weighted by rarity (idf); the minimum-relevance rule is unchanged. | `transfers-security.int-spec.ts`: 30 decoys sharing the common words; the relevant article must rank first (fails without the fix); passes as both database roles |
| BUG-18 | **Three more shared-client queries inside transactions** (same class as BUG-09): `petTimezone(this.prisma, …)` ran inside the grooming/dental, feeding-plan and vaccination reminder syncs. The first scan missed them because the shared client was passed to a helper rather than used directly. | High (latent pool starvation) | `petTimezone` accepts the transaction client, and the three calls pass `tx`. A static guard test now fails on shared-client use, or on passing it, inside transaction bodies and tx-taking methods | `transaction-client.spec.ts` (fails when the vaccination fix is reverted) |
| BUG-19 | **Every browser upload failed (403 `CSRF_TOKEN_INVALID`) with local storage.** The signed `PUT /files/:token` carried the session cookie but no CSRF header (development, QA and any setup without S3/R2; production with R2 unaffected). | High (uploads unusable in those setups) | Signed file routes are exempt from the cookie CSRF check (authorized by their HMAC token only) | `auth.int-spec.ts` (fails without the fix); Chrome interrupted-upload test |
| BUG-20 | **Interrupted uploads showed as permanent blank "Processing…" documents.** | Medium | Listed only while they can still complete (1 h); expired after 24 h as REJECTED with a reason; client retry and resume | `upload-reliability.int-spec.ts` (fails without the fix) |
| BUG-21 | **Retried message sends created duplicate messages** (and duplicate notifications for clinic replies); senders had no delivery status. | Medium | Idempotent sends with a client id; Sent/Delivered/Read; offline queue and Retry in the UI | `messaging.int-spec.ts`, `chat.test.tsx`, Chrome |
| BUG-22 | **Disabled channels still produced in-app notifications; dead push subscriptions counted as SENT.** | Low | Nothing created when all channels are off; in-app visibility follows the preference, with a fallback when a channel fails; SKIPPED for no reachable device | `notification-delivery.int-spec.ts` |
| BUG-23 | **Uploads over 16 MB would fail in production.** With S3/R2 the API answers large uploads with a multipart plan (one URL per part), but the web client only supported a single upload URL. Local storage never uses multipart, so it never showed in development or QA. | High (production uploads of 16–25 MB, e.g. CT and X-ray PDFs) | Client multipart: each part is uploaded to its presigned URL with retries; ETags are collected; complete is sent with the parts; Retry re-sends only missing parts | `file-upload.test.tsx` (2 multipart tests). Server multipart is in the live R2 test (needs credentials) |
| BUG-24 | **No error boundaries:** any rendering exception showed the framework's bare "Application error" screen with no recovery; the 404 page was unbranded. | Medium (the "app crashes" complaint class, G-08 to G-10) | Error boundaries per route group plus a root fallback, with Try again and Go to start; a not-found page | `route-error.test.tsx`; Chrome not-found check |
| BUG-15 | Clinic staff navigation used `window.location.href` (a full page reload) after starting a consultation or registering a patient. | Low | `router.push` | Chrome clinic workflows |
