# Testing report: complaint-resolution round

## Approved features (26 November 2026, latest)
| Check | Result |
|---|---|
| Backend type check, lint; Prisma drift on a fresh shadow database | 0 errors; 24 migrations (4 new, all additive), **no difference** |
| Backend unit | **76 / 76** (7 new: push-ack tokens, substance normalization, model-output validation, manual-entry DTO validation, prompt rules) |
| Backend integration, schema-owner role | **320 / 320** (37 suites) |
| Backend integration, `petcare_app` NOBYPASSRLS role | **320 / 320** (37 suites) |
| API matrix | 356 endpoints (19 new); every one in the route sweep, **356 / 356** with a functional test |
| Frontend type check, lint, Vitest | 0 errors; **131 / 131** (32 files) |
| Chrome E2E, new `qa-approved-features.spec.ts` | **3 / 3**: attachment round trip; AI import review; interaction warnings |
| Chrome E2E, live push through Google FCM (`qa-push-live.spec.ts`, PUSH_LIVE=1) | **1 / 1**, extended: the service worker's acknowledgement moved the delivery to **DELIVERED**, and the page shows "Push: delivered to your device" |
| Chrome E2E, full suite (51, production web build, fresh QA data) | **50 passed, 1 skipped** (the opt-in live push test, run separately above), 11.8 min. A first attempt against the Next dev server was invalid (the CSP nonce test needs the production build) and was re-run |

After the full integration runs, two specs were edited so the API matrix's static scan sees literal paths (`message-attachments`, `drug-interactions`), and one assertion was added for `GET /admin/drug-interactions/sources`. Both specs were re-run (**14 / 14**), and the matrix spec passes.

### New tests
| Area | Tests | What they prove |
|---|---|---|
| Push status | `notification-delivery.int-spec.ts` +3 | The token is required and bound to its delivery; wrong tokens and email deliveries change nothing; repeats are idempotent; a clinic message stays **Sent** after push-service acceptance and becomes **Delivered** only on the device ack |
| Attachments | `message-attachments.int-spec.ts` 7 | Owner photo → clinic sees it and downloads identical bytes (audited); clinic document → owner; a stranger or another clinic gets 404; unsent uploads are private to the uploader; the clinic can't send the owner's upload, and a failed send leaves no message; tampered, mislabelled, disallowed and oversized files are rejected; a retried send stores one message; an attachment can't be sent twice; complete is idempotent; unsent uploads expire after 24 h |
| AI import | `record-import.int-spec.ts` 8 | A test double of the model (no network): pending suggestions with excerpts, invalid model output dropped, **zero records written**; two concurrent confirms → one record (`OWNER_REPORTED`, provenance, audit); an incomplete item is blocked until edited, and edits are validated like manual entry (unknown fields refused); reject writes nothing; lab and allergy go through their normal services; carers can view but not import or confirm; strangers get 404; another owner's document is refused; model failure → FAILED; no key → 503 |
| Interactions | `drug-interactions.int-spec.ts` 7 | Ships empty; import needs catalog rights and step-up; rows pending and silent until reviewed; importer self-review refused (API and DB CHECK); platform admins can't review; rejected and other-species rows never warn; exact normalized matching, including active ingredient; a major warning blocks until a reason covering every warning is given, stored and audited; existing active medications are checked; a deactivated source stops warning; other clinics are refused. Substances are synthetic |
| UI | `record-import-panel.test.tsx` 2, `interaction-warnings.test.tsx` 2, `chat.test.tsx` updated, `delivery-status.test.ts` 2 | Confirm disabled until required fields are complete; the correction is sent before confirming; carers see reviewed items only; warnings show source, citation, reviewer and disclaimer; a reason is required only for blocking warnings |
| Chrome | `qa-approved-features.spec.ts` 3 | (1) Rahul attaches a photo with the first transfer aborted (automatic retry), sends it, and the clinic downloads byte-identical data; another clinic is refused. (2) Import shows "not configured" without a key; a pending import inserted into the QA database is reviewed, the missing date is filled in, and it is confirmed; the vaccination exists only after confirm, as `OWNER_REPORTED` with provenance. (3) Priya prescribes two synthetic substances, sees the reviewed warning with its source and reviewer, can't issue without a reason, and the reason is stored on the prescription |

### Defects found by these tests and fixed
| Defect | Found by |
|---|---|
| Imported medications failed to confirm: owners may not create `PRESCRIPTION`-type records. They are now `TREATMENT` history entries, with the type fixed by the kind | `record-import.int-spec.ts` |
| Duplicate error toasts on the import screen and the admin review page (a local handler plus the global mutation handler) | Chrome `qa-approved-features.spec.ts` |
| A duplicate DTO class name (`ReviewDto`) would have overwritten a Swagger schema | Route-inventory invariant |
| `POST /push/ack` (earlier this round) had no OpenAPI summary | Swagger spec |

**Not tested:**
- extraction quality on real veterinary documents (no API key; the model is replaced by a test double);
- attachments on R2/S3;
- ClamAV scanning of attachments (shared verifier, scanner disabled locally).


## Pending-task completion (26 November 2026, latest)
| Check | Result |
|---|---|
| Backend unit | **69 / 69** |
| Backend integration, both DB roles | **295 / 295** each: 294 passed in the full run; the one failure was the API-matrix document, which needed regenerating for the new route (337 endpoints) and passes after regeneration |
| Live push, Google FCM (`test/live/push.live-spec.ts`, QA VAPID keys) | **1 / 1**: dead subscription refused by FCM and deleted by PetCare; delivery SKIPPED "No reachable device"; notification kept in-app |
| Frontend Vitest | **125 / 125**, then **126** with the crash-screen test (added after the run, passed on its own) |
| Frontend production build | ✅ |
| Chrome E2E, full suite (48) | 43 passed, 4 failed, 1 skipped (opt-in live push). The 4 failures happened while the Mac slept with the lid closed (the run took 1.6 h): 2 timeouts, the realtime environment case, and a dashboard check whose same-day QA appointments had moved into the past. **All 4 pass on fresh QA data with the machine awake** |
| New Chrome tests (`qa-reliability.spec.ts`, 6) | Pass: offline message queue, interrupted upload, vaccination proof, lab comparison and chart, a vet opening a shared document, the not-found page |
| Google Play evidence | 16 verified reviews read by rendering the listings in Chrome (`REVIEW_EVIDENCE_DATABASE.md`, G-01 to G-16) |

Added in this pass:
- lab trend chart;
- document access in share links (opt-in, logged, 5-minute signed URLs);
- client-side multipart uploads for files over 16 MB on S3/R2 (BUG-23);
- error boundaries and a not-found page (BUG-24).


_26 November 2026, this machine. All runs against real PostgreSQL 15 and Redis. Backend integration ran twice: as the schema owner, and as the restricted `petcare_app` role (NOBYPASSRLS, row-level security enforced). Chrome E2E ran against the production web build, the real API and a freshly seeded QA database._

## Results
| Check | Result |
|---|---|
| Backend type check, lint | 0 errors, 0 warnings |
| Backend unit (Jest) | **69 / 69** |
| Backend integration, owner role | **294 / 294** (34 suites, 280 s) |
| Backend integration, `petcare_app` RLS role | **294 / 294** (34 suites, 299 s) |
| Migrations on an empty database | 19 applied; `migrate diff`: no difference |
| Frontend type check, lint | 0 errors, 0 warnings |
| Frontend unit and component (Vitest) | **121 / 121** (28 files) |
| Frontend production build | ✅ |
| Chrome E2E, full suite | **43 passed, 1 failed, 1 skipped**. The failure is the known environment case: the realtime test needs `E2E_API_URL`, and passes when re-run with it (1/1). The skip is the opt-in live push test (live push passed earlier in this phase) |
| Load: 1,000 concurrent users, two API instances | 31,739 requests, **0.01% failed, 0 cross-user leaks**; p95 3.9 s on the shared laptop (`LOAD_TEST_RESULTS.md`) |

## Tests added in this round (all passing)
| Area | Tests | What they prove |
|---|---|---|
| Message persistence and delivery status | `messaging.int-spec.ts` +4 | 3 racing retries → 1 row; reused id with other text → 409; sends without an id still work; clinic retry → 1 message, 1 notification; Sent → Delivered → Read both ways; status on own messages only; history order |
| Chat delivery states | `chat.test.tsx` 3 | A failed send is kept with Retry using the same id; replaced by the stored message; Edit restores the text; statuses only on own messages |
| Uploads and downloads | `upload-reliability.int-spec.ts` 5 | Retried transfer; idempotent complete; 413 on oversize; checksum catches same-size tampering; complete-before-upload rejected; abandoned upload hidden then expired (**fails without the fix**); completed documents untouched; byte-identical download |
| Upload CSRF regression | `auth.int-spec.ts` +1 | Cookie-carrying signed PUT works without the header (**fails without the fix**); forged token refused; look-alike paths still need CSRF |
| Upload client | `file-upload.test.tsx` 6 (3 new or changed) | Automatic retry on the same URL; persistent failure shown with Retry; Retry after a verification failure without a second upload or document |
| Lab history | `lab-compare.test.ts` 3 | Chronological alignment, missing values, high/low flags, unit mismatch, non-numeric values |
| Notifications and reminders | `notification-delivery.int-spec.ts` 4 | Channels off → nothing; in-app off → hidden until email fails; push unavailable → SKIPPED and visible; duplicate notify race → one |
| Vaccination proof | `share-links.int-spec.ts` +1 | Only identity and vaccinations; invalid scope 422 |
| End to end in Chrome | `qa-reliability.spec.ts` 3 | Offline send waits, goes out once online, is stored once (checked through the clinic API), shows Read; the transfer aborted 3 times (connection lost), then Retry stores one document with its file; a kennel opens vaccination proof and sees nothing else |

Brief coverage from earlier in this phase, still passing in the totals above:
- medical record CRUD and versions;
- appointment completion and rescheduling, reminder cancellation and dedupe;
- recurring schedules (medication and preventive);
- households and carer permissions;
- owner, vet, clinic and admin boundaries (route and BOLA sweeps with a DB fingerprint);
- concurrent bookings (12-way) and doses (3-way);
- background jobs (workers spec);
- failure and recovery (deadlock retry, transaction guard, abandoned uploads).

## Defects found by these tests and fixed
| Defect | Found by |
|---|---|
| Every browser upload failed with 403 under local storage (signed PUT hit cookie CSRF) | The Chrome interrupted-upload test (integration tests never sent cookies) |
| Interrupted uploads stayed as permanent blank "Processing…" documents | Code review, while writing upload tests |
| Retried message sends duplicated messages | Review of the messaging write path |
| Disabled channels still produced in-app notifications; dead push subscriptions counted as SENT | Review of the notification path |
