# User complaint analysis

_26 November 2026. Evidence IDs refer to `REVIEW_EVIDENCE_DATABASE.md`. "Verified" means the complaint was read on the source page; "recurring" means at least two independent reviewers in the pages read._

## Verified recurring problems
| # | Problem | Evidence | Competitor(s) | What PetCare does now |
|---|---|---|---|---|
| R1 | **Records lost, scrambled or locked after an app update or plan change** | V-01, V-02, V-03, V-04 (four reviewers, Oct–Nov 2023) | 11pets | Forward-only migrations with a drift check, and an empty-database migration test. Records are never gated by plan (`EntitlementsService`: limits apply only to *adding* pets and storage); archived pets keep everything. Passport and account exports are available on every plan. Not yet done: a production restore drill (`REMAINING_WORK.md` B5) |
| R2 | **Reminders and due states that don't follow reality**: reminders keep coming for handled items, dates don't move when a dose is late, overdue alerts stick, and owners can't correct entries | V-06, V-07, V-08 (three reviewers, 2018–2024); also S-04 | PetDesk | Each reminder belongs to a source record and version. Changes cancel and replace reminders in the same transaction, and the worker re-checks the source before sending. Owners can record, edit and delete their own vaccinations and medications. **New:** preventive care derives the next due date from the dose actually recorded; recording clears "overdue"; double doses are caught (`OWNER_PORTAL_IMPROVEMENTS.md`) |
| R3 | **Medical history depends on the clinic being on the platform; sharing with other vets fails** | V-13, V-14, V-15, V-17 (four reviewers, 2017–2024) | VitusVet | The owner holds the record: owner-entered records, document uploads, the medical passport (PDF/JSON), and consent-based clinic access. **New:** expiring, revocable, logged share links that work for vets **not** on PetCare |

## Verified isolated problems (one reviewer each)
| Problem | Evidence | PetCare status |
|---|---|---|
| File upload not working at all | V-05 | Uploads are verified end to end (checksum, signature and type checks; integration and Chrome tests); errors are shown inline |
| Multi-pet access behind a paywall | V-02 | No per-pet paywall; the default tier allows multiple pets, and records are never locked |
| Can't archive a deceased pet | V-09 | Archive and restore exist; status `DECEASED` is supported |
| Species list excludes farm animals; "other" blocks the profile form | V-10 | "Other" works with free-text breed. No livestock species: **a scope decision for the owner** |
| No end date for recurring care | V-11 | Medication schedules have end dates; **new** preventive plans have an optional course end |
| Can't message the vet | V-12 | Owner–clinic messaging exists (no attachments yet) |
| Data not carried across devices | V-16 | Server-side storage; nothing is kept only on a device |

## Unverified (secondary summaries only)
- **Clinic software:** slowness at busy times and learning curve (S-01), weaker ease of use (S-02), poor phone usability (S-03), duplicate client accounts (S-04). These are plausible and consistent with each other, but not read first-hand (Capterra blocks automated access). PetCare's related measures:
  - p95 ≤ 125 ms on clinic dashboards and reports at 40 users on large data (`LOAD_TEST_RESULTS.md`);
  - responsive layouts tested in Chrome at phone size.
- **Subscriptions and refunds** (S-05, S-06): payments are out of PetCare's scope by decision, so there is no billing to complain about. Records never depend on a plan.

## Hypotheses with no evidence found
Push reminders not arriving, duplicate notifications, time-zone errors and slow owner dashboards were in the brief, but did not appear in the competitor pages read. PetCare still guards against each one:
- dedupe keys on reminders;
- anchored time zones (`MEDICATION_TIME_ZONES.md`);
- delivery records per channel;
- measured dashboard latency.

These guards are not claimed as competitive evidence.
