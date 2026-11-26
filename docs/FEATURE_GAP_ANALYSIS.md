# Feature gap analysis

_26 November 2026. ✅ = implemented and tested · 🆕 = added in this round · 🟡 = partial · ❌ = missing. Evidence IDs: `REVIEW_EVIDENCE_DATABASE.md`._

| Capability | Why it matters (evidence) | PetCare |
|---|---|---|
| Records survive updates and plan changes | R1: V-01 to V-04 | ✅ forward-only migrations with a drift check; records never plan-gated; exports on every plan. 🟡 production restore drill pending |
| Multi-pet without a paywall | V-02 | ✅ tier limits only on adding active pets (archiving frees a slot); nothing is locked |
| Reminders follow the source record | R2: V-06 to V-08 | ✅ versioned reminders, transactional resync, send-time re-validation. 🆕 regression test: a completed visit leaves no reminders |
| Record when a dose was **actually** given | V-07 | ✅ medication dose log with time given. 🆕 preventive doses with a given-at time; next due derived from it |
| Owner can correct entries | V-08 | ✅ owners edit and delete their own vaccinations, medications, health-profile entries and records (clinic-verified entries are locked) |
| Deworming, flea & tick, heartworm | brief; home-page claim | 🆕 preventive care plans with history, reminders, double-dose guard and course end dates |
| Prevent double dosing between carers | brief (household logging) | 🆕 preventive doses refused within half an interval unless confirmed, race-safe. 🟡 medications: per-dose given/missed status, but no "already given by X" warning |
| Share with vets **not** on the platform | R3: V-13 to V-15 | 🆕 expiring, revocable, logged share links |
| Clinic-independent history | V-14, V-15, V-17 | ✅ owner records, uploads, passport, consent-based clinic access |
| Archive a deceased pet | V-09 | ✅ |
| Plain-language lab results | V-09 | 🟡 reference ranges and flags, plus AI explanations (needs an API key) |
| Livestock species | V-10 | ❌ by scope (companion animals plus "other") |
| Owner–vet messaging | V-12 | ✅ (no attachments) |
| Multi-pet dashboard | brief | ✅ dashboard across all pets. 🆕 preventive care due/overdue across pets |
| Consultation templates | brief (vet speed; S-01/S-02 unverified) | ❌ |
| Clinical task queue (labs to review, unsigned notes, follow-ups) | brief | 🟡 dashboard follow-ups and lab status exist; no unified queue |
| Medication interaction warnings | brief | ❌ needs a validated professional data source and licensing (decision needed) |
| Historical record import | brief | 🟡 document upload and owner-entered records; no structured import (e.g. from PDF/CSV) |
| Custom wellness trackers (water, mood, sleep) | brief | ❌ fixed categories: weight, activity, feeding, grooming, dental |
| Phone-friendly clinic screens | S-03 (unverified) | ✅ responsive layouts tested at phone size |
| Fast clinic dashboards | S-01 (unverified) | ✅ p95 ≤ 125 ms at 40 users on large datasets (laptop). Not compared with competitors |
