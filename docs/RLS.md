# Tenant isolation and PostgreSQL row-level security

## Layers
1. **API authorization (primary).** Clinic endpoints require `X-Clinic-Id`. The `AuthGuard` resolves the caller's active `ClinicMember` (roles, branch). Services always filter by `ctx.clinicId`, and records of other clinics return 404. Covered by integration tests (`clinics`, `operations`, `messaging`, `security`).
2. **PostgreSQL RLS (defense in depth, stage 2a–2c, implemented).** Every clinic-scoped request runs with its tenant set on every query. If a service forgets a `clinicId` filter, the database still hides other clinics' rows (except clinical records the owner shared with a FULL grant) and rejects cross-tenant writes.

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
- **Enforced at startup (2026-11-25):** `PrismaService` runs this check on connect (`src/infrastructure/database/runtime-role.ts`). In production the API and worker **refuse to start** as a superuser or BYPASSRLS role; outside production they log a warning. `DATABASE_ALLOW_PRIVILEGED_ROLE=true` is an explicit, logged escape hatch for single-role platforms and should not be used in a normal deployment. Unit-tested in `test/unit/runtime-role.spec.ts`.
- Use transaction-mode-safe pooling: PgBouncer transaction mode works because the setting is transaction-local. Do not add session-level `SET` statements.

## Stage 2a–2c (implemented 2026-11-25)
**2a/2b: tenant on every query of a clinic request (application).**
- `TenantScopeInterceptor` (global, runs after the AuthGuard) wraps every request whose guard resolved a `ClinicContext` in `tenantScope.run({ clinicId })` (`AsyncLocalStorage`, `src/infrastructure/database/tenant-scope.ts`).
- `PrismaService.withTenantScope` (a Prisma client extension) applies `set_config('app.clinic_id', clinicId, true)`:
  - single query → batch transaction `[set_config, query]` on one pooled connection;
  - interactive `$transaction(fn)` → set_config as the first statement; `tx` queries inherit it;
  - batch `$transaction([...])` → set_config prepended, members not wrapped twice.
- Outside a clinic request (owner, platform, worker, guard lookups) nothing changes. `withoutTenant(fn)` exists for deliberate cross-tenant work inside a clinic request; it is currently unused.
- Prisma queries are lazy: the tenant is resolved when a query is awaited. Request code always awaits inside its request context, so this is the request's tenant (verified with 30 interleaved contexts).
- `TenantContext.run` (stage 1) still works and is now redundant inside clinic requests.

**2c: policies (migration `20261125140000_tenant_rls_stage2`).**
| Tables | Under a tenant |
|---|---|
| `consultations`, `diagnoses`, `treatments`, `prescriptions`, `lab_results`, `medical_records`, `medical_documents` | SELECT: own clinic's rows, or rows of a pet whose owner granted this clinic an active (not revoked, not expired) **FULL** `medical_record_access`. INSERT/UPDATE/DELETE: own clinic only. Owner-authored rows (`clinicId` NULL) are readable only under FULL and never writable. |
| `appointments`, `invoices`, `lab_orders`, `inventory_items`, `pharmacy_orders`, `conversations` | Own clinic only (stage 1 policy). |
| `clinic_members`, `medical_record_access` | Own clinic only. |
| 16 child tables (`invoice_items`, `prescription_items`, `lab_result_values`, `lab_order_items`, `appointment_*`, `clinical_observations`, `clinical_amendments`, `medical_record_versions`, `document_versions`, `lab_attachments`, `medication_changes`, `inventory_batches`, `inventory_movements`, `lab_order_status_history`) | Readable when the parent is readable; writable only when the parent belongs to the tenant. |
| Deliberately **not** filtered | `doctors`, `clinic_branches`, `clinic_services`, `clinic_departments`, `clinic_holidays` (public directory data, shown on shared records from other clinics); `vaccinations`, `pet_allergies`, `pet_conditions` (safety profile any related clinic may read; enforced in the application). |

**Verification.**
- Full integration suite run **as the NOBYPASSRLS runtime role**: `TEST_RUNTIME_DATABASE_URL=postgresql://petcare_app:…@localhost:5432/petcare_test pnpm --filter backend test:int` → 169/169. Also 169/169 as superuser, where RLS is inert.
- Specific tests in `security.int-spec.ts`: automatic propagation (single, interactive, batch, nested root query, `withoutTenant`), FULL-grant gating (none / BASIC / FULL / revoked / expired), own-clinic writes, child tables, staff list.
- This run found one real regression before release: hiding other clinics' `doctors` broke shared consultations (`doctor` is a required relation). Directory tables were therefore excluded.
- Cost: +0.3 ms per query (p50 0.47 → 0.79 ms, p95 0.59 → 0.94 ms); 500 queries over 50 concurrent requests: 102 → 113 ms (+11%).
- Local setup for the app role: create `petcare_app` as in `deploy/postgres/10-app-role.sh` and `GRANT petcare_rls_probe TO petcare_app` (the probe-role tests switch roles).

## Stage 2d: decision (2026-11-25)
Stage 2d as first proposed ("deny by default unless a tenant or an `app.scope` is set") was **not implemented**, after review:
- Every owner, platform and worker query would have to carry an `app.scope`. The only place to set it is the same Prisma extension that already sets the tenant, so it would be set automatically for every non-clinic query. The policy would then allow exactly what it allows today. It would add a transaction and +0.3 ms to *every* query, including the owner paths that are most of the traffic.
- The real gaps it targets are covered instead by:
  1. the **startup role check** above, so policies can never be silently inert in production;
  2. the **object-level authorization sweep** (`test/integration/resource-isolation.int-spec.ts`, see `docs/API_TEST_MATRIX.md`). Every owner and clinic route that addresses a resource is called by a stranger and by another clinic's admin with valid requests, and must be refused with the database unchanged. It was mutation-tested: removing one access check fails it.
- The protection that 2d was meant to lead to is **owner-side RLS (2e)**: `app.user_id` with policies on pets and records that follow households, per-pet grants and clinic consent. That is a separate design, with its own migration, canary and performance budget. It is tracked in `docs/REMAINING_WORK.md`.

## Remaining stages
| Step | Work | Risk control |
|---|---|---|
| 2d | Deny by default for the runtime role | **Not implemented by decision** (see above); replaced by the startup role check and the BOLA sweep. |
| 2e | Owner-side RLS (`app.user_id`) for pets and records | Complex (households, grants, consent). Evaluate after 2d. |
