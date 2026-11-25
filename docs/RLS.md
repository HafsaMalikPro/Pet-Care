# Tenant isolation and PostgreSQL row-level security

## Layers
1. **API authorization (primary).** Clinic endpoints require `X-Clinic-Id`. The `AuthGuard` resolves the caller's active `ClinicMember` (roles, branch). Services always filter by `ctx.clinicId`, and records of other clinics return 404. Covered by integration tests (`clinics`, `operations`, `messaging`, `security`).
2. **PostgreSQL RLS (defense in depth, stage 1, implemented).** If a service forgets a `clinicId` filter on a tenant transaction, the database still hides other clinics' rows and rejects cross-tenant writes.

## Stage 1 (implemented: migration `20261124090000_audit_append_only_and_tenant_rls`)
- **Tables:** `appointments`, `consultations`, `invoices`, `lab_orders`, `inventory_items`, `pharmacy_orders`, `conversations`, `diagnoses`, `treatments` (all with a NOT NULL `clinicId`).
- **Policy:** `tenant_isolation USING/WITH CHECK petcare_tenant_allows("clinicId")`. A row is allowed when no tenant is set (owner, platform and worker paths, which are authorized in the application) or when `clinicId = current_setting('app.clinic_id')`. Every table uses `ENABLE` plus `FORCE ROW LEVEL SECURITY`, so policies also apply to the table owner.
- **Setting the tenant (pool-safe):** `TenantContext.run(clinicId, fn)` opens an interactive Prisma transaction and calls `set_config('app.clinic_id', $1, true)`. The `true` makes the setting **transaction-local**: it is cleared at COMMIT or ROLLBACK, before the pooled connection serves another request. There is no session-level `SET`, so nothing can leak between requests.
- **Adopted on:** clinic invoice list and detail, lab-order lists and the clinic message inbox (read paths). Other services still rely on layer 1.
- **Verified by tests (`test/integration/security.int-spec.ts`):**
  - Under a non-bypass role, a tenant transaction for clinic A sees only A's rows even with an unfiltered query. Updating B's rows affects 0 rows, and inserting a row for B fails with a row-level security error.
  - Without a tenant context, access is unchanged.
  - 20 concurrent tenant transactions (A and B interleaved) each see only their own setting, and 30 subsequent pooled queries plus a rolled-back transaction show **no leakage**.
  - Performance: about **+0.5 ms per query** (0.30 → 0.78 ms locally) for the extra round trip and transaction.

## Required for RLS to be effective
**RLS does not apply to superusers or roles with BYPASSRLS.** Local development connects as a superuser, so policies are inert there; only the tests' probe role exercises them. In production:
- Run migrations as the schema owner.
- Run the API and worker as a dedicated role: `NOSUPERUSER NOBYPASSRLS`, with DML-only grants. `docker-compose.yml` does this via `deploy/postgres/10-app-role.sh` (`petcare_app`).
- With a managed database (RDS, Cloud SQL), create the equivalent role manually:
  ```sql
  CREATE ROLE petcare_app LOGIN PASSWORD '...' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  GRANT USAGE ON SCHEMA public TO petcare_app;
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO petcare_app;
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO petcare_app;
  ALTER DEFAULT PRIVILEGES FOR ROLE <owner> IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO petcare_app;
  ALTER DEFAULT PRIVILEGES FOR ROLE <owner> IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO petcare_app;
  ```
- Verify: `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user;` must return `f | f` for the runtime connection.
- Use transaction-mode-safe pooling: PgBouncer transaction mode works because the setting is transaction-local. Do not add session-level `SET` statements.

## Stage 2 plan (not yet implemented)
| Step | Work | Risk control |
|---|---|---|
| 2a | Adopt `TenantContext` on remaining clinic **read** paths (calendar, patients, consultations, inventory, pharmacy, reports, dashboard) | Each adoption is covered by the existing integration tests. Keep explicit `clinicId` filters. |
| 2b | Adopt on clinic **write** paths, passing the tenant `tx` into nested services (outbox, reminders, audit) | Audit for calls that use the root client inside a tenant transaction: those run without the tenant on another connection (still allowed by the permissive policy, but not protected). Long operations (PDF, email) stay outside the transaction. |
| 2c | Extend policies to tables with nullable `clinicId` (`prescriptions`, `lab_results`) and child tables without `clinicId` (`invoice_items`, `lab_order_items`, `consultation` children) via `EXISTS` sub-policies | Benchmark the sub-select cost; add indexes on the FK columns used. |
| 2d | Switch the policy to **deny by default** for the runtime role (require a tenant or an explicit `app.scope = 'system'` set by owner and worker paths) | Only after 2a–2c. Needs an owner-scope setting for owner endpoints and a system scope for workers. Roll out behind a flag with a canary. |
| 2e | Owner-side RLS (`app.user_id`) for pets and records | Complex (households, grants, consent). Evaluate after 2d. |

Each step: write the policy as a migration, run the full integration suite under the non-bypass role (CI job with `DATABASE_URL` pointing at `petcare_app`), and compare p95 latency before and after.
