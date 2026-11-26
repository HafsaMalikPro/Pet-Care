# Owner portal improvements

_26 November 2026. Implemented items follow the 12-point template. Evidence: `REVIEW_EVIDENCE_DATABASE.md`._

## O-1 Preventive care: deworming, flea & tick, heartworm (implemented)
1. **Competitor:** PetDesk (reminders); also requested in the brief, and claimed on PetCare's home page.
2. **Complaint:** "this app doesn’t seem to update dates if you miss a dose or off by a couple of days" (V-07); "I get the red alert saying he’s past due and it stays there indefinitely" (V-08); "it would be more convenient if there was an end date" (V-11).
3. **Evidence:** [PetDesk App Store reviews](https://apps.apple.com/us/app/petdesk/id631377773?see-all=reviews), read 26 Nov 2026.
4. **Before:** no dedicated feature; only medications or notes.
5. **Improvement:**
   - A plan per product with an interval (weekly to yearly) and an optional course end.
   - Every dose is kept as history, recorded with the time it was **actually** given (backdating allowed, future dates refused).
   - The next due date is always the latest dose plus the interval: a late dose moves it forward, and an older dose recorded late never moves it back.
   - Recording clears "overdue".
   - Reminders 3 days before and on the day.
   - A dose within half an interval of another (at least 12 h) is refused with who and when, unless confirmed, so two carers can't double-dose.
   - Removing a mistaken dose is audited and recalculates the due date.
   - Stopping a plan keeps its history.
6. **Frontend:**
   - `/preventive-care` page: status badges, next due and last given dates, quick "Record dose", the double-dose dialog, history with confirmed removal, edit, stop/restart.
   - Dashboard card listing overdue or due-within-14-days treatments across all pets.
   - Navigation entry and route guard.
7. **Backend:**
   - `PreventiveService` and `PreventiveController`: 5 endpoints.
   - Reminder source `PREVENTIVE` with send-time re-validation by plan version.
   - Dashboard field `preventiveDue`.
8. **Database:** migration `20261127090000_preventive_care`: `preventive_plans` (CHECK interval 1–366), `preventive_doses`, enum value. Additive only.
9. **Security:**
   - Listing needs `VIEW_PET_PROFILE`; creating and changing plans needs owner rights; recording doses needs `MANAGE_MEDICATION_LOGS` (so carers can record without editing the plan); removing someone else's dose needs owner rights.
   - Every route is in the object-level sweep. Dose recording is serialized per plan (an advisory lock), so racing submissions can't both pass the duplicate check.
10. **Tests:**
    - `preventive-care.int-spec.ts` (9 tests): derivation, reminders, overdue clearing, stale-reminder refusal, a 3-way race (exactly one 201), late older dose, removal, course completion, stop, interval change, validation, carer vs viewer vs stranger.
    - The route sweep and API matrix (332 → 336 endpoints).
    - Chrome: `qa-preventive-share.spec.ts` (overdue → dashboard → record → double-dose warning → history).
11. **Acceptance criteria:**
    - Recording a dose sets the next due date to the dose date plus the interval, and status "Up to date".
    - No reminder is sent for a superseded plan version.
    - A second dose within the window needs an explicit confirmation.
    - Stopping keeps the history.
12. **Success metrics:**
    - Share of preventive plans with an overdue dose older than 7 days (target: down quarter on quarter).
    - Confirmed-duplicate rate below 1% of doses.
    - Zero reminders sent for stopped plans or superseded versions (measured from `reminders` rows: `CANCELLED` vs `SENT`).

## O-2 Share with any vet (implemented)
1. **Competitor:** VitusVet.
2. **Complaint:** "I have tried to do this 3 times now with Vets other than my primary ones and it has never worked as I expected." (V-13); records depend on the clinic joining (V-14, V-15).
3. **Evidence:** [VitusVet App Store reviews](https://apps.apple.com/us/app/vitusvet-pet-medical-records/id955252538?see-all=reviews), read 26 Nov 2026.
4. **Before:** sharing only with clinics on PetCare (consent grants), or by downloading the passport and sending it yourself.
5. **Improvement:**
   - An owner creates a link for a vet anywhere: an optional label, an expiry of 1–30 days, and an optional "include my contact details".
   - The vet opens a read-only, printable summary without an account: allergies first; conditions, medications, vaccinations, visits, lab results, weight and records, each marked clinic-verified or owner-entered.
   - The owner sees each time the link is opened, and can revoke it.
6. **Frontend:** "Share with any vet" card in the pet's **Sharing** tab (the link is shown once, with copy and preview), and a public `/shared/[token]` page: `noindex`, no referrer, print styles, a clear "not available" state.
7. **Backend:** `ShareLinksService` with 4 endpoints (create, list, revoke, public view). Links are revoked when ownership is transferred, and checked against the creator's current ownership on every view.
8. **Database:** migration `20261127100000_pet_share_links`: `pet_share_links` (unique token hash), `pet_share_accesses`. Additive only.
9. **Security:**
   - 32-byte random token; only its SHA-256 is stored, and it is shown once.
   - The public route is rate-limited (30/min per IP) and gives the same 404 for unknown, expired, revoked or orphaned links.
   - Curated fields: no owner email or phone, insurance or emergency contacts unless the owner opts in; no document downloads.
   - At most 20 active links per pet. Tokens are redacted from API request logs (`/shared/` added to log redaction, with a test).
   - Audit entries on create and revoke.
10. **Tests:**
    - `share-links.int-spec.ts` (7 tests): hash-only storage, curated view, opt-in contact, access log, 404 cases (unknown, malformed, expired, revoked), owner-only management, caps and validation, transfer revocation, lost ownership.
    - Public-route policy list updated.
    - Chrome: create link → open with no account (noindex checked) → access shown to the owner → revoke → "not available".
11. **Acceptance criteria:**
    - A vet with the link sees the summary without signing in.
    - After expiry, revocation or transfer, they see "not available".
    - The owner sees every view.
12. **Success metrics:**
    - Links created per active owner.
    - Share of links opened at least once.
    - Zero views after revocation (verifiable from `pet_share_accesses`).

## O-3 Multi-pet dashboard: preventive care across pets (implemented)
Part of O-1. Overdue treatments have no future reminder, so a dedicated list keeps them visible. The data comes from the `preventiveDue` field, scoped to the pets the user can see.

## Reviewed and already in place (no change needed)
| Brief item | Status |
|---|---|
| Pet profiles: allergies, conditions, microchip/identifiers, insurance, emergency contacts | ✅ (with edit; clinic-verified entries locked) |
| Fast switching between pets | ✅ pet scope bar on every care page; URL `?pet=` |
| Document versions, integrity checks, verification status | ✅ versions with SHA-256 checksums, signature checks, clinic-verified vs owner-entered |
| Medical passport, account export | ✅ PDF/JSON on every plan |
| Household and carers with separate accounts and granular permissions | ✅ (no shared passwords; per-pet grants with expiry) |
| Time zones | ✅ (`MEDICATION_TIME_ZONES.md`) |

## Not implemented (proposals)
| Item | Notes |
|---|---|
| Custom wellness trackers (water intake, mood, sleep, recovery) | Needs a generic "tracker" model (name, unit, target) and UI. Medium effort |
| Structured historical import | e.g. CSV of vaccinations, or AI-assisted extraction from PDFs with owner review. The AI part needs an Anthropic key and a human-review step |
| "Already given by X" warning for medication doses | Medication doses are per scheduled slot (given/missed), so duplicate entry is already constrained; a cross-carer notice could still help |
| Document downloads through share links | Deliberately excluded from v1; would need signed, link-scoped file URLs |
