-- Tenant row-level security, stage 2c (docs/RLS.md). Stage 2a/2b (every clinic-scoped request sets the tenant on
-- every query) is in the application: TenantScopeInterceptor + PrismaService.withTenantScope.
--
-- Without a tenant (owner, platform and worker paths) every policy allows the row, exactly as in stage 1; those paths
-- are authorized in the application. With a tenant (clinic staff requests):
--   * clinical records   SELECT: own clinic's rows, or any clinic's rows of a pet whose owner granted this clinic an
--                        active FULL medical-record access (portable records); writes: own clinic only.
--   * operational rows   own clinic only (unchanged from stage 1).
--   * child rows         follow their parent: readable when the parent is readable, writable when the parent
--                        belongs to the tenant.
--   * staff list and consent grants (clinic_members, medical_record_access): own clinic only. Doctors, branches,
--     services, departments and holidays are public directory data (shown on clinic profiles and on shared
--     records from other clinics), so they are deliberately not tenant-filtered.

CREATE OR REPLACE FUNCTION petcare_no_tenant() RETURNS boolean AS $$
  SELECT COALESCE(current_setting('app.clinic_id', true), '') = ''
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION petcare_tenant_reads_pet_record(row_clinic uuid, row_pet uuid) RETURNS boolean AS $$
  SELECT petcare_tenant_allows(row_clinic) IS TRUE
      OR (row_pet IS NOT NULL AND EXISTS (
            SELECT 1 FROM "medical_record_access" g
            WHERE g."petId" = row_pet
              AND g."clinicId" = NULLIF(current_setting('app.clinic_id', true), '')::uuid
              AND g."scope" = 'FULL' AND g."revokedAt" IS NULL AND (g."expiresAt" IS NULL OR g."expiresAt" > now())))
$$ LANGUAGE sql STABLE;

-- Clinical records: cross-clinic read under a FULL grant, own-clinic writes.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['consultations','diagnoses','treatments','prescriptions','lab_results','medical_records','medical_documents'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_read ON %I', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_insert ON %I', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_update ON %I', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_delete ON %I', t);
    EXECUTE format('CREATE POLICY tenant_read ON %I FOR SELECT USING (petcare_tenant_reads_pet_record("clinicId", "petId"))', t);
    EXECUTE format('CREATE POLICY tenant_insert ON %I FOR INSERT WITH CHECK (petcare_tenant_allows("clinicId") IS TRUE)', t);
    EXECUTE format('CREATE POLICY tenant_update ON %I FOR UPDATE USING (petcare_tenant_allows("clinicId") IS TRUE) WITH CHECK (petcare_tenant_allows("clinicId") IS TRUE)', t);
    EXECUTE format('CREATE POLICY tenant_delete ON %I FOR DELETE USING (petcare_tenant_allows("clinicId") IS TRUE)', t);
  END LOOP;
END $$;

-- Staff list (emails, roles) and consent grants: own clinic only under a tenant.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['clinic_members','medical_record_access'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (petcare_tenant_allows("clinicId")) WITH CHECK (petcare_tenant_allows("clinicId"))', t);
  END LOOP;
END $$;

-- Child tables follow their parent. The EXISTS sub-select is itself subject to the parent's policy.
CREATE OR REPLACE FUNCTION petcare_child_policy(child text, parent text, fk text) RETURNS void AS $$
BEGIN
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', child);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', child);
  EXECUTE format('DROP POLICY IF EXISTS tenant_parent_read ON %I', child);
  EXECUTE format('DROP POLICY IF EXISTS tenant_parent_write ON %I', child);
  EXECUTE format('CREATE POLICY tenant_parent_read ON %I FOR SELECT USING (petcare_no_tenant() OR %I IS NULL OR EXISTS (SELECT 1 FROM %I p WHERE p.id = %I))', child, fk, parent, fk);
  EXECUTE format('CREATE POLICY tenant_parent_write ON %I FOR ALL USING (petcare_no_tenant() OR %I IS NULL OR EXISTS (SELECT 1 FROM %I p WHERE p.id = %I AND petcare_tenant_allows(p."clinicId") IS TRUE)) WITH CHECK (petcare_no_tenant() OR %I IS NULL OR EXISTS (SELECT 1 FROM %I p WHERE p.id = %I AND petcare_tenant_allows(p."clinicId") IS TRUE))', child, fk, parent, fk, fk, parent, fk);
END;
$$ LANGUAGE plpgsql;

SELECT petcare_child_policy(c, p, f) FROM (VALUES
  ('medical_record_versions', 'medical_records', 'recordId'),
  ('document_versions', 'medical_documents', 'documentId'),
  ('clinical_observations', 'consultations', 'consultationId'),
  ('appointment_services', 'appointments', 'appointmentId'),
  ('appointment_status_history', 'appointments', 'appointmentId'),
  ('appointment_notes', 'appointments', 'appointmentId'),
  ('prescription_items', 'prescriptions', 'prescriptionId'),
  ('medication_changes', 'prescriptions', 'prescriptionId'),
  ('lab_order_status_history', 'lab_orders', 'orderId'),
  ('lab_order_items', 'lab_orders', 'orderId'),
  ('lab_result_values', 'lab_results', 'resultId'),
  ('invoice_items', 'invoices', 'invoiceId'),
  ('inventory_batches', 'inventory_items', 'itemId'),
  ('inventory_movements', 'inventory_items', 'itemId')
) AS v(c, p, f);

-- Two parents: both (when set) must pass.
ALTER TABLE "clinical_amendments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "clinical_amendments" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_parent_read ON "clinical_amendments" FOR SELECT USING (petcare_no_tenant() OR (
  ("consultationId" IS NULL OR EXISTS (SELECT 1 FROM "consultations" p WHERE p.id = "consultationId")) AND
  ("medicalRecordId" IS NULL OR EXISTS (SELECT 1 FROM "medical_records" p WHERE p.id = "medicalRecordId"))));
CREATE POLICY tenant_parent_write ON "clinical_amendments" FOR ALL
  USING (petcare_no_tenant() OR (
    ("consultationId" IS NULL OR EXISTS (SELECT 1 FROM "consultations" p WHERE p.id = "consultationId" AND petcare_tenant_allows(p."clinicId") IS TRUE)) AND
    ("medicalRecordId" IS NULL OR EXISTS (SELECT 1 FROM "medical_records" p WHERE p.id = "medicalRecordId" AND petcare_tenant_allows(p."clinicId") IS TRUE))))
  WITH CHECK (petcare_no_tenant() OR (
    ("consultationId" IS NULL OR EXISTS (SELECT 1 FROM "consultations" p WHERE p.id = "consultationId" AND petcare_tenant_allows(p."clinicId") IS TRUE)) AND
    ("medicalRecordId" IS NULL OR EXISTS (SELECT 1 FROM "medical_records" p WHERE p.id = "medicalRecordId" AND petcare_tenant_allows(p."clinicId") IS TRUE))));

ALTER TABLE "lab_attachments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "lab_attachments" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_parent_read ON "lab_attachments" FOR SELECT USING (petcare_no_tenant() OR (
  EXISTS (SELECT 1 FROM "lab_results" p WHERE p.id = "resultId") AND EXISTS (SELECT 1 FROM "medical_documents" d WHERE d.id = "documentId")));
CREATE POLICY tenant_parent_write ON "lab_attachments" FOR ALL
  USING (petcare_no_tenant() OR EXISTS (SELECT 1 FROM "lab_results" p WHERE p.id = "resultId" AND petcare_tenant_allows(p."clinicId") IS TRUE))
  WITH CHECK (petcare_no_tenant() OR EXISTS (SELECT 1 FROM "lab_results" p WHERE p.id = "resultId" AND petcare_tenant_allows(p."clinicId") IS TRUE));

DROP FUNCTION petcare_child_policy(text, text, text);
