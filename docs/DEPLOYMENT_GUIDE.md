# PetCare deployment guide

_Last updated 26 November 2026. **Nothing has been deployed from this repository.** This guide is the procedure to follow once infrastructure and credentials exist. Architecture and the reasons behind it: `docs/INFRASTRUCTURE.md`. Day-2 operations: `docs/OPERATIONS.md`._

## 1. Target topology
| Component | Where | Notes |
|---|---|---|
| Web (Next.js) | Vercel, `https://app.<domain>` | Project Root Directory `frontend`; settings in `frontend/vercel.json` |
| API (NestJS) | Server or container host, `https://api.<domain>` behind a TLS reverse proxy | `node dist/main.js`, port 4000, one proxy hop (`TRUST_PROXY=1`) |
| Worker (BullMQ) | Same or a separate host, no inbound port | `node dist/worker.js`; run at least one |
| PostgreSQL 15+ | Managed, same region as the API, TLS, PITR | Two roles: schema owner (migrations) and `petcare_app` (runtime, NOBYPASSRLS) |
| Redis 7 | Private network, password, AOF, `maxmemory-policy noeviction` | Never internet-reachable |
| Object storage | Cloudflare R2 private bucket (or any S3) | Lifecycle rules in `docs/INFRASTRUCTURE.md` → Cloudflare R2 |
| Email | SMTP provider with SPF/DKIM/DMARC for the sender domain | Required: registration and password reset depend on it |

**The web app and the API must share a parent domain** (`app.example.com` and `api.example.com`). The API sets cookies with `Domain=.example.com`; the web app reads the session indicator and the CSRF token from them. A `*.vercel.app` URL or a host-provided API domain (for example `*.onrender.com`) **cannot** work for signed-in use. The API refuses to start in production when `COOKIE_DOMAIN` does not cover every web origin and the API URL.

## 2. Prerequisites checklist
- [ ] Domain with DNS control: `app.` → Vercel, `api.` → API host
- [ ] PostgreSQL instance (backups and PITR on), a superuser/owner login for migrations, network access from the API host only
- [ ] Redis instance with a password
- [ ] R2 bucket + bucket-scoped API token (Object Read & Write), CORS for `https://app.<domain>`
- [ ] SMTP credentials and a verified sender domain
- [ ] Secrets generated (`openssl rand -base64 48` each): `JWT_ACCESS_SECRET`, `STORAGE_SIGNING_SECRET`, `MFA_ENCRYPTION_KEY`, `DATA_ENCRYPTION_KEY`, `petcare_app` password
- [ ] VAPID key pair for browser push: `npx web-push generate-vapid-keys` (optional feature)
- [ ] Optional: Google OAuth client, Anthropic API key, ClamAV daemon, Twilio, Google Maps key
- [ ] A place to keep secrets (host secret store / root-only env file). Never commit them; never put them in `NEXT_PUBLIC_*`.

## 3. Database
1. Create the database and the runtime role. The script that the Docker image uses is the reference:
   `deploy/postgres/10-app-role.sh` creates `petcare_app` with `LOGIN NOSUPERUSER NOBYPASSRLS` and grants DML only.
2. Run migrations **as the schema owner** (never as `petcare_app`):
   ```bash
   cd backend && DATABASE_URL="postgresql://<owner>:<pw>@<host>:5432/petcare?sslmode=require" npx prisma migrate deploy
   ```
   Migrations are forward-only. 14 migrations apply cleanly to an empty database (verified 26 Nov 2026), and the result matches `schema.prisma` exactly.
3. `10-app-role.sh` sets default privileges, so tables created later **by the same owner role** are granted to `petcare_app` automatically. If migrations ever run as a different role, re-grant: `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO petcare_app;`. Set the backstop timeouts:
   `ALTER ROLE petcare_app SET statement_timeout = '30s'; ALTER ROLE petcare_app SET idle_in_transaction_session_timeout = '60s';`
4. Seed reference data (species, breeds, vaccines, roles, permissions) **without demo data**:
   `SEED_DEMO=false NODE_ENV=production npx tsx prisma/seed.ts`
5. Create the first platform admin: sign up through the web app, verify the email, then as the owner role insert a `user_roles` row linking that user to the `SUPER_ADMIN` role. Later admins are granted from the admin console. Admins must turn on two-factor authentication in production (`ADMIN_MFA_REQUIRED` defaults to true).
6. Backups: enable PITR (≥ 7 days) and also schedule `deploy/backup/pg-backup.sh` to a separate bucket. Run `deploy/backup/restore-drill.sh` against a scratch instance before go-live and record the result.

The API refuses to start in production as a superuser or `BYPASSRLS` role (row-level security would be inert).

## 4. API and worker
Build: `pnpm install --frozen-lockfile && pnpm --filter backend exec prisma generate && pnpm --filter backend build` (or the `backend/Dockerfile` image). Start the API with `node dist/main.js` and the worker with `node dist/worker.js`, both with the same environment.

### Required production environment (API and worker)
| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | `4000` |
| `APP_URL` | `https://app.<domain>` (must be https) |
| `API_URL` | `https://api.<domain>` (must be https) |
| `CORS_ORIGINS` | `https://app.<domain>` (comma-separated, https only, no wildcard) |
| `COOKIE_DOMAIN` | `.<domain>` (must cover `APP_URL`, every `CORS_ORIGINS` entry and `API_URL`) |
| `COOKIE_SECURE` | `true` (or unset) |
| `TRUST_PROXY` | `1` behind one reverse proxy |
| `DATABASE_URL` | `postgresql://petcare_app:<pw>@<host>:5432/petcare?sslmode=require` |
| `REDIS_URL` | `rediss://:<pw>@<host>:6379/0` (or `redis://` on a private network) |
| `QUEUE_PREFIX` | `petcare` (distinct per environment if Redis is shared) |
| `JWT_ACCESS_SECRET` | 32+ random characters |
| `STORAGE_SIGNING_SECRET` | 32+ random characters |
| `MFA_ENCRYPTION_KEY` | 32 random bytes, base64 |
| `DATA_ENCRYPTION_KEY` | 32+ random bytes, base64 (different from the others) |
| `STORAGE_DRIVER` | `s3` |
| `S3_BUCKET`, `S3_ENDPOINT`, `S3_REGION`, `S3_FORCE_PATH_STYLE`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | R2: endpoint `https://<account>.r2.cloudflarestorage.com`, region `auto`, path style `true` |
| `EMAIL_DRIVER` | `smtp` |
| `SMTP_URL` | `smtps://user:pass@smtp.provider:465` |
| `EMAIL_FROM` | `PetCare <no-reply@<domain>>` |
| `SEED_DEMO` | `false` |
| `PUSH_ACK_SECRET` | 32+ random characters (signs device acknowledgements of push notifications; falls back to `JWT_ACCESS_SECRET`) |

The API **fails at start-up** with a clear message if any of these production rules is broken (`backend/src/config/env.validation.ts`): development secrets, non-SMTP email, missing `SMTP_URL`, non-S3 storage, missing `S3_BUCKET`, insecure cookies, non-https or wildcard origins, non-https `APP_URL`/`API_URL`, a `COOKIE_DOMAIN` that does not cover the web and API hosts, a missing `MFA_ENCRYPTION_KEY`, a short `DATA_ENCRYPTION_KEY`, or an unset `TRUST_PROXY`.

### Optional integrations
| Feature | Variables | Without them |
|---|---|---|
| Browser push | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Push settings are hidden; in-app and email still work |
| Google sign-in | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL=https://api.<domain>/api/v1/auth/google/callback` | The Google button is hidden |
| AI care assistant and AI-assisted record import | `ANTHROPIC_API_KEY`, `AI_MODEL` | Both show as unavailable (import answers 503). Record import sends the chosen document to Anthropic: update the privacy notice first |
| Drug-interaction warnings | A licensed dataset imported in Admin → Drug interactions, and a veterinarian granted the `CLINICAL_REVIEWER` role (Admin → Users) to review it | Prescribing shows “no interaction data loaded” |
| Virus scanning | `MALWARE_SCANNER=clamav`, `CLAMAV_HOST`, `CLAMAV_PORT` | Uploads are type- and signature-checked but not virus-scanned (recorded as SKIPPED) |
| SMS | `SMS_DRIVER=twilio`, `TWILIO_*` | SMS channel unavailable |
| Geocoding | `GEOCODER`, `GOOGLE_MAPS_API_KEY` | Nominatim (respect its usage policy) or none |
| Breached-password check | `PASSWORD_BREACH_CHECK=hibp` | Off |

Tuning variables (pool size, timeouts, rate limits, worker concurrency) are listed with defaults in `backend/.env.example`.

### Reverse proxy
Use the Nginx block in `docs/INFRASTRUCTURE.md` (TLS 1.2+, HSTS, WebSocket upgrade for `/socket.io/`, `X-Forwarded-For $remote_addr` overwritten, `proxy_read_timeout ≥ 60s`). With **more than one API instance**, enable sticky sessions for `/socket.io/` (for example `ip_hash`). Live events already fan out through Redis to every instance, so no Socket.IO adapter is needed. Only the HTTP long-polling fallback needs requests to reach the same instance.

### Process supervision
API and worker as separate services with automatic restart (systemd `Restart=always` or container restart policy). Both handle `SIGTERM` gracefully (`enableShutdownHooks`): in-flight requests finish and BullMQ jobs complete or return to the queue.

## 5. Web app on Vercel
1. Create one Vercel project from this repository, with **Root Directory `frontend`**. `frontend/vercel.json` sets the framework, an install command that removes the developer-machine pnpm store setting, and the build command.
2. Environment variables (Production). All are public or plain URLs; the web app holds **no secrets**:
   | Variable | Value |
   |---|---|
   | `NEXT_PUBLIC_SITE_URL` | `https://app.<domain>` (canonical URLs, social previews, robots.txt and sitemap) |
   | `NEXT_PUBLIC_API_URL` | `https://api.<domain>` |
   | `API_INTERNAL_URL` | `https://api.<domain>` (server-side rendering fetches) |
   | `NEXT_PUBLIC_SOCKET_URL` | `https://api.<domain>` (optional; defaults to the API URL) |
   | `NEXT_PUBLIC_STORAGE_ORIGIN` | `https://<account>.r2.cloudflarestorage.com` (for the Content-Security-Policy) |
   | `NEXT_PUBLIC_LEGAL_ENTITY`, `NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_LEGAL_ADDRESS` | Operator details shown on /privacy, /terms, /contact |
   `NEXT_PUBLIC_*` values are inlined at build time: redeploy after changing them.
3. Add the custom domain `app.<domain>`. Do not hand out the `*.vercel.app` URL: sign-in cannot work there (see section 1).
4. Preview deployments: either point them at a staging API on the same parent domain, or treat them as build checks only.

## Rehearsal of this configuration on one machine
`deploy/rehearsal/` runs the API, worker and web app from their production builds with `NODE_ENV=production`, behind TLS. Results are in `docs/PRODUCTION_REHEARSAL.md`; the README in that folder shows how to run it.

## 6. Verification after each deployment
Run from outside the network:
```bash
curl -fsS https://api.<domain>/api/v1/health/live      # process up
curl -fsS https://api.<domain>/api/v1/health/ready     # database and Redis reachable
curl -fsS https://api.<domain>/api/v1/health/workers   # 503 if no worker heartbeat in 45 s
curl -sI  https://app.<domain>/ | grep -i content-security-policy
```
Then, in a browser on `https://app.<domain>`: register (the verification email arrives), sign in, add a pet, upload a document and download it, book an appointment, confirm it as clinic staff, and see the owner's notification arrive live. Check that the browser console has no CSP or CORS errors. The live storage check is `pnpm --filter backend test:r2` with the `R2_TEST_*` variables (`docs/R2_SETUP.md`).

## 7. Release and rollback
- **Order:** back up (or confirm PITR) → run migrations → deploy API and worker → deploy web. The API is backward compatible with the previous web build for at least one release.
- **Migrations are forward-only.** Do not run destructive migrations without a fresh verified backup. Roll back a bad schema change by restoring (PITR) or with a new forward migration, never by editing applied migrations.
- **API/worker rollback:** redeploy the previous build. That's safe as long as no migration it can't handle was applied.
- **Web rollback:** promote the previous deployment in Vercel (instant).
- Keep the previous build artifacts and image tags for at least two releases.

## 8. What is still missing before a first production deployment
See `docs/REMAINING_WORK.md`. In short: infrastructure has to be provisioned; R2, SMTP, Google, Anthropic and ClamAV need real-credential checks; error tracking and alerting have to be connected; a restore drill has to be run on the production database; CI needs a first run on a git remote; and capacity has to be tested on staging hardware.
