-- PERF: the clinic invoice list orders by createdAt within a clinic; without this index every page sorted all of the
-- clinic's invoices (found in the 20k-invoice load test, docs/PERFORMANCE_TEST_REPORT.md). Additive, no data change.
CREATE INDEX "invoices_clinicId_createdAt_idx" ON "invoices"("clinicId", "createdAt" DESC);
