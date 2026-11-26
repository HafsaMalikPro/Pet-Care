# Testing report: complaint-resolution round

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
