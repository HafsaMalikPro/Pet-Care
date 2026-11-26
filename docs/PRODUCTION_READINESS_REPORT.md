# PetCare: Production readiness report

_26 November 2026 · branch `hardening/phase-4-onward` · local commits only (no remote, nothing pushed) · **nothing deployed**: by the owner's decision there was no Vercel deployment, and no backend host exists._

## Verdict
**The application is ready for a staging deployment. It is not yet ready for production.**
- **Code:** no known critical or high-severity defects or vulnerabilities remain. Every core workflow passes end to end in Google Chrome against the real API and PostgreSQL. Both applications build, including a Vercel-style build from a clean checkout.
- **What blocks production is outside the code:**
  - no infrastructure is provisioned;
  - storage (R2) and email have not been verified with real credentials;
  - no error tracking or alerting is connected;
  - there has been no restore drill;
  - one product decision is open (deworming).
- Details: `REMAINING_WORK.md`, blockers B1–B6.

## 1. What was inspected
- **Backend:**
  - all 23 services that open database transactions (scanned for out-of-transaction queries);
  - the appointment write paths and their exclusion constraints;
  - production configuration validation;
  - the cookie and CORS topology between `app.` and `api.`;
  - realtime fan-out across instances;
  - log redaction and the audit trail;
  - queue definitions;
  - the assistant's retrieval;
  - Docker images and compose;
  - migrations on an empty database.
- **Frontend:**
  - every page with data (loading and error states);
  - every delete action;
  - navigation calls and form hooks;
  - lint;
  - SEO (metadata, robots, sitemap);
  - build settings for Vercel and Docker.
- **Security:**
  - dependency audit (all packages);
  - cookie and CSRF behaviour in the production topology;
  - WebSocket authentication;
  - log redaction;
  - production start-up rules;
  - the full authorization sweep;
  - the integration suite as the restricted database role.
- **Performance:** large-dataset dashboards, reports and pagination (200k notifications, 200k audit rows, 20k invoices, 5k stock items).

## 2. Fixed during this task
Full descriptions: `BUGS_FOUND_AND_FIXED.md`. Every fix has a regression test, and each test was confirmed to fail without its fix where that could be demonstrated.

| ID | Defect | Severity |
|---|---|---|
| BUG-08 | Simultaneous bookings for one slot could all fail with HTTP 500 (deadlocks in the exclusion constraint, then transaction timeouts) | High |
| BUG-09 | Booking transactions needed a second pooled connection, starving the pool under contention | High |
| BUG-16 | Audit snapshots lost dates (stored as `{}`), and entries with decimal values were dropped entirely | High |
| BUG-11 | A production deployment with a missing or mismatched `COOKIE_DOMAIN` would sign nobody in; also non-https `APP_URL`/`API_URL`, missing `SMTP_URL`/`S3_BUCKET`. Start-up now refuses all of these | High |
| BUG-10 | Nine destructive actions (vaccinations, allergies, weight/activity/grooming logs, closures, departments, leave, revoking clinic access) deleted on a single click | Medium |
| BUG-17 | The AI assistant could miss or outrank the relevant library article | Medium |
| BUG-12 | `docker compose up` could never start the API; the web image baked in a localhost rewrite target | Medium |
| BUG-13 | The web build depended on paths on this Mac; no Vercel settings | Medium |
| BUG-14 | No robots.txt or sitemap; generic titles on clinic and vet profiles; `NEXT_PUBLIC_SITE_URL` undocumented | Low |
| BUG-15 | Full-page reloads instead of client navigation in two clinic flows | Low |
| PERF | Missing invoice `(clinicId, createdAt)` index; next-page cursors added to notification and audit-log lists | — |
| Debt | Dead `pdf-generation` queue removed; all lint warnings cleared; `useWatch` instead of `watch` | — |

Earlier in this phase (commits `ec3f221`, `ca68db0`):
- medication time zones (OPEN-01);
- the framework start-up warning (OPEN-02);
- integrations checked over their real protocols, including live browser push.

## 3. Test results (actual counts, this machine, 26 November 2026)
| Check | Result |
|---|---|
| Backend type check, lint | 0 errors, **0 warnings** |
| Backend unit tests | **68 / 68** |
| Backend integration tests, owner role (30 suites) | **261 / 261** (code with every fix except BUG-17) |
| Backend integration tests, `petcare_app` NOBYPASSRLS role (RLS enforced) | **260 / 261** on the same code; the failure exposed BUG-17. After the fix, the affected suites pass 13/13 as both roles. **A full re-run after that fix did not complete**: the Mac kept going to sleep mid-run (`TESTING_STATUS.md` §0) |
| Backend production build | ✅ |
| Migrations on an empty database | 14 applied; `migrate diff` against the schema: no difference |
| Frontend type check, lint | 0 errors, **0 warnings** |
| Frontend unit and component tests (Vitest) | **113 / 113** in 3 of 4 consecutive runs; 1 run had one 5 s timeout while another project's browser suite held the load average at 44 |
| Frontend production build | ✅ (80 pages generated) |
| Vercel-style build from a clean clone (`VERCEL=1`, store pin removed) | ✅ install 10.6 s, build OK, output in `.next` |
| Chrome E2E against the production web build, real API and PostgreSQL (row-level security role), freshly seeded QA data | **39 passed, 0 failed, 1 skipped** (the opt-in live push test, which passed in this phase with QA VAPID keys through Google's push service) |
| Dependency audit (`pnpm audit`, all packages) | No known vulnerabilities |
| Docker images / compose | **Not run**: the Docker daemon was not running on this machine |

Two E2E tests first failed for environment reasons, not product defects:
- The push-settings test assumed a server without push keys. It now asserts the correct UI for whichever configuration the server reports.
- The realtime test needs `E2E_API_URL` set to the API origin when the socket connects directly. With it set, it passes.

## 4. Performance
At 40 concurrent users on the large dataset, every measured dashboard, report and list endpoint has p95 ≤ 125 ms, with 0 errors and 0 slow queries (it was 111 slow queries before the fixes). Per-endpoint figures are in `LOAD_TEST_RESULTS.md`. Keyset pages cost 4–5 ms at any depth.

The owner-workload runs at 100–500 users had 0 errors and 0 cross-user leaks, but the laptop was swapping, so their latencies are not reported as results. **Production capacity has not been measured**; that needs staging hardware.

## 5. Status by category
### Fully implemented and verified
- Owner, clinic, staff and admin workflows: pets and health records, appointments end to end, consultations (SOAP, signing, amendments), prescriptions, laboratory, pharmacy, inventory, invoicing (no payments, by decision), reports, messaging, in-app and live notifications, documents with signed downloads, households and carers, ownership transfer, clinic consent, verification, moderation, content, support, audit log, analytics, system health.
- Authentication (cookies with CSRF, rotating refresh tokens, MFA, step-up, lockout), RBAC, clinic tenant isolation (database RLS), owner isolation (application layer, swept on every route).
- Browser push, live (QA keys).

### Partially implemented
- **Teleconsultation:** a video link only.
- **Messaging:** no attachments.
- **Content catalogs (medications, foods):** empty.
- **Owner-side database RLS:** not built; owner isolation is enforced in the application layer.
- **Accessibility:** responsive layouts are tested, but there is no automated accessibility tooling.

### Blocked by external dependencies or credentials
- Cloudflare R2 (live test ready: `test:r2`)
- Real SMTP provider
- Google sign-in token exchange
- Anthropic model (assistant)
- Real ClamAV daemon
- Twilio SMS
- Production VAPID keys
- CI on a git remote
- Capacity on staging

### Not implemented
- Deworming / parasite-prevention tracking. The home page mentions it, and **your decision is needed** (build it, or remove the claim).
- Native mobile app (out of scope).
- Payments (removed by decision).

### Requires manual production configuration
All of `DEPLOYMENT_GUIDE.md`:
- DNS for `app.` and `api.` on one parent domain;
- the PostgreSQL runtime role and PITR;
- Redis with a password, AOF and `noeviction`;
- the R2 bucket, its lifecycle rules and CORS;
- SMTP with SPF/DKIM/DMARC;
- production secrets and environment variables (the API refuses to start with unsafe values);
- the Vercel project with Root Directory `frontend`;
- error tracking and alerting;
- backups and a restore drill;
- sticky sessions before a second API instance.

## 6. Remaining risks
1. **Unmeasured capacity:** only laptop measurements exist.
2. **No production error visibility** until error tracking is connected (logs are structured JSON with request IDs).
3. **Email** is not yet verified with a real provider. Registration and password reset depend on it.
4. **Files are not virus-scanned** unless `clamd` is deployed. Type and signature checks always run.
5. **Content quality** (catalogs, library) affects the assistant's usefulness.
