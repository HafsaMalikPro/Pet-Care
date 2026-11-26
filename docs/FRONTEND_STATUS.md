# PetCare: Frontend Status

## Current status (26 November 2026)
- **Builds and checks:** type check 0 errors; ESLint 0 errors and **0 warnings**; production build OK (80 pages). A Vercel-style build from a clean clone (`VERCEL=1`) also succeeds (`frontend/vercel.json`).
- **Tests:** Vitest 113/113. Chrome E2E against the production build and real API: 39 passed, 1 opt-in skipped (`TESTING_STATUS.md` §0).
- **Fixed in this pass:**
  - confirmation dialogs on nine destructive actions (BUG-10);
  - `robots.txt`, sitemap, and titles for the clinic and vet directories and profiles (BUG-14);
  - client-side navigation in clinic flows (BUG-15);
  - `useWatch` in forms;
  - build settings for Vercel and Docker (BUG-12/13).
- **States:** every data page has loading and error states (`QueryBoundary`/`ErrorState`); mutations surface errors through the global mutation handler.
- **Deployment:** not deployed (no Vercel deployment by the owner's decision). Required environment variables: `DEPLOYMENT_GUIDE.md` §5. The web app holds no secrets.

---
_The rest of this document is the 25 November 2026 snapshot. Where it differs from the section above, the section above is current._


_Inspection date: 2026-11-25. Next.js 16.4.6 (App Router, `proxy.ts`), React 19.2, TanStack Query 5, react-hook-form + zod 4, Tailwind 4, Radix UI, FullCalendar, Recharts, socket.io-client. Evidence: source inspection, plus type check, lint, 87 Vitest tests and a production build executed today. Playwright was **not** run today (previous run: 9/9)._

## 1. Headline
- **87 pages** in 5 route groups, all compiled into a production build today (88 routes including `/_not-found`, all dynamic because of the per-request CSP nonce).
- **Every application page uses the real API.** No mock, fake, placeholder or hard-coded data was found (searched for mock/fake/dummy/lorem/TODO/FIXME/"coming soon"). The 20 pages that make no client API call are marketing/legal copy, thin wrappers (`/pets/new` renders `PetForm`, `/admin/clinics` renders `ClinicAdminTable`), or server-rendered content pages (`/blog`, `/library`, `/help` fetch from `/content` through `serverGet`).
- **TypeScript 0 errors, ESLint 0 errors (12 warnings), Vitest 87/87, build ✅** (all today).
- **Uncommitted:** 17 frontend files changed (+177 / −81) and 6 untracked (CSP nonce `lib/csp.ts`, clinical drafts, refresh-lock and DOM-sink tests, Playwright `csp.spec.ts`).

## 2. Dashboards
| Dashboard | Page | Data source | Status |
|---|---|---|---|
| Pet owner | `/dashboard` | `GET /dashboard/owner`, doses, vaccinations | Implemented, real API; loading/error/empty states present |
| Clinic | `/clinic/dashboard` | `GET /clinic/dashboard`; live `appointment.changed` updates | Implemented, real API |
| Admin | `/admin/dashboard`, `/admin/reports` | `GET /admin/analytics` | Implemented, real API |

## 3. Pages and screens
| Area | Pages | Status |
|---|---|---|
| Marketing & public | 21 | Static marketing copy plus real data for clinics, doctors, blog, library and help. **`/blog` shows an empty list: 0 blog posts exist.** |
| Auth | 5 | Complete; covered by `login.test.tsx`, `register.test.tsx` and E2E (previous) |
| Pet owner | 27 | Implemented on the real API |
| Clinic | 20 | Implemented on the real API |
| Admin | 14 | Implemented on the real API |

## 4. Forms
All forms submit to the real API through `lib/api.ts` (CSRF header, silent refresh with a cross-tab Web Lock, step-up retry, error body replay). Forms with automated tests: login (MFA, safe redirect), register, slot picker, invoice editor (totals), file upload, clinic sharing, pet transfer, step-up dialog. All other forms (pet form, health profile, medication form, vaccination, nutrition, grooming, activity, caregivers, clinic settings, staff, doctors, branches, inventory, pharmacy, laboratory, consultation, admin catalogs, content, support) are **implemented but have no component test**. Some are covered by the previous E2E journeys (pet, booking, consultation, caregiver, transfer, clinic consent).

## 5. Real API integration
- `lib/api.ts` calls `NEXT_PUBLIC_API_URL` directly (split `app.` and `api.` origins; no Next.js proxying).
- `lib/server-api.ts` (`serverGet`) is used for server-rendered public pages.
- `hooks/use-realtime.ts` provides Socket.IO with single-use tickets. It is used by the app shell (notifications), owner and clinic messages, the clinic calendar, appointments and dashboard.
- Static scan: **283 of 327 backend endpoints have a frontend caller** (dynamic paths resolved by hand).

## 6. Pages still using mock or static data
**None of the app pages.** Fixed content exists only in marketing copy (`/`, `/about`, `/features`, `/how-it-works`, `/for-clinics`, `/pet-health`, `/privacy`, `/terms`, `/contact`). One claim in that copy is not backed by a feature: the home page lists **"Parasite prevention"** for puppies and kittens, but there is no deworming or parasite-prevention feature.

## 7. Actions that are missing or not reachable from the UI
The backend supports these, but no button or screen calls them (see [API_STATUS.md](API_STATUS.md)):
| Missing UI | Backend endpoint |
|---|---|
| **Enable browser push notifications** (no service worker, no `PushManager.subscribe`). The settings page shows a disabled "Browser push" column when push is not configured. | `GET /push/public-key`, `POST/DELETE /push-subscriptions` |
| Edit an allergy, condition or insurance policy (only add and delete exist) | `PATCH /pets/:petId/allergies|conditions|insurance/:id` |
| Delete a medical record | `DELETE /medical-records/:recordId` |
| Upload a new version of a document | `POST /documents/:documentId/versions` |
| Delete a feeding plan (it can be deactivated) | `DELETE /feeding-plans/:id` |
| Clinic: view, edit or discontinue a prescription | `GET/PATCH /clinic/prescriptions/:id`, `POST …/discontinue` |
| Clinic: correct a vaccination | `PATCH /clinic/vaccinations/:id` |
| Clinic: update a treatment's status | `PATCH /clinic/consultations/treatments/:treatmentId` |
| Clinic: edit an inventory item | `PATCH /clinic/inventory/:id` |
| Clinic: download a submitted verification document | `GET /clinic/verification/documents/:id/download` |
| Owner: report an abusive review | `POST /reviews/:id/report` |
| Owner/clinic: see own access tier and limits | `GET /subscriptions/me`, `GET /clinic/subscription` |
| Admin: queue health | `GET /admin/queues` |
| Rename a household | `PATCH /households/:id` |
| Clear all assistant conversations | `DELETE /assistant/conversations` |

No buttons wired to empty handlers, `href="#"` links or `alert()` placeholders were found.

## 8. Broken or incomplete integrations
- **Web push:** incomplete (no client), as above.
- **Medication and food pickers:** the catalogs are empty and the UI does not use `/medications/catalog` or `/foods`. Medication names are typed free-text.
- **Google sign-in button** (`/login`): links to `GET /auth/google`. It has never been tested against Google. The button appears only when `GET /auth/providers` reports Google as enabled, so it is hidden locally (no client ID).
- **AI assistant:** wired. With no API key configured, the page shows "Assistant not configured"; emergency red-flag warnings still work.
- No integration found to be broken in today's static and type checks. A runtime check of every page was **not** repeated today (previous smoke test: 90 pages, 87 clean, 3 intended 403s).

## 9. Loading, error and empty states
- Shared components: `CardSkeleton`/`Skeleton`, `ErrorState` (with retry), `EmptyState` (`components/ui/states.tsx`). Most list and detail pages use all three.
- **Gaps (no explicit error state for failed queries, found by a source scan for `isError`/`ErrorState`):** `/grooming`, `/nutrition`, `/activity`, `/reports`, `/settings`, `/assistant`, `/appointments/new`. The query client has a global `MutationCache` error toast but **no `QueryCache` error handler**. A failed load on these pages therefore renders as an empty list or blank section without telling the user. `/grooming` also shows no loading skeleton. `/clinic/calendar` has an error state but no loading indicator.
- Auth forms show errors through mutation handling and toasts (expected).

## 10. Responsive design
- Tailwind breakpoints are used throughout. The app shell has a mobile menu (`Menu`/`X` toggle) and a desktop sidebar, and tables are wrapped for horizontal scrolling (`components/ui/table.tsx`).
- **Not verified:** no mobile-viewport Playwright project exists (`playwright.config.ts` defines only "Desktop Chrome"), and no visual or responsive test was run. Status: **implemented, not tested**.

## 11. Accessibility
156 `aria-*` attributes, labelled navigation (`aria-label="Main"`), Radix primitives (keyboard and focus handling), and form fields through `Field`/`Label`. No automated accessibility audit (axe or Lighthouse) has been run.

## 12. Tests
- Vitest: **87/87 passed today** in 20 files (API client, auth pages, slot picker, step-up dialog, invoice editor, article body, file upload, nav, clinic sharing, pet transfer, realtime hook, session hook, config, format, safe redirect, proxy/CSP, DOM sinks, refresh lock, clinical drafts).
- Coverage today: statements 40.8%, **branches 28.2%**, functions 30.3%, lines 41.2%, for `lib`, `hooks`, `components` and `proxy.ts`. **Page components are not unit-tested.**
- Playwright: 3 specs, 9 tests (critical journey, authorization journeys, CSP). **Not run today**; previous result 9/9 in Chrome, production topology.
- **CI does not run the Vitest suite** (`ci.yml` runs only frontend type check, lint and build), and CI has never run because there is no git remote.

## 13. Known frontend issues
| # | Issue | Severity |
|---|---|---|
| 1 | Web push cannot be enabled (no service worker or subscription flow) | Medium |
| 2 | Missing error states on 7 pages; no global query error handler | Medium |
| 3 | 15 backend capabilities have no UI (section 7) | Medium |
| 4 | Blog empty; library and help thin (6 articles) | High (content) |
| 5 | "Parasite prevention" marketing claim without a feature | Low |
| 6 | 7 `<img>` instead of `next/image` (LCP and bandwidth), 2 `window.location.href` internal navigations, 3 React Compiler skips | Low |
| 7 | No mobile-viewport or accessibility testing | Medium |
| 8 | Page components untested; branch coverage 28% | Medium |
