# PetCare

Web platform for pet health, veterinary practice management and everyday pet care.

- **Pet owners** keep pet profiles, medical history, vaccinations, medication schedules, nutrition, weight, activity and grooming in one place. They book verified clinics, share records with consent, and invite family or sitters with per-pet permissions. They can export a portable medical passport at any time.
- **Clinics** run appointments and calendars, signed SOAP medical records, prescriptions, laboratory, pharmacy, inventory, invoicing, reviews and reports, across multiple branches and staff roles.
- **Platform admins** verify clinics and veterinarians, moderate reviews, manage catalogs, access tiers, content, support tickets, feature flags and settings, all with audit logs.

The product specification is in [`PROJECT_DOCUMENTATION.md`](PROJECT_DOCUMENTATION.md) (derived from `Pet care.pdf`). Build progress and implementation decisions are in [`IMPLEMENTATION_STATUS.md`](IMPLEMENTATION_STATUS.md).

## Stack
| Layer | Technology |
|---|---|
| Web | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Radix UI, TanStack Query, React Hook Form + Zod, Recharts, FullCalendar |
| API | NestJS 11, Prisma 6, PostgreSQL 15, Redis + BullMQ, Socket.IO, Swagger/OpenAPI |
| Integrations | S3-compatible storage, SMTP email, Twilio SMS, Web Push, Google OAuth, Nominatim/Google geocoding, ClamAV, Anthropic Claude (optional assistant) |
| Quality | Jest + Supertest (unit and integration), Playwright (E2E), ESLint, GitHub Actions |

## Repository layout
```
backend/    NestJS API + worker (src/modules/*, src/workers/*, prisma/schema.prisma, test/)
frontend/   Next.js app (src/app/(marketing|auth|owner|clinic|admin), src/components, e2e/)
docs/       Architecture, database, API and security notes
```

## Running locally
Requirements: Node 22, pnpm 11, PostgreSQL 15 (extensions `pg_trgm`, `btree_gist`, `citext`), Redis 7.

```bash
pnpm install
cp backend/.env.example backend/.env      # set DATABASE_URL, REDIS_URL and secrets
cp frontend/.env.example frontend/.env.local
pnpm db:migrate && pnpm db:seed           # reference data and, with SEED_DEMO=true, clearly labelled demo data
pnpm dev:api        # http://localhost:4000 · Swagger at /api/docs
pnpm dev:worker     # reminders, notifications, exports, outbox relay, scheduled jobs
pnpm dev:web        # http://localhost:3000 (proxies /api/v1 to the API)
```
Demo accounts (when seeded): `admin@`, `vet@`, `reception@`, `owner@demo.petcare.local` with password `DEMO_PASSWORD` (default `DemoPassword123`). In development, emails are written to `~/.petcare/mail` as JSON.

### Docker
```bash
cp .env.docker.example .env   # fill in the secrets
docker compose up --build
```
This runs Postgres, Redis, MinIO (S3), Mailpit (SMTP, UI at :8025), a migration job, the API, the worker and the web app. Add `--profile scan` and `MALWARE_SCANNER=clamav` for virus scanning.

## Tests
```bash
cd backend
pnpm test:unit                     # pure logic: schedules, time zones, security helpers, invoice math
pnpm test:int                      # API + database (uses petcare_test from .env.test; migrates and seeds automatically)
cd ../frontend
pnpm typecheck && pnpm lint
pnpm test:e2e                      # Playwright critical journey (needs API, worker and web running against seeded data)
```

## Configuration highlights
- Optional features turn themselves off when not configured: the AI assistant (`ANTHROPIC_API_KEY` plus the `ai_assistant` flag), SMS, push, Google sign-in.
- Production refuses to start with development secrets, the log email driver or local file storage.

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`docs/DATABASE.md`](docs/DATABASE.md), [`docs/API.md`](docs/API.md) and [`docs/SECURITY.md`](docs/SECURITY.md).

## Out of scope: payments
PetCare does not process payments in this release: no payment provider, checkout, webhooks, refunds or paid plans. Clinics issue invoices as documents and settle them outside the platform. Account limits come from access tiers (`DEFAULT_OWNER_TIER`, `DEFAULT_CLINIC_TIER`, admin-assigned overrides). The legacy payment tables remain in the schema, unused, so no data is destroyed (see `docs/DATABASE.md`).

See also [`docs/RLS.md`](docs/RLS.md) (tenant isolation) and [`docs/OPERATIONS.md`](docs/OPERATIONS.md) (production readiness).
