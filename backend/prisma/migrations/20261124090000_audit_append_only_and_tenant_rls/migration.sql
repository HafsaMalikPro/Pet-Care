-- 1) Audit log is append-only at the database level (defense in depth for FR-ADM-01).
CREATE OR REPLACE FUNCTION petcare_audit_logs_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only (% not allowed)', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_logs_immutable ON "audit_logs";
CREATE TRIGGER audit_logs_immutable BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION petcare_audit_logs_immutable();

-- 2) Tenant row-level security (stage 1).
-- Policies apply when a request has set the transaction-local tenant (SET LOCAL / set_config(..., true)).
-- Without a tenant context (owner, platform and worker paths) access is unchanged; the application
-- layer keeps enforcing those. RLS is bypassed by superusers and BYPASSRLS roles, so production must
-- connect as a dedicated role (see docs/RLS.md).
CREATE OR REPLACE FUNCTION petcare_tenant_allows(row_clinic uuid) RETURNS boolean AS $$
  SELECT COALESCE(NULLIF(current_setting('app.clinic_id', true), ''), '') = ''
      OR row_clinic = NULLIF(current_setting('app.clinic_id', true), '')::uuid
$$ LANGUAGE sql STABLE;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['appointments','consultations','invoices','lab_orders','inventory_items','pharmacy_orders','conversations','diagnoses','treatments'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (petcare_tenant_allows("clinicId")) WITH CHECK (petcare_tenant_allows("clinicId"))', t);
  END LOOP;
END $$;
