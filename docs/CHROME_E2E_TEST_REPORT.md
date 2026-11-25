# PetCare: Google Chrome end-to-end test report

_Executed 2026-11-26 in **Google Chrome** (installed browser, driven by Playwright with `channel: 'chrome'`) against the real QA stack: API and worker on `petcare_qa` as the NOBYPASSRLS runtime role, Redis DB 3, realistic data from `scripts/qa-seed.ts`. No frontend responses were mocked._

## How to run
```bash
# QA stack (development configuration)
cd backend && NODE_ENV=development DATABASE_URL=postgresql://petcare_app:…@localhost:5432/petcare_qa REDIS_URL=redis://localhost:6379/3 \
  QUEUE_PREFIX=petcare-qa APP_URL=http://localhost:3000 API_URL=http://localhost:3000 TRUST_PROXY=1 node dist/main.js &   # + node dist/worker.js
cd frontend && API_INTERNAL_URL=http://localhost:4000 npx next dev -p 3000 &                                              # or: npx next build && npx next start -p 3000
# Browser tests
QA_ACCOUNTS=/path/qa-accounts.json QA_TOUR_OUT=/path/out E2E_CHANNEL=chrome npx playwright test
```

## Results
| Run | Configuration | Result |
|---|---|---|
| All 7 specs (38 tests) | `next dev` (development) | ✅ **37 passed**, 1 failed: the CSP nonce check, which applies to production builds only (`next dev` injects tooling scripts without the request nonce) |
| CSP, XSS, CSRF, push worker, dashboard and chart checks | production build (`next build && next start`) | ✅ **7 / 7** (the CSP nonce check passes here) |
| Page tour (194 visits) + responsive | production build | ✅ **9 / 9** |
| Earlier, production topology (browser → API on another origin) | compiled API + `next start` | ✅ 13 / 13 (recorded in IMPLEMENTATION_STATUS.md) |

## Page tour (`e2e/qa-tour.spec.ts`)
Every page visit checks: HTTP status, console errors, failed `/api/v1` calls, error states rendered instead of data, broken images, leaked `undefined`/`NaN`/`Invalid Date`/`[object Object]`, plus a full-page screenshot.

| Role (account) | Pages | Outcome |
|---|---|---|
| Anonymous | 29 (all public pages, an article of each type, a clinic and a doctor profile, auth pages, invalid-token pages, protected pages) | Clean. Protected pages redirect to `/login?next=…`; invalid tokens show “This invitation is no longer valid” |
| Owner with full history (Amelia) | 31 (every owner page incl. pet profile and edit, records, vaccinations, medications, lab, appointments and booking, nutrition, activity, grooming, caregivers, messages, notifications, assistant, reports, billing and invoice, support, every settings tab) | Clean |
| Owner with lab results (Rahul), large history (Daniel) | 7 | Clean; Thumper’s 60 weight logs and 30 activity sessions render |
| Owner with no pets (Hannah) | 9 | Correct empty states on every page |
| Pet sitter (Liam) | 6 | Sees Bella and Max (shared); Luna (not shared) and Milo (another owner) → “not found” (API 404) |
| Clinic admin, vet, receptionist, lab technician, pharmacist (Riverside) | 19–21 each | Every allowed page clean; pages outside the role show “You don’t have access to this page” with **no API request** |
| Platform admin | 15 (every admin page incl. System health) | Clean |

Average page time: 1.5 s in dev mode (first compile included), **1.1 s** on the production build.

## Workflows (`e2e/qa-workflows.spec.ts`), all passing
| Area | Test |
|---|---|
| Owner | Pet lifecycle: empty submit shows validation errors → add → visible after reload → edit → archive → restore |
| Owner | Dashboard shows pet, service, time and clinic for each upcoming visit (BUG-04 regression) |
| Owner | Weight chart draws the full trend and the goal line (BUG-05 regression) |
| Owner | Vaccination add (visible after reload) and delete |
| Owner | Weight log updates the trend; support request created and persists |
| Security | Stored XSS payload renders as text; CSRF-less cookie write → 403; another owner’s pet by URL → not found; sign-out ends the session; disallowed upload type refused; receptionist blocked from admin; admin blocked from the clinic API |
| Clinic | Owner books → reception confirms in the drawer → owner sees “Confirmed” |
| Clinic | Inventory paging (30 items, page 2 differs); stock receipt updates quantity and ledger |
| Clinic | Clinic reply in the inbox appears in the owner’s thread |
| Clinic | Dashboard and reports render without invalid values; reports require a date range (422 without) |
| Admin | Draft article invisible publicly → published in the UI → shown on the blog |
| Admin | KPI tiles display exactly the API values; API values equal SQL counts |

## Other specs
- `critical-journey.spec`: full owner and clinic care journey (booking → consultation → prescription → documents), stranger isolation. ✅
- `authorization.spec`: caregiver invitation and revocation, ownership transfer, clinic consent and tenant isolation, safe redirects, realtime WebSocket notification. ✅
- `new-features.spec`: push service worker under the CSP, prescription change and discontinue, allergy edit, system health. ✅
- `csp.spec`: no violations, nonce on every script, injected markup inert. ✅ on the production build.
- `qa-responsive.spec` (390 × 844): no horizontal overflow on 16 pages; the mobile menu navigates. ✅

## Screenshots
A representative set is in `docs/qa-screenshots/`: owner dashboard, pet profile, activity, empty-state dashboard, lab results, sitter “not found”, clinic dashboard, appointments, inventory, the Pharmacy no-access state, a receptionist on Consultations, admin dashboard and system health, public clinic page, blog, signed-out redirect, weight chart, booking confirmation, messages, mobile dashboard. The full set (one per page visit) is produced by each run under `QA_TOUR_OUT`.

## Investigated, not defects
- `ERR_SSL_PROTOCOL_ERROR` console entries on three public pages, **production build over plain http only**. Next.js prefetches protected links. For an anonymous visitor these redirect to `/login`, and the production CSP’s `upgrade-insecure-requests` upgrades the prefetch to https, which `localhost` does not serve. Production runs on https end to end; navigation itself works.

## BLOCKED in the browser
Google sign-in (no OAuth client), real push notifications (no VAPID keys), AI assistant answers (no model key: the page shows “Assistant not configured”), real email and SMS delivery.
