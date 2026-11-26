# Approved features: design before implementation (26 November 2026)

Decisions from the owner:
1. Accurate push delivery status.
2. Message attachments.
3. A veterinary drug-interaction framework with strict safety rules.
4. AI-assisted record import with mandatory owner review.

Farm animals are deferred. No new third-party dependencies are added: everything reuses the existing NestJS, Prisma, BullMQ, storage, scanner and Anthropic SDK code.

## 1. Push delivery: "accepted" is not "delivered"
**Existing behaviour:** the worker marked a push delivery `SENT` as soon as the push service (FCM, Mozilla, Apple, WNS) accepted it. The service worker showed the notification but never reported back.

**Design:**
- New delivery statuses: `ACCEPTED`, when the push service took it, and `DELIVERED`, when the device's service worker confirmed it displayed the notification. Push never uses `SENT` again; email and SMS keep `SENT` ("accepted by provider"), because no delivery receipts are configured.
- Each push payload carries an acknowledgement descriptor: the delivery id, an HMAC token derived from the server secret, and the API URL. The service worker POSTs it after `showNotification`. No session or cookie is involved.
- `POST /push/ack` is public and rate-limited, verifies the HMAC in constant time, and moves only `ACCEPTED` push deliveries to `DELIVERED`, with `deliveredAt`. It always answers 202, so it can't be used to probe tokens.
- When the notification belongs to a message, a device acknowledgement also counts as "Delivered" for that message (it advances the recipient's `lastDeliveredAt`). Acceptance by the push service never does.
- The UI shows per channel "Delivered to your device", "Accepted by the push service, not yet confirmed by the device", or "Not delivered".

**Database:** enum values `ACCEPTED`, `DELIVERED`; `notification_deliveries.deliveredAt`. Additive.

**Security:**
- Tokens are bound to one delivery id, and only the server can mint them.
- An attacker who guesses a delivery id without its token changes nothing.
- The service worker posts only to the URL in the push payload, which is encrypted for the subscription and VAPID-signed by the server.

**Tests:** token verification (valid, wrong, other id); status transitions; message delivered on ack and not on acceptance; Chrome with live push where keys exist.

## 2. Message attachments
**Design:**
- New table `message_attachments` (conversation, `clinicId`, uploader, file metadata, checksum, storage key, upload and scan status, `messageId` once sent).
- **Upload:** owner or clinic staff call init (allow-listed types, at most 16 MB, at most 5 per message) → signed PUT to a quarantine key → complete. Processing then snapshots the upload to a fresh final key, checks size, magic bytes and SHA-256, and runs the malware scan when ClamAV is enabled. It reuses the document pipeline's steps, through a shared verifier.
- **Send:** a message may reference `AVAILABLE` attachments uploaded by the **same sender** to the **same conversation** that aren't attached yet. They are linked in the same transaction as the message, and an idempotent retry re-uses them.
- **Download:** a short-lived signed URL after a conversation access check (owner, or staff of that clinic); every download is audited.
- **Cleanup:** attachments never sent within 24 h are expired by the maintenance job.

**Database:** `message_attachments` with a tenant RLS policy on `clinicId`, like `conversations`. Additive.

**Security:**
- IDOR is blocked by checking that the attachment belongs to the conversation and that the requester can access the conversation.
- Nobody can attach someone else's upload.
- Malware scanning runs when enabled.
- Tokens are redacted in logs (existing `/files/` redaction).
- Rate limits apply to the upload init.

**Tests:** upload, verify and send; download authorization (owner, same-clinic staff, another clinic, stranger); checksum and type rejection; reuse by another sender refused; idempotent send with attachments; abandoned expiry; Chrome round trip.

## 3. Drug-interaction checks (verified source only)
**Constraint:** no licensed veterinary interaction dataset is available in this environment. Licensing is a business decision, and **PetCare must not invent interaction data and must not use AI for it.** So the framework is built and ships **empty**.

**Design:**
- `drug_interaction_sources`: name, version, licence reference, licensee, effective date, importer.
- `drug_interactions`: substance pair (normalized), severity, species, the source's own summary, management and citation; review status `PENDING_REVIEW`, `APPROVED` or `REJECTED`, with reviewer name, credentials, date and note.
- **Import:** platform admins with catalog rights, under step-up, import rows from a licensed source; every row starts `PENDING_REVIEW`.
- **Review:** a **different** user with the new `platform:clinical.review` permission (a veterinarian) approves or rejects each row. The importer can't approve their own rows.
- **Check:** at clinic prescribing, new items are checked against each other and against the pet's active medications, using **approved rows of active sources only**. Matching is by catalog active ingredient or exact normalized name. There is no fuzzy matching, so no false confidence.
- **Enforcement:** contraindicated or major warnings block the prescription until the vet acknowledges them with a reason. The acknowledgement, warnings and reason are stored on the prescription and audited. Moderate and minor warnings are shown as information.
- **Display:** every warning shows its source, version and citation and "Reviewed by …". The UI states that no check replaces clinical judgement, and that no interaction data is loaded until a licensed source is imported.

**Database:** two new tables; `prescriptions.interactionCheck` (JSON). Additive.

**Tests:** import → pending → review by another user → active; self-review refused; rejected and pending rows never warn; species filter; block plus acknowledgement; audit. Fixtures use obviously synthetic substance names (`testazepam`, `examplomycin`), never real drug pairs.

## 4. AI-assisted record import (owner review required)
**Design:**
- An owner picks an uploaded document (PDF or image) of a pet and starts an import.
- A background job sends the file to the model (Claude, through the existing Anthropic SDK client, with structured JSON output). The instructions are to extract **only facts explicitly written in the document**, with a verbatim excerpt for each: vaccinations, medications as written, allergies, conditions, weights, lab values, and visit notes. It must not infer, diagnose or recommend.
- Results are stored as **pending suggestions**. Nothing enters the medical record until the owner reviews each suggestion: edit, then **Confirm** or **Reject**.
- **Confirm** validates the data against the **same DTOs as manual entry** and creates an **owner-entered, unverified** record through the existing services, with provenance in its notes ("Imported from <document>, extracted by AI, confirmed by owner").
- Model output is validated: unknown kinds or invalid fields are dropped, and dates are checked.
- Without `ANTHROPIC_API_KEY` the feature reports itself unavailable (503), as the assistant does.

**Database:** `record_imports`, `import_suggestions`. Additive.

**Security:**
- Owner-only (carers can't import).
- The document must belong to the pet.
- Document text is treated as data: the prompt says so, and output is schema-constrained and validated.
- Rate limit of 10 imports per hour per user.
- Suggestions are only visible to people with access to the pet's records.

**Tests:** creation authorization; the job with a test double of the model (no network) produces pending suggestions and **no records**; editing; confirm creates exactly one owner-entered record per suggestion, and only once; reject; invalid model output dropped; unavailable without a key; Chrome review flow.

## As built (26 November 2026)
All four are implemented as designed, except where noted below.
- **Push:** as designed. The ack secret is `PUSH_ACK_SECRET`, falling back to the access-token secret.
- **Attachments:**
  - Routes: `POST conversations/:id/attachments`, `…/:attachmentId/complete` and `…/:attachmentId/download`, with clinic equivalents under `clinic/conversations/…` (requires `clinic:messages.manage`).
  - Limits: up to 20 unsent uploads per user per 24 h, and 30 inits a minute.
  - Unsent attachments are visible only to their uploader. A message may have attachments and no text.
  - The worker processes attachments on the documents queue (job `attachment`). With local storage or `QUEUE_INLINE` they are processed inline.
- **Drug interactions:**
  - The reviewer permission `platform:clinical.review` belongs to a new platform role, `CLINICAL_REVIEWER`. **Platform admins do not get it**; super admins do, but can never approve their own imports, which is enforced in code and by a database CHECK constraint.
  - Import, (de)activation and review all require step-up.
  - The check runs on clinic prescribing only. Owner-reported prescriptions and later schedule edits are not checked.
  - The clinic UI shows warnings before the prescription is issued; the server enforces the same rule.
- **AI import:**
  - Medications become **medication-history entries** (`TREATMENT` records with the dosage quoted as written), never active prescriptions with schedules or reminders.
  - Importable files: PDF, PNG, JPEG, GIF and WebP up to 25 MB (the model cannot read HEIC).
  - Extraction streams through the Anthropic SDK with structured JSON output and server-side model fallback. It runs on the documents queue (job `record-import`), and busy or API errors are retried.
  - A confirm is claimed atomically: only one record is ever created per suggestion, and a failed write returns the item to pending.
  - A carer with record access can see reviewed items but cannot import, edit, confirm or reject.

## Rollback
All migrations are additive, so rolling back code leaves unused columns and tables. No data is migrated or rewritten.
