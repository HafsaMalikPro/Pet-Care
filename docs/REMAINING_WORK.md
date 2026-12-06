# PetCare: Remaining work (prioritized)

_Rewritten 26 November 2026 to match the current code and test results. It replaces the 25 November list, most of which has since been done (see "Closed since 25 November" below). Priorities: **BLOCKER** = no production launch without it · **HIGH** = before or right after launch · **MEDIUM** = completeness and robustness · **LOW** = polish._

## Blockers (need infrastructure, credentials or a decision from the owner)
| # | Item | Needs | Notes |
|---|---|---|---|
| B1 | **Provision staging and production**: API/worker host with a TLS reverse proxy, managed PostgreSQL (PITR) with the `petcare_app` runtime role, private Redis, R2 buckets, DNS for `app.` and `api.` on one parent domain | Hosting accounts, domain | Procedure: `docs/DEPLOYMENT_GUIDE.md`. Nothing is provisioned. The Vercel deployment is on hold by the owner's decision. |
| B2 | **Cloudflare R2 live check** (`pnpm --filter backend test:r2`) and the quarantine lifecycle rule | R2 bucket + token | All documents, photos, exports and passports depend on it |
| B3 | **Real SMTP provider**: verification, password reset and invitation emails | SMTP account, sender domain with SPF/DKIM/DMARC | Verified only against a local SMTP server |
| B4 | **Error tracking and alerting** (5xx rate, latency, queue backlog, failed jobs, worker heartbeat, uptime) | Choice of provider (e.g. Sentry, Grafana/Loki, a log platform) | Structured JSON logs with request IDs, `/health/*` endpoints and `/admin/queues` exist; nothing is connected to alerting |
| B5 | **Backup restore drill on the production database**, with RPO/RTO sign-off | Production database | `deploy/backup/restore-drill.sh` has only been run locally |
| B6 | **Product decision: deworming / parasite prevention.** The home page lists it, but there is no dedicated feature (only medications or notes) | Owner decision: build it or remove the claim | Not changed without approval |

## HIGH
| # | Item | Notes |
|---|---|---|
| H1 | Git remote and a first green CI run (`.github/workflows/ci.yml`: typecheck, lint, unit, integration, Vitest, builds, E2E) | The workflow exists and has never run; 12 local commits, no remote |
| H2 | Capacity test on staging hardware (API, DB and Redis on separate hosts) | Laptop runs are not representative: the machine was swapping (load average 13). Heavy endpoints are under 125 ms p95 at 40 VUs on 200k-row tables (`docs/LOAD_TEST_RESULTS.md`) |
| H3 | Decide on virus scanning at launch: run a real `clamd` (`MALWARE_SCANNER=clamav`), or launch with type/signature checks only | The clamd protocol is verified against a local stand-in |
| H4 | Production VAPID keys, if browser push is enabled | Live push is verified end to end with QA keys |
| H5 | Seed real content: medication catalog, food catalog, blog, more library and help articles | Catalogs are empty; the AI assistant's grounding depends on the library |
| H6 | Real-provider checks for Google sign-in and the Anthropic API (answers, latency, cost), if they are enabled at launch | Both are optional; they stay hidden or disabled without credentials |

## MEDIUM
| # | Item | Notes |
|---|---|---|
| M1 | Automated accessibility checks (axe/Lighthouse) | Responsive layouts are tested in Chrome at mobile, tablet and desktop sizes; there is no automated a11y tooling |
| M2 | Owner-side row-level security (RLS stage 2e: households, grants, consent in policies) | Owner isolation is enforced in the application layer and covered by authorization sweeps on every route; clinic data has database RLS |
| M3 | Sticky sessions at the proxy before running a second API instance (Socket.IO long-polling fallback only) | Live events already fan out across instances through Redis |
| M4 | Message attachments; teleconsultation beyond a video link | Product scope |
| M5 | Twilio SMS, if SMS is in scope | Driver written, no account |
| M6 | Google sign-in for native clients (PKCE), only if a native app is planned | Web Google sign-in exists |

## LOW
| # | Item |
|---|---|
| L1 | Style CSP without `'unsafe-inline'` (React style attributes and next/font need it; scripts are nonce-based) |
| L2 | Remove or document the 10 unused alternative endpoints listed in `docs/API_STATUS.md` |
| L3 | Clean up local build artifacts (`backend/dist.nosync/`, stale `coverage/`, `test-results/`) |

## Closed since 25 November
- **Committed** (12 commits; still no remote, see H1). The broken `zz-inventory` suite is gone; the integration suite exits cleanly.
- **API test matrix and BOLA sweep**: every route is checked without auth, with the wrong role, as another user and as another tenant (`route-authorization`, `api-matrix`, `resource-isolation`), and 327/327 endpoints are executed by tests.
- **Restricted-role run**: the full integration suite passes as the `petcare_app` NOBYPASSRLS role. RLS stage 2d was closed by decision (`docs/RLS.md`).
- **Web push client** built and verified live through Google's push service.
- **Missing UIs** for existing APIs added (clinic prescriptions, vaccination correction, treatment status, inventory edit, health-profile edit, record delete, document versions, review reports, access tier, admin queue health, verification documents).
- **Error and loading states** on every data page (`QueryBoundary`/`ErrorState`).
- **Medication time zones** (OPEN-01) and the **framework start-up warning** (OPEN-02).
- **26 November** (`docs/PRODUCTION_READINESS_REPORT.md`):
  - concurrent-booking deadlock and connection-pool starvation fixed;
  - destructive actions now ask for confirmation;
  - production configuration checks added (cookie domain, https URLs, SMTP and bucket settings);
  - Docker and Vercel build configuration corrected;
  - invoice index and pagination cursors added;
  - SEO metadata, robots.txt and a sitemap added;
  - the dead `pdf-generation` queue removed;
  - all lint warnings cleared.
- **Not needed:** the Socket.IO Redis adapter. The 25 November list asked for one, but live events already fan out through Redis.
