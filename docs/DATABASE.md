# Database

PostgreSQL 15 with Prisma 6 (`backend/prisma/schema.prisma`, about 110 models, snake_case tables via `@@map`).

## Conventions
- UUID primary keys; `created_at` and `updated_at` on every table; enums for statuses.
- **No cascading deletes of medical history.** Pets are archived, documents are soft-deleted, records are versioned, and signed consultations change only through `clinical_amendments`. Account deletion anonymizes the user and keeps clinic-owned records.
- Owner-entered vs clinic-verified data is recorded on every clinical row (`source`, `verification_status`).
- Optimistic concurrency (`version`) on consultations and appointments.

## Domains
| Domain | Main tables |
|---|---|
| Identity | users, user_profiles, user_sessions (`clientType` WEB/NATIVE, `deviceName`), refresh_tokens (SHA-256 hashes only), login_events, oauth_accounts, email_verifications, password_resets, roles, permissions, role_permissions, user_roles |
| Households | households, household_members, household_invitations, pet_access_permissions, care_assignments |
| Pets | species, breeds, life_stage_definitions, pets, pet_photos, pet_identifiers, pet_insurance, pet_emergency_contacts, pet_allergies, pet_conditions |
| Records | medical_records, medical_record_versions, medical_record_access (owner → clinic consent, FULL/BASIC, revocable, optional expiry), medical_documents, document_versions |
| Clinics | clinics, clinic_verification_reviews, clinic_branches, clinic_departments, clinic_members (roles[]), doctors, doctor_credentials, doctor_specializations, doctor_schedules, doctor_leave, clinic_services, clinic_opening_hours, clinic_holidays |
| Appointments | appointments (EXCLUDE constraints), appointment_services, appointment_status_history, appointment_notes |
| Clinical | consultations, clinical_observations, clinical_amendments, diagnoses, treatments, prescriptions, prescription_items, medication_schedules, medication_logs, medication_changes, medication_catalog, vaccine_catalog, vaccinations |
| Laboratory | lab_orders, lab_order_status_history, lab_order_items, lab_results (versioned), lab_result_values, lab_attachments |
| Lifestyle | food_catalog, feeding_plans, feeding_logs, nutrition_logs, weight_logs, activity_logs, grooming_logs, dental_logs |
| Commerce | invoices, invoice_items, idempotency_keys, subscription_plans (access tiers), subscriptions (tier assignments), subscription_events. **No payment tables:** payments, refunds, payment_transactions, webhook_events, subscription_invoices, invoice `amountPaid`/`amountRefunded`, plan prices and provider IDs were dropped in `20261125120000_remove_payment_leftovers` and `20261125120100_remove_subscription_billing` (existing rows converted: paid/refunded invoices → `ISSUED`, trial/past-due tiers → `ACTIVE`). |
| Operations | inventory_items, inventory_batches, inventory_movements, pharmacy_orders |
| Communication | conversations, conversation_members, messages, notifications, notification_preferences, notification_deliveries, push_subscriptions, reminders, outbox_events, outbound_emails (encrypted transactional-email outbox) |
| Platform | reviews, review_reports, support_tickets, support_ticket_messages, audit_logs, system_settings, feature_flags, integration_accounts, content_articles, ai_conversations, ai_messages, data_exports |

## Migrations
1. `20261120084519_init`: the full schema, including the trigram index for clinic search.
2. `20261120084520_appointment_constraints`: `btree_gist` `EXCLUDE` constraints (doctor overlap, pet overlap) over active statuses, plus CHECK constraints.
3. `20261120094203_appointment_attachments`: documents attached to bookings.
4. `20261123090000_pet_transfers`: ownership transfers.
5. `20261124090000_audit_append_only_and_tenant_rls`: append-only trigger on `audit_logs`; RLS policies (`tenant_isolation`) on appointments, consultations, invoices, lab_orders, inventory_items, pharmacy_orders, conversations, diagnoses, treatments. Prisma's drift check does not model triggers or policies, so they live only in SQL.

6. `20261124120000_email_outbox`: `outbound_emails` (status, attempts, `payloadEnc` AES-256-GCM ciphertext). Queue jobs reference rows by ID only; bodies are wiped after delivery or final failure, and rows are purged after 30 days.
7. `20261124121000_foreign_key_indexes`: 60 B-tree indexes on foreign-key columns, including the per-request authorization lookups (`clinic_members.userId`, `household_members.userId`, `pet_access_permissions.userId`) and child-row lookups (`invoice_items.invoiceId`, `lab_results.orderId`, `reminders.petId`, …). 13 FKs on small catalogue/reference tables stay unindexed on purpose; `test/integration/database.int-spec.ts` asserts the exact list and checks index usage with `EXPLAIN`.
8. `20261124122000_session_client_type`: `user_sessions.clientType` (default `WEB`) and `deviceName` for native-client sessions.

All 8 are applied to the local dev, test and e2e databases, and `prisma migrate diff` reports no drift (verified 2026-11-24). Apply with `pnpm db:migrate`. CI runs `pnpm db:check` (a `prisma migrate diff` against a shadow database) to catch drift between the schema and the migrations.

## Seed (`prisma/seed.ts`)
Reference data from cited sources: roles and permissions, species and breeds, the WSAVA vaccine list, AAHA/AAFP life stages, plans, feature flags and settings. With `SEED_DEMO=true` it also adds a demo clinic, staff, owner and pets, all flagged `isDemo` and labelled "DEMO" in the UI.
