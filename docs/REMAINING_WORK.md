# PetCare: Remaining Work (prioritized)

_Inspection date: 2026-11-25. Every item is backed by evidence in the other status documents. Priorities: **CRITICAL** = blocks any deployment or risks losing work; **HIGH** = must be done before production; **MEDIUM** = needed for a complete, robust product; **LOW** = polish and debt._

## CRITICAL
| # | Item | Type | Evidence |
|---|---|---|---|
| C1 | **Commit the hardening work and add a remote/backup.** The repository has one commit (`034ea38`) and no git remote. 93 tracked files are modified and 27 files are untracked, including 5 migrations (2 of them destructive payment-removal migrations), the RLS interceptor, rate limiter, auth cache and the new test suites. A disk failure would lose all of it. | Process | `git status`, `git remote -v` (empty) |
| C2 | **Fix or move `test/integration/zz-inventory.int-spec.ts`.** It fails the integration suite (needs `$OUT`), so `pnpm test` and CI are red. Also fix the open handle that keeps Jest from exiting. | Testing | TESTING_STATUS §1.1 |
| C3 | **Verify Cloudflare R2 with real credentials** (`pnpm --filter backend test:r2`) and provision the quarantine lifecycle rule. All document, photo, export and passport storage depends on it. | Integration | never run |
| C4 | **Provision staging infrastructure:** Vercel project, VPS (Nginx, TLS, firewall, systemd for API and worker), managed PostgreSQL with PITR and the NOBYPASSRLS runtime role, private Redis (password, AOF, `noeviction`), DNS for `app.` and `api.`. The Nginx config in `docs/INFRASTRUCTURE.md` is unvalidated. | Infrastructure | nothing provisioned |
| C5 | **Monitoring and alerting** (errors, latency, queue backlog, failed jobs, uptime). No Sentry, OpenTelemetry or Prometheus integration exists in the code. | Operations | code search |
| C6 | **Backup/PITR restore drill on the chosen production database**, with RPO/RTO sign-off (proposed RPO ≤ 15 min, RTO ≤ 4 h). | Operations | only a local drill exists |

## HIGH
| # | Item | Type | Evidence |
|---|---|---|---|
| H1 | **Finish the Phase 4 API test matrix and BOLA sweep:** for every `:id` route, test no auth, wrong role, other user and other tenant, invalid body and unknown ID; produce `docs/API_TEST_MATRIX.md` and `docs/API_TEST_RESULTS.md`. The route dump in `zz-inventory.int-spec.ts` is the starting point. | Security / testing | in progress |
| H2 | **Cover the 120 endpoints with no test reference.** Start with lifestyle (14), pet sub-records (13), clinic configuration (branches, departments, services, doctors), notifications (8), reviews (4), clinic prescriptions (3), treatments (2). | Testing | API_STATUS |
| H3 | **RLS stage 2d** (deny-by-default for owner, platform and worker paths), and re-run the integration suite as the `petcare_app` NOBYPASSRLS role. | Security | docs/RLS.md; not re-run today |
| H4 | **Seed real content:** medication catalog (currently 0), food catalog (0), blog posts (0), more library and help articles (3 + 3). The AI assistant's grounding and the prescribing UX depend on this. | Content | dev DB counts |
| H5 | **Verify the real email provider** (SMTP) for verification, reset and invitation emails. These are verified only with the `log` driver. Registration depends on email. | Integration | `EMAIL_DRIVER=log` |
| H6 | **Run CI for real:** add the remote, make the workflow green, and **add the frontend Vitest suite to CI** (it is not in `ci.yml`). | Testing | `.github/workflows/ci.yml` |
| H7 | **Capacity test on staging** with production-like separation (API, DB and Redis on separate hosts). The laptop run missed the target at 1,000 VUs (p95 3.6 s). | Scalability | LOAD_TEST_RESULTS |
| H8 | **ClamAV against a real `clamd`**, or a decision that scanning is off at launch. | Security | never run |
| H9 | **Re-run Playwright E2E and the role smoke test** on staging once deployed (last run 9/9, not repeated in this inspection). | Testing | not run today |

## MEDIUM
| # | Item | Type | Evidence |
|---|---|---|---|
| M1 | **Web push client:** service worker, permission prompt, `PushManager.subscribe` → `POST /push-subscriptions`, VAPID keys. Otherwise hide the "Browser push" column. | Missing feature (frontend) | FRONTEND_STATUS §7 |
| M2 | **Add the missing UI for existing APIs:** clinic prescription view/edit/discontinue; clinic vaccination correction; treatment status update; inventory item edit; edit allergies, conditions and insurance; delete medical record; new document version; report a review; view own access tier; admin queue health; verification document download. | Integration | FRONTEND_STATUS §7 |
| M3 | **Error states:** add `ErrorState` to `/grooming`, `/nutrition`, `/activity`, `/reports`, `/settings`, `/assistant`, `/appointments/new`, or add a global `QueryCache` error handler. Add a loading state to `/grooming` and `/clinic/calendar`. | UI | FRONTEND_STATUS §9 |
| M4 | **Socket.IO Redis adapter and sticky sessions** before running more than one API instance. | Scalability | not installed |
| M5 | **Real-provider checks** for Google OAuth, the Anthropic API (answer quality, latency, cost), the geocoding provider, and Twilio SMS if SMS is in scope. | Integration | all unconfigured |
| M6 | **E2E journeys for untested areas:** admin console, laboratory, pharmacy/inventory, lifestyle logs, support, messaging end to end, reviews. | Testing | TESTING_STATUS §5 |
| M7 | **Raise branch coverage:** backend about 50% (previous), frontend 28% (today). Low-coverage services: `pet-summary` 21%, `appointment-events` 24%, `geocoding` 25%, `reminder-content` 27%, `malware-scanner` 29%, `lifestyle` 36%, `notification.worker` 44%, `pets` 49% (previous measurement). | Testing | IMPLEMENTATION_STATUS §4 |
| M8 | **Mobile-viewport and accessibility testing** (a Playwright mobile project, axe/Lighthouse). | UI / testing | not configured |
| M9 | **Decide on deworming / parasite prevention:** either build it (a type, reminders and an owner page) or remove the home-page claim. | Product | not implemented |
| M10 | **Google sign-in for native clients (PKCE)**, only if a native app is planned. | Missing feature | IMPLEMENTATION_STATUS §5 |
| M11 | **Remove or document the 10 "unused alternative" endpoints** (owner check-in/complete/patch appointment, in-app transfer accept/decline by ID, `GET /lab-results/:id`, inline medical passport, `GET /conversations/unread`, clinic doctors/services sub-routes). | API hygiene | API_STATUS |

## LOW
| # | Item | Type |
|---|---|---|
| L1 | Remove the dead `pdf-generation` queue (no processor or producer). | Debt |
| L2 | Fix the 12 frontend lint warnings (`next/image`, router navigation) and the backend unused `eslint-disable`. | Debt |
| L3 | Clean up `backend/dist.nosync/` and stale `coverage/` and `test-results/` artifacts. | Debt |
| L4 | Teleconsultation beyond a video link, if wanted (the requirements give it no phase). | Product |
| L5 | Message attachments. | Product |
| L6 | Style CSP without `'unsafe-inline'`. | Security hardening |
| L7 | Documentation: create `API_TEST_MATRIX.md` and `API_TEST_RESULTS.md` (Phase 4); refresh `IMPLEMENTATION_STATUS.md` §4, which still lists older 2026-11-24 results (for example "Frontend Vitest not recorded", 5 audit advisories) next to the newer §0. | Documentation |
