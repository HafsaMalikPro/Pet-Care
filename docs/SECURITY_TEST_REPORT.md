# PetCare: Security test report

_2026-11-26. Every result below was **executed**: backend integration tests (real Nest app, PostgreSQL, Redis), the same suite as the NOBYPASSRLS runtime role, and browser tests in Google Chrome against the QA stack (API as `petcare_app`, so row-level security was enforced). No security control was disabled, loosened or bypassed to make a test pass. Rate limits were honoured: the seeder and the browser helpers wait for `Retry-After`._

## Results by area
| Area | How it was tested | Result |
|---|---|---|
| **Authentication** | `route-authorization.int-spec`: all 292 non-public routes without credentials and with a forged JWT → **401** (584 executed requests). `auth.int-spec`, `security.int-spec`: forged, unsigned and mis-scoped tokens; HS256, issuer and audience pinned. Chrome: sign-out ends the session (`/auth/me` → 401, protected page → `/login`). | ✅ PASS |
| **Public surface** | The set of public routes is pinned (35 routes) and compared with the running app on every run. | ✅ PASS |
| **RBAC (platform)** | All platform routes → **403** for an ordinary user; MFA enforcement when enabled; step-up pinned on 11 sensitive routes (`STEP_UP_REQUIRED`). Chrome: a receptionist sees "Administrators only" at `/admin/users`, and the API refuses (403). | ✅ PASS |
| **RBAC (clinic roles)** | All clinic routes → 403 for non-members, 403 for another clinic’s admin through the header, 400 without a clinic context. Chrome tour of every clinic page as clinic admin, vet, receptionist, lab technician and pharmacist: pages outside a role now show “You don’t have access to this page” and make **no** API call (fixed, BUG-03). | ✅ PASS (after fix) |
| **Object-level authorization (BOLA/IDOR)** | `resource-isolation.int-spec`: 173 routes, valid requests aimed at another owner’s or clinic’s real resources → 403/404; the database fingerprint is unchanged; the victims’ own reads succeed (control). Mutation-tested (removing one access check fails the sweep). Chrome: an owner opening another owner’s pet by URL sees “not found” and the API returns 404; a pet sitter sees only the two shared pets. | ✅ PASS |
| **Tenant isolation (database)** | RLS policies tested in `security.int-spec` (tenant transactions, FULL-grant gating, no leakage on pooled connections). Full suite as `petcare_app` (NOBYPASSRLS): **249/249**. The QA stack ran as `petcare_app` throughout. Production refuses to start as a superuser/BYPASSRLS role (`runtime-role.spec`). | ✅ PASS |
| **SQL injection** | `security.int-spec` “treats injection payloads as data”: payloads in search, names and filters stored and returned literally. Queries go through Prisma parameters; raw SQL uses tagged templates. | ✅ PASS |
| **XSS** | Chrome: a pet named `<img src=x onerror=alert(1)>…` renders as text on the profile and list, with no `img[src=x]` element and no dialog. Chrome: nonce-based CSP with `'strict-dynamic'`, no inline scripts, no violations on public and signed-in pages, and injected markup cannot execute (`csp.spec`). Email bodies HTML-escape user input (`security.int-spec`). Service-worker notification clicks only open same-origin paths (`service-worker.test.ts`). | ✅ PASS |
| **CSRF** | Chrome: a cookie-authenticated `POST /pets` without `X-CSRF-Token` → **403 `CSRF_TOKEN_INVALID`**. Bearer-token clients are unaffected by design. | ✅ PASS |
| **Session and token handling** | Refresh rotation with reuse detection; revoked sessions rejected immediately despite the auth cache; password change revokes other sessions (`positive-paths.int-spec`); socket tickets single-use; sockets of revoked sessions dropped. | ✅ PASS |
| **Sensitive data exposure** | Admin user detail and sign-in history never contain `passwordHash`, `mfaSecret` or `tokenHash` (asserted). Error responses carry no schema details; logs redact signed tokens. Health readiness exposes no connection strings. | ✅ PASS |
| **Input validation** | Every route was sent a synthesized valid body in the sweeps (a 400/422 there would mean a body-shape problem; none remained). Unknown fields are rejected (`forbidNonWhitelisted`, e.g. `PATCH /auth/me` with `email` → 422). Oversized JSON → 413, malformed JSON → 400 with a request ID. | ✅ PASS |
| **File uploads** | Disallowed MIME types → 415/422 (Chrome and API); checksum mismatch rejected; quarantine → immutable final key; signed URLs tamper-proof; served files carry `CSP: sandbox`. | ✅ PASS (ClamAV: BLOCKED, see below) |
| **Rate limiting** | Atomic shared Redis limiter with blocking (`security.int-spec`); account + IP lockout including distributed attacks (`hardening.int-spec`); 7 × 429 observed in the trace. The QA seeder hit the real sign-in limit and waited (no limits were raised for QA). | ✅ PASS |
| **SSRF** | Push subscription endpoints are limited to known browser push services over https (`push-endpoint.spec`, `account-misc.int-spec`: `169.254.169.254`, `localhost:6379` and look-alike hosts → 422). | ✅ PASS |
| **Open redirect** | Login `next=`, OAuth return paths and service-worker clicks accept same-site relative paths only. | ✅ PASS |

## Issues found during this round
| ID | Issue | Severity | Status |
|---|---|---|---|
| BUG-03 | Clinic pages hidden from a role were rendered on direct URL access with partial, misleading data. The API always refused, so there was no data leak, but the UI implied “no dispensing” and offered actions that would fail. | Medium (UX/authorization clarity) | **Fixed**: route guard from the nav permissions, unit test, verified in Chrome |
| BUG-01 | Duplicate DTO class names made Swagger document the wrong request schema for 9 endpoints. Wrong client contracts are a correctness and security-review risk. | Low | **Fixed**, regression test |

No critical or high-severity security issue was found.

## BLOCKED (cannot be tested here)
| Item | Why |
|---|---|
| Google OAuth success path | No Google client ID/secret configured. Only the refusal paths (fail-closed 503, state mismatch → redirect without a session) were executed. |
| ClamAV malware scanning | No `clamd` available (Docker not running). Fail-closed behaviour is unit-tested only. |
| Cloudflare R2 (signed URLs on real object storage) | No credentials. The local storage driver was used. |
| External penetration test, TLS/HSTS/WAF at the edge | No deployed environment. |
