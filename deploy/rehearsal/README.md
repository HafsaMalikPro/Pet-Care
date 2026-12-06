# Production rehearsal (local only)

This folder runs PetCare's **production configuration** on one machine. The API, worker and web app run from their
production builds with `NODE_ENV=production`, so every start-up rule in `backend/src/config/env.validation.ts` applies:
- HTTPS origins, `Secure` cookies on a shared `COOKIE_DOMAIN`, an explicit CORS allow-list and `TRUST_PROXY`;
- S3 storage, SMTP email, strong generated secrets;
- two-factor authentication for platform admins.

Nothing is deployed.

| Piece | Here | In production |
|---|---|---|
| TLS reverse proxy | Caddy with a local CA: `https://app.petcare.localhost`, `https://api.petcare.localhost`, `https://s3.petcare.localhost` | Nginx (`docs/INFRASTRUCTURE.md`) / Vercel |
| Object storage | SeaweedFS (S3 API) | Cloudflare R2 |
| Email | Mailpit (SMTP), UI at http://localhost:8025 | SMTP provider |
| Virus scanning | ClamAV 1.4 | ClamAV |
| Database | Local PostgreSQL 15, database `petcare_rehearsal`; migrations as the owner, runtime as `petcare_app` (NOBYPASSRLS) | Managed PostgreSQL |
| Redis | Local Redis, DB 5, no password (loopback only) | Private Redis with a password / TLS |

```bash
cd deploy/rehearsal
APP_DB_PASSWORD=<password of the petcare_app role> ./rehearsal.sh up   # first run generates ./.env (secrets, gitignored)
./rehearsal.sh build && ./rehearsal.sh start
./rehearsal.sh reset    # fresh database with demo data, for tests
./rehearsal.sh down
```

Testing against it (see `docs/PRODUCTION_REHEARSAL.md` for results):

```bash
# Every route: authentication, roles, tenancy and no 5xx
LIVE_API=https://api.petcare.localhost LIVE_OWNER_EMAIL=… LIVE_OWNER_PASSWORD=… NODE_EXTRA_CA_CERTS=deploy/rehearsal/.secrets/caddy-root.crt \
  npx tsx backend/scripts/live-api-sweep.ts

# Realistic data through the API (SMTP verification, S3 uploads, admin MFA enrolment)
QA_API=https://api.petcare.localhost QA_MAILPIT_URL=http://localhost:8025 DEMO_PASSWORD=… NODE_EXTRA_CA_CERTS=… QA_OUT=… npx tsx backend/scripts/qa-seed.ts

# Chrome, production topology (browser → api. directly)
E2E_BASE_URL=https://app.petcare.localhost E2E_API_URL=https://api.petcare.localhost E2E_IGNORE_HTTPS_ERRORS=1 \
  E2E_MAILPIT_URL=http://localhost:8025 E2E_ADMIN_TOTP_SECRET=<adminTotpSecret from QA_OUT> DEMO_PASSWORD=… QA_ACCOUNTS=… \
  QA_DB_URL=postgresql://$USER@localhost:5432/petcare_rehearsal NODE_EXTRA_CA_CERTS=… E2E_CHANNEL=chrome npx playwright test
```

Images: MinIO no longer publishes public images, so SeaweedFS provides the S3 API, and `clamav/clamav-debian` is used because it has an ARM build.
