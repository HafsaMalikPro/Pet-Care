# PetCare: Frontend test report

_Executed 2026-11-26. Next.js 16.4.6, React 19.2. Browser tests ran in **Google Chrome** (Playwright `channel: chrome`) against the real API. Details per page and workflow: CHROME_E2E_TEST_REPORT.md._

## Commands
```bash
cd frontend
npx tsc --noEmit && npx tsc -p tsconfig.e2e.json   # type check (app + E2E)
npx eslint src                                      # lint (E2E files are type-checked, not linted, by project config)
npx vitest run                                      # unit and component tests
npx next build                                      # production build
QA_ACCOUNTS=… E2E_CHANNEL=chrome npx playwright test   # browser tests (see CHROME_E2E_TEST_REPORT.md)
```

## Results
| Check | Result |
|---|---|
| TypeScript (app + E2E) | ✅ 0 errors |
| ESLint (`src`) | ✅ 0 errors, 12 pre-existing warnings (`<img>` instead of `next/image` ×7, React Compiler skips ×3, `window.location` navigation ×2) |
| Vitest unit/component | ✅ **105 / 105** in 24 files |
| Production build | ✅ compiled, 78 static pages generated, all app routes dynamic (nonce CSP) |
| Chrome E2E, development configuration (`next dev`) | ✅ **37 / 38**. The failure is the CSP nonce check, which only holds in production builds (`next dev` injects its own tooling scripts without the request nonce). |
| Chrome E2E, production build | ✅ CSP, XSS, CSRF, push service worker, dashboard and chart checks **7 / 7**; full page tour and responsive specs re-run on the production build (see CHROME_E2E_TEST_REPORT.md) |

## What the browser tests cover
- **Every page:** 88 routes visited as 7 kinds of user (anonymous, 4 owner profiles including one with no pets, a pet sitter, 5 clinic roles, a platform admin), 194 page visits per run. Each visit checks console errors, failed API calls, error states shown as data, broken images and leaked `undefined`/`NaN`/`Invalid Date`/`[object Object]` text, and saves a screenshot.
- **Forms and CRUD:** pet create with validation errors, edit, archive and restore; vaccination add/delete; weight log; support request; clinic booking confirmation; stock receipt with ledger; clinic and owner messaging; prescription change and discontinue; allergy edit; article draft and publish.
- **Navigation and sessions:** sign-in, sign-out, protected-route redirects with a safe return path, direct URL access to other users’ data and to areas outside a role, data persisting after reload.
- **Search, filters, pagination:** inventory paging (30 items), prescription search, clinic directory, admin lists.
- **Responsive:** 390 × 844 viewport; no horizontal overflow on 16 key pages; the mobile menu drawer navigates.
- **Loading, empty and error states:** the empty-state owner (Hannah) on 9 pages; the no-access state on role-restricted pages; error states with retry (unit-tested via `QueryBoundary`).

## Frontend defects fixed in this round
BUG-02 (direct-URL access to role-restricted clinic pages), BUG-03 (access tier tab), BUG-04 (dashboard appointment details hidden), BUG-05 (weight goal line), BUG-06 (truncated KPI labels). Details in BUGS_FOUND_AND_FIXED.md.

## Open
- OPEN-01: dose times follow the browser time zone (product decision needed).
- The 12 lint warnings above (cosmetic and performance; unchanged).
