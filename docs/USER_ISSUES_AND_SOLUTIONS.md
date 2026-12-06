# User issues and solutions

_26 November 2026. Each issue: (1) complaint and source · (2) root cause or likely failure · (3) PetCare strategy · (4) files changed · (5) tests and results · (6) limitations. Sources: `COMPETITOR_COMPLAINTS.md`, `REVIEW_EVIDENCE_DATABASE.md`. Test totals: `TESTING_REPORT.md`._

## U1. Interrupted uploads leave blank documents; uploads fail
1. **Complaint and source:**
   - "the file upload does not work at all." (11pets, V-05, App Store)
   - "Locked out of opening/viewing countless records and images." (11pets, V-03)
2. **Root cause found in PetCare:**
   - A first upload interrupted after it started stayed in the pet's documents **forever** as "Processing…", with view and download disabled. That is a blank entry.
   - **All browser uploads failed with 403** whenever files were stored by the API itself (development, QA, or any setup without S3/R2). The signed upload request carried the session cookie, so the CSRF guard demanded a header it never gets. Production with R2 was not affected.
   - A dropped connection meant picking the file again, which created a second document.
3. **Strategy:**
   - Lists show an unfinished first upload only while it can still complete (1 hour).
   - A worker job marks uploads abandoned for over 24 hours as `REJECTED`, with "Upload was not completed". Rows are kept; no file data ever existed.
   - The signed file route is exempt from the cookie CSRF check. It is authorized only by its HMAC token, and every other cookie write still needs the header.
   - The client retries the transfer twice on network errors (same signed URL), and **Retry** resumes at the failed step: transfer or verification. Verification ("complete") is idempotent. An expired URL starts a fresh upload of the same file.
   - Unchanged: SHA-256 declared by the client and checked by the server, size bound to the signed URL, signature and type checks, quarantine.
4. **Files:**
   - `backend/src/modules/medical-documents/documents.service.ts`
   - `backend/src/workers/scheduler.service.ts` (`expireAbandonedUploads`)
   - `backend/src/common/middleware/csrf.middleware.ts`
   - `frontend/src/components/forms/file-upload.tsx`
5. **Tests:**
   - `upload-reliability.int-spec.ts`, 5 tests: retried transfer on the same URL; idempotent complete; oversized body refused (413); same-size altered bytes rejected by checksum; complete-before-upload rejected; abandoned upload hidden then expired (fails without the fix); completed documents untouched; download byte-identical.
   - `auth.int-spec.ts`: signed PUT with cookies and no CSRF header succeeds; forged token refused; look-alike paths still need CSRF (fails without the fix).
   - `file-upload.test.tsx`, 6 tests: automatic retry, Retry after a verification failure without a second upload, persistent failure shown.
   - Chrome `qa-reliability.spec.ts`: the transfer is aborted 3 times (connection lost), then **Retry** stores exactly one document with its file.
6. **Limitations:** files of 16 MB or less restart their bytes after a dropped connection; larger files on S3/R2 resume part by part (BUG-23, added 26 Nov). Server-side multipart is verified only by the live R2 test, which needs credentials. The 24-hour expiry is not configurable.

## U2. Lab results hard to access and compare
1. **Complaint and source:** VitusVet, "sometimes doesn't sync up properly" (Capterra, S); record availability "vary from practice to practice" (vendor).
2. **Root cause (competitor):** results depend on the clinic's integration.
3. **Strategy:**
   - PetCare results live in the pet's record (released by the vet, or owner-entered), with every version kept.
   - **New:** "Compare across visits": tests lined up by name (case and spacing ignored), oldest to newest, out-of-range values highlighted against each result's own reference range, and a trend arrow between the last two visits. Units are never mixed.
4. **Files:** `frontend/src/lib/lab-compare.ts`, `frontend/src/app/(owner)/laboratory/page.tsx`.
5. **Tests:** `lab-compare.test.ts`, 3 tests: ordering, alignment, missing values, high/low flags, unit mismatch, non-numeric results.
6. **Limitations:** explanations still depend on the vet's comments, or on the AI assistant when it is configured. (A trend chart with a shaded reference range, and a Chrome test, were added 26 Nov.)

## U3. Reminders and notifications that don't follow reality
1. **Complaint and source:** PetDesk V-06, V-07, V-08 (App Store); Capterra: "clients getting reminders via app that have already been completed" and "notifications for appointments that weren't scheduled" (S).
2. **Likely failure (competitor):** reminders not tied to the current state of their source; no re-check at send time.
3. **Strategy:**
   - Already in place: versioned reminders resynced in the same transaction as the change, and re-checked by the worker before sending; completed, cancelled and rescheduled appointments and changed prescriptions are covered.
   - **New this round:**
     - If a user switches off every channel for a category, **nothing is created**.
     - With in-app off, a notification isn't listed or counted unless another channel fails. Then it appears in-app, so it is never lost.
     - A push to a user whose every device subscription has expired is recorded as SKIPPED ("No reachable device") instead of SENT.
   - Quiet hours delay email, push and SMS.
4. **Files:**
   - `backend/src/modules/notifications/notification.service.ts`
   - `backend/src/modules/notifications/notifications.controller.ts`
   - `backend/src/workers/notification.worker.ts`
   - `backend/src/modules/pets/pet-summary.service.ts`
   - migration `20261127130000_notification_in_app_visible`
5. **Tests:**
   - `notification-delivery.int-spec.ts`, 4 tests: all channels off → nothing; in-app off → hidden until email fails, then shown and counted; push unavailable → SKIPPED and visible; 3 racing duplicate notifies → one notification.
   - Earlier: the completed-visit reminder test, appointment, medication, vaccination and preventive reminder tests, and the worker dedupe test.
6. **Limitations:** none known. The "no reachable device" path was verified live against Google FCM on 26 Nov (`test/live/push.live-spec.ts`).

## U4. Duplicate notifications
1. **Complaint:** in the brief; **no first-hand report found** for these apps.
2. **Failure modes:** retried jobs, double events, two workers.
3. **Strategy:** one notification per (event, user) through a unique dedupe key; reminders deduped per source, version and kind; push devices already reached are skipped on retry; message notifications are keyed by message id, and an idempotent re-send creates none.
4. **Files:** unchanged dedupe code; messaging (U5).
5. **Tests:** the 3-way notify race; worker dispatch dedupe (`workers.int-spec.ts`); clinic message retry → one notification.
6. **Limitations:** none known.

## U5. Messages lost, duplicated, or with unclear status
1. **Complaint:** no first-hand report found. PetDesk's own material says messages "can get lost in the mix" (Vendor).
2. **Root cause found in PetCare:**
   - A send retried after a timeout created a **duplicate message**.
   - The sender could not see whether a message reached the clinic.
   - A failed send left no trace once the composer was cleared.
3. **Strategy:**
   - Each send carries a client-generated id. A retry returns the stored message (one row, one notification), and reusing an id for different text is refused (409).
   - Per-message status for your own messages: **Sent** (stored) → **Delivered** (the other side's app received the conversation list or unread count) → **Read** (they opened the thread).
   - On the device: **Sending…** / **Waiting for connection…** (offline sends are queued and go out automatically) / **Not sent** with **Retry** (same id, so no duplicate) or **Edit**. Text is never dropped.
   - Clinic replies always create an in-app notification, regardless of push.
4. **Files:**
   - `backend/src/modules/messaging/messaging.service.ts`, `messaging.module.ts`
   - migration `20261127110000_message_delivery`
   - `frontend/src/components/messaging/chat.tsx`
   - both message pages
5. **Tests:**
   - `messaging.int-spec.ts`, 4 new tests: 3 racing retries → 1 row; reused id → 409; legacy sends without an id; clinic retry → 1 message and 1 notification; Sent → Delivered → Read in both directions; status only on your own messages; history order. Run as both DB roles.
   - `chat.test.tsx`, 3 tests: failed send kept with Retry using the same id; the outgoing bubble is replaced by the stored message; Edit.
   - Chrome: offline send waits, goes out once online, is stored exactly once (checked through the clinic API), and shows **Read** after the clinic opens it.
6. **Limitations:** "Delivered" means the other side's *app* fetched it, not that a person saw it ("Read" covers that). No message attachments yet.

## U6. Records scattered across clinics; hard to share; vaccination proof
1. **Complaint:** VitusVet V-13 ("has never worked as I expected"), V-14, V-15, V-17.
2. **Root cause (competitor):** records depend on clinic participation.
3. **Strategy:**
   - The owner holds the record: passport export, consent-based clinic access, and share links for any vet (earlier this phase).
   - **New:** a "Vaccination proof only" scope for boarding facilities, groomers and daycare: pet identity, microchip and vaccinations, nothing else. Revocable and logged like other links.
4. **Files:**
   - `backend/src/modules/exports/share-links.service.ts`, `exports.module.ts`
   - migration `20261127120000_share_link_scope` (CHECK constraint)
   - `frontend/src/components/pets/vet-share-links.tsx`, `frontend/src/app/shared/[token]/page.tsx`
5. **Tests:** `share-links.int-spec.ts` (8 tests, including the scope test: no allergies, medications, visits, labs, records, documents or weights; invalid scope 422); Chrome: a kennel opens a vaccination-proof link and sees only vaccinations.
6. **Limitations:** there are no clinic-signed certificates for external use. **Added 26 Nov**, answering VitusVet G-04 ("when sharing records … newer ones do not [show]"): an opt-in **Include documents and images** on medical-summary links. The vet opens each file through a 5-minute signed URL; every opening is logged; files of other pets, deleted files, vaccination-proof links and revoked links all answer 404 (`share-links.int-spec.ts`, Chrome).

## U7. Data lost or locked after updates; multi-pet paywalls
1. **Complaint:** 11pets V-01 to V-04 ("Most of the data was not migrated."), V-02 ("they want my money to access more than one of my animals").
2. **Root cause (competitor):** a destructive data migration in a new version, and records gated behind payment.
3. **Strategy:**
   - All 3 migrations this round (and the 2 from the previous round) are additive (new tables and columns with defaults), checked with `prisma migrate diff`.
   - Records are never gated by plan; archived pets keep everything; exports are available on every plan.
4. **Files:** the migrations listed above.
5. **Tests:** schema drift check after each migration ("No difference detected"); the full suite as both DB roles.
6. **Limitations:** a production restore drill is still pending (`REMAINING_ISSUES.md`).

## U8. Multi-pet and household correctness
1. **Complaint:** the brief; 11pets V-02 (multi-pet).
2. **Failure modes:** a record attached to the wrong pet; a carer seeing too much.
3. **Strategy:**
   - Every record, reminder, appointment, dose, plan and share link carries its `petId`, and access is checked per pet and permission.
   - Attached documents must belong to the same pet (bookings: `INVALID_DOCUMENTS`).
   - The object-level sweep (BOLA) runs every route against another owner's real resources and checks that the whole database is unchanged.
4. **Files:** unchanged this round (fixtures extended last round).
5. **Tests:** `resource-isolation.int-spec.ts` (5 tests, DB fingerprint), `route-authorization`, the preventive-care carer and viewer tests.
6. **Limitations:** owner isolation is enforced in the application layer (database RLS covers clinic tenants).

## U9. Errors, freezes and crashes after updates
1. **Complaint and source:**
   - 11pets G-08 (Google Play, 5 Jul 2026): ""There was an error! Try again later." … it just gives errors and locks up and is nearly unusable"
   - G-09: "App is not opening after the recent release"
   - G-10: "It just keeps coming up with an error message."
   - VitusVet G-07: "I hit Save several times - nothing happened."
2. **Root cause found in PetCare:** data errors already had loading, error and retry states on every page, and mutation errors surface as messages. But **a rendering exception had no error boundary**: Next.js would replace the whole screen with its bare "Application error" page, with no way back but a reload, and the default 404 page was unbranded.
3. **Strategy:**
   - Error boundaries in every route group (owner, clinic, admin, public, sign-in, shared links), plus a root fallback (`global-error.tsx`) and a not-found page.
   - The crash screen keeps the app shell, offers **Try again** (re-render without reload) and **Go to start**, shows a reference id for server errors, never shows internal error text, and logs only to the browser console.
   - Unchanged: query retry for transient failures, inline form errors, and the mutation error handler (no silent save failures).
4. **Files:**
   - `frontend/src/components/layout/route-error.tsx`
   - `frontend/src/app/{(owner),(clinic),(admin),(marketing),(auth),shared}/error.tsx`
   - `frontend/src/app/global-error.tsx`
   - `frontend/src/app/not-found.tsx`
5. **Tests:** `route-error.test.tsx` (recoverable screen, Try again, reference shown, internal text hidden, local logging); Chrome: an unknown address returns 404 with the help page.
6. **Limitations:** client errors are not sent to an error-tracking service; that needs a provider (`REMAINING_WORK.md` B4).
